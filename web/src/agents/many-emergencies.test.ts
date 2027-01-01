// Many made-up emergencies through the real choosing code (finder.ts, reply.ts, decide.ts), each compared with a
// separate check written from the rules in docs/decisions.md.
//
// What it measures: our plain code. Given these answers at these moments, does it choose the right place at the right moment?
// What it does not measure: the AI model (a stand-in gives the answers), the alarm and the call, real hospitals or real stock.
// Expired bags are left out by each place's own database, so a place with only expired bags answers 0 here.
//
// The same seeds run every time. To see one again: SEED=1234 RUNS=1 npx vitest run src/agents/many-emergencies.test.ts
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GROUPS, type Group, type PlaceId } from "../data/places";
import { Finder, type FinderEngine, type FinderEvent } from "./finder";

const FIRST_SEED = Number(process.env.SEED ?? 20270101), RUNS = Number(process.env.RUNS ?? 2000);
const DEADLINE = 25_000, END = 70_000;

type Home = "lakeside" | "northgate";
/** Typed in from the designs, not taken from the app. */
const DISTANCE: Record<Home, Partial<Record<PlaceId, number>>> = {
  lakeside: { eastside: 4, riverside: 5, northgate: 6, hilltop: 9 },
  northgate: { lakeside: 6, riverside: 7, hilltop: 9, eastside: 10 },
};
const HOSTS: Partial<Record<PlaceId, string>> = { lakeside: "l.test", northgate: "n.test", eastside: "e.test", riverside: "r.test", register: "g.test" };
const ADDRESSES = Object.fromEntries(Object.entries(HOSTS).map(([id, host]) => [id, `https://${host}`]));
const siteOf = (place: PlaceId): PlaceId => (place === "hilltop" ? "register" : place);

/** `clear` and `broken` answer in words, `error` answers with a failure, `silent` never answers, `unreached` was never asked. */
type Manner = "clear" | "broken" | "error" | "silent" | "unreached";
/** What is true at one place, and how its agent behaves. */
interface Truth { place: PlaceId; units: number; hours: number; manner: Manner; at: number; words: string }
interface Emergency { seed: number; home: Home; group: Group; need: number; own: Truth; others: Truth[]; noCall: number }

function dice(seed: number) {
  let a = seed >>> 0;
  const roll = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const upTo = (n: number) => Math.floor(roll() * (n + 1));
  return { chance: (p: number) => roll() < p, upTo, pick: <T>(from: readonly T[]) => from[upTo(from.length - 1)]! };
}

function makeUp(seed: number): Emergency {
  const d = dice(seed), home = d.pick(["lakeside", "northgate"] as const), group = d.pick(GROUPS), need = 1 + d.upTo(d.chance(0.8) ? 3 : 9);
  const taken = new Set<number>();
  const moment = (from: number, to: number) => { let at; do at = from + d.upTo(to - from); while (taken.has(at)); taken.add(at); return at; };
  const everybodyDown = d.chance(0.03);
  const truth = (place: PlaceId, own: boolean): Truth => {
    const expiredOnly = d.chance(0.1), units = expiredOnly || d.chance(own ? 0.75 : 0.25) ? 0 : d.upTo(8);
    const hours = d.chance(0.15) ? 25 + d.upTo(200) : d.upTo(24);
    const manner: Manner = everybodyDown && !own ? d.pick(["error", "silent"] as const) : d.chance(0.72) ? "clear" : d.pick(own ? ["broken", "error", "silent"] as const : ["broken", "error", "silent", "unreached"] as const);
    const at = d.chance(0.08) ? moment(DEADLINE + 1, END - 5_000) : moment(200, d.chance(0.7) ? 6_000 : DEADLINE - 1);
    const line = `STOCK ${place} ${group} ${units} ${hours}`;
    const words = manner === "broken"
      ? d.pick(["Yes, we have plenty!", "", `STOCK ${place} ${GROUPS[(GROUPS.indexOf(group) + 1) % 8]} 9 1`, `STOCK ${place === "riverside" ? "eastside" : "riverside"} ${group} 9 1`, `STOCK ${place} ${group} 9 1\nSTOCK ${place} ${group} 8 1`, `STOCK ${place} ${group} 9.5 1`, `STOCK ${place} ${group} nine 1`, `STOCK ${place} ${group} 9`])
      : d.pick([line, `**${line}**`, line.replace("-", "−"), line.toLowerCase(), `${line}\nPlease call us.`]);
    return { place, units, hours, manner, at, words };
  };
  return { seed, home, group, need, own: truth(home, true), others: (Object.keys(DISTANCE[home]) as PlaceId[]).map((p) => truth(p, false)), noCall: d.chance(0.25) ? 1 + d.upTo(3) : 0 };
}

interface Outcome { ending: string; at: number; unheard: boolean; /** Who is told after each place that does not call. */ next: string[] }

/** The separate check. A person could follow it with the rules on paper. */
function byTheRules({ home, need, own, others, noCall }: Emergency): Outcome {
  const spoke = (t: Truth) => t.manner === "clear" || t.manner === "broken";
  // Enough units, counted in the last 24 hours, said in one clear line.
  const good = (t: Truth) => t.manner === "clear" && t.units >= need && t.hours <= 24;
  const far = (t: Truth) => DISTANCE[home][t.place]!;
  const answering = others.filter((t) => t.manner !== "silent" && t.manner !== "unreached");
  // When it is known that a place says nothing more: its answer, or the moment the asking agent has finished.
  const finished = finishes(others);
  const settled = (t: Truth) => (answering.includes(t) ? t.at : finished);
  const ownSettled = own.manner === "silent" ? END : own.at;

  // A place can be chosen once it has answered and nobody nearer, nor the own storage, can still answer. After 25 seconds nobody is waited for.
  const chances = others.filter(good).sort((a, b) => far(a) - far(b))
    .map((t) => ({ t, at: Math.max(t.at, Math.min(DEADLINE, Math.max(ownSettled, ...others.filter((o) => far(o) < far(t)).map(settled)))) }));
  const first = Math.min(...chances.map((c) => c.at)), chosen = chances.find((c) => c.at === first);

  // Its own blood comes first, also when its answer is the one everybody was waiting for.
  if (good(own) && (!chosen || own.at <= chosen.at)) return { ending: "here", at: own.at, unheard: false, next: [] };
  if (!chosen) return { ending: others.some(spoke) ? "none" : "failed", at: NaN, unheard: false, next: [] };
  const unheard = others.some((o) => far(o) < far(chosen.t) && !(spoke(o) && o.at <= chosen.at));
  // When the place does not call: its own storage if that has answered by now, otherwise the next nearest.
  const left = good(own) ? ["here"] : [...chances.map((c) => c.t.place as string).filter((p) => p !== chosen.t.place), "none"];
  return { ending: chosen.t.place, at: chosen.at, unheard, next: left.slice(0, noCall) };
}

/** The asking agent ends right after the last answer, or at the end of the run if somebody it asked stays silent. */
const finishes = (others: Truth[]) => (others.some((t) => t.manner === "silent") ? END : Math.max(0, ...others.filter((t) => t.manner !== "unreached").map((t) => t.at)) + 1);

class StandIn implements FinderEngine {
  trace = new EventTarget();
  onConsent: FinderEngine["onConsent"] = null;
  asked = "";
  finish!: () => void;
  runTurn(text: string) { this.asked = text; return new Promise<{ text: string }>((done) => { this.finish = () => done({ text: "" }); }); }
  emit(detail: object) { this.trace.dispatchEvent(new CustomEvent("event", { detail })); }
}

/** The same emergency through the app's own code, with every answer at its moment. */
async function byTheApp({ home, group, need, own, others, noCall }: Emergency): Promise<Outcome> {
  const start = Date.now(), engines = [new StandIn(), new StandIn()] as const;
  let made = 0;
  const finder = new Finder(async () => engines[made++]!, home, ADDRESSES);
  const outcomes: { ending: string; at: number; unheard: boolean }[] = [];
  const hear = (e: FinderEvent) => {
    const at = Date.now() - start;
    if (e.type === "failed") outcomes.push({ ending: "failed", at, unheard: false });
    if (e.type === "decided") outcomes.push({ ending: e.decision.state === "found" ? e.decision.place : e.decision.state, at, unheard: e.decision.state === "found" && !!e.decision.unheard });
  };
  void finder.search(group, need, hear);
  await vi.advanceTimersByTimeAsync(0);
  const [asking, storage] = engines, words = asking.asked.replace("FIND: ", "");

  for (const t of others) {
    if (t.manner === "unreached") continue;
    const peerOrigin = HOSTS[siteOf(t.place)]!, call = { kind: "remote_call", id: t.place, peerOrigin };
    expect(await asking.onConsent!({ peerOrigin, requestText: words })).toBe("allow");
    asking.emit({ ...call, phase: "start" });
    if (t.manner !== "silent") setTimeout(() => asking.emit({ ...call, phase: "end", ...(t.manner === "error" ? { status: "error" } : { status: "ok", responsePreview: t.words }) }), t.at);
  }
  setTimeout(() => asking.finish(), finishes(others));
  if (own.manner !== "silent") setTimeout(() => storage.emit({ kind: "tool", tool: "storage_agent", phase: "end", ...(own.manner === "error" ? { status: "error" } : { status: "ok", resultPreview: own.words }) }), own.at);
  setTimeout(() => storage.finish(), END);
  await vi.advanceTimersByTimeAsync(END + 1);

  const last = outcomes.at(-1) ?? { ending: "nothing", at: NaN, unheard: false }, next: string[] = [];
  const found = last.ending in DISTANCE[home];
  for (let silent = last.ending; found && next.length < noCall && silent in DISTANCE[home];) {
    const now = finder.next(silent as PlaceId);
    next.push((silent = now.state === "found" ? now.place : now.state));
  }
  finder.cancel();
  return { ...last, at: found || last.ending === "here" ? last.at : NaN, next };
}

const ENDINGS = ["nearest place chosen", "chosen, somebody nearer not heard", "then moved on to the next place", "blood found at home", "nobody had enough", "no agent answered"] as const;
const kind = (o: Outcome): (typeof ENDINGS)[number] =>
  o.ending === "here" ? ENDINGS[3] : o.ending === "none" ? ENDINGS[4] : o.ending === "failed" ? ENDINGS[5] : o.next.length ? ENDINGS[2] : o.unheard ? ENDINGS[1] : ENDINGS[0];

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test(`${RUNS} made-up emergencies end as the rules say`, async () => {
  const table = Object.fromEntries(ENDINGS.map((e) => [e, { runs: 0, right: 0 }]));
  const wrong: object[] = [];
  for (let seed = FIRST_SEED; seed < FIRST_SEED + RUNS; seed++) {
    const emergency = makeUp(seed), rules = byTheRules(emergency), app = await byTheApp(emergency), row = table[kind(rules)]!;
    const same = JSON.stringify([app.ending, app.at, app.unheard, app.next]) === JSON.stringify([rules.ending, rules.at, rules.unheard, rules.next]);
    row.runs++;
    if (same) row.right++; else wrong.push({ seed, rules, app, emergency });
  }
  const right = RUNS - wrong.length;
  console.log([`\nOur choosing code over ${RUNS} made-up emergencies (first seed ${FIRST_SEED}). Not the AI model, not real hospitals.`, `${"".padEnd(36)}runs  right`,
    ...Object.entries(table).map(([e, n]) => `${e.padEnd(36)}${String(n.runs).padStart(4)}  ${String(n.right).padStart(5)}`), `${"all".padEnd(36)}${String(RUNS).padStart(4)}  ${String(right).padStart(5)}\n`].join("\n"));
  expect(wrong.slice(0, 3)).toEqual([]);
  if (RUNS >= 1000) for (const [ending, { runs }] of Object.entries(table)) expect(runs, `too few runs of: ${ending}`).toBeGreaterThan(20);
}, 60_000);
