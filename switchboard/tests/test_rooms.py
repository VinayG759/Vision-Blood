import asyncio
import json
import re
import threading

import anyio
import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

ORIGIN = "http://localhost:8101"
ASK = {"from": "lakeside", "to": "eastside", "for_place": "eastside", "group": "AB-", "units": 2}


@pytest.fixture
def client():
    with TestClient(create_app(Settings(site_origins=[ORIGIN])), headers={"origin": ORIGIN}) as c:
        yield c


def room(client):
    return client.post("/api/rooms").json()["room"]


def ask(client, code, **change):
    return client.post(f"/api/rooms/{code}/requests", json={**ASK, **change})


def test_room_code_is_eight_letters_and_digits(client):
    assert re.fullmatch(r"[a-z0-9]{8}", room(client))


def test_unknown_room_is_404(client):
    assert ask(client, "missing1").status_code == 404
    with client.websocket_connect("/ws/missing1/eastside") as ws:
        assert ws.receive_json() == {"type": "error", "reason": "no_room"}


def test_alarm_reaches_the_bank_and_the_answer_comes_back(client):
    code = room(client)
    with client.websocket_connect(f"/ws/{code}/lakeside") as hospital, client.websocket_connect(f"/ws/{code}/eastside") as bank:
        assert hospital.receive_json()["type"] == "state"
        assert bank.receive_json()["present"] == ["eastside", "lakeside"]
        assert hospital.receive_json()["present"] == ["eastside", "lakeside"]
        made = ask(client, code).json()
        assert made["screen_open"] is True and made["state"] == "sent"
        assert bank.receive_json()["requests"][0]["id"] == made["id"]
        hospital.receive_json()
        bank.send_json({"type": "event", "id": made["id"], "event": "alarm_on"})
        assert hospital.receive_json()["requests"][0]["state"] == "alarm_on"


def test_screen_open_is_false_without_socket(client):
    assert ask(client, room(client)).json()["screen_open"] is False


def test_late_screen_gets_the_waiting_request(client):
    code = room(client)
    made = ask(client, code).json()
    with client.websocket_connect(f"/ws/{code}/eastside") as bank:
        first = bank.receive_json()
        assert first["requests"][0]["id"] == made["id"]
        assert first["requests"][0]["state"] == "sent"


def test_reconnect_gets_current_state(client):
    code = room(client)
    made = ask(client, code).json()
    with client.websocket_connect(f"/ws/{code}/eastside") as bank:
        bank.receive_json()
        bank.send_json({"type": "event", "id": made["id"], "event": "alarm_on"})
        bank.receive_json()
    with client.websocket_connect(f"/ws/{code}/eastside") as bank:
        assert bank.receive_json()["requests"][0]["state"] == "alarm_on"


def test_two_rooms_never_see_each_other(client):
    a, b = room(client), room(client)
    with client.websocket_connect(f"/ws/{b}/eastside") as other:
        other.receive_json()
        ask(client, a)
        heard = []
        t = threading.Thread(target=lambda: heard.append(other.receive_json()), daemon=True)
        t.start()
        t.join(0.3)
        assert heard == []
        ask(client, b, units=1)  # its own room does reach it, so the silence above meant something
        t.join(2)
        assert [r["units"] for r in heard[0]["requests"]] == [1]


def test_refused_event_tells_only_the_sender(client):
    code = room(client)
    made = ask(client, code).json()
    with client.websocket_connect(f"/ws/{code}/lakeside") as hospital:
        hospital.receive_json()
        hospital.send_json({"type": "event", "id": made["id"], "event": "alarm_on"})
        assert hospital.receive_json() == {"type": "error", "reason": "not_allowed", "id": made["id"]}


def test_nonsense_message_does_not_drop_the_connection(client):
    code = room(client)
    with client.websocket_connect(f"/ws/{code}/lakeside") as ws:
        ws.receive_json()
        for bad in ("not json", "[]", '{"type":"event"}', '{"type":"event","id":[],"event":{}}'):
            ws.send_text(bad)
            assert ws.receive_json()["type"] == "error"


def test_signal_reaches_only_the_other_side(client):
    code = room(client)
    made = ask(client, code).json()
    with client.websocket_connect(f"/ws/{code}/eastside") as bank:
        bank.receive_json()
        with client.websocket_connect(f"/ws/{code}/lakeside") as hospital:
            hospital.receive_json()
            bank.receive_json()
            with client.websocket_connect(f"/ws/{code}/riverside") as stranger:
                for ws in (stranger, hospital, bank):
                    ws.receive_json()
                stranger.send_json({"type": "signal", "id": made["id"], "data": "spy"})
                assert stranger.receive_json()["type"] == "error"
                bank.send_json({"type": "signal", "id": made["id"], "data": {"sdp": "x"}})
                assert hospital.receive_json() == {"type": "signal", "id": made["id"], "from": "eastside", "data": {"sdp": "x"}}


def test_leaving_is_announced(client):
    code = room(client)
    with client.websocket_connect(f"/ws/{code}/lakeside") as hospital:
        hospital.receive_json()
        with client.websocket_connect(f"/ws/{code}/eastside") as bank:
            bank.receive_json()
            assert hospital.receive_json()["present"] == ["eastside", "lakeside"]
        assert hospital.receive_json()["present"] == ["lakeside"]


@pytest.mark.parametrize("change", [{"to": "nowhere"}, {"group": "Z"}, {"units": 0}, {"units": 99},
                                    {"to": "lakeside", "for_place": "lakeside"}, {"for_place": "hilltop"}, {"from": "eastside"}])
def test_bad_requests_are_422(client, change):
    assert ask(client, room(client), **change).status_code == 422


def test_other_websites_cannot_open_a_socket(client):
    code = room(client)
    with client.websocket_connect(f"/ws/{code}/eastside", headers={"origin": "https://evil.example"}) as ws:
        assert ws.receive_json() == {"type": "error", "reason": "origin"}


def test_limits_and_expiry():
    now = [0.0]
    app = create_app(Settings(site_origins=[ORIGIN], max_rooms=1, max_sockets=1), clock=lambda: now[0])
    with TestClient(app, headers={"origin": ORIGIN}) as c:
        code = room(c)
        assert c.post("/api/rooms").status_code == 503
        with c.websocket_connect(f"/ws/{code}/lakeside") as first:
            first.receive_json()
            with c.websocket_connect(f"/ws/{code}/eastside") as second:
                assert second.receive_json() == {"type": "error", "reason": "room_full"}
        now[0] = 3 * 3600 + 1
        assert ask(c, code).status_code == 404
        assert c.post("/api/rooms").status_code == 200


class RawScreen:
    """A screen connected straight to the app, so a test can cut it off or make it stop listening."""

    def __init__(self, app, code, site, stuck=False):
        self.incoming, self.got, self.stuck = asyncio.Queue(), asyncio.Queue(), stuck
        self.incoming.put_nowait({"type": "websocket.connect"})
        scope = {"type": "websocket", "path": f"/ws/{code}/{site}", "raw_path": b"", "query_string": b"", "root_path": "",
                 "scheme": "ws", "headers": [(b"origin", ORIGIN.encode())], "subprotocols": [], "asgi": {"version": "3.0"}}
        self.scope = anyio.CancelScope()
        self.task = asyncio.create_task(self._run(app, scope))

    async def _run(self, app, scope):
        with self.scope:
            await app(scope, self.incoming.get, self._send)

    async def _send(self, message):
        if message["type"] == "websocket.send":
            if self.stuck:
                await asyncio.Event().wait()
            await self.got.put(json.loads(message["text"]))

    async def next(self):
        return await asyncio.wait_for(self.got.get(), 1)

    def say(self, message):
        self.incoming.put_nowait({"type": "websocket.receive", "text": json.dumps(message)})


def with_app(story):
    async def go():
        app = create_app(Settings(site_origins=[ORIGIN]))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://test") as http:
            code = (await http.post("/api/rooms", headers={"origin": ORIGIN})).json()["room"]
            await story(app, http, code)

    asyncio.run(go())


def test_others_are_told_even_when_a_connection_is_cut_off():
    async def story(app, http, code):
        hospital = RawScreen(app, code, "lakeside")
        await hospital.next()
        bank = RawScreen(app, code, "eastside")
        assert (await hospital.next())["present"] == ["eastside", "lakeside"]
        bank.scope.cancel()
        assert (await hospital.next())["present"] == ["lakeside"]

    with_app(story)


def test_one_stuck_phone_does_not_hold_up_the_others():
    async def story(app, http, code):
        stuck = RawScreen(app, code, "riverside", stuck=True)
        await asyncio.sleep(0.05)
        bank = RawScreen(app, code, "eastside")
        await bank.next()
        made = (await asyncio.wait_for(http.post(f"/api/rooms/{code}/requests", json=ASK), 1)).json()
        assert (await bank.next())["requests"][0]["state"] == "sent"
        for event, state in (("alarm_on", "alarm_on"), ("call", "calling")):
            bank.say({"type": "event", "id": made["id"], "event": event})
            assert (await bank.next())["requests"][0]["state"] == state
        assert not stuck.task.done()

    with_app(story)
