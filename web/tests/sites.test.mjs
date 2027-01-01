import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { buildAgentFiles, SITES } from "../scripts/agent-files.mjs";
import { CUSTOMS } from "../src/agents/customs.ts";
import { PLACES } from "../src/data/places.ts";

const run = promisify(execFile);
const HOSPITALS = ["lakeside", "northgate"];
let out;
beforeAll(async () => {
  out = await mkdtemp(path.join(os.tmpdir(), "blood-sites-"));
  await Promise.all(SITES.map((site) => buildAgentFiles(site, "local", path.join(out, site))));
}, 60_000);
afterAll(() => rm(out, { recursive: true, force: true }));

const read = async (site, file) => JSON.parse(await readFile(path.join(out, site, file), "utf8"));
const network = (site) => read(site, `${site}_blood.network.json`);

describe.each(SITES)("%s", (site) => {
  test("passes the organisers' own build check", async () => {
    const { stdout, stderr } = await run(process.execPath, ["toolkit/scripts/build_network.mjs", path.join(out, site, `${site}_blood.hocon`),
      "--manifest", path.join(out, site, "agent-manifest.json"), "--check"]).catch((e) => e);
    // Our partner rules are shorter than the template's on purpose: the question is already agreed, word for word.
    // A hospital does ask the visitor for a link, on purpose: that is "Connect your own site".
    const meant = ["WARNING: partner_rules differs", ...(HOSPITALS.includes(site) ? ["WARNING: link_slots makes the chat ask"] : [])];
    const complaints = `${stdout}${stderr}`.split("\n").filter((l) => /error|warning/i.test(l) && !meant.some((m) => l.startsWith(m)));
    expect(complaints).toEqual([]);
  }, 30_000);

  test("reads its stock from its own database, for this visitor", async () => {
    const { stockAction } = await import(`file://${path.join(out, site, "bridge", "stock-action.js").replaceAll("\\", "/")}`);
    const place = site === "register" ? "hilltop" : site;
    const asked = [];
    vi.stubGlobal("fetch", async (url) => (asked.push(String(url)), Response.json({ place, units: 3 })));
    expect(await stockAction.execute({ group: "AB-" }, { slyData: { visit: "abc" } })).toEqual({ place, units: 3 });
    expect(asked).toEqual([`http://localhost:8790/api/stock/${place}?group=AB-&visit=abc`]);
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    await expect(stockAction.execute({ group: "AB-" }, { slyData: {} })).rejects.toThrow("cannot be read");
    vi.unstubAllGlobals();
  });

  test("tells the host which files other sites may read, and no others", async () => {
    const { headers } = JSON.parse(await readFile(path.join(out, site, "vercel.json"), "utf8"));
    const open = headers.filter((h) => h.headers.some((x) => x.key === "Access-Control-Allow-Origin")).map((h) => h.source);
    expect(open.sort()).toEqual(["/.well-known/(.*)", "/agent-manifest.json", "/agent-mcp.json", "/links.json", `/${site}_blood.network.json`].sort());
    const worker = headers.find((h) => h.source === "/runtime/sandbox-worker.js").headers[0];
    expect(worker).toEqual({ key: "Content-Security-Policy", value: "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'" });
  });

  test("has two agents, each with its own job", async () => {
    const agents = (await network(site)).tools.filter((a) => a.instructions);
    expect(agents.map((a) => a.name)).toEqual(HOSPITALS.includes(site) ? ["blood_finder", "storage_agent", "outside_reader", "site_checker"] : [`${site}_desk`, "alert_agent"]);
    expect(agents[0].tools).toContain(agents[1].name);
  });

  test("lets any site read its stock, and nothing else", async () => {
    const { registerActions } = await import(`file://${path.join(out, site, "bridge", "bridge-actions.js").replaceAll("\\", "/")}`);
    const shared = [];
    registerActions({ register: (a) => shared.push(a) });
    expect(shared.map((a) => [a.name, a.effect, a.availability, a.callerOrigins])).toEqual([["check_stock", "read", "bridge", ["*"]]]);
  });

  test("only a blood bank or the register can report a count, and only its own", async () => {
    const { registerActions } = await import(`file://${path.join(out, site, "site-actions.js").replaceAll("\\", "/")}`);
    const own = [], asked = [], heard = [];
    vi.stubGlobal("document", { documentElement: { dataset: { kind: PLACES[site].kind } } });
    vi.stubGlobal("window", { dispatchEvent: (e) => heard.push(e.detail) });
    registerActions({ register: (a) => own.push(a) });
    const action = own.find((a) => a.name === "report_count");
    const tools = (await network(site)).tools.flatMap((a) => a.tools ?? []);
    expect([Boolean(action), tools.includes("website_report_count")]).toEqual(HOSPITALS.includes(site) ? [false, false] : [true, true]);
    if (action) {
      const place = site === "register" ? "hilltop" : site, receipt = { place, group: "AB-", units: 1, minutesAgo: 0 };
      vi.stubGlobal("fetch", async (url, how) => (asked.push([how.method, String(url)]), Response.json(receipt)));
      expect(Object.keys(action.inputSchema.properties)).toEqual(["group"]); // the number is never the agent's to choose
      expect(await action.execute({ group: "AB-" }, { slyData: { visit: "abc" } })).toEqual(receipt);
      expect([asked, heard]).toEqual([[["POST", `http://localhost:8790/api/register/${place}?group=AB-&visit=abc`]], [receipt]]);
      vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
      await expect(action.execute({ group: "AB-" }, { slyData: { visit: "abc" } })).rejects.toThrow("did not get");
      await expect(action.execute({ group: "AB-" }, { slyData: {} })).rejects.toThrow("hospital");
      expect(heard).toHaveLength(1);
    }
    vi.unstubAllGlobals();
  });

  test("visitors need no key: the site pays, through our own server", async () => {
    const { llm_router } = await read(site, "agent-manifest.json");
    expect(llm_router).toEqual({ base_url: "http://localhost:8790/v1", publisher_funded: true, mock: false, byok_router: "https://api.otari.ai/api/v1" });
  });

  test("no published file holds a key", async () => {
    for (const f of await readdir(path.join(out, site), { recursive: true, withFileTypes: true })) {
      if (!f.isFile() || f.parentPath.includes("runtime")) continue;
      expect(await readFile(path.join(f.parentPath, f.name), "utf8"), f.name).not.toMatch(/otk_[A-Za-z0-9]{6}|sk-[A-Za-z0-9]{10}/);
    }
  });

  test("the runtime is the organisers' own, unchanged", async () => {
    for (const f of await readdir("toolkit/runtime", { recursive: true, withFileTypes: true })) {
      if (!f.isFile()) continue;
      const rel = path.relative("toolkit/runtime", path.join(f.parentPath, f.name));
      expect((await readFile(path.join(out, site, "runtime", rel))).equals(await readFile(path.join("toolkit/runtime", rel))), rel).toBe(true);
    }
  });
});

test.each(HOSPITALS)("%s asks exactly the other four, and only its site checker may also ask Agent Customs", async (site) => {
  const others = SITES.filter((s) => s !== site).map((s) => `http://localhost:${8101 + SITES.indexOf(s)}`);
  const { tools } = await network(site);
  const partners = tools.flatMap((a) => a.tools ?? []).filter((t) => t.startsWith("http"));
  expect(partners).toEqual([...SITES.filter((s) => s !== site).map((s, i) => `${others[i]}/${s}_blood`), CUSTOMS]);
  expect(tools.filter((a) => a.tools?.includes(CUSTOMS)).map((a) => a.name)).toEqual(["site_checker"]);
  const manifest = await read(site, "agent-manifest.json");
  expect(manifest.allowed_peers).toEqual([...others, new URL(CUSTOMS).origin]);
  expect(manifest.peer_policy.mode).toBe("closed");
});

test.each(SITES.filter((s) => !HOSPITALS.includes(s)))("%s asks no one", async (site) => {
  expect((await network(site)).tools.flatMap((a) => a.tools ?? []).filter((t) => t.startsWith("http"))).toEqual([]);
  expect((await read(site, "agent-manifest.json")).allowed_peers).toEqual([]);
});
