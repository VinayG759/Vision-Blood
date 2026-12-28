"""Makes one PostgreSQL database per place, each with its own login that opens nothing else.

    uv run python -m scripts.databases local     a server of our own on this computer, port 5433
    uv run python -m scripts.databases stop      stops that server; what is in it stays
    uv run python -m scripts.databases create    on the server in ADMIN_DATABASE_URL (Railway)

"local" and "create" write the addresses to .env.db, which is never committed.
"""

import asyncio
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
from urllib.parse import urlsplit, urlunsplit

import asyncpg

ROOT = Path(__file__).parents[1]
PLACES = [*json.loads((ROOT / "db" / "places.json").read_text(encoding="utf-8")), "register"]


def variable(place: str) -> str:
    return f"DATABASE_URL_{place.upper()}"


async def create_all(admin_url: str) -> dict[str, str]:
    """Safe to run again: logins get a new password, databases keep what is in them."""
    server = urlsplit(admin_url)
    admin = await asyncpg.connect(admin_url)
    urls = {}
    try:
        for place in PLACES:  # names come from our own file, never from a visitor
            password = secrets.token_hex(16)
            known = await admin.fetchval("SELECT 1 FROM pg_roles WHERE rolname = $1", place)
            await admin.execute(f"{'ALTER' if known else 'CREATE'} ROLE {place} LOGIN PASSWORD '{password}'")
            if not await admin.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", place):
                await admin.execute(f"GRANT {place} TO CURRENT_USER")
                await admin.execute(f"CREATE DATABASE {place} OWNER {place}")
            await admin.execute(f"REVOKE CONNECT ON DATABASE {place} FROM PUBLIC")
            urls[place] = urlunsplit(server._replace(netloc=f"{place}:{password}@{server.hostname}:{server.port or 5432}", path=f"/{place}"))
    finally:
        await admin.close()
    return urls


def tools() -> Path:
    """Where PostgreSQL's own programs are."""
    found = shutil.which("initdb")
    if found:
        return Path(found).parent
    installed = sorted(Path("C:/Program Files/PostgreSQL").glob("*/bin/initdb.exe"), key=lambda p: int(p.parts[-3]))
    if not installed:
        raise SystemExit("PostgreSQL is not installed. Get it from postgresql.org, then run this again.")
    return installed[-1].parent


class LocalServer:
    """A PostgreSQL server only for this project. It never touches another one on this computer."""

    def __init__(self, data: Path, port: int) -> None:
        self.data, self.port = data, port
        self._password = data.parent / f"{data.name}.password"

    @property
    def admin_url(self) -> str:
        return f"postgresql://postgres:{self._password.read_text()}@127.0.0.1:{self.port}/postgres"

    def _run(self, tool: str, *args: str) -> int:
        # No pipes: on Windows the server would inherit them and this would never return.
        return subprocess.run([str(tools() / tool), *args], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode

    def start(self) -> None:
        if not (self.data / "PG_VERSION").exists():
            self._password.write_text(secrets.token_hex(16))
            if self._run("initdb", "-D", str(self.data), "-U", "postgres", "-A", "scram-sha-256", "--pwfile", str(self._password), "-E", "UTF8", "--no-locale"):
                raise SystemExit("Could not create the local database server.")
        if self._run("pg_ctl", "status", "-D", str(self.data)) == 0:
            return
        if self._run("pg_ctl", "start", "-w", "-D", str(self.data), "-l", f"{self.data}.log", "-o", f"-p {self.port} -c listen_addresses=127.0.0.1 -c max_connections=60 -c shared_buffers=16MB"):
            raise SystemExit(f"The local database server did not start. See {self.data}.log")

    def stop(self) -> None:
        self._run("pg_ctl", "stop", "-m", "fast", "-w", "-D", str(self.data))


def main(what: str) -> None:
    server = LocalServer(ROOT / ".pgdata" / "data", port=5433)
    if what == "stop":
        return server.stop()
    if what == "local":
        server.data.parent.mkdir(exist_ok=True)
        server.start()
        admin_url = server.admin_url
    elif what == "create" and os.environ.get("ADMIN_DATABASE_URL"):
        admin_url = os.environ["ADMIN_DATABASE_URL"]
    else:
        raise SystemExit(__doc__)
    urls = asyncio.run(create_all(admin_url))
    (ROOT / ".env.db").write_text("".join(f"{variable(p)}={u}\n" for p, u in urls.items()), encoding="utf-8")
    print(f"{len(urls)} databases ready: {', '.join(urls)}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) == 2 else "")
