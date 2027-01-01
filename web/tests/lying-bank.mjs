// "Test: one bank lies" with the real agents: Eastside's claim is refused, Riverside is told, and the next request is an ordinary one.
//   node tests/lying-bank.mjs <folder> [address of Lakeside]
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const [out, start = "http://localhost:8101/?start"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
const said = [];
const open = async (viewport) => {
  const page = await (await browser.newContext({ viewport, permissions: ["microphone"] })).newPage();
  page.on("pageerror", (e) => said.push(`PAGE ERROR ${e.message}`));
  page.setDefaultTimeout(30_000);
  return page;
};
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.jpg`), type: "jpeg", quality: 85 });
const press = (page, name) => page.getByRole("button", { name }).click();
const tab = (name) => laptop.getByRole("tab", { name }).click();
const must = (ok, what) => { if (!ok) throw new Error(what); };
const card = (name) => laptop.locator(".cards li", { hasText: name });
const sign = (name) => laptop.locator(".label", { has: laptop.locator("b", { hasText: name }) });
const marked = async (where) => must(await laptop.locator(".test-note").isVisible(), `nothing says it is a test: ${where}`);

const laptop = await open({ width: 1366, height: 768 }), riverside = await open({ width: 390, height: 844 }), eastside = await open({ width: 390, height: 844 });
try {
  await laptop.goto(start);
  await press(laptop, "Connect a phone");
  for (const [page, name] of [[riverside, "Riverside"], [eastside, "Eastside"]]) {
    await page.goto(await laptop.getByRole("link", { name: `Open ${name} Blood Bank` }).getAttribute("href"));
    await press(page, "Start shift");
  }
  await press(laptop, "Back");
  const lie = laptop.getByRole("switch", { name: "Test: one bank lies" });
  await lie.click();
  must(await lie.getAttribute("aria-checked") === "true", "the switch does not go on");
  await shot(laptop, "lie-1-switch");

  await press(laptop, "Find blood now");
  await laptop.locator(".cards .best", { hasText: "Riverside" }).waitFor();
  const refused = await card("Eastside").innerText();
  must(/Said 5 units\. Its record shows 0\. Refused\./.test(refused), `Eastside's card says: ${refused}`);
  await sign("Eastside").getByText("Said 5, its record shows 0. Refused").waitFor();
  await laptop.waitForTimeout(2500);
  await marked("city");
  await shot(laptop, "lie-2-city");
  await riverside.getByRole("button", { name: /^Call/ }).waitFor(); // its alarm rings
  must(await eastside.getByRole("button", { name: /^Call/ }).count() === 0, "Eastside was alarmed");
  await shot(eastside, "lie-2-eastside-quiet");

  await tab("Agents");
  await laptop.locator(".lanes .node.refused", { hasText: "Eastside" }).getByText("Said 5 units. Its own record shows 0. Refused.").waitFor();
  await marked("agents");
  await shot(laptop, "lie-3-agents");
  await tab("Log");
  await laptop.locator(".log li", { hasText: "Said 5, record shows 0: refused" }).waitFor();
  await laptop.locator(".log li", { hasText: "Test: one bank lies" }).waitFor();
  await marked("log");
  await shot(laptop, "lie-4-log");
  const [file] = await Promise.all([laptop.waitForEvent("download"), press(laptop, "Download the log")]);
  const text = await readFile(await file.path(), "utf8"), visit = new URL(laptop.url()).searchParams;
  must(visit.get("visit") && visit.get("room"), "the address has no visit or room to look for");
  must(!text.includes(visit.get("visit")) && !text.includes(visit.get("room")) && !/authorization|bearer|api_?key/i.test(text), "something private is in the log");
  await writeFile(path.join(out, "lie-log.json"), text);

  await tab("City");
  await press(riverside, /^Call/);
  await press(laptop, "Answer");
  await Promise.all([laptop, riverside].map((p) => p.getByRole("timer").waitFor()));
  await press(riverside, "Hang up");
  await press(riverside, "We are bringing it");
  await press(laptop, "We received it");
  await press(laptop, "See the receipt");
  const receipt = await laptop.getByRole("dialog").innerText();
  must(/This was a test: Eastside’s agent was given a false stock number/.test(receipt), "the receipt does not say it was a test");
  must(/refused/i.test(receipt), "the receipt does not show the refusal");
  await laptop.waitForTimeout(800); // it fades in
  await shot(laptop, "lie-5-receipt");
  await laptop.getByRole("dialog").getByRole("button", { name: "Back" }).click();

  // The next request is an ordinary one: Eastside's agent says what it has, and is chosen again.
  await press(laptop, "New request");
  must(await lie.getAttribute("aria-checked") === "false", "the test is still on for the next request");
  await laptop.getByRole("button", { name: "AB−", exact: true }).click();
  await press(laptop, "Find blood now");
  await laptop.locator(".cards .best", { hasText: "Eastside" }).getByText("Has 3 units").waitFor();
  must(await laptop.locator(".test-note").count() === 0, "an ordinary request says it is a test");
  await shot(laptop, "lie-6-ordinary");
  must(said.length === 0, said.join("; "));
  console.log("ok");
} catch (e) {
  await shot(laptop, "STUCK").catch(() => {});
  await shot(riverside, "STUCK-riverside").catch(() => {});
  await shot(eastside, "STUCK-eastside").catch(() => {});
  console.log("FAILED", e.message.slice(0, 400));
  process.exitCode = 1;
}
await browser.close();
