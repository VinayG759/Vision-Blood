import { beforeEach, expect, test } from "vitest";
import { inOrder, Recorder, totals, type Entry } from "./log";

const HOSTS = { lakeside: "https://l.test", eastside: "https://e.test", register: "https://g.test" };
const Q = "Do you have 2 units of AB- blood now?";
let log: Entry[], recorder: Recorder;
beforeEach(() => { log = []; recorder = new Recorder("lakeside", HOSTS, 1000, (all) => { log = all; }); });
const hear = (phase: string, kind: string, id: string, more: object = {}, wall = 1000) => recorder.hear({ phase, kind, id, wall, ...more });
const row = (id: string) => log.find((e) => e.id === id)!;

/** The finder asks Eastside, whose agent asks the AI, reads its database and answers. */
function eastside() {
  hear("start", "agent", "a1", { origin: "l.test", agent: "blood_finder" });
  hear("start", "tool", "t1", { parent: "a1", origin: "l.test", tool: "eastside_blood", toolKind: "remote network" });
  hear("start", "remote_call", "c1", { parent: "t1", origin: "l.test", peerOrigin: "e.test", method: "fetch-and-run-locally", requestPayload: { user_message: { type: 2, text: Q }, sly_data: { visit: "SECRET" } } }, 2000);
  hear("start", "agent", "a2", { parent: "c1", origin: "e.test", agent: "eastside_desk" });
  hear("note", "ai_request", "", { parent: "a2", messages: [{ role: "user", content: Q }] });
  hear("start", "model_call", "m1", { parent: "a2", origin: "e.test", model: "deepseek/x", endpoint: "https://ai.test/v1/chat/completions", toolNames: ["website_check_stock"] }, 2100);
  hear("end", "model_call", "m1", { usage: { prompt_tokens: 1300, completion_tokens: 40 }, finishReason: "tool_calls", durationMs: 900 });
  hear("note", "ai_reply", "", { parent: "a2", content: "", toolCalls: [{ name: "website_check_stock", arguments: '{"group":"AB-"}' }] });
  hear("start", "tool", "d1", { parent: "a2", origin: "e.test", tool: "website_check_stock", callId: "k1", args: { group: "AB-" } }, 3000);
  hear("end", "tool", "d1", { status: "ok", durationMs: 120, resultPreview: '{"status":"succeeded","result":{"place":"eastside","units":3,"hou' });
}

test("a question to another agent, with the exact words both ways", () => {
  eastside();
  expect(row("c1")).toMatchObject({ kind: "agent", who: "finder", peer: "eastside", from: "Lakeside’s finder", to: "Eastside’s agent", what: `“${Q}”`, at: 1000, state: "waiting" });
  hear("end", "remote_call", "c1", { status: "ok", durationMs: 2900, responsePreview: "STOCK eastside AB- 3 0" });
  expect(row("c1")).toMatchObject({ state: "ok", took: 2900, result: "STOCK eastside AB- 3 0", got: "STOCK eastside AB- 3 0" });
});

test("an AI request shows the conversation sent, the tool it chose and the tokens", () => {
  eastside();
  expect(row("m1")).toMatchObject({ kind: "ai", who: "eastside", from: "Eastside’s agent", to: "AI model", what: "POST /v1/chat/completions", result: "Calls website_check_stock", took: 900, tokens: 1340 });
  expect(row("m1").sent).toEqual({ model: "deepseek/x", messages: [{ role: "user", content: Q }], tools: ["website_check_stock"] });
  expect(row("m1").got).toMatchObject({ content: "", tool_calls: [{ name: "website_check_stock", arguments: '{"group":"AB-"}' }], finish_reason: "tool_calls" });
});

test("a database read shows its count, and the full answer once the agent passes it on", () => {
  eastside();
  expect(row("d1")).toMatchObject({ kind: "database", who: "eastside", to: "Eastside’s database", what: 'check_stock {"group":"AB-"}', result: "3 units" });
  hear("note", "ai_request", "", { parent: "a2", messages: [{ role: "tool", tool_call_id: "k1", content: '{"status":"succeeded","result":{"place":"eastside","units":3,"hours":0}}' }] });
  expect(row("d1").got).toEqual({ status: "succeeded", result: { place: "eastside", units: 3, hours: 0 } });
});

test("what an agent did for a question stands under that question", () => {
  eastside();
  hear("start", "remote_fetch", "f1", { parent: "t1", origin: "l.test", peerOrigin: "g.test", url: "https://g.test/register_blood" }, 2050);
  expect(inOrder(log).map(({ entry, depth }) => `${depth} ${entry.id}`)).toEqual(["0 c1", "1 m1", "1 d1", "0 f1"]);
  expect(row("f1")).toMatchObject({ kind: "agent", peer: "register", to: "The register’s site", what: "GET /agent-manifest.json", state: "waiting" });
});

test("this hospital's own agent has its own name", () => {
  hear("start", "agent", "a1", { origin: "l.test", agent: "blood_finder" });
  hear("start", "tool", "s1", { parent: "a1", origin: "l.test", tool: "storage_agent", args: { request: Q } });
  hear("start", "agent", "a2", { parent: "s1", origin: "l.test", agent: "storage_agent" });
  hear("start", "model_call", "m1", { parent: "a2", origin: "l.test", endpoint: "https://ai.test/v1/chat/completions" });
  expect(row("s1")).toMatchObject({ kind: "agent", from: "Lakeside’s finder", to: "Lakeside’s storage agent", peer: "lakeside" });
  expect(row("m1")).toMatchObject({ who: "lakeside", from: "Lakeside’s storage agent" });
});

test("a failure and a refusal are both shown, with the reason", () => {
  eastside();
  hear("end", "remote_call", "c1", { status: "error", error: "This site did not connect.", durationMs: 50 });
  hear("end", "tool", "t1", { status: "error", error: "This site did not connect.", toolKind: "remote network" });
  expect(row("c1")).toMatchObject({ state: "failed", result: "This site did not connect." });
  expect(log.some((e) => e.id === "t1")).toBe(false); // the same failure is not told twice
  hear("start", "tool", "t2", { parent: "a1", origin: "l.test", tool: "outside_blood", toolKind: "remote network", args: { request: "Hi" } });
  hear("end", "tool", "t2", { parent: "a1", origin: "l.test", tool: "outside_blood", status: "error", error: "Declined", toolKind: "remote network", args: { request: "Hi" }, durationMs: 200 }, 4200);
  expect(row("t2")).toMatchObject({ kind: "agent", state: "failed", result: "Declined", what: "“Hi”", at: 3000, took: 200 });
});

test("messages with our own server, both ways", () => {
  recorder.wire({ what: "POST /api/rooms/…/requests", sent: { to: "eastside" }, got: { state: "sent" }, ok: true, result: "sent", took: 80, peer: "eastside" }, 5000);
  recorder.wire({ what: "WebSocket: state", got: { state: "alarm_on" }, ok: true, result: "alarm_on", peer: "eastside" }, 5200);
  expect(log.map((e) => [e.kind, e.from, e.to, e.what, e.result, e.at, e.took])).toEqual([
    ["server", "Lakeside’s page", "Our server", "POST /api/rooms/…/requests", "sent", 3920, 80],
    ["server", "Our server", "Lakeside’s page", "WebSocket: state", "alarm_on", 4200, undefined],
  ]);
});

test("no key and no private context can get into the log", () => {
  eastside();
  hear("start", "model_call", "m9", { parent: "a2", origin: "e.test", endpoint: "https://ai.test/v1/chat/completions?key=SECRET", apiKey: "SECRET", headers: { Authorization: "Bearer SECRET" }, keySource: "SECRET" });
  hear("end", "remote_call", "c1", { status: "ok", responsePreview: "STOCK eastside AB- 3 0", requestPayload: { sly_data: { visit: "SECRET" } } });
  expect(JSON.stringify(log)).not.toContain("SECRET");
});

test("the totals", () => {
  eastside();
  hear("end", "remote_call", "c1", { status: "ok", durationMs: 2900, responsePreview: "STOCK eastside AB- 3 0" });
  expect(totals(log)).toEqual({ requests: 3, ai: 1, tokens: 1340, failed: 0, ms: 3900 });
});

test("a claim compared with its record is a row of its own kind, and is no request to an agent", () => {
  const check = (id: string, more: object) => recorder.hear({ kind: "record_check", phase: "end", id, peerOrigin: "e.test", wall: 4000, durationMs: 80, check: { place: "eastside", group: "O-", said: 5, before: 0, now: 0, verdict: "refused", ...more } as never });
  check("check-1", {});
  expect(row("check-1")).toMatchObject({ kind: "check", peer: "eastside", from: "Lakeside’s page", to: "Eastside’s own record", what: "GET /api/bags/eastside", at: 3000, took: 80, state: "ok", result: "Said 5, record shows 0: refused",
    got: { agent_said: 5, record_now: 0, record_at_press: 0, verdict: "refused", decided_by: "plain code" } });
  check("check-2", { before: undefined, now: undefined, verdict: "unchecked" });
  expect(row("check-2")).toMatchObject({ state: "failed", result: "Said 5, record not read in time: not checked" });
});

test("a test says what is false in it, in the log itself", () => {
  recorder.underTest("eastside", 1000);
  expect(log).toEqual([expect.objectContaining({ kind: "server", peer: "eastside", at: 0, what: "Test: one bank lies", result: "Eastside gets a false number", state: "ok" })]);
  expect(JSON.stringify(log[0]!.sent)).toContain("Eastside’s own record and every other place stay true");
});
