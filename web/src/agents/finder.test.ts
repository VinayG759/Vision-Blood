import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Finder, recordReader, visitFor, type FinderEngine, type FinderEvent, type ReadRecord } from "./finder";
import type { PlaceId } from "../data/places";

const HOSTS: Record<string, string> = { northgate: "n.test", eastside: "e.test", riverside: "r.test", register: "g.test" };
const ADDRESSES = Object.fromEntries(Object.entries(HOSTS).map(([k, h]) => [k, `https://${h}`]));

/** Stands in for the organisers' engine: the test decides what each site says and when. */
class FakeEngine implements FinderEngine {
  trace = new EventTarget();
  onConsent: FinderEngine["onConsent"] = null;
  messages: string[] = [];
  finish!: () => void;
  fail!: (e: Error) => void;
  runTurn(text: string) {
    this.messages.push(text);
    return new Promise<{ text: string }>((ok, no) => { this.finish = () => ok({ text: "Asked." }); this.fail = no; });
  }
  emit(detail: object) { this.trace.dispatchEvent(new CustomEvent("event", { detail })); }
  async ask(site: string, question = "Q") {
    const decision = await this.onConsent!({ peerOrigin: HOSTS[site] ?? site, requestText: question });
    if (decision === "allow") this.emit({ kind: "remote_call", phase: "start", id: site, peerOrigin: HOSTS[site] });
    return decision;
  }
  storage(text: string, status = "ok") { this.emit({ kind: "tool", phase: "end", status, tool: "storage_agent", resultPreview: text }); }
  reply(site: string, responsePreview: string) { this.emit({ kind: "remote_call", phase: "end", status: "ok", id: site, peerOrigin: HOSTS[site], responsePreview }); }
  error(site: string) { this.emit({ kind: "remote_call", phase: "end", status: "error", id: site, peerOrigin: HOSTS[site], error: "down" }); }
}

const Q = "Do you have 2 units of AB- blood now?";
let engine: FakeEngine, own: FakeEngine, events: FinderEvent[], finder: Finder, made: number, record: ReadRecord, tested: unknown[];
/** What a place's own record shows: as much as any honest place could say. */
const PLENTY: ReadRecord = async () => 99;
const names = () => events.map((e) => (e.type === "decided" ? `${e.decision.state}${e.decision.state === "found" ? ":" + e.decision.place : ""}` : e.type === "asked" ? `asked:${e.place}` : e.type === "replied" ? `${e.answer.place}:${e.answer.status}` : e.type));
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  engine = new FakeEngine(); own = new FakeEngine(); events = []; made = 0; record = PLENTY; tested = [];
  finder = new Finder(async (liar) => { tested.push(liar); return made++ % 2 ? own : engine; }, "lakeside", ADDRESSES, (...asked) => record(...asked));
});
afterEach(() => vi.useRealTimers());

/** A search where this hospital's storage has already said it has none, unless told otherwise. */
async function start(storage: string | null = "STOCK lakeside AB- 0 1") {
  void finder.search("AB-", 2, (e) => events.push(e));
  await settle();
  if (storage) { own.storage(storage); events = []; }
  for (const s of Object.keys(HOSTS)) await engine.ask(s, Q);
}

test("sends the agent one message with the exact question", async () => {
  await start();
  expect(engine.messages).toEqual([`FIND: ${Q}`]);
});

describe("the hospital's own storage, checked at the same time", () => {
  test("both agents start together, and the storage agent may contact no one", async () => {
    await start(null);
    expect([engine.messages, own.messages]).toEqual([[`FIND: ${Q}`], [`OWN: ${Q}`]]);
    expect(await own.onConsent!({ peerOrigin: "e.test", requestText: Q })).toBe("decline");
  });
  test("nothing is decided until the storage has answered, then at once", async () => {
    await start(null);
    engine.reply("eastside", "STOCK eastside AB- 3 1");
    await settle();
    expect(names().at(-1)).toBe("eastside:has");
    own.storage("STOCK lakeside AB- 1 1");
    expect(names().slice(-2)).toEqual(["lakeside:no", "found:eastside"]);
  });
  test("enough in storage ends the search: nobody else is told anything", async () => {
    await start(null);
    engine.reply("eastside", "STOCK eastside AB- 3 1");
    await settle();
    own.storage("STOCK lakeside AB- 2 1");
    engine.reply("riverside", "STOCK riverside AB- 2 1");
    await settle();
    expect(names().slice(-2)).toEqual(["lakeside:has", "here"]);
  });
  test("a storage list that cannot be read does not hold up the search", async () => {
    await start(null);
    engine.reply("eastside", "STOCK eastside AB- 3 1");
    await settle();
    own.fail(new Error("down"));
    await settle();
    expect(names().slice(-2)).toEqual(["lakeside:failed", "found:eastside"]);
  });
  test("an agent that ends without checking counts as not read", async () => {
    await start(null);
    own.finish();
    await settle();
    expect(names().at(-1)).toBe("lakeside:failed");
  });
  test("a silent storage stops holding things up after 25 seconds", async () => {
    await start(null);
    engine.reply("eastside", "STOCK eastside AB- 3 1");
    await settle();
    await vi.advanceTimersByTimeAsync(25_100);
    expect(names().at(-1)).toBe("found:eastside");
  });
  test("the AI service failing for everyone still says why", async () => {
    await start(null);
    engine.fail(new Error("Used up."));
    own.fail(new Error("Used up."));
    await settle();
    expect(events.at(-1)).toEqual({ type: "failed", reason: "Used up." });
  });
});

test("reports each site as it is asked and as it answers, then the nearest", async () => {
  await start();
  engine.reply("riverside", "STOCK riverside AB- 2 1");
  await settle();
  engine.reply("northgate", "STOCK northgate AB- 0 1");
  engine.reply("eastside", "STOCK eastside AB- 3 1");
  await settle();
  expect(names()).toEqual(["asked:northgate", "asked:eastside", "asked:riverside", "asked:hilltop", "riverside:has", "northgate:no", "eastside:has", "found:eastside"]);
});

test("later replies still update the list but never move the choice", async () => {
  await start();
  engine.reply("eastside", "STOCK eastside AB- 3 1");
  engine.reply("register", "STOCK hilltop AB- 2 1");
  await settle();
  expect(names().slice(-2)).toEqual(["found:eastside", "hilltop:has"]);
});

describe("only what the person agreed to", () => {
  test("a site that is not on the list is refused", async () => {
    await start();
    expect(await engine.ask("evil.test", Q)).toBe("decline");
  });
  test("a changed question is refused", async () => {
    void finder.search("AB-", 2, () => {});
    await settle();
    expect(await engine.ask("eastside", Q + " The patient is called Ravi.")).toBe("decline");
  });
  test("the same site is not asked twice", async () => {
    await start();
    expect(await engine.ask("eastside", Q)).toBe("decline");
  });
});

test("one site failing still gives an answer", async () => {
  await start();
  engine.error("eastside");
  engine.reply("riverside", "STOCK riverside AB- 2 1");
  await settle();
  expect(names().slice(-3)).toEqual(["eastside:failed", "riverside:has", "found:riverside"]);
});

test("pressing twice runs one search", async () => {
  await start();
  await finder.search("O+", 1, () => { throw new Error("a second search ran"); });
  expect(made).toBe(2); // one search is two agents
});

test("nobody has enough", async () => {
  await start();
  for (const s of ["northgate", "eastside", "riverside"]) engine.reply(s, `STOCK ${s} AB- 1 1`);
  engine.reply("register", "STOCK hilltop AB- 0 1");
  await settle();
  expect(names().at(-1)).toBe("none");
});

test("no site answering is a failure, not 'nobody has it'", async () => {
  await start();
  for (const s of Object.keys(HOSTS)) engine.error(s);
  await settle();
  expect(names().at(-1)).toBe("failed");
});

test("a site the agent never reached counts as failed once it has finished", async () => {
  void finder.search("AB-", 2, (e) => events.push(e));
  await settle();
  own.storage("STOCK lakeside AB- 0 1");
  await engine.ask("riverside", Q);
  engine.reply("riverside", "STOCK riverside AB- 2 1");
  await settle();
  expect(names().at(-1)).toBe("riverside:has"); // Eastside is nearer and might still answer
  engine.finish();
  await settle();
  expect(names()).toContain("eastside:failed");
  expect(names().at(-1)).toBe("found:riverside");
});

test("after 25 seconds it decides without the slow ones", async () => {
  await start();
  engine.reply("riverside", "STOCK riverside AB- 2 1");
  await settle();
  await vi.advanceTimersByTimeAsync(24_900);
  expect(names().at(-1)).toBe("riverside:has");
  await vi.advanceTimersByTimeAsync(200);
  expect(names().at(-1)).toBe("found:riverside");
});

test("blood found late still counts when nobody else had it", async () => {
  await start();
  engine.reply("eastside", "STOCK eastside AB- 0 1");
  await settle();
  await vi.advanceTimersByTimeAsync(25_100);
  expect(names().at(-1)).toBe("none");
  engine.reply("riverside", "STOCK riverside AB- 2 1");
  await settle();
  expect(names().at(-1)).toBe("found:riverside");
});

test("the AI service failing says why", async () => {
  void finder.search("AB-", 2, (e) => events.push(e));
  await settle();
  own.storage("STOCK lakeside AB- 0 1");
  engine.fail(new Error("Today's free allowance is used up."));
  await settle();
  expect(events.at(-1)).toEqual({ type: "failed", reason: "Today's free allowance is used up." });
});

test("next skips a place that did not pick up", async () => {
  await start();
  engine.reply("eastside", "STOCK eastside AB- 3 1");
  engine.reply("riverside", "STOCK riverside AB- 2 1");
  engine.reply("northgate", "STOCK northgate AB- 0 1");
  await settle();
  expect(finder.next("eastside" as PlaceId)).toMatchObject({ state: "found", place: "riverside" });
  expect(names().at(-1)).toBe("found:riverside");
});

test("cancelling silences the old search and lets a new one start", async () => {
  await start();
  finder.cancel();
  engine.reply("eastside", "STOCK eastside AB- 3 1");
  await settle();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(names().some((n) => n.startsWith("eastside:") || n.startsWith("found"))).toBe(false);
  void finder.search("O+", 1, () => {});
  await settle();
  expect(made).toBe(4);
});

describe("what the agents do, for the Agents view", () => {
  test("every step comes from the engine's own events, in order, with the exact reply", async () => {
    const moves: string[] = [];
    void finder.search("AB-", 2, () => {}, (m) => moves.push([m.who, m.did, m.ok, m.words].filter((x) => x !== undefined).join(" ")));
    await settle();
    engine.emit({ kind: "agent", phase: "start", origin: "l.test", agent: "blood_finder" });
    own.emit({ kind: "agent", phase: "start", origin: "l.test", agent: "blood_finder" });
    own.emit({ kind: "tool", phase: "start", origin: "l.test", tool: "storage_agent" });
    own.emit({ kind: "tool", phase: "start", origin: "l.test", tool: "website_check_stock" });
    own.emit({ kind: "tool", phase: "end", status: "ok", origin: "l.test", tool: "website_check_stock" });
    own.storage('{"cruse":1,"text":"STOCK lakeside AB- 0 1"}');
    engine.emit({ kind: "remote_fetch", phase: "start", peerOrigin: "g.test" });
    await engine.ask("register", Q);
    engine.emit({ kind: "agent", phase: "start", origin: "g.test", agent: "register_desk" });
    engine.emit({ kind: "tool", phase: "start", origin: "g.test", tool: "website_check_stock" });
    engine.emit({ kind: "tool", phase: "end", status: "ok", origin: "g.test", tool: "website_check_stock" });
    engine.reply("register", "STOCK hilltop AB- 2 1");
    await settle();
    await engine.ask("eastside", Q);
    engine.error("eastside");
    await settle();
    expect(moves).toEqual([
      "finder reading",
      "lakeside asked", "lakeside checking", "lakeside counted", "lakeside replied false STOCK lakeside AB- 0 1",
      "register opening", "register asked", "register reading", "register checking", "register counted", "register replied true STOCK hilltop AB- 2 1",
      "eastside asked", "eastside silent",
    ]);
  });
  test("the log gets every event of both agents", async () => {
    const heard: string[] = [];
    void finder.search("AB-", 2, () => {}, undefined, (e) => heard.push(e.kind));
    await settle();
    engine.emit({ kind: "model_call", phase: "start", id: "1" });
    own.emit({ kind: "tool", phase: "start", id: "2" });
    expect(heard).toEqual(["model_call", "tool"]);
  });
  test("a cancelled search adds nothing more", async () => {
    const moves: unknown[] = [];
    void finder.search("AB-", 2, () => {}, (m) => moves.push(m));
    await settle();
    finder.cancel();
    engine.emit({ kind: "remote_fetch", phase: "start", peerOrigin: "e.test" });
    expect(moves).toEqual([]);
  });
});

describe("a claim is compared with the place's own record before anybody is told", () => {
  const answerOf = (place: PlaceId) => events.flatMap((e) => (e.type === "replied" && e.answer.place === place ? [e.answer] : [])).at(-1);
  const shows = (units: Partial<Record<PlaceId, number>>): ReadRecord => async (place) => units[place] ?? 99;
  const later = (ms: number, units: number) => new Promise<number>((done) => setTimeout(() => done(units), ms));

  test("more than its record shows is refused, and the next honest place is chosen", async () => {
    record = shows({ eastside: 0 });
    const moves: string[] = [];
    void finder.search("AB-", 2, (e) => events.push(e), (m) => moves.push(`${m.who} ${m.did} ${m.words}`));
    await settle();
    own.storage("STOCK lakeside AB- 0 1");
    for (const s of Object.keys(HOSTS)) await engine.ask(s, Q);
    engine.reply("eastside", "STOCK eastside AB- 5 0");
    engine.reply("riverside", "STOCK riverside AB- 3 0");
    await settle();
    expect(answerOf("eastside")).toMatchObject({ status: "refused", units: 5, record: 0 });
    expect(names().filter((n) => n.startsWith("found"))).toEqual(["found:riverside"]); // Eastside was never chosen, so never alarmed
    expect(moves).toContain("eastside replied STOCK eastside AB- 5 0");
    expect(moves).toContain("eastside refused Eastside’s agent said 5 units. Its own record shows 0. Refused.");
  });
  test("a refused place is not somebody who was not heard", async () => {
    record = shows({ eastside: 0 });
    await start();
    engine.reply("eastside", "STOCK eastside AB- 5 0");
    engine.reply("riverside", "STOCK riverside AB- 3 0");
    await settle();
    expect(events.at(-1)).toEqual({ type: "decided", decision: { state: "found", place: "riverside", units: 3, km: 5 } });
  });
  test("one unit too many is refused even when its record has enough", async () => {
    record = shows({ eastside: 3 });
    await start();
    engine.reply("eastside", "STOCK eastside AB- 4 0");
    await settle();
    expect(answerOf("eastside")).toMatchObject({ status: "refused", record: 3 });
  });
  test("what the record shows, or less, is believed", async () => {
    record = shows({ eastside: 3 });
    await start();
    engine.reply("eastside", "STOCK eastside AB- 3 0");
    await settle();
    expect(answerOf("eastside")).toMatchObject({ status: "has", units: 3, record: 3 });
    expect(names().at(-1)).toBe("found:eastside");
  });
  test("Hilltop's record is compared with what the register's agent says", async () => {
    record = shows({ hilltop: 1 });
    await start();
    engine.reply("register", "STOCK hilltop AB- 6 0");
    await settle();
    expect(answerOf("hilltop")).toMatchObject({ status: "refused", record: 1 });
  });
  test("an honest place whose blood left a moment ago is not called wrong: it has what its record shows now", async () => {
    let asked = 0;
    record = async (place) => (place === "eastside" && asked++ ? 1 : 3);
    await start();
    engine.reply("eastside", "STOCK eastside AB- 3 0");
    await settle();
    expect(answerOf("eastside")).toMatchObject({ status: "no", units: 1 });
  });
  test("everyone refused: nobody is chosen", async () => {
    record = async () => 0;
    await start();
    for (const [site, place] of [["northgate", "northgate"], ["eastside", "eastside"], ["riverside", "riverside"], ["register", "hilltop"]]) engine.reply(site!, `STOCK ${place} AB- 5 0`);
    await settle();
    expect(names().filter((n) => n.endsWith(":refused"))).toHaveLength(4);
    expect(names().at(-1)).toBe("none");
  });
  test("a record that cannot be read does not stop the search, and the claim says it was not checked", async () => {
    record = async () => { throw new Error("down"); };
    await start();
    engine.reply("eastside", "STOCK eastside AB- 5 0");
    await settle();
    expect(answerOf("eastside")).toMatchObject({ status: "has", units: 5, unchecked: true });
    expect(names().at(-1)).toBe("found:eastside");
  });
  test("a slow record holds the search up for a second and a half at most, and is then too late to change it", async () => {
    record = () => later(4_000, 0);
    await start();
    engine.reply("eastside", "STOCK eastside AB- 5 0");
    await vi.advanceTimersByTimeAsync(1_400);
    expect(names().some((n) => n.startsWith("found"))).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(answerOf("eastside")).toMatchObject({ status: "has", unchecked: true });
    expect(names().at(-1)).toBe("found:eastside");
    const heard = events.length;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(events).toHaveLength(heard);
  });
  test("the 25 seconds are never made longer by a check", async () => {
    await start();
    await vi.advanceTimersByTimeAsync(24_500);
    record = () => later(1_000, 9);
    engine.reply("eastside", "STOCK eastside AB- 5 0");
    await vi.advanceTimersByTimeAsync(500);
    expect(names().slice(-2)).toEqual(["eastside:has", "found:eastside"]);
  });
  test("two checks cut short by the 25 seconds: still the nearest of them", async () => {
    record = () => later(5_000, 9);
    await start();
    await vi.advanceTimersByTimeAsync(24_500);
    engine.reply("riverside", "STOCK riverside AB- 3 0");
    engine.reply("eastside", "STOCK eastside AB- 3 0");
    await vi.advanceTimersByTimeAsync(500);
    expect(names().filter((n) => n.startsWith("found"))).toEqual(["found:eastside"]);
  });
  test("an agent that has finished does not make a place silent whose answer is being checked", async () => {
    record = () => later(300, 9);
    await start();
    engine.reply("eastside", "STOCK eastside AB- 3 0");
    engine.finish();
    await settle();
    expect(names()).not.toContain("eastside:failed");
    await vi.advanceTimersByTimeAsync(300);
    expect(names().at(-1)).toBe("found:eastside");
  });
  test("a cancelled search is not woken by a late record", async () => {
    record = () => later(300, 9);
    await start();
    engine.reply("eastside", "STOCK eastside AB- 3 0");
    finder.cancel();
    const heard = events.length;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(events).toHaveLength(heard);
  });
  test("the log hears of every check", async () => {
    record = shows({ eastside: 0 });
    const heard: any[] = [];
    void finder.search("AB-", 2, () => {}, undefined, (e) => heard.push(e));
    await settle();
    await engine.ask("eastside", Q);
    engine.reply("eastside", "STOCK eastside AB- 5 0");
    await settle();
    expect(heard.filter((e) => e.kind === "record_check")).toEqual([expect.objectContaining({ peerOrigin: "e.test", check: { place: "eastside", group: "AB-", said: 5, before: 0, now: 0, verdict: "refused" } })]);
  });
  test("only the search under test tells its agents so", async () => {
    void finder.search("O-", 2, () => {}, undefined, undefined, "eastside");
    await settle();
    finder.cancel();
    void finder.search("O-", 2, () => {});
    await settle();
    expect(tested).toEqual(["eastside", "eastside", undefined, undefined]);
  });
});

test("the mark of a test stands behind the visit, and there is none without a visit", () => {
  expect([visitFor("0123456789abcdef", "eastside"), visitFor("0123456789abcdef"), visitFor(undefined, "eastside")]).toEqual(["0123456789abcdef~eastside", "0123456789abcdef", undefined]);
});

test("the record is read where the place's own staff see it, for this visitor", async () => {
  const fetched: string[] = [];
  vi.stubGlobal("fetch", async (at: URL) => { fetched.push(String(at)); return { ok: fetched.length === 1, json: async () => ({ units: 3 }) }; });
  const read = recordReader("https://s.test", () => "0123456789abcdef");
  expect(await read("hilltop", "AB+")).toBe(3);
  expect(fetched).toEqual(["https://s.test/api/bags/hilltop?group=AB%2B&visit=0123456789abcdef"]);
  await expect(read("hilltop", "AB+")).rejects.toThrow();
  vi.unstubAllGlobals();
});
