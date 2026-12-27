import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, test } from "vitest";
import { readStockLines, question } from "../src/agents/reply.ts";
import { decide } from "../src/agents/decide.ts";
import { startFakeModel } from "./fake-model.mjs";
import { SITES } from "../scripts/agent-files.mjs";
import { say, startFiveSites } from "./five-sites.mjs";

let model, sites;
beforeAll(async () => { [model, sites] = await Promise.all([startFakeModel(8790), startFiveSites()]); }, 60_000);
afterAll(async () => { await sites?.stop(); await model?.close(); });

const read = (run, group, units) => run.replies.flatMap((r) => readStockLines(r.network.replace("_blood", ""), group, units, r.reply ?? ""));

test("lakeside asks all four at once and Eastside is the nearest with AB-", async () => {
  const q = question("AB-", 2);
  const run = await say(sites.browser, "lakeside", `FIND: ${q}`);
  expect(run.error).toBeUndefined();
  expect(run.asked.map(([, text]) => text)).toEqual([q, q, q, q]);
  const answers = read(run, "AB-", 2);
  expect(answers.map((a) => [a.place, a.status, a.units]).sort()).toEqual([["eastside", "has", 3], ["hilltop", "has", 2], ["northgate", "no", 0], ["riverside", "has", 2]]);
  expect(decide("lakeside", answers, [], [], false)).toEqual({ state: "found", place: "eastside", units: 3, km: 4 });
}, 30_000);

test("northgate finds Riverside, so any hospital can ask", async () => {
  const answers = read(await say(sites.browser, "northgate", `FIND: ${question("AB-", 2)}`), "AB-", 2);
  expect(decide("northgate", answers, [], [], false)).toMatchObject({ state: "found", place: "riverside" });
}, 30_000);

test("a question the person did not agree to reaches no one", async () => {
  const run = await say(sites.browser, "lakeside", `FIND: ${question("AB-", 2)}`, "none");
  expect(run.asked).toHaveLength(4);
  expect(run.replies).toEqual([]);
}, 30_000);

test("no key ever leaves the browser", () => {
  expect(model.seen.length).toBeGreaterThan(0);
  expect(model.seen.every((s) => s.key === "")).toBe(true);
});

test("the question fits on the organisers' consent card", () => {
  for (const g of ["A+", "AB-"]) expect(question(g, 10).length).toBeLessThanOrEqual(140);
});

test.each(SITES)("the organisers' partner check accepts %s, asked from a stranger's site", async (site) => {
  const url = `http://localhost:${8101 + SITES.indexOf(site)}/${site}_blood`;
  const { stdout } = await promisify(execFile)(process.execPath, ["toolkit/scripts/check_partner.mjs", url, "--origin", "https://a-judge.example"]);
  expect(stdout).toMatch(/check_stock/);
  expect(stdout).not.toMatch(/ERROR/);
}, 30_000);
