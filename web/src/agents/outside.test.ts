import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
// @ts-expect-error a plain script without types
import { startSites } from "../../tests/fixtures/sites.mjs";
import { askSite, checkSite, readRecord, type OutsideEngine } from "./outside";

let sites: { at: string; stop: () => Promise<void> };
beforeAll(async () => { sites = await startSites(); });
afterAll(() => sites.stop());

const answers = async () => {};
const problem = async (link: string, bridge: (url: string) => Promise<void> = answers) => {
  const result = await checkSite(link, () => {}, bridge);
  return result.ok ? "ok" : result.problem;
};

test.each(["/good/", "/good", "/good/agent-manifest.json", "/good/shop", "/good/index.html", "/good/?a=1#top", "/good/100%"])("finds the agent from %s", async (path) => {
  expect(await checkSite(sites.at + path, () => {}, answers)).toEqual({ ok: true, url: `${sites.at}/good/shop`, name: "Bike repair shop", about: "Books repairs." });
});

test.each([["", "bad_link"], ["your site", "bad_link"], ["bikes.example", "bad_link"], ["ftp://bikes.example", "bad_link"], ["http://bikes.example", "not_https"]])("%o is %s", async (link, expected) => {
  expect(await problem(link)).toBe(expected);
});

test("a site that is down", async () => expect(await problem("http://localhost:1/")).toBe("unreachable"));

test.each([["none", "no_manifest"], ["page", "no_manifest"], ["empty", "no_manifest"], ["invalid", "network_invalid"], ["nofile", "network_invalid"], ["oldactions", "network_invalid"], ["nobridge", "bridge_missing"], ["farbridge", "bridge_missing"]])("the site %s has the problem %s", async (folder, expected) => {
  expect(await problem(`${sites.at}/${folder}/`)).toBe(expected);
});

test("says which steps passed, only once they have", async () => {
  const steps = async (folder: string) => { const passed: number[] = []; await checkSite(`${sites.at}/${folder}/`, (n) => passed.push(n), answers); return passed; };
  expect(await steps("good")).toEqual([2, 3, 4]);
  expect(await steps("invalid")).toEqual([2]);
  expect(await steps("nobridge")).toEqual([2, 3]);
  expect(await steps("none")).toEqual([]);
});

test("names the exact tool that was never set up", async () => {
  expect(await checkSite(`${sites.at}/invalid/`, () => {}, answers)).toMatchObject({ detail: expect.stringContaining("a_tool_nobody_made") });
});

test("a bridge page that never answers", async () => {
  const bridge = vi.fn(async () => { throw new Error("no answer"); });
  expect(await problem(`${sites.at}/silent/`, bridge)).toBe("bridge_silent");
  expect(bridge).toHaveBeenCalledWith(`${sites.at}/silent/bridge.html`);
});

test("several agents: lists them, and a picked one passes", async () => {
  const result = await checkSite(`${sites.at}/many/`, () => {}, answers);
  expect(result).toMatchObject({ ok: false, problem: "many_networks" });
  const choices = result.ok ? [] : result.choices!;
  expect(choices.map((c) => [c.name, c.about])).toEqual([["front", "Answers general questions."], ["bookings", "Makes bookings."]]);
  expect(await checkSite(choices[1]!.url, () => {}, answers)).toMatchObject({ ok: true, url: `${sites.at}/many/bookings`, about: "Makes bookings." });
});

/** Behaves as the organisers' engine does: asks for the link, checks the origin, asks for consent, then reports the call. */
class FakeEngine implements OutsideEngine {
  trace = new EventTarget();
  onConsent: OutsideEngine["onConsent"] = null;
  onLinkRequired: OutsideEngine["onLinkRequired"] = null;
  runtimeAllowedPeers = new Set<string>();
  said = "";
  constructor(private script: (e: FakeEngine) => Promise<void>) {}
  async runTurn(message: string) { this.said = message; await this.script(this); return { text: "" }; }
  consent(peerOrigin: string, requestText: string, kind = "network") { return this.onConsent!({ kind, peerOrigin, requestText }); }
  tell(detail: object) { this.trace.dispatchEvent(new CustomEvent("event", { detail })); }
  replied(responsePreview: string) { this.tell({ kind: "remote_call", phase: "end", status: "ok", peerOrigin: "bikes.example", responsePreview }); }
  record(detail: object) { window.dispatchEvent(new CustomEvent("record-reply", { detail })); }
}
const SITE = "https://bikes.example/shop";
const ASK = "Do you have 2 units of AB- blood right now?";
beforeEach(() => vi.stubGlobal("window", new EventTarget()));

test("a site that is not about blood: it works, and we say so", async () => {
  const raw = vi.fn();
  const engine = new FakeEngine(async (e) => {
    expect(await e.onLinkRequired!({ reference: "outside_site" })).toBe(SITE);
    expect(e.runtimeAllowedPeers.has("https://bikes.example")).toBe(true);
    expect(await e.consent("bikes.example", ASK)).toBe("allow");
    e.replied("We fix bikes, so we don’t keep blood.");
    expect(raw).toHaveBeenCalledWith("We fix bikes, so we don’t keep blood.");
    e.record({ status: "cannot_help", units: 0, quote: "we don’t keep blood" });
  });
  expect(await askSite(engine, SITE, ASK, raw)).toMatchObject({ status: "cannot_help", raw: "We fix bikes, so we don’t keep blood.", quote: "we don’t keep blood" });
  expect(engine.said).toBe(`OUTSIDE: ${ASK}`);
});

test("shows the whole reply, and can read what comes after its first 300 characters", async () => {
  const words = `${"We are a small shop. ".repeat(20)}We have 4 units.`;
  const raw = vi.fn();
  const engine = new FakeEngine(async (e) => {
    e.tell({ kind: "agent_result", phase: "note", parent: "helper", text: "What a helper of that site said." });
    e.tell({ kind: "agent_result", phase: "note", parent: "call", text: words });
    e.tell({ id: "call", kind: "remote_call", phase: "end", status: "ok", peerOrigin: "bikes.example", responsePreview: words.slice(0, 300) });
    e.record({ status: "has", units: 4, quote: "We have 4 units" });
  });
  expect(await askSite(engine, SITE, ASK, raw)).toMatchObject({ raw: words, status: "has", units: 4 });
  expect(raw).toHaveBeenCalledWith(words);
});

test("allows this site and this question, once, and nothing else", async () => {
  await askSite(new FakeEngine(async (e) => {
    expect(await e.consent("eastside.example", ASK)).toBe("decline");
    expect(await e.consent("bikes.example", `${ASK} Patient: Asha`)).toBe("decline");
    expect(await e.consent("bikes.example", ASK, "mcp")).toBe("decline");
    expect(await e.consent("bikes.example", ASK)).toBe("allow");
    expect(await e.consent("bikes.example", ASK)).toBe("decline");
    expect(await e.consent("friend-of-bikes.example", ASK)).toBe("decline");
  }), SITE, ASK);
});

test("takes every permission back afterwards", async () => {
  const engine = new FakeEngine(async (e) => { await e.consent("bikes.example", ASK); });
  await askSite(engine, SITE, ASK);
  expect(engine.runtimeAllowedPeers.size).toBe(0);
  expect(await engine.onLinkRequired!({ reference: "outside_site" })).toBeNull();
  expect(await engine.consent("bikes.example", ASK)).toBe("decline");
});

test("a reply our agent never recorded is unclear, not a guess", async () => {
  expect(await askSite(new FakeEngine(async (e) => e.replied("We have 9 units.")), SITE, ASK)).toMatchObject({ status: "unclear", raw: "We have 9 units." });
});

test("no reply, with the reason the engine gave", async () => {
  expect(await askSite(new FakeEngine(async () => { throw new Error("Today's free allowance is used up."); }), SITE, ASK)).toMatchObject({ status: "failed", raw: "", reason: "Today's free allowance is used up." });
  expect(await askSite(new FakeEngine(async (e) => e.tell({ kind: "remote_fetch", phase: "end", status: "error", peerOrigin: "bikes.example", error: "No network" })), SITE, ASK)).toMatchObject({ status: "failed", reason: "No network" });
});

test("a record without any reply counts for nothing", async () => {
  expect(await askSite(new FakeEngine(async (e) => e.record({ status: "has", units: 3, quote: "3 units" })), SITE, ASK)).toMatchObject({ status: "failed", raw: "" });
});

test("gives up after 60 seconds", async () => {
  vi.useFakeTimers();
  const asked = askSite(new FakeEngine(() => new Promise(() => {})), SITE, ASK);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await asked).toMatchObject({ status: "timed_out", raw: "" });
  vi.useRealTimers();
});

test.each(["", " ".repeat(5), "x".repeat(141)])("refuses a question that is empty or over 140 characters", async (text) => {
  const engine = new FakeEngine(async () => {});
  await expect(askSite(engine, SITE, text)).rejects.toThrow("The question must be 1 to 140 characters.");
  expect(engine.said).toBe("");
});

test.each([
  [{ status: "has", units: 3, quote: "we have 3  Units" }, "Yes, we have 3 units.", "has"],
  [{ status: "has", units: 3, quote: "we have 3 units" }, "We have none.", "unclear"],
  [{ status: "has", units: 5, quote: "we have 3 units" }, "Yes, we have 3 units.", "unclear"],
  [{ status: "has", units: 3, quote: "we have 13 units" }, "Yes, we have 13 units.", "unclear"],
  [{ status: "has", units: 0, quote: "we have 0 units" }, "We have 0 units.", "unclear"],
  [{ status: "no", units: 0, quote: "" }, "We have none.", "unclear"],
  [{ status: "no", units: 0, quote: "we have none" }, "We have none.", "no"],
  [{ status: "safe to use", units: 1, quote: "none" }, "We have none.", "unclear"],
])("our reading %o of %o is %s", (record, raw, status) => expect(readRecord(record, raw).status).toBe(status));

test("the emergency search and the choice of a place are out of reach from here", () => {
  const source = readFileSync("src/agents/outside.ts", "utf8");
  expect([...source.matchAll(/from "(.+)"/g)].map((m) => m[1]).filter((from) => from!.startsWith("./"))).toEqual([]);
});
