import asyncio

import pytest

from scripts.databases import LocalServer, create_all


@pytest.fixture(scope="session")
def database_urls(tmp_path_factory):
    """A real PostgreSQL, only for these tests, with one database per place."""
    server = LocalServer(tmp_path_factory.mktemp("pg") / "data", port=5434)
    server.start()
    try:
        yield asyncio.run(create_all(server.admin_url))
    finally:
        server.stop()
