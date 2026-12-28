import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

ORIGIN = "http://localhost:8101"


@pytest.fixture
def client():
    settings = Settings(site_origins=[ORIGIN], calls_per_ip_hour=2)
    now = [0.0]
    with TestClient(create_app(settings, clock=lambda: now[0]), headers={"origin": ORIGIN}) as c:
        c.now = now
        yield c


PATHS = [("POST", "/api/rooms"), ("GET", "/api/ice"), ("POST", "/api/register/eastside?group=AB-&visit=x")]


@pytest.mark.parametrize("method, path", PATHS)
def test_one_address_cannot_use_up_what_everyone_shares(client, method, path):
    ask = lambda ip: client.request(method, path, headers={"x-real-ip": ip}).status_code
    assert [ask("1.1.1.1") == 429 for _ in range(3)] == [False, False, True]
    assert ask("2.2.2.2") != 429
    client.now[0] = 3601
    assert ask("1.1.1.1") != 429


@pytest.mark.parametrize("method, path", PATHS)
def test_other_websites_are_refused(client, method, path):
    assert client.request(method, path, headers={"origin": "https://elsewhere.example"}).status_code == 403


def test_a_full_room_refuses_one_more_open_request():
    with TestClient(create_app(Settings(site_origins=[ORIGIN], max_requests=1)), headers={"origin": ORIGIN}) as c:
        code = c.post("/api/rooms").json()["room"]
        ask = lambda group: c.post(f"/api/rooms/{code}/requests", json={"from": "lakeside", "to": "eastside", "for_place": "eastside", "group": group, "units": 2}).status_code
        assert [ask("AB-"), ask("AB-"), ask("O-")] == [200, 200, 429]
