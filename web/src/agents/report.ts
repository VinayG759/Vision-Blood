import type { Group, PlaceId } from "../data/places";

/** One line of the register: what a bank last told it, and how long ago. */
export interface Count { place: PlaceId; group: Group; units: number; minutesAgo: number }

const REPORT_WAIT = 20_000;

/** `say` gives words to this site's own agent, which tells the register the new count.
 *  Only the register's receipt counts as done, never the agent's words. */
export async function reportCount(group: Group, say: (words: string) => Promise<string>): Promise<Count> {
  const over = new AbortController();
  try {
    return await new Promise<Count>((done, fail) => {
      const missed = () => fail(new Error("The register did not get this count."));
      addEventListener("count-reported", (e) => { const receipt = (e as CustomEvent<Count>).detail; if (receipt.group === group) done(receipt); }, { signal: over.signal });
      const late = setTimeout(missed, REPORT_WAIT);
      over.signal.addEventListener("abort", () => clearTimeout(late));
      say(`REPORT: ${group}`).then(missed, missed);
    });
  } finally { over.abort(); }
}
