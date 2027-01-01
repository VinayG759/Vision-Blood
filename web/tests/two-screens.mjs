// The whole emergency on two screens: a hospital's laptop and a blood bank's phone, on the running sites
// (npm run dev:all -- --fake). Takes a picture of both at every step.
//   node tests/two-screens.mjs <folder> [the hospital's live address]
import path from "node:path";
import { chromium } from "playwright-core";

const [out, site = "http://localhost:8101/?start"] = process.argv.slice(2);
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
  await phone.getByText("Take out: O− bag").waitFor();
  for (const width of [1024, 1201, 1365, 1366, 360, 390]) {
    await phone.setViewportSize({ width, height: 844 });
    if (!(await phone.evaluate(() => [...document.querySelectorAll(".stock li")].every((e) => e.scrollWidth <= e.clientWidth)))) throw new Error(`a stock count is cut off at ${width}`);
  }
  await press(laptop, "Back");
  await laptop.waitForTimeout(10_000); // a shift starts long before an emergency, and the voice is made ready in its first seconds
  await press(laptop, "Find blood now");
  const pressed = Date.now();
  await title(phone, /needed now/);
  times.pressToAlarm = (Date.now() - pressed) / 1000;
  await laptop.getByText("They’ll call you in a minute").waitFor();
  await phone.locator(".agent").waitFor();
  await phone.getByRole("list", { name: "Give these bags first" }).getByText("expires in 4 days").waitFor();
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
  // The other ways it can go: nobody answers the call, a typed request comes late, the blood never arrives.
  await press(laptop, "Cancel request");
  await press(laptop, "Yes, cancel it");
  await press(phone, "Back to shift");
  await laptop.getByRole("button", { name: "A−", exact: true }).click(); // Lakeside has only one of these itself
  await press(laptop, "One more");
  await press(laptop, "Find blood now");
  await laptop.evaluate(() => window.dispatchEvent(new CustomEvent("fill-request", { detail: { group: "O-", units: 1 } })));
  await title(phone, /needed now/);
  await phone.getByText(/They need 2 units/).waitFor();
  await press(phone, /^Call/);
  await press(phone, "Hang up");
  await phone.getByRole("button", { name: "Stop the alarm" }).waitFor();
  await shot("not-answered");
  await press(phone, /^Call/);
  await press(laptop, "Answer");
  await Promise.all([laptop, phone].map((p) => p.getByRole("timer").waitFor()));
  await press(phone, "Hang up");
  await press(phone, "We are bringing it");
  await press(laptop, "It is not coming");
  await shot("not-coming");
  await press(laptop, "Stop this delivery");
  await title(phone, "You can stand down");
  await press(phone, "Back to shift");
  await phone.locator(".stock li", { hasText: /^A−\s*2$/ }).waitFor(); // both units are back
  await laptop.getByRole("button", { name: "Find blood now" }).waitFor();
  console.log(JSON.stringify({ ok: true, times, said }));
} catch (e) {
  await shot("STUCK");
  console.log(JSON.stringify({ ok: false, why: e.message.slice(0, 400), laptop: await laptop.locator("body").innerText(), phone: await phone.locator("body").innerText(), said }));
}
await browser.close();
