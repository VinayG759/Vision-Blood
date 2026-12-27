import asyncio
import json
from pathlib import Path

import asyncpg
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.stock import Stock, StockDown

ORIGIN = "http://localhost:8101"
SEED = json.loads((Path(__file__).parents[1] / "db" / "places.json").read_text(encoding="utf-8"))


def with_stock(urls, use):
    async def go():
        stock = Stock(urls)
        await stock.prepare()
        try:
            return await use(stock)
        finally:
            await stock.close()
    return asyncio.run(go())


def units(stock, place, group="AB-", visit=""):
    async def go():
        return (await stock.read(place, group, visit))["units"]
    return go()


def test_every_place_starts_with_its_own_stock(database_urls):
    async def use(stock):
        for place, seed in SEED.items():
            for group, n in seed["stock"].items():
                assert await stock.read(place, group) == {"place": place, "name": seed["name"], "group": group, "units": n, "hoursSinceUpdate": 0}
    with_stock(database_urls, use)


def test_one_place_cannot_open_another_places_database(database_urls):
    eastside, riverside = (database_urls[p] for p in ("eastside", "riverside"))
    other = eastside.rsplit("/", 1)[0] + "/" + riverside.rsplit("/", 1)[1]
    with pytest.raises(asyncpg.InsufficientPrivilegeError):
        asyncio.run(asyncpg.connect(other))


def test_blood_given_leaves_one_place_and_reaches_the_other(database_urls):
    async def use(stock):
        await stock.move("visit-a", "r1", "eastside", "lakeside", "AB-", 2)
        assert (await units(stock, "eastside", visit="visit-a"), await units(stock, "lakeside", visit="visit-a")) == (1, 2)
        assert (await units(stock, "eastside", visit="visit-b"), await units(stock, "eastside")) == (3, 3)
    with_stock(database_urls, use)


def test_the_same_delivery_counts_once(database_urls):
    async def use(stock):
        for _ in range(2):
            await stock.move("visit-c", "r2", "riverside", "lakeside", "AB-", 1)
        assert await units(stock, "riverside", visit="visit-c") == 1
    with_stock(database_urls, use)


def test_starting_again_keeps_what_is_there(database_urls):
    async def use(stock):
        await stock.move("visit-d", "r3", "hilltop", "lakeside", "O+", 1)
        await stock.prepare()
        assert await units(stock, "hilltop", "O+", "visit-d") == 4
    with_stock(database_urls, use)


def test_old_counts_say_their_age_until_the_next_count(database_urls):
    async def use(stock):
        admin = await asyncpg.connect(database_urls["northgate"])
        await admin.execute("UPDATE stock SET counted_at = now() - interval '30 hours'")
        await admin.close()
        assert (await stock.read("northgate", "O+"))["hoursSinceUpdate"] == 30
        await stock.count()
        assert (await stock.read("northgate", "O+"))["hoursSinceUpdate"] == 0
    with_stock(database_urls, use)


def test_a_database_that_is_down_is_an_error_never_zero_units():
    async def use():
        stock = Stock({"eastside": "postgresql://x:x@127.0.0.1:1/x"})
        with pytest.raises(StockDown):
            await stock.read("eastside", "AB-")
        await stock.close()
    asyncio.run(use())


@pytest.fixture
def client(database_urls):
    with TestClient(create_app(Settings(site_origins=[ORIGIN], database_urls=database_urls)), headers={"origin": ORIGIN}) as c:
        yield c


def read(client, **q):
    return client.get("/api/stock/eastside", params={"group": "AB-", **q})


def test_sites_read_stock_through_the_server(client):
    assert read(client).json() == {"place": "eastside", "name": "Eastside Blood Bank", "group": "AB-", "units": 3, "hoursSinceUpdate": 0}


@pytest.mark.parametrize("path", ["/api/stock/nowhere?group=AB-", "/api/stock/eastside?group=C-", "/api/stock/eastside"])
def test_wrong_questions_are_refused(client, path):
    assert client.get(path).status_code == 422


def test_received_blood_changes_the_stock_for_this_visitor_only(client, monkeypatch):
    move = Stock.move

    async def slowly(*args):
        await asyncio.sleep(0.3)
        return await move(*args)

    monkeypatch.setattr(Stock, "move", slowly)  # the screens may hear "received" only once it is saved
    made = client.post("/api/rooms").json()
    code, visit = made["room"], made["visit"]
    with client.websocket_connect(f"/ws/{code}/lakeside") as hospital, client.websocket_connect(f"/ws/{code}/eastside") as bank:
        id = client.post(f"/api/rooms/{code}/requests", json={"from": "lakeside", "to": "eastside", "for_place": "eastside", "group": "AB-", "units": 2}).json()["id"]
        for ws, event in [(bank, "alarm_on"), (bank, "call"), (hospital, "answer"), (bank, "hang_up"), (bank, "on_the_way"), (hospital, "received")]:
            ws.send_json({"type": "event", "id": id, "event": event})
            while not any(r["state"] == {"alarm_on": "alarm_on", "call": "calling", "answer": "talking", "hang_up": "confirmed"}.get(event, event) for r in ws.receive_json().get("requests", [])):
                pass
        assert read(client, visit=visit).json()["units"] == 1
    assert read(client).json()["units"] == 3


def test_without_databases_rooms_still_work_and_stock_says_it_is_down():
    with TestClient(create_app(Settings(site_origins=[ORIGIN])), headers={"origin": ORIGIN}) as c:
        assert c.post("/api/rooms").status_code == 200
        assert read(c).status_code == 503
