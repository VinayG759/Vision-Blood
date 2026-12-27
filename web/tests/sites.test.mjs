import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildAgentFiles, SITES } from "../scripts/agent-files.mjs";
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
    const complaints = `${stdout}${stderr}`.split("\n").filter((l) => /error|warning/i.test(l) && !l.startsWith("WARNING: partner_rules differs"));
    expect(complaints).toEqual([]);
  }, 30_000);

  test("shares exactly the stock in the places list", async () => {
    const { checkStock } = await import(`file://${path.join(out, site, "bridge", "stock-action.js").replaceAll("\\", "/")}`);
    const place = site === "register" ? "hilltop" : site;
    for (const [group, units] of Object.entries(PLACES[place].stock)) {
      expect(checkStock({ group })).toEqual([{ place, name: PLACES[place].name, group, units, hoursSinceUpdate: 1 }]);
    }
  });

  test("lets any site read its stock, and nothing else", async () => {
    const { registerActions } = await import(`file://${path.join(out, site, "bridge", "bridge-actions.js").replaceAll("\\", "/")}`);
    const shared = [];
    registerActions({ register: (a) => shared.push(a) });
    expect(shared.map((a) => [a.name, a.effect, a.availability, a.callerOrigins])).toEqual([["check_stock", "read", "bridge", ["*"]]]);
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

test.each(HOSPITALS)("%s asks exactly the other four, and may contact no one else", async (site) => {
  const others = SITES.filter((s) => s !== site).map((s) => `http://localhost:${8101 + SITES.indexOf(s)}`);
  const { tools } = await network(site);
  const partners = tools.flatMap((a) => a.tools ?? []).filter((t) => t.startsWith("http"));
  expect(partners).toEqual(SITES.filter((s) => s !== site).map((s, i) => `${others[i]}/${s}_blood`));
  const manifest = await read(site, "agent-manifest.json");
  expect(manifest.allowed_peers).toEqual(others);
  expect(manifest.peer_policy.mode).toBe("closed");
});

test.each(SITES.filter((s) => !HOSPITALS.includes(s)))("%s asks no one", async (site) => {
  expect((await network(site)).tools.flatMap((a) => a.tools ?? []).filter((t) => t.startsWith("http"))).toEqual([]);
  expect((await read(site, "agent-manifest.json")).allowed_peers).toEqual([]);
});
