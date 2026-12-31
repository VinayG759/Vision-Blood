import { PLACES } from "../data/places";
import type { BloodRequest, Step } from "./room";

export interface Moment { step: Step | "pressed" | "reported"; words: string; at: number; /** Milliseconds since the first moment. */ after: number }

/** The request and, before it, the places that were told for the same need but did not call. */
function told(requests: BloodRequest[], id: string): BloodRequest[] {
  const last = requests.find((r) => r.id === id);
  if (!last) return [];
  const mine = requests.filter((r) => r.from === last.from), end = mine.indexOf(last);
  const silent = (r?: BloodRequest) => r?.state === "moved_on" && r.group === last.group && r.units === last.units;
  let start = end;
  while (silent(mine[start - 1])) start--;
  return mine.slice(start, end + 1);
}

/** What happened, in order. The times are the server's, so both sides and a reloaded page tell the same story.
 *  `foundAfter`: how long the search took on this page. It is not known after a reload.
 *  `reportedAfter`: how long after the delivery the register confirmed the bank's new count, seen from this page. */
export function timeline(requests: BloodRequest[], id: string, foundAfter?: number, reportedAfter?: number): Moment[] {
  const moments: Omit<Moment, "after">[] = [];
  told(requests, id).forEach((r, i) => {
    const holder = PLACES[r.for_place].short, caller = r.to === "register" ? "The register" : holder;
    if (i === 0 && foundAfter !== undefined) moments.push({ step: "pressed", words: "You pressed Find blood now", at: r.times.sent! - foundAfter });
    const words: [Step, string][] = [
      ["sent", i ? `Next nearest: ${holder}` : `The agents found it at ${holder}`],
      ["alarm_on", `${caller}’s alarm rang`],
      ["calling", `${caller} called you`],
      ["talking", "You answered"],
      ["moved_on", r.times.calling ? `${caller} stopped its alarm` : `No call from ${caller === holder ? holder : "the register"}`],
      ["on_the_way", "On the way"],
      ["collecting", "You went to collect it"],
      ["received", "Received"],
    ];
    for (const [step, said] of words) if (r.times[step]) moments.push({ step, words: said, at: r.times[step] });
  });
  const last = requests.find((r) => r.id === id);
  if (reportedAfter !== undefined && last?.times.received) moments.push({ step: "reported", words: `${PLACES[last.for_place].short}’s agent updated the register`, at: last.times.received + reportedAfter });
  return moments.map((m) => ({ ...m, after: m.at - moments[0]!.at }));
}

/** A length of time as a person says it: tenths only while seconds matter. */
export function lasted(ms: number): string {
  if (ms < 60_000) return `${Math.floor(ms / 100) / 10} s`;
  const seconds = Math.floor(ms / 1000), minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
  const [big, small] = hours ? [`${hours} h`, `${minutes % 60} min`] : [`${minutes} min`, `${seconds % 60} s`];
  return small.startsWith("0 ") ? big : `${big} ${small}`;
}
