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

    async def _pool(self, place: str) -> asyncpg.Pool:
        if place not in self._urls:
            raise StockDown(f"{place} has no database")
        if place not in self._pools:
            # Nothing connects until the first question, so one dead database cannot stop the others.
            self._pools[place] = asyncpg.create_pool(self._urls[place], min_size=0, max_size=4, timeout=5, command_timeout=5)
        return await self._pools[place]

    async def prepare(self) -> None:
        """Creates missing tables and fills an empty database with the made-up records."""
        for place in self._urls:
            seed = SEED[place]
            async with (await self._pool(place)).acquire() as db, db.transaction():
                await db.execute(SCHEMA)
                if await db.fetchval("SELECT 1 FROM place"):
                    continue
                await db.execute("INSERT INTO place VALUES ($1, $2, $3, $4, $5, $6)", place, seed["name"], seed["kind"], seed["address"], seed["phone"], seed.get("beds"))
                await db.executemany("INSERT INTO stock (blood_group, units) VALUES ($1, $2)", seed["stock"].items())
                await db.executemany("INSERT INTO staff VALUES ($1, $2, $3)", seed["staff"])
                await db.executemany("INSERT INTO equipment VALUES ($1, $2, $3)", seed["equipment"])

    async def read(self, place: str, group: str, visit: str = "") -> dict:
        try:
            row = await (await self._pool(place)).fetchrow(
                """SELECT p.name, greatest(0, s.units + coalesce((SELECT sum(m.units) FROM stock_move m
                          WHERE m.visit = $2 AND m.blood_group = s.blood_group), 0))::int AS units,
                          floor(extract(epoch FROM now() - s.counted_at) / 3600)::int AS hours
                   FROM stock s, place p WHERE s.blood_group = $1""", group, visit)
        except UNREACHABLE as e:
            raise StockDown(place) from e
        if row is None:
            raise StockDown(f"{place} has no count for {group}")
        return {"place": place, "name": row["name"], "group": group, "units": row["units"], "hoursSinceUpdate": row["hours"]}

    async def move(self, visit: str, request_id: str, giver: str, receiver: str, group: str, units: int) -> None:
        """Out of one place, into the other. Each side counts a request once, so repeating this is safe."""
        for place, change in ((giver, -units), (receiver, units)):
            try:
                await (await self._pool(place)).execute(
                    "INSERT INTO stock_move (request_id, visit, blood_group, units) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
                    request_id, visit, group, change)
            except UNREACHABLE as e:
                raise StockDown(place) from e

    async def count(self) -> None:
        """What a place's staff do every hour: count the fridge. Also forgets yesterday's visitors."""
        for place in self._urls:
            async with (await self._pool(place)).acquire() as db, db.transaction():
                await db.execute("UPDATE stock SET counted_at = now()")
                await db.execute("DELETE FROM stock_move WHERE moved_at < now() - interval '1 day'")

    async def keep(self) -> None:
        """Runs as long as the server does."""
        ready = False
        while True:
            try:
                if not ready:
                    await self.prepare()
                    ready = True
                await self.count()
                await asyncio.sleep(COUNT_EVERY)
            except UNREACHABLE as e:
                log.warning("A stock database did not answer: %s. Trying again.", type(e).__name__)
                await asyncio.sleep(RETRY_AFTER)

    async def close(self) -> None:
        for pool in self._pools.values():
            await pool.close()
