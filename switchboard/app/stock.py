"""The places' own databases. Agents read their stock here; a delivery changes it."""

import asyncio
import json
import logging
from pathlib import Path

import asyncpg

DB = Path(__file__).parents[1] / "db"
SCHEMA = (DB / "schema.sql").read_text(encoding="utf-8")
SEED = json.loads((DB / "places.json").read_text(encoding="utf-8"))
COUNT_EVERY = 3600
RETRY_AFTER = 10
UNREACHABLE = (OSError, asyncpg.PostgresError, asyncpg.InterfaceError, TimeoutError)
log = logging.getLogger(__name__)


class StockDown(Exception):
    """A place's database did not answer. Never to be shown as "no blood"."""


class Stock:
    def __init__(self, urls: dict[str, str]) -> None:
        self._urls = {place: urls[place] for place in SEED if place in urls}
        self._pools: dict[str, asyncpg.Pool] = {}
        self._unsaved: dict[tuple[str, str], tuple[str, str, int]] = {}  # (place, request) -> visit, group, change

    async def _pool(self, place: str) -> asyncpg.Pool:
        if place not in self._urls:
            raise StockDown(f"{place} has no database")
        if place not in self._pools:
            # Nothing connects until the first question.
            self._pools[place] = asyncpg.create_pool(self._urls[place], min_size=0, max_size=4, timeout=5, command_timeout=5)
        return await self._pools[place]

    async def prepare(self, place: str) -> None:
        """Creates missing tables, fills an empty database, and brings the made-up stock up to date with our list.
        What visitors moved is kept apart from it, in stock_move."""
        seed = SEED[place]
        async with (await self._pool(place)).acquire() as db, db.transaction():
            await db.execute(SCHEMA)
            known = await db.fetchval("SELECT 1 FROM place")
            if not known:
                await db.execute("INSERT INTO place VALUES ($1, $2, $3, $4, $5, $6)", place, seed["name"], seed["kind"], seed["address"], seed["phone"], seed.get("beds"))
                await db.executemany("INSERT INTO staff VALUES ($1, $2, $3)", seed["staff"])
                await db.executemany("INSERT INTO equipment VALUES ($1, $2, $3)", seed["equipment"])
            await db.executemany("INSERT INTO stock (blood_group) VALUES ($1) ON CONFLICT DO NOTHING", [(group,) for group in seed["bags"]])
            bags = [(group, days) for group, all_days in seed["bags"].items() for days in all_days]
            await db.execute("DELETE FROM bag")
            await db.executemany("INSERT INTO bag VALUES ($1, $2, current_date + $3::int)",
                                 [(f"{place[0].upper()}-{1001 + i}", group, days) for i, (group, days) in enumerate(bags)])

    async def read(self, place: str, group: str, visit: str = "") -> dict:
        try:
            await self._save(place)
            row = await (await self._pool(place)).fetchrow(
                """SELECT p.name, greatest(0, (SELECT count(*) FROM bag b WHERE b.blood_group = s.blood_group AND b.expires_on >= current_date) + coalesce((SELECT sum(m.units) FROM stock_move m
                          WHERE m.visit = $2 AND m.blood_group = s.blood_group), 0))::int AS units,
                          greatest(0, floor(extract(epoch FROM now() - s.counted_at) / 3600))::int AS hours
                   FROM stock s, place p WHERE s.blood_group = $1""", group, visit)
        except UNREACHABLE as e:
            raise StockDown(place) from e
        if row is None:
            raise StockDown(f"{place} has no count for {group}")
        return {"place": place, "name": row["name"], "group": group, "units": row["units"], "hoursSinceUpdate": row["hours"]}

    async def bags(self, place: str, group: str, visit: str = "") -> dict:
        """For the place's own staff: the bags in date, the one closest to expiry first, and the numbers of the expired ones.
        What this visitor's bank gave away went in that order. Received units are counted, but their bags are the giver's."""
        units = (await self.read(place, group, visit))["units"]
        try:
            pool = await self._pool(place)
            rows = await pool.fetch("SELECT number, expires_on - current_date AS days FROM bag WHERE blood_group = $1 ORDER BY expires_on, number", group)
            given = await pool.fetchval("SELECT coalesce(-sum(units), 0)::int FROM stock_move WHERE visit = $1 AND blood_group = $2 AND units < 0", visit, group)
        except UNREACHABLE as e:
            raise StockDown(place) from e
        good = [{"number": r["number"], "days": r["days"]} for r in rows if r["days"] >= 0]
        return {"units": units, "bags": good[given:], "expired": [r["number"] for r in rows if r["days"] < 0]}

    async def move(self, place: str, visit: str, request_id: str, group: str, change: int) -> None:
        """What one request changes in one place's stock; 0 takes it back. Repeating this is safe.
        If the database is down the move waits, and no count is given until it is saved."""
        self._unsaved[place, request_id] = (visit, group, change)
        try:
            await self._save(place)
        except (StockDown, *UNREACHABLE) as e:
            log.error("Request %s is not in the stock list of %s yet: %s", request_id, place, type(e).__name__)

    async def _save(self, place: str) -> None:
        for key, move in [(k, m) for k, m in self._unsaved.items() if k[0] == place]:
            visit, group, change = move
            pool = await self._pool(place)
            if change:
                await pool.execute("INSERT INTO stock_move (request_id, visit, blood_group, units) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", key[1], visit, group, change)
            else:
                await pool.execute("DELETE FROM stock_move WHERE request_id = $1", key[1])
            if self._unsaved.get(key) is move:
                del self._unsaved[key]

    async def count(self, place: str) -> None:
        """What a place's staff do every hour: count the fridge. Also forgets yesterday's visitors."""
        async with (await self._pool(place)).acquire() as db, db.transaction():
            await db.execute("UPDATE stock SET counted_at = now()")
            await db.execute("DELETE FROM stock_move WHERE moved_at < now() - interval '1 day'")

    async def keep(self) -> None:
        """Runs as long as the server does. Each place on its own, so one dead database cannot stop the others."""
        await asyncio.gather(*(self._keep(place) for place in self._urls))

    async def _keep(self, place: str) -> None:
        while True:
            try:
                await self.prepare(place)
                await self.count(place)
                await asyncio.sleep(COUNT_EVERY)
            except UNREACHABLE as e:
                log.warning("The database of %s did not answer: %s. Trying again.", place, type(e).__name__)
                await asyncio.sleep(RETRY_AFTER)

    async def close(self) -> None:
        for pool in self._pools.values():
            await pool.close()
