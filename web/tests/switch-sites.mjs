// Goes from site to site by pressing buildings in the city, and by the list behind the site's name.
//   node tests/switch-sites.mjs <folder> [address of Lakeside]
import path from "node:path";
import { chromium } from "playwright-core";

const [out, start = "http://localhost:8101/?start"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const said = [];
const open = async (viewport) => {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => said.push(`PAGE ERROR ${e.message}`));
  return page;
};
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.jpg`), type: "jpeg", quality: 82 });
const must = (ok, what) => { if (!ok) throw new Error(what); };
const here = (page, name) => page.getByRole("button", { name: `${name}. See all sites` }).waitFor();
const settled = (page) => page.waitForTimeout(4000); // the camera arrives
/** Points at a building, a little below its name. */
async function point(page, short) {
  const name = await page.locator(".label", { hasText: short }).first().boundingBox();
  await page.mouse.move(name.x + name.width / 2, name.y + name.height + 26, { steps: 4 });
  await page.waitForTimeout(700);
  return page.locator(".label.over").innerText();
}

const page = await open({ width: 1366, height: 768 });
try {
  await page.goto(start);
  await here(page, "Lakeside Hospital");
  await page.waitForURL(/room=/);
  const room = new URL(page.url()).search;
  await settled(page);
  await shot(page, "1-city");
  must(/No website of its own/.test(await point(page, "Hilltop")), "Hilltop should say it has no website");
  must(/You are here/.test(await point(page, "Lakeside")), "Lakeside should say you are here");
  must(/Open its site/.test(await point(page, "Eastside")), "Eastside should offer its site");
  await shot(page, "2-pointing");
  await page.screenshot({ path: path.join(out, "2-close.png"), clip: { x: 560, y: 180, width: 380, height: 220 } });
  await page.mouse.down();
  await page.mouse.up();
  await here(page, "Eastside Blood Bank");
  must(new URL(page.url()).search === room, "the room should come along");
  await settled(page);
  await shot(page, "3-bank");
  must(/Open its site/.test(await point(page, "Northgate")), "Northgate should offer its site");
  await page.mouse.down();
  await page.mouse.up();
  await here(page, "Northgate Hospital");
  await page.getByRole("button", { name: /See all sites/ }).click();
  await page.waitForTimeout(600);
  await shot(page, "4-list");
  await page.getByRole("link", { name: /National Blood Register/ }).click();
  await here(page, "National Blood Register");
  await settled(page);
  await shot(page, "5-register");
  await page.getByRole("button", { name: "Start shift" }).click();
  await page.waitForTimeout(3000);
  must(await page.getByRole("button", { name: /See all sites/ }).count() === 0, "nobody leaves during a shift");
  await shot(page, "6-on-shift");
  await page.close();

  const phone = await open({ width: 390, height: 844 });
  await phone.goto(start);
  await phone.getByRole("button", { name: /See all sites/ }).click();
  await phone.waitForTimeout(600);
  await shot(phone, "7-phone");
  must(await phone.evaluate(() => [...document.querySelectorAll("header *, .band *")].every((e) => e.getBoundingClientRect().right <= innerWidth + 1)), "something runs off the phone screen");
  await phone.getByRole("link", { name: /Riverside/ }).click();
  await here(phone, "Riverside Blood Bank");
  await shot(phone, "8-phone-bank");
  must(said.length === 0, said.join("; "));
  console.log("ok");
} catch (e) {
  await shot(page, "STUCK").catch(() => {});
  console.log("FAILED", e.message);
  process.exitCode = 1;
}
await browser.close();
