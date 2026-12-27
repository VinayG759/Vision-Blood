// Builds all five sites, serves each on its own address, and opens pages in real Chrome.
import { spawn } from "node:child_process";
import { cp, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { SITES } from "../scripts/agent-files.mjs";
import { buildSites, folder } from "../scripts/build-sites.mjs";

export async function startFiveSites() {
  await buildSites("local");
  await Promise.all(SITES.flatMap((site) => [
    writeFile(path.join(folder(site), "say.html"), `<!doctype html><title>${site}</title><script type="module" src="say.js"></script>`),
    cp("tests/say.js", path.join(folder(site), "say.js")),
  ]));
  const servers = SITES.map((site, i) => spawn(process.execPath, ["toolkit/scripts/serve_site.mjs", folder(site), "--port", String(8101 + i), "--open-as", "localhost"], { stdio: "ignore" }));
  for (let i = 0; i < SITES.length; i++) {
    for (let t = 0; ; t++) {
      if (await fetch(`http://localhost:${8101 + i}/agent-manifest.json`).then((r) => r.ok, () => false)) break;
      if (t > 60) throw new Error(`${SITES[i]} did not start.`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const browser = await chromium.launch({ channel: "chrome" });
  return {
    browser,
    async stop() {
      await browser.close();
      servers.forEach((s) => s.kill());
    },
  };
}

/** Runs one message on a site's own agent, as its page would, and reports what the runtime really did. */
export async function say(browser, site, message, approve = "all", visit) {
  const page = await browser.newPage();
  try {
    await page.goto(`http://localhost:${8101 + SITES.indexOf(site)}/say.html`);
    await page.waitForFunction(() => window.say);
    return await page.evaluate((job) => window.say(job), { message, approve, visit });
  } finally {
    await page.close();
  }
}
