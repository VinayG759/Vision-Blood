"""Pays for the AI. The key stays here; browsers only ever talk to this, and only up to a limit.

The counts live in memory and restart with the server, so the real ceiling is the spending limit on the key itself.
"""

import asyncio
from collections.abc import Callable
import json
import logging

import httpx
from fastapi import Request
from fastapi.responses import PlainTextResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from .config import Settings
from .limits import DAY, HOUR, Allowance, address

log = logging.getLogger(__name__)
ALLOWANCE = "Today's free allowance is used up. To keep going, add your own key in AI model settings."
NO_ANSWER = "The AI service did not answer. Please try again."
# What the visitor is told when the AI service refuses: no credit left on our key, or too busy.
REFUSALS = {402: (429, ALLOWANCE), 429: (429, NO_ANSWER)}


class ModelProxy:
    def __init__(self, settings: Settings, clock: Callable[[], float], transport: httpx.AsyncBaseTransport | None) -> None:
        self._settings = settings
        self._hourly = Allowance(settings.llm_calls_per_ip_hour, HOUR, clock)
        self._daily = Allowance(settings.llm_daily_calls, DAY, clock)
        self._http = httpx.AsyncClient(transport=transport, timeout=httpx.Timeout(60, connect=10))

    async def close(self) -> None:
        await self._http.aclose()

    async def answer(self, request: Request) -> Response:
        s = self._settings
        if request.headers.get("origin") not in s.site_origins:
            return PlainTextResponse("This address only serves our own sites.", 403)
        if not (s.otari_api_key and s.llm_model):
            return PlainTextResponse("The AI is not set up on this server yet.", 503)

        raw = b""
        async for chunk in request.stream():
            raw += chunk
            if len(raw) > s.llm_max_body_kb * 1024:
                return PlainTextResponse("That message is too long.", 413)
        try:
            body = json.loads(raw)
        except ValueError:
            body = None
        if not isinstance(body, dict):
            return PlainTextResponse("That message could not be read.", 400)
        if body.get("model") != s.llm_model:
            return PlainTextResponse("Only this site's own AI model can be used here.", 400)

        caller = address(request)
        if not (self._hourly.left(caller) and self._daily.left("everyone")):
            return PlainTextResponse(ALLOWANCE, 429)
        self._hourly.use(caller)
        self._daily.use("everyone")
        return await self._forward(self._within_limits(body))

    def _within_limits(self, body: dict) -> dict:
        most = self._settings.llm_max_tokens
        asked = body.get("max_tokens", body.get("max_completion_tokens"))
        kept = {k: v for k, v in body.items() if k not in ("n", "max_completion_tokens")}
        return {**kept, "max_tokens": asked if type(asked) is int and 0 < asked <= most else most}

    async def _forward(self, body: dict) -> Response:
        try:
            reply = await self._first_answer(body)
        except httpx.HTTPError as e:
            log.warning("AI service unreachable: %s", type(e).__name__)
            return PlainTextResponse(NO_ANSWER, 502)
        if reply.status_code != 200:
            await reply.aclose()
            log.warning("AI service refused with status %s", reply.status_code)
            status, text = REFUSALS.get(reply.status_code, (502, NO_ANSWER))
            return PlainTextResponse(text, status)
        return StreamingResponse(reply.aiter_raw(), media_type=reply.headers.get("content-type"),
                                 headers={"cache-control": "no-store", "x-accel-buffering": "no"},
                                 background=BackgroundTask(reply.aclose))

    async def _first_answer(self, body: dict) -> httpx.Response:
        """The service is sometimes slow for one request and quick for the next. A request without a sign of an answer
        gets one second copy, and the first good answer is used. Raises or returns the last failure if there is none."""
        copies = [asyncio.create_task(self._ask(body))]
        try:
            waiting = set(copies)
            done, waiting = await asyncio.wait(waiting, timeout=self._settings.llm_second_after)
            if not done and self._daily.take("everyone"):
                log.info("AI service slow, asking a second time")
                copies.append(asyncio.create_task(self._ask(body)))
                waiting.add(copies[-1])
            while waiting and not any(map(_good, done)):
                done, waiting = await asyncio.wait(waiting, return_when=asyncio.FIRST_COMPLETED)
            chosen = next(filter(_good, done), None) or done.pop()
            copies.remove(chosen)
            return chosen.result()
        finally:
            for copy in copies:
                copy.cancel()
            for left in await asyncio.gather(*copies, return_exceptions=True):
                if isinstance(left, httpx.Response):
                    await left.aclose()

    async def _ask(self, body: dict) -> httpx.Response:
        # Built from scratch, so nothing the browser sent (keys, cookies) goes along.
        return await self._http.send(self._http.build_request(
            "POST", f"{self._settings.otari_url}/chat/completions", json=body,
            headers={"authorization": f"Bearer {self._settings.otari_api_key}", "accept-encoding": "identity"}), stream=True)


def _good(copy: asyncio.Task) -> bool:
    return copy.exception() is None and copy.result().status_code == 200
