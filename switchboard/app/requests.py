"""One request for blood, from the press of the button until the blood arrives."""

from collections.abc import Callable
from dataclasses import dataclass, field
import secrets
import time

HOSPITAL, RECEIVER, EITHER = "hospital", "receiver", "either"
CLOSED = {"received", "moved_on", "cancelled", "not_needed"}

# (state now, event) -> (who may send it, next state)
STEPS = {
    ("sent", "alarm_on"): (RECEIVER, "alarm_on"),
    ("alarm_on", "call"): (RECEIVER, "calling"),
    ("calling", "answer"): (HOSPITAL, "talking"),
    ("calling", "hang_up"): (EITHER, "alarm_on"),
    ("alarm_on", "stop_alarm"): (RECEIVER, "moved_on"),  # only after a call that nobody answered
    ("talking", "hang_up"): (EITHER, "confirmed"),
    ("confirmed", "on_the_way"): (RECEIVER, "on_the_way"),
    ("confirmed", "collect"): (RECEIVER, "collecting"),
    ("confirmed", "not_needed"): (RECEIVER, "not_needed"),
    ("on_the_way", "received"): (HOSPITAL, "received"),
    ("collecting", "received"): (EITHER, "received"),
    **{(s, "move_on"): (HOSPITAL, "moved_on") for s in ("sent", "alarm_on")},
    **{(s, "cancel"): (HOSPITAL, "cancelled") for s in ("sent", "alarm_on", "calling", "confirmed", "on_the_way", "collecting")},
}


class Full(Exception):
    """Too many requests are open at once."""


class NotAllowed(Exception):
    """The wrong side, the wrong moment, or a request that does not exist."""


@dataclass
class Request:
    id: str
    sender: str
    to: str
    for_place: str
    group: str
    units: int
    state: str = "sent"
    times: dict[str, int] = field(default_factory=dict)  # when each state was first reached, in milliseconds

    def enter(self, state: str, now: float) -> None:
        self.state = state
        self.times.setdefault(state, round(now * 1000))

    def public(self) -> dict:
        return {"id": self.id, "from": self.sender, "to": self.to, "for_place": self.for_place,
                "group": self.group, "units": self.units, "state": self.state, "times": self.times}

    def other_side(self, site: str) -> str:
        if site == self.sender:
            return self.to
        if site == self.to:
            return self.sender
        raise NotAllowed("not part of this request")


class RequestBook:
    """Kept in the order the hospitals asked. Nothing here ranks one hospital above another."""

    def __init__(self, clock: Callable[[], float] = time.time, most: int = 50) -> None:
        self._most = most
        self._clock = clock
        self._by_id: dict[str, Request] = {}

    def all(self) -> list[Request]:
        return list(self._by_id.values())

    def create(self, sender: str, to: str, for_place: str, group: str, units: int) -> Request:
        for r in self._by_id.values():
            if r.state not in CLOSED and (r.sender, r.to, r.for_place, r.group, r.units) == (sender, to, for_place, group, units):
                return r
        if len(self._by_id) >= self._most:
            finished = next((r.id for r in self._by_id.values() if r.state in CLOSED), None)
            if finished is None:
                raise Full
            del self._by_id[finished]
        r = Request(secrets.token_hex(4), sender, to, for_place, group, units)
        r.enter("sent", self._clock())
        self._by_id[r.id] = r
        return r

    def get(self, id: str) -> Request:
        if id not in self._by_id:
            raise NotAllowed("no such request")
        return self._by_id[id]

    def apply(self, id: str, site: str, event: str) -> Request:
        r = self.get(id)
        r.other_side(site)
        who, following = STEPS.get((r.state, event), (None, None))
        side = HOSPITAL if site == r.sender else RECEIVER
        called = event != "stop_alarm" or "calling" in r.times
        if following is None or who not in (side, EITHER) or not called:
            raise NotAllowed(f"{site} cannot {event} while {r.state}")
        r.enter(following, self._clock())
        return r
