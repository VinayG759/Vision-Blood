// Watches one emergency in the Agents view, on a laptop and a phone-size page, and takes a picture of each part.
//   node tests/agents-view.mjs <folder> [address of Lakeside]
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";

const [out, start = "http://localhost:8101/?start"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
const said = [];
const open = async (viewport) => {
  const page = await (await browser.newContext({ viewport, permissions: ["microphone"] })).newPage();
  page.on("pageerror", (e) => said.push(`PAGE ERROR ${e.message}`));
  page.setDefaultTimeout(25_000);
  return page;
};
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.jpg`), type: "jpeg", quality: 85 });
const press = (page, name) => page.getByRole("button", { name }).click();
const must = (ok, what) => { if (!ok) throw new Error(what); };
const lane = (page, name) => page.locator(".lanes .node", { hasText: name });
/** Nothing in the view may be cut off or lie outside the page. */
const fits = async (page, where) => must(await page.evaluate(() => {
  const box = document.querySelector(".agents").getBoundingClientRect();
  return [...document.querySelectorAll(".agents .node, .telling")].every((e) => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= box.bottom + 1 && e.scrollHeight <= e.clientHeight + 2; });
}), `something is cut off: ${where}`);

const laptop = await open({ width: 1366, height: 768 }), bank = await open({ width: 390, height: 844 });
try {
  await laptop.goto(start);
  await press(laptop, "Connect a phone");
  await bank.goto(await laptop.getByRole("link", { name: "Open Eastside Blood Bank" }).getAttribute("href"));
  await press(bank, "Start shift");
  await press(laptop, "Back");
  await laptop.getByRole("tab", { name: "Agents" }).click();
  await laptop.waitForTimeout(500);
  await shot(laptop, "1-before");
  await fits(laptop, "before");
  await press(laptop, "Find blood now");
  await laptop.locator(".pulse.out").first().waitFor();
  await shot(laptop, "2-asked");
  await fits(laptop, "during");
  await laptop.locator(".lanes .best").waitFor();
  await laptop.waitForTimeout(900);
  await shot(laptop, "4-chosen");
  await lane(laptop, "Eastside").getByText("Told its staff").waitFor();
  await shot(laptop, "5-told-staff");
  await fits(laptop, "after");
  await lane(laptop, "Eastside").click();
  await laptop.getByText("Only Eastside’s agent").waitFor();
  await laptop.waitForTimeout(500);
  await shot(laptop, "6-one-agent");
  const manifest = await laptop.getByRole("link", { name: "Its public agent file" }).getAttribute("href");
  must((await laptop.request.get(manifest)).ok(), "the public agent file does not open");
  await press(laptop, "Show everyone");
  await laptop.waitForTimeout(500);
  await shot(laptop, "6-log");
  must(await laptop.locator(".log li").count() >= 20, "the log misses requests");
  must(await laptop.locator(".call").first().evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight), "the log pushes the Call button off the screen");
  await laptop.locator(".log-row", { hasText: "chat/completions" }).nth(1).click();
  await laptop.locator(".log-data").scrollIntoViewIfNeeded();
  await laptop.waitForTimeout(300);
  await shot(laptop, "6-log-open");
  await laptop.locator(".log-row[aria-expanded=true]").click();
  const [file] = await Promise.all([laptop.waitForEvent("download"), press(laptop, "Download the log")]);
  const text = await readFile(await file.path(), "utf8"), visit = new URL(laptop.url()).searchParams;
  must(!text.includes(visit.get("visit")) && !text.includes(visit.get("room")) && !/authorization|bearer|api_?key/i.test(text), "something private is in the log");
  must(JSON.parse(text).requests.filter((r) => r.kind === "ai").every((r) => r.sent.messages.length > 0 && r.state !== "failed"), "an AI request has no text");
  await writeFile(path.join(out, "log.json"), text);
  for (const [w, h] of [[1920, 1080], [1024, 768], [390, 844]]) {
    await laptop.setViewportSize({ width: w, height: h });
    await laptop.waitForTimeout(400);
    await shot(laptop, `6-log-${w}`);
    must(await laptop.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `the log is too wide at ${w}`);
  }
  await laptop.setViewportSize({ width: 1366, height: 768 });
  await laptop.getByRole("tab", { name: "Agents" }).click();
  await press(laptop, "Watch again slowly");
  await laptop.locator(".lanes .asked").first().waitFor();
  await shot(laptop, "7-replay");
  await laptop.locator(".lanes .checking").first().waitFor();
  await shot(laptop, "7-replay-checking");
  await press(laptop, "Stop the replay");
  for (const [w, h] of [[1920, 1080], [1024, 768], [800, 700], [390, 844]]) {
    await laptop.setViewportSize({ width: w, height: h });
    await laptop.waitForTimeout(500);
    await shot(laptop, `8-wide-${w}`);
    await fits(laptop, `${w} wide`);
  }
  await laptop.setViewportSize({ width: 1366, height: 768 });
  await press(bank, /^Call/);
  await press(laptop, "Answer");
  await Promise.all([laptop, bank].map((p) => p.getByRole("timer").waitFor()));
  await laptop.getByRole("tab", { name: "City" }).click();
  await laptop.locator(".on-call", { hasText: /^0:0[1-9]/ }).waitFor();
  await laptop.waitForTimeout(1800);
  await shot(laptop, "8-on-the-phone");
  await press(bank, "Hang up");
  await press(bank, "We are bringing it");
  const small = async (when) => must(await laptop.evaluate(() => document.querySelector(".band").getBoundingClientRect().height <= innerHeight * 0.55), `the panel covers the city: ${when}`);
  await laptop.getByRole("tab", { name: "City" }).click();
  for (const [w, h] of [[1536, 695], [1920, 1080], [1366, 768]]) { // the first is a full-screen browser on a 125% laptop
    await laptop.setViewportSize({ width: w, height: h });
    await laptop.waitForTimeout(700);
    await shot(laptop, `8-on-the-way-${w}`);
    await small(`on the way, ${w}`);
  }
  await press(laptop, "We received it");
  const sign = laptop.locator(".label", { hasText: "National Register" }).or(laptop.locator(".label", { hasText: "Register" })).first();
  await sign.getByText("is telling it").waitFor();
  await shot(laptop, "9-telling-the-register");
  await sign.getByText("just now").waitFor();
  await laptop.waitForTimeout(2200);
  await shot(laptop, "9-register-has-it");
  must(/AB−: 3 →/.test(await sign.innerText()), "the register's sign does not show the old and the new count");
  for (const [w, h] of [[1536, 695], [1920, 1080], [1024, 768], [390, 844], [1366, 768]]) {
    await laptop.setViewportSize({ width: w, height: h });
    await laptop.waitForTimeout(1200);
    await shot(laptop, `9-register-has-it-${w}`);
    if (w > 1024) await small(`register, ${w}`);
    if (w > 1024) must(await laptop.evaluate(() => { // the three signs of this moment are on the city, and none covers another
      const [a, b, c] = ["Register", "Eastside", "Lakeside"].map((name) => { const e = [...document.querySelectorAll(".label")].find((l) => l.querySelector("b").textContent.includes(name)); return Number(getComputedStyle(e).opacity) > 0.9 && e.getBoundingClientRect(); });
      const apart = (p, q) => p.right <= q.left + 1 || q.right <= p.left + 1 || p.bottom <= q.top + 1 || q.bottom <= p.top + 1;
      return a && b && c && apart(a, b) && apart(b, c) && apart(a, c);
    }), `a sign is missing or covers another: ${w}`);
  }
  await laptop.getByRole("tab", { name: "Agents" }).click();
  await lane(laptop, "Eastside").getByText("Told the register").waitFor();
  await laptop.waitForTimeout(600);
  await shot(laptop, "9-register");
  await laptop.getByRole("tab", { name: "Log" }).click();
  await laptop.locator(".log li", { hasText: "received" }).first().waitFor();
  await laptop.locator(".log li", { hasText: "told_register" }).waitFor();
  await laptop.locator(".log ol").evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await laptop.waitForTimeout(400);
  await shot(laptop, "9-log-end");
  await laptop.getByRole("tab", { name: "City" }).click();
  await laptop.waitForTimeout(1200);
  await shot(laptop, "10-city-again");
  must(said.length === 0, said.join("; "));
  console.log("ok");
} catch (e) {
  await shot(laptop, "STUCK").catch(() => {});
  await shot(bank, "STUCK-bank").catch(() => {});
  console.log("FAILED", e.message.slice(0, 400));
  process.exitCode = 1;
}
await browser.close();
