// The real AI, on the running sites (npm run dev:all): every blood group from both hospitals, each reply checked
// against what the databases really hold. Costs a few cents.
//   node tests/real-agents.mjs [groups, such as AB-,O+]
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, ws: false }, logLevel: "error", appType: "custom" });
const { readStockLines, question } = await vite.ssrLoadModule("/src/agents/reply.ts");
const { answersFor } = await vite.ssrLoadModule("/src/data/places.ts");

const places = JSON.parse(readFileSync(new URL("../../switchboard/db/places.json", import.meta.url), "utf8"));
const groups = process.argv[2]?.split(",") ?? ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const jobs = groups.flatMap((g) => [["lakeside", 8101, g], ["northgate", 8102, g]]);
const browser = await chromium.launch({ channel: "chrome" });
const rows = [], bad = [];
let right = 0, wrong = 0, tokensIn = 0, tokensOut = 0;

/** One search as the page makes it: both agents at the same moment. */
const search = (page, q) => page.evaluate(async (q) => {
  const { Engine } = await import("/runtime/index.js");
  const start = performance.now(), since = () => (performance.now() - start) / 1000;
  const turn = async (message) => {
    const e = new Engine({ originUrl: location.origin, sandboxWorkerUrl: "/runtime/sandbox-worker.js" });
    const asked = [], replies = [], usage = [];
    e.onConsent = async (c) => (asked.push(c.requestText), "allow");
    e.trace.addEventListener("event", ({ detail: d }) => {
      if (d.phase !== "end") return;
      if (d.usage) usage.push(d.usage);
      if (d.kind === "remote_call") replies.push({ site: d.peerOrigin, text: d.responsePreview ?? "", error: d.error, at: since() });
      if (d.kind === "tool" && d.tool === "storage_agent") replies.push({ site: "own", text: d.resultPreview ?? "", error: d.error, at: since() });
    });
    const error = await e.runTurn(message).then(() => undefined, (x) => String(x.message));
    return { asked, replies, usage, error, ended: since() };
  };
  return Promise.all([turn(`FIND: ${q}`), turn(`OWN: ${q}`)]);
}, q);

const SITE = { 8101: "lakeside", 8102: "northgate", 8103: "eastside", 8104: "riverside", 8105: "register" };
await Promise.all([0, 1].map(async () => {
  for (let job; (job = jobs.shift()); ) {
    const [home, port, group] = job, q = question(group, 2);
    const page = await browser.newPage();
    await page.goto(`http://localhost:${port}/no-such-page`);
    const [others, own] = await search(page, q);
    await page.close();
    for (const u of [...others.usage, ...own.usage]) { tokensIn += u.prompt_tokens ?? 0; tokensOut += u.completion_tokens ?? 0; }
    if (others.asked.some((t) => t !== q)) bad.push(`${home} ${group}: changed the question: ${JSON.stringify(others.asked.find((t) => t !== q))}`);
    const expected = new Set([home, ...["northgate", "lakeside", "eastside", "riverside", "register"].filter((s) => s !== home)]);
    for (const r of [...others.replies, ...own.replies]) {
      const site = r.site === "own" ? home : SITE[r.site.split(":")[1]];
      const a = readStockLines(site, group, 2, r.text)[0], truth = places[answersFor(site)].bags[group].filter((days) => days >= 0).length;
      const good = !r.error && ["has", "no"].includes(a.status) && a.units === truth;
      good ? right++ : wrong++;
      if (!good) bad.push(`${home} ${group} ${site}: wanted ${truth}, got ${r.error ?? r.text.slice(0, 160)}`);
      expected.delete(site);
    }
    for (const site of expected) { wrong++; bad.push(`${home} ${group} ${site}: never answered. ${others.error ?? own.error ?? ""}`); }
    const at = [...others.replies, ...own.replies].map((r) => r.at);
    rows.push({ home, group, last: Math.max(...at), own: own.replies[0]?.at });
    console.log(home, group, "own", own.replies[0]?.at.toFixed(1), "others", others.replies.map((r) => r.at.toFixed(1)).join(" "));
  }
}));
await browser.close();
await vite.close();
const t = rows.map((r) => r.last).sort((a, b) => a - b);
console.log(`${right} right, ${wrong} wrong. Everyone answered in: median ${t[t.length >> 1].toFixed(1)} s, slowest ${t.at(-1).toFixed(1)} s. Tokens ${tokensIn} in, ${tokensOut} out, $${((tokensIn * 0.09 + tokensOut * 0.28) / 1e6).toFixed(4)}`);
bad.forEach((b) => console.log("BAD", b));
