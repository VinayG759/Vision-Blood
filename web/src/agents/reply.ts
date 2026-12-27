import { answersFor, type Group, type PlaceId } from "../data/places";

export interface Answer {
  place: PlaceId;
  status: "has" | "no" | "old" | "unclear" | "failed";
  units: number;
  /** What the other agent actually wrote, for the screen. */
  reply: string;
}

const MAX_STOCK_AGE_HOURS = 24;

export function question(group: Group, units: number): string {
  return `Do you have ${units} units of ${group} blood now? Start your reply with: STOCK <place> ${group} <units> <hours since update>`;
}

/**
 * Reads the STOCK line out of a site's reply. A site may only speak for its own place, and
 * anything that is not one clear answer is "unclear", so a loose "yes" never counts as blood.
 */
export function readStockLines(from: PlaceId, group: Group, need: number, reply: string): Answer[] {
  const place = answersFor(from);
  const text = reply.replace(/[−–]/g, "-").replace(/[*`_]/g, "");
  const found = new Set<string>();
  for (const m of text.matchAll(/\bSTOCK\s+([a-z]+)\s+((?:AB|A|B|O)[+-])\s+(\d{1,4})\s+(\d{1,5})(?![\w.])/gi)) {
    if (m[1]!.toLowerCase() === place && m[2]!.toUpperCase() === group) found.add(`${Number(m[3])} ${Number(m[4])}`);
  }
  if (found.size !== 1) return [{ place, status: "unclear", units: 0, reply }];
  const [units, age] = [...found][0]!.split(" ").map(Number) as [number, number];
  const status = units < need ? "no" : age > MAX_STOCK_AGE_HOURS ? "old" : "has";
  return [{ place, status, units, reply }];
}
