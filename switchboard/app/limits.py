"""What one address may use of the things everyone shares."""

from collections import Counter
from collections.abc import Callable

from fastapi import Request

HOUR, DAY = 3600, 24 * 3600


class Allowance:
    """At most `limit` calls per caller in each stretch of `seconds`."""

    def __init__(self, limit: int, seconds: int, clock: Callable[[], float]) -> None:
        self._limit, self._seconds, self._clock = limit, seconds, clock
        self._stretch, self._used = -1, Counter()

    def _now(self) -> Counter:
        stretch = int(self._clock() // self._seconds)
        if stretch != self._stretch:
            self._stretch, self._used = stretch, Counter()
        return self._used

    def left(self, caller: str) -> bool:
        return self._now()[caller] < self._limit

    def use(self, caller: str) -> None:
        self._now()[caller] += 1

    def take(self, caller: str) -> bool:
        """Uses one call if there is one left."""
        left = self.left(caller)
        if left:
            self.use(caller)
        return left


def address(request: Request) -> str:
    """The host in front of us writes the visitor's address in this header."""
    return request.headers.get("x-real-ip") or (request.client.host if request.client else "unknown")
