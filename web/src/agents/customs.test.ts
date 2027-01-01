import { readFileSync } from "node:fs";
import { beforeEach, expect, test, vi } from "vitest";
import real from "../../tests/fixtures/customs-reply.json";
import { askCustoms, CUSTOMS, customsQuestion, isOurs, readReport, warns } from "./customs";
import type { OutsideEngine } from "./outside";

const SITE = "https://bikes.example/shop";
const ASK = `Inspect ${SITE}`;
const HOST = new URL(CUSTOMS).host;
const receipt = (result: unknown, status = "succeeded") => JSON.stringify({ action: "inspect", status, result });
const report = (verdict: string, findings: object[] = []) => ({ ok: true, report: { verdict, findings, moreFindings: 0 } });
const SILENT = { verdict: "silent", findings: [], more: 0 };

/** Reports what the organisers' engine reports when Agent Customs' agent uses its own tool. */
class FakeEngine implements OutsideEngine {
  trace = new EventTarget();
  onConsent: OutsideEngine["onConsent"] = null;
  onLinkRequired: OutsideEngine["onLinkRequired"] = null;
  runtimeAllowedPeers = new Set<string>();
  said = "";
  constructor(private script: (e: FakeEngine) => Promise<void> | void) {}
  async runTurn(message: string) { this.said = message; await this.script(this); return { text: "" }; }
  consent(peerOrigin: string, requestText: string, kind = "network") { return this.onConsent!({ kind, peerOrigin, requestText }); }
  tell(detail: object) { this.trace.dispatchEvent(new CustomEvent("event", { detail })); }
  inspected(content: string, { origin = HOST, url = SITE, id = "c1" } = {}) {
    this.tell({ kind: "tool", phase: "start", origin, tool: "website_inspect_agent_network", callId: id, args: { url } });
    this.tell({ kind: "ai_request", phase: "note", messages: [{ role: "user", content: ASK }, { role: "tool", tool_call_id: id, content }] });
  }
}
beforeEach(() => vi.useRealTimers());

test("asks the agent of Agent Customs about this address, and reads its report", async () => {
  const engine = new FakeEngine(async (e) => {
    expect(await e.consent(HOST, ASK)).toBe("allow");
    e.inspected(receipt(report("CLEARED")));
  });
  expect(await askCustoms(engine, SITE)).toEqual({ verdict: "CLEARED", findings: [], more: 0 });
  expect(engine.said).toBe(`CHECK: ${ASK}`);
  expect(customsQuestion(SITE)).toBe(ASK);
});

test("allows Agent Customs and this question, once, and nothing else", async () => {
  const engine = new FakeEngine(async (e) => {
    expect(await e.consent("bikes.example", ASK)).toBe("decline");
    expect(await e.consent(HOST, `${ASK} for patient Asha`)).toBe("decline");
    expect(await e.consent(HOST, ASK, "mcp")).toBe("decline");
    expect(await e.consent(HOST, ASK)).toBe("allow");
    expect(await e.consent(HOST, ASK)).toBe("decline");
  });
  await askCustoms(engine, SITE);
  expect(await engine.consent(HOST, ASK)).toBe("decline");
});

test("counts only the report of its own tool, about this address", async () => {
  const good = receipt(report("CLEARED"));
  expect(await askCustoms(new FakeEngine((e) => e.inspected(good, { origin: "bikes.example" })), SITE)).toEqual(SILENT);
  expect(await askCustoms(new FakeEngine((e) => e.inspected(good, { url: "https://other.example/shop" })), SITE)).toEqual(SILENT);
});

test("down: no report means no answer", async () => {
  expect(await askCustoms(new FakeEngine(() => { throw new Error("No network"); }), SITE)).toEqual(SILENT);
  expect(await askCustoms(new FakeEngine(() => {}), SITE)).toEqual(SILENT);
});

test("slow: gives up after 30 seconds, and may then contact no one", async () => {
  vi.useFakeTimers();
  const engine = new FakeEngine(() => new Promise(() => {}));
  const asked = askCustoms(engine, SITE);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await asked).toEqual(SILENT);
  expect(await engine.consent(HOST, ASK)).toBe("decline");
});

test("leaving the page takes the permission back at once", async () => {
  const leave = new AbortController();
  const engine = new FakeEngine(() => new Promise(() => {}));
  const asked = askCustoms(engine, SITE, leave.signal);
  leave.abort();
  expect(await engine.consent(HOST, ASK)).toBe("decline");
  expect(await asked).toEqual(SILENT);
});

test.each([["CLEARED", false], ["CONDITIONS", false], ["HOLD", true], ["DENIED", true], ["INVALID", true], ["RECALLED", true]])("the verdict %s warns: %s", (verdict, expected) => {
  const read = readReport(receipt(report(verdict)));
  expect(read.verdict).toBe(verdict);
  expect(warns(read)).toBe(expected);
});

test.each([
  ["not JSON", "<html>"], ["nothing", ""], ["null", "null"], ["a failed call", receipt(report("CLEARED"), "unknown")], ["no report", receipt({ ok: true })],
  ["a verdict we do not know", receipt(report("VERIFIED"))], ["a verdict that is a built-in word", receipt(report("constructor"))], ["no findings list", receipt({ ok: true, report: { verdict: "CLEARED", findings: "none" } })], ["a broken finding", receipt(report("DENIED", [null as never]))],
])("unreadable, %s: no answer, and never a pass", (_, content) => {
  expect(readReport(content)).toEqual(SILENT);
  expect(warns(readReport(content))).toBe(false);
});

test.each([["it refuses the address", { ok: false, reason: "Private network addresses cannot be inspected." }], ["it cannot read the site", report("UNREADABLE")]])("%s: it could not check, which is not a pass", (_, result) => {
  expect(readReport(receipt(result))).toEqual({ verdict: "could_not", findings: [], more: 0 });
});

test("shows the three worst findings first, and counts the rest", () => {
  const finding = (severity: string, title: string) => ({ severity, title, where: "agent desk" });
  const { findings, more } = readReport(receipt({ ok: true, report: { verdict: "DENIED", moreFindings: 2, findings: [finding("low", "d"), finding("medium", "c"), finding("critical", "a"), finding("high", "b")] } }));
  expect(findings.map((f) => f.title)).toEqual(["a", "b", "c"]);
  expect(more).toBe(3);
});

test("reads the real report it gave about Lakeside on 1 January 2027", () => {
  const read = readReport(receipt(real));
  expect(read).toMatchObject({ verdict: "DENIED", more: 3 });
  expect(read.findings[0]).toEqual({ severity: "critical", title: "Tells the assistant to buy or pay without the visitor's OK", where: "agent blood_finder, instructions" });
});

test("our own five sites are never sent to it", () => {
  for (const site of ["lakeside", "northgate", "eastside", "riverside", "register"]) expect(isOurs(`https://vision-blood-${site}.vercel.app/${site}_blood`)).toBe(true);
  expect(isOurs("http://localhost:8103/eastside_blood")).toBe(true);
  expect(isOurs(SITE)).toBe(false);
});

const hospital = readFileSync("agents/hospital.hocon", "utf8");
const agent = (name: string) => hospital.split('"name": ').find((part) => part.startsWith(`"${name}"`))!;

test("our agents no longer say the visitor agreed, and still send exactly the question shown", () => {
  expect(hospital).not.toMatch(/already agreed/i);
  expect(hospital).toContain("The page shows the visitor the exact question and the site it goes to, and sends it only when the visitor presses the button.");
  expect(hospital).toContain("Send exactly the question you were given, word for word, and nothing else.");
});

test("only the agent that checks sites can reach Agent Customs, never the one that searches", () => {
  expect(agent("site_checker")).toContain("<<customs>>");
  expect(agent("blood_finder")).not.toContain("<<customs>>");
  expect(agent("outside_reader")).not.toContain("<<customs>>");
});
