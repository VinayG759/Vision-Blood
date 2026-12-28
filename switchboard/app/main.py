import asyncio
from collections.abc import Callable
from contextlib import asynccontextmanager
import json
import logging
import time
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, model_validator

from .config import Settings
from .ice import Ice
from .llm_proxy import ModelProxy
from .register import Register, RegisterDown
from .requests import NotAllowed, Request
from .rooms import Full, Room, Rooms, Screen
from .stock import Stock, StockDown

SITES = {"lakeside", "northgate", "eastside", "riverside", "register"}
MAX_MESSAGE = 64 * 1024
Place = Literal["lakeside", "northgate", "eastside", "riverside", "hilltop"]
Bank = Literal["eastside", "riverside", "hilltop"]
Group = Literal["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]
log = logging.getLogger(__name__)


class Ask(BaseModel):
    sender: Literal["lakeside", "northgate"] = Field(alias="from")
    to: Literal["lakeside", "northgate", "eastside", "riverside", "register"]
    for_place: Place
    group: Group
    units: int = Field(ge=1, le=10)

    @model_validator(mode="after")
    def one_place(self) -> "Ask":
        if self.to == self.sender:
            raise ValueError("a hospital cannot ask itself")
        if self.for_place != ("hilltop" if self.to == "register" else self.to):
            raise ValueError("a site answers for its own place; only the register answers for hilltop")
        return self


def handle(room: Room, screen: Screen, text: str) -> Request | None:
    """One message from a screen. Anything wrong is told to that screen only. Returns the request that moved a step."""
    try:
        message = json.loads(text) if len(text) <= MAX_MESSAGE else None
    except ValueError:
        message = None
    if not isinstance(message, dict) or not isinstance(message.get("id"), str):
        screen.tell({"type": "error", "reason": "bad_message"})
        return
    id = message["id"]
    try:
        if message.get("type") == "event" and isinstance(message.get("event"), str):
            return room.book.apply(id, screen.site, message["event"])
        elif message.get("type") == "signal":
            other = room.book.get(id).other_side(screen.site)
            room.tell({"type": "signal", "id": id, "from": screen.site, "data": message.get("data")}, to=other)
        else:
            screen.tell({"type": "error", "reason": "bad_message"})
    except NotAllowed:
        screen.tell({"type": "error", "reason": "not_allowed", "id": id})


def create_app(settings: Settings | None = None, clock: Callable[[], float] = time.monotonic,
               llm_transport: httpx.AsyncBaseTransport | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    rooms = Rooms(settings, clock)
    proxy = ModelProxy(settings, clock, llm_transport)
    stock = Stock(settings.database_urls)
    register = Register(settings.database_urls.get("register"))

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        keeping = [asyncio.create_task(stock.keep()), asyncio.create_task(register.keep())]
        yield
        for task in keeping:
            task.cancel()
        await stock.close()
        await register.close()
        await proxy.close()

    app = FastAPI(title="Blood finder switchboard", lifespan=lifespan)
    app.state.stock = stock
    app.add_middleware(CORSMiddleware, allow_origins=settings.site_origins, allow_methods=["GET", "POST"], allow_headers=["*"])

    async def save(visit: str, r: Request) -> None:
        try:
            await stock.move(visit, r.id, r.for_place, r.sender, r.group, r.units)
        except StockDown as e:
            log.error("Delivery %s is not in the stock list of %s", r.id, e)

    @app.get("/health")
    async def health() -> dict:
        return {"ok": True}

    @app.post("/api/rooms")
    async def new_room() -> dict:
        try:
            room = rooms.create()
        except Full:
            raise HTTPException(503, "Too many people are testing right now. Try again in a few minutes.")
        return {"room": room.code, "visit": room.visit}

    @app.get("/api/stock/{place}")
    async def read_stock(place: Place, group: Group, visit: str = Query("", max_length=32)) -> dict:
        try:
            return await stock.read(place, group, visit)
        except StockDown:
            raise HTTPException(503, "The stock list cannot be read right now.")

    @app.get("/api/register")
    async def read_register(visit: str = Query("", max_length=32)) -> list[dict]:
        try:
            return await register.read(visit)
        except RegisterDown:
            raise HTTPException(503, "The register cannot be read right now.")

    @app.post("/api/register/{place}")
    async def report(place: Bank, group: Group, visit: str = Query(min_length=1, max_length=32)) -> dict:
        """The count comes from the bank's own database, so a report cannot be mistyped or made up."""
        try:
            return await register.record(visit, place, group, (await stock.read(place, group, visit))["units"])
        except (StockDown, RegisterDown):
            raise HTTPException(503, "The register did not get this count.")

    @app.post("/api/rooms/{code}/requests")
    async def ask(code: str, body: Ask) -> dict:
        room = rooms.get(code)
        if not room:
            raise HTTPException(404, "This room has ended. Reload the page.")
        if len(room.book.all()) >= settings.max_requests:
            raise HTTPException(429, "This room has made too many requests. Reload the page.")
        request = room.book.create(body.sender, body.to, body.for_place, body.group, body.units)
        room.tell_state()
        return {"id": request.id, "state": request.state, "screen_open": body.to in room.present()}

    @app.websocket("/ws/{code}/{site}")
    async def connect(ws: WebSocket, code: str, site: str) -> None:
        await ws.accept()
        room = rooms.get(code)
        reason = ("origin" if ws.headers.get("origin") not in settings.site_origins
                  else "no_room" if not room
                  else "bad_site" if site not in SITES
                  else "room_full" if len(room.screens) >= settings.max_sockets else None)
        if reason:
            await ws.send_json({"type": "error", "reason": reason})
            await ws.close()
            return
        screen = Screen(site)
        room.join(screen)
        delivering = asyncio.create_task(screen.deliver(ws))
        try:
            while True:
                text = await ws.receive_text()
                rooms.get(code)  # marks the room as in use
                moved = handle(room, screen, text)
                if moved:
                    if moved.state == "received":
                        await save(room.visit, moved)  # first, so whoever hears it reads the new count
                    room.tell_state()
        except WebSocketDisconnect:
            pass
        finally:
            # Nothing here waits, so the others are told however this connection ended.
            delivering.cancel()
            room.leave(screen)

    app.add_api_route("/api/ice", Ice.from_env().answer, methods=["GET"])
    app.add_api_route("/v1/chat/completions", proxy.answer, methods=["POST"])
    return app


app = create_app()
