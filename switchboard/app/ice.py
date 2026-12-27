"""How two browsers find each other for a voice call.

On the same Wi-Fi they connect directly. On different networks, such as a phone on mobile data, the voice
may need a relay in between. The relay's key stays here; browsers get a name and password that run out."""

from collections.abc import Callable
import logging
import os
import time

import httpx

FIND_ONLY = [{"urls": ["stun:stun.cloudflare.com:3478"]}]
VALID_SECONDS = 4 * 3600
ASK_AGAIN_AFTER = 3600
log = logging.getLogger(__name__)


class Ice:
    def __init__(self, key_id: str, token: str, clock: Callable[[], float] = time.monotonic,
                 transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._url = f"https://rtc.live.cloudflare.com/v1/turn/keys/{key_id}/credentials/generate-ice-servers"
        self._key_id, self._token, self._clock, self._transport = key_id, token, clock, transport
        self._servers: list[dict] = []
        self._asked_at = 0.0

    @classmethod
    def from_env(cls) -> "Ice":
        return cls(os.environ.get("TURN_KEY_ID", "").strip(), os.environ.get("TURN_KEY_API_TOKEN", "").strip())

    async def answer(self) -> dict:
        if not (self._key_id and self._token):
            return {"iceServers": FIND_ONLY}
        if not self._servers or self._clock() - self._asked_at > ASK_AGAIN_AFTER:
            try:
                async with httpx.AsyncClient(timeout=4, transport=self._transport) as http:
                    reply = await http.post(self._url, headers={"Authorization": f"Bearer {self._token}"}, json={"ttl": VALID_SECONDS})
                self._servers = reply.raise_for_status().json()["iceServers"]
                self._asked_at = self._clock()
            except (httpx.HTTPError, ValueError, KeyError) as e:
                log.warning("The voice relay did not answer: %s", type(e).__name__)
                return {"iceServers": FIND_ONLY}
        return {"iceServers": self._servers}
