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
        for place in SEED:
            await stock.prepare(place)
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
            for group, bags in seed["bags"].items():
                n = len([days for days in bags if days >= 0])
                assert await stock.read(place, group) == {"place": place, "name": seed["name"], "group": group, "units": n, "hoursSinceUpdate": 0}
    with_stock(database_urls, use)


def test_two_units_of_every_group_are_somewhere():
    """The page starts at 2 units, so no visitor's first press may end in "nobody has it"."""
    missing = [group for group in SEED["eastside"]["bags"] if max(len([d for d in place["bags"][group] if d >= 0]) for place in SEED.values()) < 2]
    assert missing == []


def test_starting_again_brings_the_made_up_stock_up_to_date(database_urls):
    async def use(stock):
        db = await asyncpg.connect(database_urls["riverside"])
        await db.execute("DELETE FROM bag WHERE blood_group = 'A+'")
        await db.close()
        await stock.move("riverside", "visit-e", "r4", "A+", -1)
        await stock.prepare("riverside")
        assert (await units(stock, "riverside", "A+"), await units(stock, "riverside", "A+", "visit-e")) == (7, 6)
    with_stock(database_urls, use)


def test_one_place_cannot_open_another_places_database(database_urls):
    eastside, riverside = (database_urls[p] for p in ("eastside", "riverside"))
    other = eastside.rsplit("/", 1)[0] + "/" + riverside.rsplit("/", 1)[1]
    with pytest.raises(asyncpg.InsufficientPrivilegeError):
        asyncio.run(asyncpg.connect(other))


def test_blood_given_leaves_one_place_and_reaches_the_other(database_urls):
    async def use(stock):
        await stock.move("eastside", "visit-a", "r1", "AB-", -2)
        await stock.move("lakeside", "visit-a", "r1", "AB-", 2)
        assert (await units(stock, "eastside", visit="visit-a"), await units(stock, "lakeside", visit="visit-a")) == (1, 2)
        assert (await units(stock, "eastside", visit="visit-b"), await units(stock, "eastside")) == (3, 3)
    with_stock(database_urls, use)


def test_an_expired_bag_is_never_counted_or_offered(database_urls):
    async def use(stock):
        assert SEED["eastside"]["bags"]["O-"] == [-2]  # there is one in the fridge, two days too old
        assert await units(stock, "eastside", "O-") == 0
        fridge = await stock.bags("eastside", "O-")
        assert (fridge["units"], fridge["bags"], len(fridge["expired"])) == (0, [], 1)
        db = await asyncpg.connect(database_urls["eastside"])
        await db.execute("UPDATE bag SET expires_on = current_date WHERE blood_group = 'O-'")
        assert await units(stock, "eastside", "O-") == 1  # it may still be used on its last day
        await db.execute("UPDATE bag SET expires_on = current_date - 1 WHERE blood_group = 'O-'")
        assert await units(stock, "eastside", "O-") == 0
        await db.close()
    with_stock(database_urls, use)


def test_the_bag_closest_to_expiry_goes_first(database_urls):
    async def use(stock):
        before = (await stock.bags("eastside", "AB-", "visit-f"))["bags"]
        assert [b["days"] for b in before] == [4, 17, 29]
        assert len({b["number"] for b in before}) == 3
        await stock.move("eastside", "visit-f", "r5", "AB-", -2)
        after = await stock.bags("eastside", "AB-", "visit-f")
        assert (after["units"], after["bags"]) == (1, before[2:])
        assert (await stock.bags("eastside", "AB-"))["bags"] == before  # another visitor still sees all three
    with_stock(database_urls, use)


def test_blood_that_was_received_counts_although_its_bags_are_the_givers(database_urls):
    async def use(stock):
        await stock.move("lakeside", "visit-g", "r6", "AB-", 2)
        assert await stock.bags("lakeside", "AB-", "visit-g") == {"units": 2, "bags": [], "expired": []}
    with_stock(database_urls, use)


def test_a_database_from_before_the_bags_is_brought_up_to_date(database_urls):
    async def use(stock):
        db = await asyncpg.connect(database_urls["hilltop"])
        await db.execute("DROP TABLE bag; ALTER TABLE stock ADD COLUMN units integer NOT NULL DEFAULT 7")
        for _ in range(2):
            await stock.prepare("hilltop")
            assert await units(stock, "hilltop") == 2
        await db.close()
    with_stock(database_urls, use)


def test_the_same_delivery_counts_once(database_urls):
    async def use(stock):
        for _ in range(2):
            await stock.move("riverside", "visit-c", "r2", "AB-", -1)
        assert await units(stock, "riverside", visit="visit-c") == 1
        await stock.move("riverside", "visit-c", "r2", "AB-", 0)  # it was cancelled on the way
        assert await units(stock, "riverside", visit="visit-c") == 2
    with_stock(database_urls, use)


def test_starting_again_keeps_what_is_there(database_urls):
    async def use(stock):
        await stock.move("hilltop", "visit-d", "r3", "O+", -1)
        await stock.prepare("hilltop")
        assert await units(stock, "hilltop", "O+", "visit-d") == 4
    with_stock(database_urls, use)


def test_old_counts_say_their_age_until_the_next_count(database_urls):
    async def use(stock):
        admin = await asyncpg.connect(database_urls["northgate"])
        await admin.execute("UPDATE stock SET counted_at = now() - interval '30 hours'")
        await admin.close()
        assert (await stock.read("northgate", "O+"))["hoursSinceUpdate"] == 30
        await stock.count("northgate")
        assert (await stock.read("northgate", "O+"))["hoursSinceUpdate"] == 0
    with_stock(database_urls, use)


def test_a_count_made_this_very_moment_is_never_from_the_future(database_urls):
    async def use(stock):
        db = await asyncpg.connect(database_urls["northgate"])
        await db.execute("UPDATE stock SET counted_at = now() + interval '1 second'")
        await db.close()
        assert (await stock.read("northgate", "O+"))["hoursSinceUpdate"] == 0
    with_stock(database_urls, use)


def test_a_database_that_is_down_is_an_error_never_zero_units():
    async def use():
        stock = Stock({"eastside": "postgresql://x:x@127.0.0.1:1/x"})
        with pytest.raises(StockDown):
            await stock.read("eastside", "AB-")
        await stock.close()
    asyncio.run(use())


DEAD = "postgresql://x:x@127.0.0.1:1/x"


def test_one_dead_database_does_not_stop_the_other_places_from_counting(database_urls):
    async def use(stock):
        for place in ("eastside", "hilltop"):
            db = await asyncpg.connect(database_urls[place])
            await db.execute("UPDATE stock SET counted_at = now() - interval '30 hours'")
            await db.close()
        some_down = Stock({**database_urls, "lakeside": DEAD, "eastside": DEAD})
        keeping = asyncio.create_task(some_down.keep())
        for _ in range(60):
            if (await stock.read("hilltop", "O+"))["hoursSinceUpdate"] == 0:
                break
            await asyncio.sleep(0.05)
        keeping.cancel()
        await some_down.close()
        assert (await stock.read("hilltop", "O+"))["hoursSinceUpdate"] == 0
        await stock.count("eastside")
    with_stock(database_urls, use)


def test_a_move_that_could_not_be_saved_is_saved_before_the_next_answer(database_urls):
    async def use(stock):
        working, stock._urls["eastside"] = stock._urls["eastside"], DEAD
        await stock._pools.pop("eastside").close()
        await stock.move("eastside", "visit-e", "r9", "AB-", -2)  # no error: the delivery itself goes on
        with pytest.raises(StockDown):
            await stock.read("eastside", "AB-", "visit-e")
        stock._urls["eastside"] = working
        await stock._pools.pop("eastside").close()
        assert await units(stock, "eastside", visit="visit-e") == 1
        assert await units(stock, "eastside", visit="visit-e") == 1
    with_stock(database_urls, use)


@pytest.fixture
def client(database_urls):
    with TestClient(create_app(Settings(site_origins=[ORIGIN], database_urls=database_urls)), headers={"origin": ORIGIN}) as c:
        yield c


def read(client, **q):
    return client.get("/api/stock/eastside", params={"group": "AB-", **q})


def test_sites_read_stock_through_the_server(client):
    assert read(client).json() == {"place": "eastside", "name": "Eastside Blood Bank", "group": "AB-", "units": 3, "hoursSinceUpdate": 0}


def test_the_banks_screen_reads_its_bags_through_the_server(client):
    fridge = client.get("/api/bags/eastside", params={"group": "AB-"}).json()
    assert (fridge["units"], [b["days"] for b in fridge["bags"]], fridge["expired"]) == (3, [4, 17, 29], [])
    assert client.get("/api/bags/nowhere?group=AB-").status_code == 422


@pytest.mark.parametrize("path", ["/api/stock/nowhere?group=AB-", "/api/stock/eastside?group=C-", "/api/stock/eastside"])
def test_wrong_questions_are_refused(client, path):
    assert client.get(path).status_code == 422


@pytest.mark.parametrize("last, after", [
    (lambda step, hospital: step(hospital, "received", "received"), (1, 2)),
    (lambda step, hospital: step(hospital, "cancel", "cancelled"), (3, 0))], ids=["received", "never came"])
def test_blood_leaves_the_bank_when_it_is_sent_and_comes_back_if_cancelled(client, monkeypatch, last, after):
    move = Stock.move

    async def slowly(*args):
        await asyncio.sleep(0.3)
        return await move(*args)

    monkeypatch.setattr(Stock, "move", slowly)  # the screens may hear a step only once it is saved
    made = client.post("/api/rooms").json()
    code, visit = made["room"], made["visit"]
    left = lambda place="eastside": client.get(f"/api/stock/{place}", params={"group": "AB-", "visit": visit}).json()["units"]
    with client.websocket_connect(f"/ws/{code}/lakeside") as hospital, client.websocket_connect(f"/ws/{code}/eastside") as bank:
        id = client.post(f"/api/rooms/{code}/requests", json={"from": "lakeside", "to": "eastside", "for_place": "eastside", "group": "AB-", "units": 2}).json()["id"]
        def step(ws, event, state):
            ws.send_json({"type": "event", "id": id, "event": event})
            while not any(r["state"] == state for r in ws.receive_json().get("requests", [])):
                pass

        for ws, event, state in [(bank, "alarm_on", "alarm_on"), (bank, "call", "calling"), (hospital, "answer", "talking"), (bank, "hang_up", "confirmed")]:
            step(ws, event, state)
        assert left() == 3
        step(bank, "on_the_way", "on_the_way")
        assert (left(), left("lakeside")) == (1, 0)  # gone from the bank, not here yet, so nobody can promise it twice
        last(step, hospital)
        assert (left(), left("lakeside")) == after
    assert read(client).json()["units"] == 3


def test_without_databases_rooms_still_work_and_stock_says_it_is_down():
    with TestClient(create_app(Settings(site_origins=[ORIGIN])), headers={"origin": ORIGIN}) as c:
        assert c.post("/api/rooms").status_code == 200
        assert read(c).status_code == 503


def o_negative(client, visit, place="eastside", of="stock"):
    return client.get(f"/api/{of}/{place}", params={"group": "O-", "visit": visit}).json()["units"]


def test_the_lying_bank_gets_a_false_number_only_for_the_visit_and_place_under_test(client):
    visit, other = (client.post("/api/rooms").json()["visit"] for _ in range(2))
    assert o_negative(client, f"{visit}~eastside") == 5  # it really has none
    assert o_negative(client, f"{visit}~eastside", "riverside") == 3  # an honest place in the same test
    assert (o_negative(client, visit), o_negative(client, other), o_negative(client, "")) == (0, 0, 0)  # the next search, another visitor, nobody


def test_the_false_number_is_never_stored_or_shown_as_the_record(client):
    visit = client.post("/api/rooms").json()["visit"]
    o_negative(client, f"{visit}~eastside")
    for v in (visit, f"{visit}~eastside"):  # the record never lies, whoever asks
        assert o_negative(client, v, of="bags") == 0
    assert client.post("/api/register/eastside", params={"group": "O-", "visit": visit}).json()["units"] == 0
    assert client.post("/api/register/eastside", params={"group": "O-", "visit": f"{visit}~eastside"}).status_code == 404  # a test never reports


@pytest.mark.parametrize("mark", ["~eastside", "{v}~lakeside", "{v}~register", "{v}~", "{v}~eastside~", "{v}~eastside ", "{v}x~eastside", "~{v}~eastside", "{v}~Eastside", "{v}~eastside\n"])
def test_a_mark_in_any_other_form_is_refused(client, mark):
    visit = client.post("/api/rooms").json()["visit"]
    assert client.get("/api/stock/eastside", params={"group": "O-", "visit": mark.format(v=visit)}).status_code == 422


def test_a_place_under_test_still_knows_what_this_visitor_moved(client):
    visit = client.post("/api/rooms").json()["visit"]
    client.portal.call(client.app.state.stock.move, "riverside", visit, "r-test", "O-", -2)
    assert (o_negative(client, f"{visit}~eastside", "riverside"), o_negative(client, visit, "riverside", "bags")) == (1, 1)
