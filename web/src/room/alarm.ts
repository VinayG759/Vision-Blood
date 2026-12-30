import { useEffect, useRef, useState } from "react";
import type { Group, PlaceId } from "../data/places";
import type { BloodRequest, Room, RoomNow, Step } from "./room";

/** The parts of the room the hospital's screen uses. */
export type RoomLine = Pick<Room, "code" | "visit" | "now" | "on" | "send" | "signal" | "onSignal" | "onWire" | "ice" | "requestBlood">;

export interface Alarm {
  request?: BloodRequest;
  /** What is true about the other side's screen right now, for the words on ours. */
  told: "telling" | "ringing" | "nobody" | "late" | "unreachable";
  /** The switchboard hears us now. */
  live: boolean;
}

/** A screen that is open but does not ring in this time has nobody at it. */
const RINGS_WITHIN = 8_000;
const CALLS_WITHIN = 45_000;
export const CLOSED: Step[] = ["received", "moved_on", "cancelled", "not_needed"];

/** Who is told for a place: Hilltop has no website, so the register passes it on. */
export const toldFor = (place: PlaceId): PlaceId => (place === "hilltop" ? "register" : place);

export const openRequest = (now: RoomNow, from: PlaceId) => now.requests.find((r) => r.from === from && !CLOSED.includes(r.state));

/**
 * Tells one place that its blood is needed and follows what happens there. `room` is undefined while it opens
 * and null when it could not. After 45 seconds of ringing without a call it asks to move on, but only if somebody else
 * has it. `onMoveOn` is called once the server says this place was told to stand down, so two never ring for one need.
 */
export function useAlarm(room: RoomLine | null | undefined, home: PlaceId, place: PlaceId | undefined, group: Group, units: number, elsewhere: boolean, onMoveOn: (place: PlaceId) => void): Alarm {
  const [now, setNow] = useState<RoomNow>();
  const [id, setId] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [waited, setWaited] = useState<Step>();
  const moveOn = useRef(onMoveOn);
  moveOn.current = onMoveOn;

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
    setWaited(undefined);
    if (step !== "sent" && step !== "alarm_on") return;
    const timer = setTimeout(() => setWaited(step), step === "sent" ? RINGS_WITHIN : CALLS_WITHIN);
    return () => clearTimeout(timer);
  }, [step, id, place]);

  const silent = request?.state === "moved_on" ? request.for_place : undefined;
  useEffect(() => { if (silent) moveOn.current(silent); }, [request?.id, silent]);

  const live = now?.link === "live";
  const late = step === "alarm_on" && waited === "alarm_on";
  useEffect(() => { if (late && elsewhere && live) room!.send(id!, "move_on"); }, [late, elsewhere, live]);

  const lost = room === null || failed || now?.link === "lost" || now?.link === "ended";
  const open = !live || now.present.includes(toldFor(place ?? home));
  return { request, live, told: lost ? "unreachable" : step === "alarm_on" ? (late && !elsewhere ? "late" : "ringing") : open && !waited ? "telling" : "nobody" };
}
