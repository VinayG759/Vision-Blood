import asyncio
import json
import logging

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

ORIGIN = "http://localhost:8101"
KEY = "test-secret-key-123"
ALLOWANCE = "Today's free allowance is used up. To keep going, add your own key in AI model settings."
BODY = {"model": "good-model", "messages": [{"role": "user", "content": "hi"}]}


class Provider:
    """Stands in for the AI service and remembers what it was sent."""

    def __init__(self, status=200, body='{"ok":true}', error=None, stream=None):
        self.seen, self.status, self.body, self.error, self.stream = [], status, body, error, stream

    def __call__(self, request):
        self.seen.append(request)
        if self.error:
            raise self.error
        return httpx.Response(self.status, headers={"content-type": "application/json"},
                              stream=self.stream or httpx.ByteStream(self.body.encode()))


def app_with(provider, clock=lambda: 0.0, **change):
    settings = Settings(**{"site_origins": [ORIGIN], "otari_api_key": KEY, "llm_model": "good-model", **change})
    return create_app(settings, clock=clock, llm_transport=httpx.MockTransport(provider))


def post(provider, body=BODY, headers=None, **change):
    with TestClient(app_with(provider, **change), headers={"origin": ORIGIN}) as c:
        return c.post("/v1/chat/completions", json=body, headers=headers)


def test_adds_our_key_and_drops_the_browsers():
    provider = Provider()
    answer = post(provider, headers={"authorization": "Bearer from-the-browser", "cookie": "a=b"})
    sent = provider.seen[0]
    assert answer.json() == {"ok": True}
    assert sent.headers["authorization"] == f"Bearer {KEY}"
    assert "cookie" not in sent.headers and "from-the-browser" not in str(sent.headers)
    assert str(sent.url) == "https://api.otari.ai/api/v1/chat/completions"


def test_other_model_is_refused_400():
    provider = Provider()
    assert post(provider, {**BODY, "model": "expensive-model"}).status_code == 400
    assert provider.seen == []


@pytest.mark.parametrize("asked,sent", [({}, 600), ({"max_tokens": 9000}, 600), ({"max_tokens": 50}, 50),
                                        ({"max_completion_tokens": 9000}, 600), ({"max_tokens": -1}, 600), ({"max_tokens": "x"}, 600)])
def test_sets_max_tokens(asked, sent):
    provider = Provider()
    post(provider, {**BODY, **asked})
    body = json.loads(provider.seen[0].content)
    assert body["max_tokens"] == sent and "max_completion_tokens" not in body


def test_asking_for_many_answers_at_once_is_dropped():
    provider = Provider()
    post(provider, {**BODY, "n": 50, "tools": [{"type": "function"}]})
    body = json.loads(provider.seen[0].content)
    assert "n" not in body and body["tools"] == [{"type": "function"}]


def test_streams_chunks_as_they_arrive():
    async def story():
        first_arrived = asyncio.Event()

        class Slowly(httpx.AsyncByteStream):
            async def __aiter__(self):
                yield b"data: one\n\n"
                await asyncio.wait_for(first_arrived.wait(), 2)  # only passes if "one" was handed on straight away
                yield b"data: two\n\n"

        got = []

        async def send(message):
            if message.get("body"):
                got.append(message["body"])
                first_arrived.set()

        inbox = asyncio.Queue()
        inbox.put_nowait({"type": "http.request", "body": json.dumps(BODY).encode(), "more_body": False})
        scope = {"type": "http", "method": "POST", "path": "/v1/chat/completions", "raw_path": b"", "query_string": b"", "root_path": "",
                 "scheme": "http", "http_version": "1.1", "client": ("1.2.3.4", 1), "asgi": {"version": "3.0"},
                 "headers": [(b"origin", ORIGIN.encode()), (b"content-type", b"application/json")]}
        await asyncio.wait_for(app_with(Provider(stream=Slowly()))(scope, inbox.get, send), 5)
        assert got == [b"data: one\n\n", b"data: two\n\n"]

    asyncio.run(story())


def test_over_ip_limit_is_429_plain_text():
    now = [0.0]
    with TestClient(app_with(Provider(), llm_calls_per_ip_hour=2, clock=lambda: now[0]), headers={"origin": ORIGIN}) as c:
        ask = lambda ip: c.post("/v1/chat/completions", json=BODY, headers={"x-real-ip": ip})
        assert [ask("1.1.1.1").status_code for _ in range(3)] == [200, 200, 429]
        assert ask("1.1.1.1").text == ALLOWANCE
        assert ask("1.1.1.1").headers["content-type"].startswith("text/plain")
        assert ask("2.2.2.2").status_code == 200
        now[0] = 3601
        assert ask("1.1.1.1").status_code == 200


def test_over_daily_limit_is_429_plain_text():
    now = [0.0]
    provider = Provider()
    with TestClient(app_with(provider, llm_daily_calls=2, clock=lambda: now[0]), headers={"origin": ORIGIN}) as c:
        answers = [c.post("/v1/chat/completions", json=BODY, headers={"x-real-ip": f"1.1.1.{i}"}) for i in range(3)]
        assert [a.status_code for a in answers] == [200, 200, 429]
        assert answers[2].text == ALLOWANCE and len(provider.seen) == 2
        now[0] = 24 * 3600 + 1
        assert c.post("/v1/chat/completions", json=BODY).status_code == 200


@pytest.mark.parametrize("provider,change,status", [
    (Provider(status=500), {}, 502), (Provider(status=401), {}, 502), (Provider(status=429), {}, 429),
    (Provider(error=httpx.ConnectError("down")), {}, 502), (Provider(error=httpx.ReadTimeout("slow")), {}, 502),
    (Provider(), {"otari_api_key": ""}, 503), (Provider(), {"llm_daily_calls": 0}, 429)])
def test_errors_carry_cors_header(provider, change, status):
    answer = post(provider, **change)
    assert answer.status_code == status
    assert answer.headers["access-control-allow-origin"] == ORIGIN


def test_key_never_in_any_response_or_log(caplog):
    caplog.set_level(logging.DEBUG)
    for provider in (Provider(status=401, body=f"bad key {KEY}"), Provider(error=httpx.ConnectError(KEY)), Provider()):
        answer = post(provider)
        assert KEY not in answer.text and KEY not in str(answer.headers)
    assert KEY not in caplog.text and KEY not in repr(Settings(otari_api_key=KEY))


def test_other_websites_cannot_spend_our_allowance():
    provider = Provider()
    assert post(provider, headers={"origin": "https://evil.example"}).status_code == 403
    assert provider.seen == []


def test_too_big_or_broken_bodies_are_refused():
    provider = Provider()
    big = {**BODY, "messages": [{"role": "user", "content": "x" * 200_000}]}
    assert post(provider, big).status_code == 413
    assert post(provider, ["not", "an", "object"]).status_code == 400
    assert provider.seen == []


def test_running_out_of_credit_says_how_to_go_on():
    answer = post(Provider(status=402, body="Insufficient funds"))
    assert answer.status_code == 429 and answer.text == ALLOWANCE
