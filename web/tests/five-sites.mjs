// Builds all five sites, serves each on its own address, and opens pages in real Chrome.
import { spawn } from "node:child_process";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { buildAgentFiles, SITES } from "../scripts/agent-files.mjs";

export async function startFiveSites() {
  const out = await mkdtemp(path.join(os.tmpdir(), "blood-live-"));
  await Promise.all(SITES.map(async (site) => {
    await buildAgentFiles(site, "local", path.join(out, site));
    await writeFile(path.join(out, site, "index.html"), `<!doctype html><title>${site}</title><script type="module" src="say.js"></script>`);
    await cp("tests/say.js", path.join(out, site, "say.js"));
  }));
  const servers = SITES.map((site, i) => spawn(process.execPath, ["toolkit/scripts/serve_site.mjs", path.join(out, site), "--port", String(8101 + i), "--open-as", "localhost"], { stdio: "ignore" }));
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
      await rm(out, { recursive: true, force: true });
    },
  };
}

/** Runs one message on a site's own agent, as its page would, and reports what the runtime really did. */
export async function say(browser, site, message, approve = "all") {
  const page = await browser.newPage();
  try {
    await page.goto(`http://localhost:${8101 + SITES.indexOf(site)}/`);
    await page.waitForFunction(() => window.say);
    return await page.evaluate((job) => window.say(job), { message, approve });
  } finally {
    await page.close();
  }
}
