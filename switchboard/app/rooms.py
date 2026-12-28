"""Private rooms: each visitor's screens only ever hear each other."""

import asyncio
from collections.abc import Callable
from dataclasses import dataclass, field
import secrets
import string

from fastapi import WebSocket

from .config import Settings
from .requests import RequestBook

LETTERS = string.ascii_lowercase + string.digits


class Full(Exception):
    pass


class Screen:
    """One open page. Messages wait in its own queue, so a slow phone only ever slows itself."""

    def __init__(self, site: str) -> None:
        self.site = site
        self._outbox: asyncio.Queue[dict] = asyncio.Queue()

    def tell(self, message: dict) -> None:
        self._outbox.put_nowait(message)

    async def deliver(self, ws: WebSocket) -> None:
        while True:
            await ws.send_json(await self._outbox.get())


@dataclass
class Room:
    code: str
    last_used: float
    visit: str = field(default_factory=lambda: secrets.token_hex(8))  # this visitor's own copy of the stock
    book: RequestBook = field(default_factory=RequestBook)
    screens: list[Screen] = field(default_factory=list)

    def present(self) -> list[str]:
        return sorted({s.site for s in self.screens})

    def tell(self, message: dict, to: str | None = None) -> None:
        for screen in self.screens:
            if to in (None, screen.site):
                screen.tell(message)

    def tell_state(self) -> None:
        self.tell({"type": "state", "requests": [r.public() for r in self.book.all()], "present": self.present()})

    def join(self, screen: Screen) -> None:
        self.screens.append(screen)
        self.tell_state()

    def leave(self, screen: Screen) -> None:
        self.screens.remove(screen)
        self.tell_state()


class Rooms:
    def __init__(self, settings: Settings, clock: Callable[[], float]) -> None:
        self._settings, self._clock = settings, clock
        self._rooms: dict[str, Room] = {}

    def _forget_idle(self) -> None:
        oldest = self._clock() - self._settings.room_idle_seconds
        self._rooms = {c: r for c, r in self._rooms.items() if r.screens or r.last_used >= oldest}

    def create(self) -> Room:
        self._forget_idle()
        if len(self._rooms) >= self._settings.max_rooms:
            raise Full
        code = "".join(secrets.choice(LETTERS) for _ in range(8))
        self._rooms[code] = Room(code, self._clock(), book=RequestBook(most=self._settings.max_requests))
        return self._rooms[code]

    def get(self, code: str) -> Room | None:
        self._forget_idle()
        room = self._rooms.get(code)
        if room:
            room.last_used = self._clock()
        return room

    def has_visitor(self, visit: str) -> bool:
        self._forget_idle()
        return any(room.visit == visit for room in self._rooms.values())
