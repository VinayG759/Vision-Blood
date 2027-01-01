// Goes through "Connect your site" on our live hospital page for a list of real public agent sites.
//   node tests/live-outside.mjs <sites.json> <folder for results and pictures>
// sites.json is a list of { home }. These are other people's sites: each gets one question, and one more only if
// no reply came. A site that already has a result in the folder is never asked again.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const HOSPITAL = "https://vision-blood-lakeside.vercel.app/?start";
const [list, out] = process.argv.slice(2);
const file = path.join(out, "results.json");
const results = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const todo = JSON.parse(readFileSync(list, "utf8")).filter(({ home }) => !results[home]);
const browser = await chromium.launch({ channel: "chrome", args: ["--disable-gpu"] });

async function visit(home, viewport) {
  const page = await browser.newPage({ viewport });
  const errors = new Set();
  let calls = 0, recorded = null;
  page.on("pageerror", (e) => errors.add(e.message.slice(0, 200)));
  page.on("console", (m) => m.type() === "error" && errors.add(m.text().slice(0, 200)));
  page.on("request", (r) => {
    if (r.method() !== "POST" || !r.url().includes("/v1/chat/")) return;
    calls++;
    const call = JSON.parse(r.postData() ?? "{}").messages?.flatMap((m) => m.tool_calls ?? []).find((c) => c.function?.name === "website_record_reply");
    if (call) recorded = call.function.arguments;
  });
  const shot = (step) => page.screenshot({ path: path.join(out, `${new URL(home).host}${new URL(home).pathname}`.replace(/\W+/g, "-") + `${step}.jpg`), type: "jpeg", quality: 70, fullPage: true });
  const button = (name) => page.getByRole("button", { name });
  const title = () => page.locator("h1").innerText();
  const result = { width: viewport.width };
  try {
    await page.goto(HOSPITAL);
    await button("Connect your own site").click({ timeout: 30_000 });
    await page.getByLabel("Your site’s link").fill(home);
    const checked = Date.now();
    await button("Check my site").click();
    await button(/^(Ask|Check again|Use this one|Check my site)$/).waitFor({ timeout: 75_000 });
    result.checkSeconds = (Date.now() - checked) / 1000;
    if (await button("Use this one").isVisible()) {
      result.agents = await page.locator(".picks strong").allInnerTexts();
      await button("Use this one").click();
      await button(/^(Ask|Check again)$/).waitFor({ timeout: 75_000 });
    }
    if (!(await button("Ask").isVisible())) {
      result.title = await title();
      result.reason = await page.locator(".band").innerText();
      await shot("stopped");
      return result;
    }
    result.sentTo = await page.locator(".type .detail").first().innerText();
    let asked = Date.now();
    await button("Ask").click();
    // Agent Customs looks first. A warning waits for a press. Without one, the seconds include its check.
    await button(/^(Ask anyway|Ask something else|Try again)$/).waitFor({ timeout: 120_000 });
    if (await button("Ask anyway").isVisible()) {
      result.customs = await page.locator(".band .middle").innerText();
      await shot("warned");
      asked = Date.now();
      await button("Ask anyway").click();
    } else result.customs = await page.locator(".customs").innerText({ timeout: 500 }).catch(() => "");
    for (result.tries = 1; ; result.tries++) {
      await button(/^(Ask something else|Try again)$/).waitFor({ timeout: 90_000 });
      result.seconds = (Date.now() - asked) / 1000;
      if (result.tries === 2 || !(await button("Try again").isVisible())) break;
      result.firstTry = `${await title()} ${await page.locator(".sub").innerText()}`;
      asked = Date.now();
      await button("Try again").click();
    }
    result.title = await title();
    result.reason = await page.locator(".sub").innerText({ timeout: 500 }).catch(() => "");
    result.reply = await page.locator(".talk > p:not(.ours):not(.reading) span").innerText({ timeout: 5000 }).catch(() => "");
    result.reading = await page.locator(".reading").innerText({ timeout: 5000 }).catch(() => "");
    await page.waitForTimeout(700);
    result.sideways = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await shot("reply");
  } catch (e) {
    result.stuck = `${e.message.split("\n")[0]} | ${await title().catch(() => "no heading")}`;
    await shot("stuck").catch(() => {});
  } finally {
    Object.assign(result, { calls, recorded, errors: [...errors] });
    await page.close();
  }
  return result;
}

// Three at a time: one as on a laptop, two as on a phone, which has no 3D city and so needs little memory.
await Promise.all([{ width: 1366, height: 768 }, { width: 390, height: 844 }, { width: 390, height: 844 }].map(async (viewport) => {
  for (let site; (site = todo.shift()); ) {
    const result = (results[site.home] = await visit(site.home, viewport));
    writeFileSync(file, JSON.stringify(results, null, 1));
    console.log(JSON.stringify({ site: site.home, ...result }));
  }
}));
await browser.close();
