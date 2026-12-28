// The whole emergency on two screens: a hospital's laptop and a blood bank's phone, on the running sites
// (npm run dev:all -- --fake). Takes a picture of both at every step.
//   node tests/two-screens.mjs <folder> [the hospital's live address]
import path from "node:path";
import { chromium } from "playwright-core";

const [out, site = "http://localhost:8101/"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
const said = [], times = {};
const open = async (name, viewport, more = {}) => {
  const context = await browser.newContext({ viewport, permissions: ["microphone"], ...more });
  const page = await context.newPage();
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && said.push(`${name}: ${m.text()}`));
  page.on("pageerror", (e) => said.push(`${name}: PAGE ERROR ${e.message}`));
  page.setDefaultTimeout(15_000);
  return page;
};
let n = 0;
const shot = async (what) => {
  n++;
  await laptop.waitForTimeout(1500);
  await Promise.all([[laptop, "laptop"], [phone, "phone"]].map(([p, who]) => p.screenshot({ path: path.join(out, `two-${n}-${what}-${who}.jpg`), type: "jpeg", quality: 75 })));
};
const laptop = await open("laptop", { width: 1366, height: 768 });
const phone = await open("phone", { width: 390, height: 844 }, { isMobile: true, hasTouch: true });
const press = (page, name) => page.getByRole("button", { name }).click();
const title = (page, name) => page.getByRole("heading", { name }).waitFor();

try {
  await laptop.goto(site);
  await press(laptop, "Connect a phone");
  await phone.goto(await laptop.getByRole("link", { name: "Open Eastside Blood Bank" }).getAttribute("href"));
  const registerPage = await laptop.getByRole("link", { name: "Open National Blood Register" }).getAttribute("href");
  await shot("connect");
  await press(phone, "Start shift");
  await title(phone, "You are on shift");
  await press(laptop, "Back");
  await laptop.waitForTimeout(1500);
  await press(laptop, "Find blood now");
  const pressed = Date.now();
  await title(phone, /needed now/);
  times.pressToAlarm = (Date.now() - pressed) / 1000;
  await laptop.getByText("They’ll call you in a minute").waitFor();
  await phone.locator(".agent").waitFor();
  await shot("alarm");
  await press(phone, /^Call/);
  await title(laptop, "Eastside is calling");
  await shot("calling");
  await press(laptop, "Answer");
  await Promise.all([laptop, phone].map((p) => p.getByRole("timer").waitFor()));
  await shot("talking");
  await press(phone, "Hang up");
  await title(phone, "Did Lakeside say yes?");
  await press(phone, "We are bringing it");
  await title(laptop, /is on the way/);
  await shot("on-the-way");
  await press(laptop, "We received it");
  const received = Date.now();
  await phone.getByText("You have 1 unit of AB− left.").waitFor();
  await phone.getByText("The register has it").waitFor({ timeout: 25_000 });
  await phone.getByText(/^AB−: 1 unit, received at/).waitFor();
  times.receivedToRegister = (Date.now() - received) / 1000;
  times.record = (await laptop.getByRole("list", { name: "What happened" }).getByRole("listitem").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  await shot("received");
  await laptop.setViewportSize({ width: 390, height: 844 });
  await laptop.screenshot({ path: path.join(out, "record-phone.jpg"), type: "jpeg", quality: 75 });
  await laptop.setViewportSize({ width: 1366, height: 768 });
  for (const [who, viewport] of [["laptop", { width: 1366, height: 768 }], ["phone", { width: 390, height: 844 }]]) {
    const register = await open(`register ${who}`, viewport);
    await register.goto(registerPage);
    await register.locator("td.newer", { hasText: "just now" }).or(register.locator("td.newer", { hasText: "min ago" })).waitFor();
    times.registerRow = (await register.getByRole("row", { name: /^Eastside/ }).innerText()).replace(/\s+/g, " ");
    await register.waitForTimeout(1500);
    await register.screenshot({ path: path.join(out, `register-${who}.jpg`), type: "jpeg", quality: 75 });
    await register.context().close();
  }
  await press(laptop, "New request");
  await press(laptop, "Find blood now"); // the two units that just arrived are in its own storage now
  await title(laptop, "You have it here");
  await press(laptop, "Start again");
  await laptop.getByRole("button", { name: "O−", exact: true }).click();
  await press(laptop, "One less");
  await press(laptop, "Find blood now"); // nobody has Riverside's screen open
  await title(laptop, "Riverside is the nearest");
  await laptop.getByText("no one is at their screen").waitFor();
  await shot("second");
  console.log(JSON.stringify({ ok: true, times, said }));
} catch (e) {
  await shot("STUCK");
  console.log(JSON.stringify({ ok: false, why: e.message.slice(0, 400), laptop: await laptop.locator("body").innerText(), phone: await phone.locator("body").innerText(), said }));
}
await browser.close();
