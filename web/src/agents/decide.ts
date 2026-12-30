import { answersFor, km, type PlaceId } from "../data/places";
import type { Answer } from "./reply";

export type Decision =
  | { state: "waiting" }
  /** This hospital has enough itself, so no one else is told. */
  | { state: "here"; units: number }
  /** `unheard`: somebody nearer did not answer in time, so nobody knows if this is really the nearest. */
  | { state: "found"; place: PlaceId; units: number; km: number; unheard?: true }
  | { state: "none" };

/** Plain code, never the AI: the nearest place that has enough, once no nearer place can still answer. */
export function decide(home: PlaceId, answers: Answer[], pending: PlaceId[], skipped: PlaceId[], timedOut: boolean): Decision {
  const best = answers
    .filter((a) => a.status === "has" && !skipped.includes(a.place))
    .sort((a, b) => km(home, a.place) - km(home, b.place) || b.units - a.units || a.place.localeCompare(b.place))[0];
  const waitingFor = timedOut ? [] : pending.map(answersFor).filter((p) => !skipped.includes(p));

  if (!best) return waitingFor.length ? { state: "waiting" } : { state: "none" };
  const distance = km(home, best.place);
  if (waitingFor.some((p) => km(home, p) < distance)) return { state: "waiting" };
  const silent = [...pending.map(answersFor), ...answers.filter((a) => a.status === "failed").map((a) => a.place)];
  const unheard = silent.some((p) => !skipped.includes(p) && km(home, p) < distance);
  return { state: "found", place: best.place, units: best.units, km: distance, ...(unheard && { unheard }) };
}
