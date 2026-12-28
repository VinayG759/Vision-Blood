import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.ice import FIND_ONLY, Ice
from app.main import create_app

ORIGIN = "http://localhost:8101"


@pytest.fixture
def client():
    settings = Settings(site_origins=[ORIGIN], calls_per_ip_hour=2)
    now = [0.0]
    with TestClient(create_app(settings, clock=lambda: now[0]), headers={"origin": ORIGIN}) as c:
        c.now = now
        yield c


LIMITED = [("POST", "/api/rooms"), ("POST", "/api/register/eastside?group=AB-&visit=x")]


@pytest.mark.parametrize("method, path", LIMITED)
def test_one_address_cannot_use_up_what_everyone_shares(client, method, path):
    ask = lambda ip: client.request(method, path, headers={"x-real-ip": ip}).status_code
    assert [ask("1.1.1.1") == 429 for _ in range(3)] == [False, False, True]
    assert ask("2.2.2.2") != 429
    client.now[0] = 3601
    assert ask("1.1.1.1") != 429


@pytest.mark.parametrize("method, path", [*LIMITED, ("GET", "/api/ice")])
def test_other_websites_are_refused(client, method, path):
    assert client.request(method, path, headers={"origin": "https://elsewhere.example"}).status_code == 403


def test_only_the_paid_relay_is_limited_so_a_call_always_has_its_free_set_up(client, monkeypatch):
    async def relay(_):
        return {"iceServers": ["paid"]}
    monkeypatch.setattr(Ice, "answer", relay)
    ask = lambda ip: client.get("/api/ice", headers={"x-real-ip": ip}).json()["iceServers"]
    assert [ask("1.1.1.1") for _ in range(3)] == [["paid"], ["paid"], FIND_ONLY]
    assert ask("2.2.2.2") == ["paid"]


def test_a_full_room_refuses_one_more_open_request():
    with TestClient(create_app(Settings(site_origins=[ORIGIN], max_requests=1)), headers={"origin": ORIGIN}) as c:
        code = c.post("/api/rooms").json()["room"]
        ask = lambda group: c.post(f"/api/rooms/{code}/requests", json={"from": "lakeside", "to": "eastside", "for_place": "eastside", "group": group, "units": 2}).status_code
        assert [ask("AB-"), ask("AB-"), ask("O-")] == [200, 200, 429]
