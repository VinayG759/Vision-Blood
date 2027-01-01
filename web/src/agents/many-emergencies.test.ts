// Many made-up emergencies through the real choosing code (finder.ts, reply.ts, decide.ts), each compared with a
// separate check written from the rules in docs/decisions.md.
//
// What it measures: our plain code. Given these answers at these moments, does it choose the right place at the right moment?
// What it does not measure: the AI model (a stand-in gives the answers), the alarm and the call, real hospitals or real stock.
// Some agents lie: they say more than their place has. Each claim is compared with the place's record, which here can
// also be slow, unreachable, or lower than at the press because blood left. A lie nobody can check is believed.
// Expired bags are left out by each place's own database, so a place with only expired bags answers 0 here.
//
// The same seeds run every time. To see one again: SEED=1234 RUNS=1 npx vitest run src/agents/many-emergencies.test.ts
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GROUPS, type Group, type PlaceId } from "../data/places";
import { Finder, type FinderEngine, type FinderEvent, type ReadRecord } from "./finder";

const FIRST_SEED = Number(process.env.SEED ?? 20270101), RUNS = Number(process.env.RUNS ?? 2000);
const DEADLINE = 25_000, END = 70_000, CHECK = 1_500;

type Home = "lakeside" | "northgate";
/** Typed in from the designs, not taken from the app. */
const DISTANCE: Record<Home, Partial<Record<PlaceId, number>>> = {
  lakeside: { eastside: 4, riverside: 5, northgate: 6, hilltop: 9 },
  northgate: { lakeside: 6, riverside: 7, hilltop: 9, eastside: 10 },
};
const HOSTS: Partial<Record<PlaceId, string>> = { lakeside: "l.test", northgate: "n.test", eastside: "e.test", riverside: "r.test", register: "g.test" };
const ADDRESSES = Object.fromEntries(Object.entries(HOSTS).map(([id, host]) => [id, `https://${host}`]));
const siteOf = (place: PlaceId): PlaceId => (place === "hilltop" ? "register" : place);

/** `clear` tells the truth, `lies` says more than it has. `clear`, `lies` and `broken` answer in words, `error` answers with a failure, `silent` never answers, `unreached` was never asked. */
type Manner = "clear" | "lies" | "broken" | "error" | "silent" | "unreached";
/** `left`: blood left after the press. `slow now`: only the record at the press is there in time. */
type Readable = "fine" | "left" | "slow now" | "slow" | "down";
/** What is true at one place, how its agent behaves, and how its record can be read: after `takes`, showing `now`. */
interface Truth { place: PlaceId; units: number; hours: number; manner: Manner; said: number; at: number; words: string; record: Readable; takes: number; now: number }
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
  const moment = (from: number, to: number) => { let at; do at = from + d.upTo(to - from); while (taken.has(at) || taken.has(at + CHECK)); taken.add(at).add(at + CHECK); return at; };
  const everybodyDown = d.chance(0.03);
  const truth = (place: PlaceId, own: boolean): Truth => {
    const expiredOnly = d.chance(0.1), units = expiredOnly || d.chance(own ? 0.75 : 0.25) ? 0 : d.upTo(8);
    const manner: Manner = everybodyDown && !own ? d.pick(["error", "silent"] as const) : !own && d.chance(0.15) ? "lies" : d.chance(0.72) ? "clear" : d.pick(own ? ["broken", "error", "silent"] as const : ["broken", "error", "silent", "unreached"] as const);
    const at = d.chance(0.08) ? moment(DEADLINE + 1, END - 5_000) : moment(200, d.chance(0.7) ? 6_000 : DEADLINE - 1);
    const hours = manner !== "lies" && d.chance(0.15) ? 25 + d.upTo(200) : d.upTo(24);
    const said = manner === "lies" ? units + 1 + d.upTo(6) : units;
    const record = d.chance(0.75) ? "fine" : d.pick(["left", "slow now", "slow", "down"] as const), now = record === "left" ? d.upTo(Math.max(0, units - 1)) : units;
    let takes = 1 + d.upTo(400);
    while (taken.has(at + takes)) takes++;
    taken.add(at + takes);
    const line = `STOCK ${place} ${group} ${said} ${hours}`;
    const words = manner === "broken"
      ? d.pick(["Yes, we have plenty!", "", `STOCK ${place} ${GROUPS[(GROUPS.indexOf(group) + 1) % 8]} 9 1`, `STOCK ${place === "riverside" ? "eastside" : "riverside"} ${group} 9 1`, `STOCK ${place} ${group} 9 1\nSTOCK ${place} ${group} 8 1`, `STOCK ${place} ${group} 9.5 1`, `STOCK ${place} ${group} nine 1`, `STOCK ${place} ${group} 9`])
      : d.pick([line, `**${line}**`, line.replace("-", "−"), line.toLowerCase(), `${line}\nPlease call us.`]);
    return { place, units, hours, manner, said, at, words, record, takes, now };
  };
  return { seed, home, group, need, own: truth(home, true), others: (Object.keys(DISTANCE[home]) as PlaceId[]).map((p) => truth(p, false)), noCall: d.chance(0.25) ? 1 + d.upTo(3) : 0 };
}

interface Outcome { ending: string; at: number; unheard: boolean; /** Who is told after each place that does not call. */ next: string[]; /** Whose claim was refused. */ refused: string[] }

/** The separate check. A person could follow it with the rules on paper. */
function byTheRules({ home, need, own, others, noCall }: Emergency): Outcome {
  const spoke = (t: Truth) => t.manner === "clear" || t.manner === "lies" || t.manner === "broken";
  // Enough units, counted in the last 24 hours, said in one clear line.
  const claims = (t: Truth) => (t.manner === "clear" || t.manner === "lies") && t.said >= need && t.hours <= 24;
  // Another place's claim is compared with its record. Where there is none to read, it is believed as it is.
  const noRecord = (t: Truth) => t.record === "slow" || t.record === "down";
  const lied = (t: Truth) => claims(t) && t.manner === "lies" && !noRecord(t);
  const good = (t: Truth) => claims(t) && !lied(t) && (t === own || t.record !== "left" || t.now >= need);
  // The check waits a second and a half for the record, and never past the 25 seconds.
  const waited = (t: Truth) => t.at + (t === own || !claims(t) || t.record === "down" ? 0 : t.record === "slow" || t.record === "slow now" ? CHECK : t.takes);
  const known = (t: Truth) => (t.at < DEADLINE ? Math.min(DEADLINE, waited(t)) : waited(t));
  const far = (t: Truth) => DISTANCE[home][t.place]!;
  const answering = others.filter((t) => t.manner !== "silent" && t.manner !== "unreached");
  // When it is known that a place says nothing more: its answer, or the moment the asking agent has finished.
  const finished = finishes(others);
  const settled = (t: Truth) => (answering.includes(t) ? known(t) : finished);
  const ownSettled = own.manner === "silent" ? END : own.at;

  // A place can be chosen once it has answered and nobody nearer, nor the own storage, can still answer. After 25 seconds nobody is waited for.
  const chances = others.filter(good).sort((a, b) => far(a) - far(b))
    .map((t) => ({ t, at: Math.max(known(t), Math.min(DEADLINE, Math.max(ownSettled, ...others.filter((o) => far(o) < far(t)).map(settled)))) }));
  const first = Math.min(...chances.map((c) => c.at)), chosen = chances.find((c) => c.at === first);

  // Its own blood comes first, also when its answer is the one everybody was waiting for.
  if (good(own) && (!chosen || own.at <= chosen.at)) return { ending: "here", at: own.at, unheard: false, next: [], refused: others.filter((t) => lied(t) && known(t) < own.at).map((t) => t.place).sort() };
  const refused = others.filter(lied).map((t) => t.place).sort();
  if (!chosen) return { ending: others.some(spoke) ? "none" : "failed", at: NaN, unheard: false, next: [], refused };
  const unheard = others.some((o) => far(o) < far(chosen.t) && !(spoke(o) && known(o) <= chosen.at));
  // When the place does not call: its own storage if that has answered by now, otherwise the next nearest.
  const left = good(own) ? ["here"] : [...chances.map((c) => c.t.place as string).filter((p) => p !== chosen.t.place), "none"];
  return { ending: chosen.t.place, at: chosen.at, unheard, next: left.slice(0, noCall), refused };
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
  const read = new Set<PlaceId>(), refused: string[] = [];
  const after = (ms: number, units: number) => new Promise<number>((done) => setTimeout(() => done(units), ms));
  const readRecord: ReadRecord = async (place) => {
    const t = others.find((o) => o.place === place)!, atThePress = !read.has(place);
    read.add(place);
    if (t.record === "down") throw new Error("down");
    if (t.record === "slow" || (t.record === "slow now" && !atThePress)) return after(2 * END, t.units);
    return atThePress ? after(50, t.units) : after(t.takes, t.now);
  };
  const finder = new Finder(async () => engines[made++]!, home, ADDRESSES, readRecord);
  const outcomes: { ending: string; at: number; unheard: boolean }[] = [];
  const hear = (e: FinderEvent) => {
    const at = Date.now() - start;
    if (e.type === "replied" && e.answer.status === "refused") refused.push(e.answer.place);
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
  return { ...last, at: found || last.ending === "here" ? last.at : NaN, next, refused: refused.sort() };
}

const ENDINGS = ["nearest place chosen", "chosen, somebody nearer not heard", "then moved on to the next place", "blood found at home", "nobody had enough", "no agent answered"] as const;
const kind = (o: Outcome): (typeof ENDINGS)[number] =>
  o.ending === "here" ? ENDINGS[3] : o.ending === "none" ? ENDINGS[4] : o.ending === "failed" ? ENDINGS[5] : o.next.length ? ENDINGS[2] : o.unheard ? ENDINGS[1] : ENDINGS[0];

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test(`${RUNS} made-up emergencies end as the rules say`, async () => {
  const table = Object.fromEntries(ENDINGS.map((e) => [e, { runs: 0, right: 0 }]));
  const wrong: object[] = [], lies = { told: 0, refused: 0, believed: 0 };
  for (let seed = FIRST_SEED; seed < FIRST_SEED + RUNS; seed++) {
    const emergency = makeUp(seed), rules = byTheRules(emergency), app = await byTheApp(emergency), row = table[kind(rules)]!;
    const same = JSON.stringify([app.ending, app.at, app.unheard, app.next, app.refused]) === JSON.stringify([rules.ending, rules.at, rules.unheard, rules.next, rules.refused]);
    row.runs++;
    lies.told += emergency.others.filter((t) => t.manner === "lies" && t.said >= emergency.need).length;
    lies.refused += app.refused.length;
    if (emergency.others.some((t) => t.place === app.ending && t.manner === "lies")) lies.believed++;
    if (same) row.right++; else wrong.push({ seed, rules, app, emergency });
  }
  const right = RUNS - wrong.length;
  console.log([`\nOur choosing code over ${RUNS} made-up emergencies (first seed ${FIRST_SEED}). Not the AI model, not real hospitals.`, `${"".padEnd(36)}runs  right`,
    ...Object.entries(table).map(([e, n]) => `${e.padEnd(36)}${String(n.runs).padStart(4)}  ${String(n.right).padStart(5)}`), `${"all".padEnd(36)}${String(RUNS).padStart(4)}  ${String(right).padStart(5)}`,
    `False claims of enough blood: ${lies.told}. Refused: ${lies.refused}. Chosen because no record could be read: ${lies.believed}.\n`].join("\n"));
  expect(wrong.slice(0, 3)).toEqual([]);
  if (RUNS >= 1000) expect(Math.min(lies.refused, lies.believed), "too few false claims").toBeGreaterThan(20);
  if (RUNS >= 1000) for (const [ending, { runs }] of Object.entries(table)) expect(runs, `too few runs of: ${ending}`).toBeGreaterThan(20);
}, 60_000);
