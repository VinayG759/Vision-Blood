// Writes one site's agent files: its network, manifest, stock, bridge and the organisers' runtime.
//   node scripts/agent-files.mjs <site> <local|live> <folder>
import { execFile } from "node:child_process";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { CUSTOMS } from "../src/agents/customs.ts";
import { PLACES } from "../src/data/places.ts";

export const SITES = ["lakeside", "northgate", "eastside", "riverside", "register"];
const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = (...p) => path.join(WEB, ...p);
const text = async (file) => (await readFile(source("agents", file), "utf8")).trim();
const json = (value) => JSON.stringify(value, null, 2) + "\n";

export async function addresses(env) {
  const all = JSON.parse(await text("addresses.json"));
  if (!all[env]) throw new Error(`No "${env}" addresses in agents/addresses.json.`);
  return all[env];
}

/** What the host must send with each file, from "Static hosting" in the organisers' guide. */
function hosting(network) {
  const header = (key, value) => (source) => ({ source, headers: [{ key, value }] });
  const publicFile = header("Access-Control-Allow-Origin", "*");
  return {
    headers: [
      ...["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/agent-mcp.json", "/.well-known/(.*)"].map(publicFile),
      header("Content-Security-Policy", "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'")("/runtime/sandbox-worker.js"),
    ],
  };
}

export async function buildAgentFiles(site, env, out) {
  const at = await addresses(env);
  const me = PLACES[site];
  const hospital = me.kind === "hospital";
  const answersFor = PLACES[site === "register" ? "hilltop" : site];
  const partners = hospital ? SITES.filter((s) => s !== site) : [];
  const urls = partners.map((s) => `${at[s]}/${s}_blood`);
  const actions = hospital ? ["check_stock", "fill_request"] : ["check_stock", "report_count"];
  const description = {
    hospital: `Asks the other hospitals, the blood banks and the National Blood Register for blood in an emergency, and tells how much ${me.name} has.`,
    bank: `Tells how much of each blood group ${me.name} has in stock.`,
    register: "Tells how much of each blood group is in stock at Hilltop Blood Bank, which has no website of its own.",
  }[me.kind];

  const fill = {
    site, description, name: me.name, place: answersFor.id,
    holds: site === "register" ? "Hilltop Blood Bank, a bank with no website of its own, holds" : "it holds",
    rules: await text("shared-rules.txt"),
    stock_answer: await text("stock-answer.txt"),
    alert: await text("alert.txt"),
    customs: CUSTOMS,
    link_labels: JSON.stringify(Object.fromEntries([...partners.map((s, i) => [urls[i], PLACES[s].name]), ...(hospital ? [[CUSTOMS, "Agent Customs"]] : [])])),
    partner_tools: partners.map((s) => `${s}_blood`).join(", "),
    tools: JSON.stringify([...actions.map((a) => `website_${a}`), "storage_agent", ...urls, ...(hospital ? ["outside_reader", "site_checker"] : [])]),
  };
  const hocon = (await text(hospital ? "hospital.hocon" : "holder.hocon")).replace(/<<(\w+)>>/g, (_, key) => {
    if (!(key in fill)) throw new Error(`Nothing fills <<${key}>>.`);
    return fill[key];
  });

  const name = `${site}_blood`;
  const front = hospital ? "blood_finder" : `${site}_desk`;
  const manifest = {
    brand: me.name,
    networks: [{ name, front_man: front, hocon: `./${name}.network.json`, description, tags: ["agentified-website"], sample_queries: [] }],
    llm_router: { base_url: `${at.switchboard}/v1`, publisher_funded: true, mock: false, byok_router: "https://api.otari.ai/api/v1" },
    allowed_peers: [...partners.map((s) => at[s]), ...(hospital ? [CUSTOMS] : [])].map((url) => new URL(url).origin),
    peer_policy: { mode: "closed", deny_origins: [], note: hospital ? "Calls only the sites in allowed_peers, after the visitor agrees." : "Calls no other site." },
    agent_mcp: { protocol: "nsdeploy-agent-mcp/v1", network: name, front_man: front, available: false, reason: "This is a static bundle; a public MCP facade requires an application host." },
    theme: { primary: "#0b1f2e" },
    linking: { protocol: "nsdeploy-link/v1", exports: [{ network: name, front_man: front, aliases: [name, front], url: name }], imports: [], link_updates: { mode: "browser-local" } },
    deployment: { mode: "static", self_contained_runtime: true, browser_mock: false, direct_byok: true, direct_mcp_requires_cors: true, public_mcp_facade: false },
    actions: { version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: hospital ? [...actions, "record_reply"] : actions },
  };
  const { parseHocon } = await import("../toolkit/runtime/hocon.js");
  manifest.networks[0].sample_queries = parseHocon(hocon).metadata.sample_queries;

  await mkdir(path.join(out, "bridge"), { recursive: true });
  await cp(source("toolkit", "runtime"), path.join(out, "runtime"), { recursive: true });
  await Promise.all([
    writeFile(path.join(out, `${name}.hocon`), hocon + "\n"),
    writeFile(path.join(out, "agent-manifest.json"), json(manifest)),
    writeFile(path.join(out, "vercel.json"), json(hosting(name))),
    writeFile(path.join(out, "links.json"), json({ version: 1, networks: { [name]: {} } })),
    writeFile(path.join(out, "bridge", "stock.js"), `export const STOCK_AT = ${JSON.stringify(`${at.switchboard}/api/stock/${answersFor.id}`)};\n`),
    cp(source("agents", "stock-action.js"), path.join(out, "bridge", "stock-action.js")),
    cp(source("agents", "bridge-actions.js"), path.join(out, "bridge", "bridge-actions.js")),
    cp(source("agents", "site-actions.js"), path.join(out, "site-actions.js")),
  ]);
  // The organisers' own build writes the published network, the bridge page and the discovery files.
  const { stdout } = await promisify(execFile)(process.execPath, [source("toolkit", "scripts", "build_network.mjs"), path.join(out, `${name}.hocon`), "--manifest", path.join(out, "agent-manifest.json")])
    .catch((e) => { throw new Error(`${site}: ${e.stdout}${e.stderr}`); });
  return stdout;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await buildAgentFiles(process.argv[2], process.argv[3], path.resolve(process.argv[4])));
