import { answersFor, PLACES, type Group, type PlaceId } from "../data/places";

export interface Answer {
  place: PlaceId;
  status: "has" | "no" | "old" | "unclear" | "failed";
  units: number;
  /** What the other agent actually wrote, for the screen. */
  reply: string;
}

const MAX_STOCK_AGE_HOURS = 24;

export function question(group: Group, units: number): string {
  return `Do you have ${units} units of ${group} blood now?`;
}

const STOCK_LINE = /\bSTOCK\s+([a-z]+)\s+((?:AB|A|B|O)[+-])\s+(\d{1,4})\s+(\d{1,5})(?![\w.])/gi;
const plain = (reply: string) => reply.replace(/[−–]/g, "-").replace(/[*`_]/g, "");

/** The part of a reply that counts, exactly as the agent wrote it. Without one, the start of what it did write. */
export function stockLine(reply: string): string {
  return plain(reply).match(STOCK_LINE)?.[0] ?? reply.trim().slice(0, 160);
}

/** The line agents send each other, as a sentence for a person. All other words stay as they are. */
export function inWords(reply: string): string {
  if (!plain(reply).match(STOCK_LINE)) return reply;
  return plain(reply).replace(STOCK_LINE, (line, id: string, group: string, units: string, hours: string) => {
    const place = PLACES[id.toLowerCase() as PlaceId];
    if (!place) return line;
    const counted = +hours === 0 ? "just now" : `${+hours} hour${+hours === 1 ? "" : "s"} ago`;
    return `${place.name} has ${+units} unit${+units === 1 ? "" : "s"} of ${group.toUpperCase().replace("-", "−")}, counted ${counted}.`;
  });
}

/**
 * Reads the STOCK line out of a site's reply. A site may only speak for its own place, and
 * anything that is not one clear answer is "unclear", so a loose "yes" never counts as blood.
 */
export function readStockLines(from: PlaceId, group: Group, need: number, reply: string): Answer[] {
  const place = answersFor(from);
  const found = new Set<string>();
  for (const m of plain(reply).matchAll(STOCK_LINE)) {
    if (m[1]!.toLowerCase() === place && m[2]!.toUpperCase() === group) found.add(`${Number(m[3])} ${Number(m[4])}`);
  }
  if (found.size !== 1) return [{ place, status: "unclear", units: 0, reply }];
  const [units, age] = [...found][0]!.split(" ").map(Number) as [number, number];
  const status = units < need ? "no" : age > MAX_STOCK_AGE_HOURS ? "old" : "has";
  return [{ place, status, units, reply }];
}
