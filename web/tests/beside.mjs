// The whole emergency on one laptop: the hospital on the left, the blood bank's own site beside it, on the running
// sites (npm run dev:all -- --fake). Takes a picture at every step. It waits 45 seconds once: a place that does not call.
//   node tests/beside.mjs <folder> [the hospital's address] [width] [height]
import path from "node:path";
import { chromium } from "playwright-core";

const [out, site = "http://localhost:8101/?start", width = 1366, height = 768] = process.argv.slice(2);
// No permission for the microphone and no flag for sound: with both sides on one computer neither may be needed.
const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ viewport: { width: +width, height: +height } });
const page = await context.newPage();
page.setDefaultTimeout(15_000);
const said = [], rang = { alarm: 0, phone: 0, otherEnd: 0 };
const TONES = { 960: "alarm", 523: "phone", 425: "otherEnd" }; // panel.tsx and Desk.tsx; the city has other sounds of its own
let microphones = 0;
await context.exposeBinding("noted", (_, what) => {
  if (what === "microphone") microphones++;
  else if (TONES[what]) rang[TONES[what]]++;
});
await context.addInitScript(() => {
  const devices = navigator.mediaDevices;
  if (devices) devices.getUserMedia = () => { window.noted("microphone"); return Promise.reject(new Error("not in this test")); };
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...at) { if (this.context.state === "running") window.noted(this.frequency.value); return start.apply(this, at); };
});
page.on("console", (m) => ["error", "warning"].includes(m.type()) && said.push(m.text()));
page.on("pageerror", (e) => said.push(`PAGE ERROR ${e.message}`));

let n = 0;
const shot = async (what) => { n++; await page.waitForTimeout(1500); await page.screenshot({ path: path.join(out, `beside-${width}-${n}-${what}.jpg`), type: "jpeg", quality: 80 }); };
const bank = page.frameLocator(".beside iframe");
const press = (where, name) => where.getByRole("button", { name }).click();
const title = (where, name, more = {}) => where.getByRole("heading", { name }).waitFor(more);
const check = (ok, why) => { if (!ok) throw new Error(why); };
const host = async () => new URL(await page.locator(".beside iframe").getAttribute("src")).host;

try {
  await page.goto(site);
  await press(page, "Show the blood bank beside");
  await title(bank, "Ready to ring");
  check((await bank.locator("canvas").count()) === 0, "the bank's side loaded a city");
  const first = await host();
  await shot("ready");
  await press(page, "Find blood now");
  const pressed = Date.now();
  await title(bank, /needed now/);
  const pressToAlarm = (Date.now() - pressed) / 1000;
  await page.getByText("They’ll call you in a minute").waitFor();
  await shot("alarm");
  const share = await page.evaluate(() => document.querySelector(".band.good").offsetHeight / innerHeight);
  check(share <= 0.55, `the green panel takes ${Math.round(share * 100)}% of the height`);
  check(rang.alarm > 0, "the alarm made no sound");
  check(rang.phone === 0, "the hospital's phone rang along with the alarm");
  await press(bank, /^Call/);
  await title(page, "Eastside is calling");
  const alarms = rang.alarm;
  await shot("calling");
  check(rang.phone > 0, "the hospital's phone made no sound");
  check(rang.alarm === alarms && rang.otherEnd === 0, "both sides rang at once");
  await press(page, "Answer");
  for (const side of [page, bank]) {
    await side.getByRole("timer").waitFor();
    await side.getByText("Both sides are on this computer, so this call plays no sound.").waitFor();
  }
  await shot("talking");
  await press(bank, "Hang up");
  await press(bank, "We are bringing it");
  await title(page, /is on the way/);
  await shot("on-the-way");
  await press(page, "We received it");
  await title(bank, "Lakeside received it");
  await bank.getByText("The register has it").waitFor({ timeout: 25_000 });
  await shot("received");

  // Eastside has 2 units of A−, but nobody calls. Riverside has it too, so it is told next and must appear.
  await press(page, "New request");
  await page.getByRole("button", { name: "A−", exact: true }).click();
  const units = Number(await page.locator(".units output").innerText());
  if (units < 2) await press(page, "One more");
  await press(page, "Find blood now");
  await title(bank, /needed now/);
  check((await host()) === first, "the first place is not the one shown");
  await page.locator(`.beside iframe:not([src*="${first}"])`).waitFor({ timeout: 70_000 });
  await title(bank, /needed now/);
  const next = await host();
  await title(page, "Riverside is the nearest");
  await shot("next-place");
  await press(page, "Close");
  await title(page, "Riverside is the nearest"); // the emergency goes on
  await shot("closed");
  check(microphones === 0, "a microphone was asked for");
  console.log(JSON.stringify({ ok: true, pressToAlarm, share, first, next, rang, sideways: await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), said: [...new Set(said)] }));
} catch (e) {
  await shot("STUCK");
  console.log(JSON.stringify({ ok: false, why: e.message.slice(0, 400), microphones, rang, page: await page.locator("body").innerText(), bank: await bank.locator("body").innerText().catch(() => "no frame"), said }));
}
await browser.close();
