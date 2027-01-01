// Uses the running sites as a person would and takes a picture of each step.
//   node tests/look.mjs <folder> <width> <height> [site] [group]
import path from "node:path";
import { chromium } from "playwright-core";

const [out, width, height, site = "lakeside", group = "AB−"] = process.argv.slice(2);
const port = { lakeside: 8101, northgate: 8102 }[site];
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: +width, height: +height } });
const said = [];
page.on("console", (m) => ["error", "warning"].includes(m.type()) && said.push(m.text()));
page.on("pageerror", (e) => said.push(`PAGE ERROR ${e.message}`));
const shot = (name) => page.screenshot({ path: path.join(out, `${site}-${width}-${name}.jpg`), type: "jpeg", quality: 80 });
const speed = () => page.evaluate(() => new Promise((done) => {
  let n = 0;
  const from = performance.now();
  requestAnimationFrame(function step(now) { n++; now - from > 3000 ? done(Math.round((n * 1000) / (now - from))) : requestAnimationFrame(step); });
}));

await page.goto(`http://localhost:${port}/?start`);
await page.waitForTimeout(3500);
await page.getByRole("button", { name: group, exact: true }).click();
await shot("1-ask");
await page.getByRole("button", { name: "Find blood now" }).click();
const pressed = Date.now();
await page.waitForTimeout(2600);
await shot("2-asking");
const fps = await speed();
await page.locator(".good, .act").waitFor();
const seconds = (Date.now() - pressed) / 1000;
await page.waitForTimeout(3000);
await shot("3-result");
console.log(JSON.stringify({ site, width, group, title: await page.locator("h1").innerText(), sideways: await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), fps, seconds, said: [...new Set(said)].slice(0, 6) }));
await browser.close();
