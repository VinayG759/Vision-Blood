import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { chromium } from "playwright-core";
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

test("the storage agent reads this hospital's own stock and contacts no one", async () => {
  const run = await say(sites.browser, "lakeside", `OWN: ${question("O+", 2)}`);
  expect(run.asked).toEqual([]);
  const [, reply] = run.helpers.find(([tool]) => tool === "storage_agent");
  expect(readStockLines("lakeside", "O+", 2, reply)[0]).toMatchObject({ status: "has", units: 12 });
}, 30_000);

test("the visitor's own copy of the stock is read at every site, and no AI sees which", async () => {
  model.stockAsked.length = 0;
  await say(sites.browser, "lakeside", `FIND: ${question("AB-", 2)}`, "all", "visit-7");
  await say(sites.browser, "lakeside", `OWN: ${question("AB-", 2)}`, "all", "visit-7");
  expect(model.stockAsked.map((u) => u.searchParams.get("visit"))).toEqual(Array(5).fill("visit-7"));
  expect(JSON.stringify(model.seen)).not.toContain("visit-7");
}, 30_000);

test.each(["eastside", "northgate"])("%s's second agent writes the alarm for its staff", async (site) => {
  const run = await say(sites.browser, site, "ALERT Lakeside Hospital, 4 km away, needs 2 units of AB-. We have 3 units.");
  const helper = site === "northgate" ? "storage_agent" : "alert_agent";
  expect(run.helpers.find(([tool]) => tool === helper)[1]).toContain("Lakeside Hospital needs 2 units of AB- and we have 3");
}, 30_000);

test("after a delivery a bank's own agent reports its count, and contacts no other site", async () => {
  model.reported.length = 0;
  const run = await say(sites.browser, "eastside", "REPORT: AB-", "all", "visit-9");
  expect(run.asked).toEqual([]);
  expect(model.reported.map((u) => u.pathname + u.search)).toEqual(["/api/register/eastside?group=AB-&visit=visit-9"]);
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

/** Opens a page and notes what it asks for and what has arrived, in order. `hold` never arrives. */
async function opened(address, { width = 1366, hold } = {}) {
  const page = await sites.browser.newPage({ viewport: { width, height: 768 } }), order = [];
  const what = (r) => /runtime|city|woff2/.exec(new URL(r.url()).pathname)?.[0].replace("woff2", "letters");
  page.on("request", (r) => what(r) && order.push(`asks ${what(r)}`));
  page.on("requestfinished", (r) => what(r) && order.push(`has ${what(r)}`));
  if (hold) await page.route(hold, () => {});
  await page.goto(address);
  const until = (word) => expect.poll(() => order.includes(word), { timeout: 10_000 }).toBe(true);
  return { page, order, until };
}

// Asked for all at once, the city, the letters and the 30 agent files made some connections break.
test.each(["8103/", "8101/?start"])("the agents' files are asked for only when the city has arrived: %s", async (at) => {
  const { page, order, until } = await opened(`http://localhost:${at}`);
  await until("has runtime");
  expect(order.indexOf("has city")).toBeGreaterThan(-1);
  expect(order.indexOf("asks runtime")).toBeGreaterThan(order.indexOf("has city"));
  await page.close();
}, 30_000);

test.each([["a phone", "8103/", 390], ["beside the hospital", "8103/?desk&beside", 460], ["beside, in a wide frame", "8103/?desk&beside", 1366], ["the landing page", "8101/", 1366]])("without a city the agents' files still come by themselves: %s", async (_, at, width) => {
  const { page, order, until } = await opened(`http://localhost:${at}`, { width });
  await until("has runtime");
  expect(order).not.toContain("asks city");
  const before = order.slice(0, order.indexOf("asks runtime")), times = (word) => before.filter((one) => one === word).length;
  expect(times("has letters")).toBeGreaterThan(0);
  expect(times("has letters")).toBe(times("asks letters"));
  await page.close();
}, 30_000);

test("a press before the city has arrived does not wait for it", async () => {
  const { page, order, until } = await opened("http://localhost:8101/?start", { hold: /assets\/city/ });
  await until("asks city");
  expect(order).not.toContain("asks runtime");
  await page.getByRole("button", { name: "Find blood now" }).click();
  await until("has runtime");
  await page.close();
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

/** The real page, used as a person would. */
async function onPage(use) {
  const page = await sites.browser.newPage({ viewport: { width: 1366, height: 768 } });
  try {
    await page.goto("http://localhost:8101/?start");
    await use(page);
  } finally {
    await page.close();
  }
}

test("your own site is asked through the page, and its own words are shown", () => onPage(async (page) => {
  await page.getByRole("button", { name: "Connect your own site" }).click();
  await page.getByLabel("Your site’s link").fill("http://localhost:8103/");
  await page.getByRole("button", { name: "Check my site" }).click();
  await page.getByRole("button", { name: /^Ask/ }).click({ timeout: 20_000 });
  await page.getByText(/It says 3 units/).waitFor({ timeout: 20_000 });
  expect(await page.locator("body").innerText()).toContain("STOCK eastside AB- 3 1");
  await page.locator(".label", { hasText: "not verified" }).waitFor({ timeout: 10_000 });
}), 60_000);

test("on the real page one press ends with the nearest place and its number", () => onPage(async (page) => {
  await page.getByRole("button", { name: "Find blood now" }).click();
  await page.getByRole("heading", { name: "Eastside is the nearest" }).waitFor({ timeout: 20_000 });
  expect(await page.getByRole("link", { name: "Call 000 555 0187" }).count()).toBe(1);
  await page.locator(".label.near", { hasText: "Eastside" }).waitFor({ timeout: 10_000 });
}), 40_000);

test("enough in its own storage ends the search with nobody else alarmed", () => onPage(async (page) => {
  await page.getByRole("button", { name: "O+", exact: true }).click();
  await page.getByRole("button", { name: "Find blood now" }).click();
  await page.getByRole("heading", { name: "You have it here" }).waitFor({ timeout: 20_000 });
}), 40_000);

test("a stock database that is down is never shown as none", () => onPage(async (page) => {
  await page.route("**/api/stock/lakeside*", (r) => r.fulfill({ status: 503, body: "" }));
  await page.getByRole("button", { name: "Find blood now" }).click();
  await page.getByRole("heading", { name: "Eastside is the nearest" }).waitFor({ timeout: 20_000 });
  expect(await page.getByRole("listitem").first().innerText()).toMatch(/Could not check/);
}), 40_000);

test("typed words fill the request through the site's own agent, and ask no one", () => onPage(async (page) => {
  await page.getByLabel("Or type it").fill("We need 3 units of B- now");
  await page.keyboard.press("Enter");
  await page.getByText("Check the request and press the button.").waitFor({ timeout: 20_000 });
  expect(await page.getByRole("button", { name: "B−", exact: true }).getAttribute("aria-pressed")).toBe("true");
  expect(await page.locator("output").innerText()).toBe("3");
  expect(await page.getByRole("button", { name: "Find blood now" }).count()).toBe(1);
}), 40_000);

test("with the AI service down the page says so and shows every number", () => onPage(async (page) => {
  await page.route("http://localhost:8790/**", (r) => r.abort());
  await page.getByRole("button", { name: "Find blood now" }).click();
  await page.getByRole("heading", { name: "The agents are not answering" }).waitFor({ timeout: 40_000 });
  expect(await page.locator(".phones a").count()).toBe(5);
}), 60_000);

test("a place whose site hangs is 'No answer', the next nearest is chosen, and no box pops up", () => onPage(async (page) => {
  await page.route("http://localhost:8103/bridge/**", () => {}); // never replies
  await page.getByRole("button", { name: "Find blood now" }).click();
  await page.getByRole("heading", { name: "Riverside is the nearest" }).waitFor({ timeout: 22_000 });
  expect(await page.getByRole("listitem").nth(1).innerText()).toMatch(/Eastside[\s\S]*No answer/);
  expect(await page.locator("dialog").count()).toBe(0);
}), 40_000);

test("the agent code is ready before the press", () => onPage(async (page) => {
  await page.waitForLoadState("networkidle");
  const loaded = await page.evaluate(() => performance.getEntriesByType("resource").some((r) => r.name.endsWith("/runtime/engine.js")));
  expect(loaded).toBe(true);
}), 20_000);

test("a computer with no graphics chip still searches at once, without the 3D", async () => {
  const slow = await chromium.launch({ channel: "chrome", args: ["--disable-gpu"] });
  try {
    const page = await slow.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto("http://localhost:8101/?start");
    await page.locator(".label.you").waitFor({ timeout: 10_000 });
    await page.getByRole("button", { name: "Find blood now" }).click({ timeout: 2_000 });
    await page.getByRole("heading", { name: "Eastside is the nearest" }).waitFor({ timeout: 10_000 });
    await page.locator(".no-3d .label.near", { hasText: "Eastside" }).waitFor({ timeout: 10_000 });
  } finally {
    await slow.close();
  }
}, 40_000);
