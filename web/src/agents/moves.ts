import { PLACES, type PlaceId } from "../data/places";

/** `finder` is this hospital's asking agent. This hospital's own place id stands for its storage agent. */
export type Who = PlaceId | "finder";
export type Did = "reading" | "opening" | "asked" | "checking" | "counted" | "replied" | "refused" | "silent" | "chose" | "told_staff" | "told_register";

/** One thing an agent really did. */
export interface Move {
  who: Who;
  did: Did;
  /** The exact words it wrote, or the name of the place that was chosen. */
  words?: string;
  /** For a reply: it has enough. For a choice: somebody was found. */
  ok?: boolean;
  /** For a choice: somebody nearer did not answer in time. */
  unheard?: boolean;
}
/** `at` is in milliseconds since the press. */
export type StampedMove = Move & { at: number };

/** The start of a sentence about a place: "Eastside", but "The register". */
export const called = (id: PlaceId) => (id === "register" ? "The register" : PLACES[id].short);

export const latest = (moves: Move[]): Partial<Record<Who, Move>> => Object.fromEntries(moves.map((m) => [m.who, m]));

const SLOWER = 3, FIRST = 600, LONGEST_WAIT = 3600, SEEN = 800;
/** When each move is shown in a replay, in milliseconds from its start. Each step of an agent stays for at least SEEN. */
export function playback(moves: StampedMove[]): number[] {
  const lastOf = new Map<Who, number>();
  let shown = FIRST;
  return moves.map((m, i) => {
    const wait = i ? Math.min(LONGEST_WAIT, (m.at - moves[i - 1]!.at) * SLOWER) : 0;
    shown = Math.max(shown + wait, (lastOf.get(m.who) ?? -SEEN) + SEEN);
    lastOf.set(m.who, shown);
    return shown;
  });
}

/** What is happening now, in one sentence. */
export function caption(home: PlaceId, moves: Move[]): string {
  const last = moves.at(-1);
  if (!last) return "Press Find blood now and watch what the agents really do.";
  const name = last.who === "finder" ? "" : called(last.who);
  if (last.did === "chose") return last.ok ? `${last.words} is the nearest that ${last.unheard ? "answered in time and " : ""}has enough. Plain code picks it, not AI.` : last.words!;
  if (last.did === "told_staff") return `${name}’s alert agent wrote to its staff. The alarm and the call go through our own server, not from agent to agent.`;
  if (last.did === "told_register") return `${name}’s agent told the register its new count.`;
  if (last.who === "finder" || last.who === home) return `${PLACES[home].short} has two agents. The finder asks the others, and the storage agent checks its own blood.`;
  return {
    reading: "The finder asks every agent the same question at the same moment.",
    asked: "The finder asks every agent the same question at the same moment.",
    opening: "The finder opens the other websites and reads the public file that describes each agent.",
    checking: "Each agent checks its own site’s database.",
    counted: "Each agent writes its reply as one short line.",
    replied: "The replies come back to the finder.",
    refused: `${last.words} Plain code compared them, not AI. This works only where there is a record to compare with.`,
    silent: `${name}’s agent did not answer. The search goes on without it.`,
  }[last.did];
}
