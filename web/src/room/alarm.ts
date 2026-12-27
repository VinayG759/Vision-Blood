import { useEffect, useRef, useState } from "react";
import type { Group, PlaceId } from "../data/places";
import type { BloodRequest, Room, RoomNow, Step } from "./room";

/** The parts of the room the hospital's screen uses. */
export type RoomLine = Pick<Room, "code" | "visit" | "now" | "on" | "send" | "signal" | "onSignal" | "ice" | "requestBlood">;

export interface Alarm {
  request?: BloodRequest;
  /** What is true about the other side's screen right now, for the words on ours. */
  told: "telling" | "ringing" | "nobody" | "late" | "unreachable";
}

/** A screen that is open but does not ring in this time has nobody at it. */
const RINGS_WITHIN = 8_000;
const CALLS_WITHIN = 45_000;
const CLOSED: Step[] = ["received", "moved_on", "cancelled", "not_needed"];

/** Who is told for a place: Hilltop has no website, so the register passes it on. */
export const toldFor = (place: PlaceId): PlaceId => (place === "hilltop" ? "register" : place);

export const openRequest = (now: RoomNow, from: PlaceId) => now.requests.find((r) => r.from === from && !CLOSED.includes(r.state));

/**
 * Tells one place that its blood is needed and follows what happens there. `room` is undefined while it opens
 * and null when it could not. After 45 seconds of ringing without a call it moves on, but only if somebody else has it.
 */
export function useAlarm(room: RoomLine | null | undefined, home: PlaceId, place: PlaceId | undefined, group: Group, units: number, elsewhere: boolean, onMoveOn: (place: PlaceId) => void): Alarm {
  const [now, setNow] = useState<RoomNow>();
  const [id, setId] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [waited, setWaited] = useState(false);
  const latest = useRef({ elsewhere, onMoveOn });
  latest.current = { elsewhere, onMoveOn };

  useEffect(() => room?.on(setNow), [room]);

  useEffect(() => {
    setId(undefined);
    setFailed(false);
    if (!room || !place) return;
    const already = openRequest(room.now, home);
    if (already?.for_place === place) return setId(already.id);
    let gone = false;
    room.requestBlood(toldFor(place), place, group, units).then(
      (made) => { if (gone) room.send(made.id, "cancel"); else setId(made.id); },
      () => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [room, place]);

  const request = now?.requests.find((r) => r.id === id);
  const step = place && (request?.state ?? "sent");
  useEffect(() => {
    setWaited(false);
    if (step !== "sent" && step !== "alarm_on") return;
    const timer = setTimeout(() => {
      if (step === "sent" || !latest.current.elsewhere) return setWaited(true);
      room!.send(id!, "move_on");
      latest.current.onMoveOn(place!);
    }, step === "sent" ? RINGS_WITHIN : CALLS_WITHIN);
    return () => clearTimeout(timer);
  }, [step, id, place]);

  const lost = room === null || failed || now?.link === "lost" || now?.link === "ended";
  const open = now?.link !== "live" || now.present.includes(toldFor(place ?? home));
  return { request, told: lost ? "unreachable" : step === "alarm_on" ? (waited ? "late" : "ringing") : open && !waited ? "telling" : "nobody" };
}
