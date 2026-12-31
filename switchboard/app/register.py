"""The National Blood Register: what each blood bank last told it, and when.

It only knows what it is told, like a real register. In an emergency the banks' own agents are asked, not this list."""

import asyncio
import json
import logging
from pathlib import Path

import asyncpg

from .stock import COUNT_EVERY, RETRY_AFTER, UNREACHABLE

DB = Path(__file__).parents[1] / "db"
SCHEMA = (DB / "register.sql").read_text(encoding="utf-8")
BANKS = {place: {group: sum(days >= 0 for days in bags) for group, bags in seed["bags"].items()} for place, seed in json.loads((DB / "places.json").read_text(encoding="utf-8")).items() if seed["kind"] == "bank"}
MORNING = "now() - interval '6 hours'"
log = logging.getLogger(__name__)


class RegisterDown(Exception):
    """The register's database did not answer, so nothing was recorded."""


class Register:
    def __init__(self, url: str | None) -> None:
        self._url = url
        self._pool: asyncpg.Pool | None = None

    async def _db(self) -> asyncpg.Pool:
        if not self._url:
            raise RegisterDown
        self._pool = self._pool or asyncpg.create_pool(self._url, min_size=0, max_size=4, timeout=5, command_timeout=5)
        return await self._pool

    async def morning(self) -> None:
        """What the banks' staff typed in this morning. Also forgets yesterday's visitors."""
        async with (await self._db()).acquire() as db, db.transaction():
            await db.execute(SCHEMA)
            await db.execute("DELETE FROM report WHERE visit <> '' AND reported_at < now() - interval '1 day'")
            await db.executemany(
                f"""INSERT INTO report VALUES ('', $1, $2, $3, {MORNING})
                    ON CONFLICT (visit, place, blood_group) DO UPDATE SET units = excluded.units, reported_at = excluded.reported_at""",
                [(place, group, units) for place, stock in BANKS.items() for group, units in stock.items()])

    async def record(self, visit: str, place: str, group: str, units: int) -> dict:
        try:
            await (await self._db()).execute(
                """INSERT INTO report VALUES ($1, $2, $3, $4)
                   ON CONFLICT (visit, place, blood_group) DO UPDATE SET units = excluded.units, reported_at = now()""",
                visit, place, group, units)
        except UNREACHABLE as e:
            raise RegisterDown from e
        return {"place": place, "group": group, "units": units, "minutesAgo": 0}

    async def read(self, visit: str = "") -> list[dict]:
        """One count per bank and blood group. What this visitor's banks reported comes before this morning's list."""
        try:
            rows = await (await self._db()).fetch(
                """SELECT DISTINCT ON (place, blood_group) place, blood_group, units,
                          floor(extract(epoch FROM now() - reported_at) / 60)::int AS minutes
                   FROM report WHERE visit IN ('', $1) ORDER BY place, blood_group, visit DESC""", visit)
        except UNREACHABLE as e:
            raise RegisterDown from e
        return [{"place": r["place"], "group": r["blood_group"], "units": r["units"], "minutesAgo": r["minutes"]} for r in rows]

    async def keep(self) -> None:
        """Runs as long as the server does."""
        while self._url:
            try:
                await self.morning()
                await asyncio.sleep(COUNT_EVERY)
            except UNREACHABLE as e:
                log.warning("The register's database did not answer: %s. Trying again.", type(e).__name__)
                await asyncio.sleep(RETRY_AFTER)

    async def close(self) -> None:
        if self._pool:
            await self._pool.close()
