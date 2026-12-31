import asyncio
import json
from pathlib import Path
import time

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.register import Register

ORIGIN = "http://localhost:8101"
SEED = json.loads((Path(__file__).parents[1] / "db" / "places.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def client(database_urls):
    with TestClient(create_app(Settings(site_origins=[ORIGIN], database_urls=database_urls)), headers={"origin": ORIGIN}) as c:
        for _ in range(50):  # the first list is written just after the server starts
            if c.get("/api/register").status_code == 200 and c.get("/api/stock/hilltop", params={"group": "O+"}).status_code == 200:
                break
            time.sleep(0.1)
        yield c


def listed(client, place, group, visit=""):
    rows = client.get("/api/register", params={"visit": visit}).json()
    return next((r["units"], r["minutesAgo"]) for r in rows if (r["place"], r["group"]) == (place, group))


def deliver(client, visit, id, giver, units):
    client.portal.call(client.app.state.stock.move, giver, visit, id, "AB-", -units)


@pytest.fixture
def visit(client):
    return client.post("/api/rooms").json()["visit"]


def test_the_register_starts_with_what_every_bank_reported_this_morning(client):
    rows = client.get("/api/register").json()
    assert {(r["place"], r["group"]): r["units"] for r in rows} == {(p, g): len([d for d in bags if d >= 0]) for p in ("eastside", "riverside", "hilltop") for g, bags in SEED[p]["bags"].items()}
    assert {r["minutesAgo"] for r in rows} == {360}


def test_a_report_puts_the_banks_own_count_in_the_register_and_gives_a_receipt(client, visit):
    deliver(client, visit, "reg1", "eastside", 2)
    assert listed(client, "eastside", "AB-", visit) == (3, 360)  # not yet told
    receipt = client.post("/api/register/eastside", params={"group": "AB-", "visit": visit})
    assert (receipt.status_code, receipt.json()) == (200, {"place": "eastside", "group": "AB-", "units": 1, "minutesAgo": 0})
    assert listed(client, "eastside", "AB-", visit) == (1, 0)
    assert listed(client, "eastside", "O+", visit) == (8, 360)


def test_one_visitors_report_is_not_seen_by_another(client, visit):
    deliver(client, visit, "reg2", "riverside", 2)
    client.post("/api/register/riverside", params={"group": "AB-", "visit": visit})
    assert (listed(client, "riverside", "AB-", visit)[0], listed(client, "riverside", "AB-", "visit-t")[0], listed(client, "riverside", "AB-")[0]) == (0, 2, 2)


def test_reporting_again_replaces_the_count(client, visit):
    for id in ("reg3", "reg4"):
        deliver(client, visit, id, "eastside", 1)
        client.post("/api/register/eastside", params={"group": "AB-", "visit": visit})
    assert listed(client, "eastside", "AB-", visit) == (1, 0)
    assert len(client.get("/api/register", params={"visit": visit}).json()) == 24


@pytest.mark.parametrize("place, q", [("lakeside", {"group": "AB-", "visit": "v"}), ("register", {"group": "AB-", "visit": "v"}), ("eastside", {"group": "C", "visit": "v"}), ("eastside", {"group": "AB-"})])
def test_only_a_bank_can_report_a_real_group_for_a_visitor(client, place, q):
    assert client.post(f"/api/register/{place}", params=q).status_code == 422


def test_only_a_visitor_with_an_open_room_can_report(client):
    assert client.post("/api/register/eastside", params={"group": "AB-", "visit": "made-up"}).status_code == 404


def test_a_new_day_keeps_a_visitors_reports_and_forgets_old_ones(database_urls):
    async def go():
        register = Register(database_urls["register"])
        try:
            await register.morning()
            await register.record("visit-n", "eastside", "AB-", 1)
            await register.morning()
            mine = [r for r in await register.read("visit-n") if (r["place"], r["group"]) == ("eastside", "AB-")]
            async with (await register._db()).acquire() as db:
                await db.execute("UPDATE report SET reported_at = now() - interval '2 days' WHERE visit = 'visit-n'")
            await register.morning()
            return mine, [r["units"] for r in await register.read("visit-n") if (r["place"], r["group"]) == ("eastside", "AB-")]
        finally:
            await register.close()
    mine, later = asyncio.run(go())
    assert (mine[0]["units"], later) == (1, [3])


def test_a_register_that_is_down_says_so(database_urls):
    urls = {k: v for k, v in database_urls.items() if k != "register"}
    with TestClient(create_app(Settings(site_origins=[ORIGIN], database_urls=urls)), headers={"origin": ORIGIN}) as c:
        assert c.get("/api/register").status_code == 503
        visit = c.post("/api/rooms").json()["visit"]
        assert c.post("/api/register/eastside", params={"group": "AB-", "visit": visit}).status_code == 503
        assert c.get("/api/stock/eastside", params={"group": "AB-"}).status_code == 200
