import { answersFor, km, type PlaceId } from "../data/places";
import type { Answer } from "./reply";

export type Decision =
  | { state: "waiting" }
  /** This hospital has enough itself, so no one else is told. */
  | { state: "here"; units: number }
  | { state: "found"; place: PlaceId; units: number; km: number }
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
  return { state: "found", place: best.place, units: best.units, km: distance };
}
