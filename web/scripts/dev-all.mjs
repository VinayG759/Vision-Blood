// All five sites, the switchboard and every place's database on this computer. Stop with Ctrl+C.
//   npm run dev:all              the real AI service (needs credit)
//   npm run dev:all -- --fake    a stand-in AI, to work on the page without spending
import { spawn, spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { startFakeModel } from "../tests/fake-model.mjs";
import { addresses, SITES } from "./agent-files.mjs";
import { buildSites, folder } from "./build-sites.mjs";

const at = await addresses("local");
const port = (name) => new URL(at[name]).port;
const server = { cwd: "../switchboard", stdio: "inherit" };
const databases = (what) => spawnSync("uv", ["run", "python", "-m", "scripts.databases", what], server).status;
if (databases("local")) process.exit(1);
await buildSites("local");

const running = SITES.map((site) => spawn(process.execPath, ["toolkit/scripts/serve_site.mjs", folder(site), "--port", port(site), "--open-as", "localhost"], { stdio: ["ignore", "ignore", "inherit"] }));
const [, model] = /"model_name": "(.+?)"/.exec(await readFile("agents/hospital.hocon", "utf8")); // the server allows only this one
const fake = process.argv.includes("--fake") && { OTARI_API_KEY: "stand-in", OTARI_URL: "http://localhost:8791", LLM_MODEL: model };
if (fake) await startFakeModel(8791, 1200);
running.push(spawn("uv", ["run", ...(fake ? [] : ["--env-file", ".env"]), "--env-file", ".env.db", "uvicorn", "app.main:app", "--port", port("switchboard")], { ...server, env: { ...process.env, ...fake } }));
process.on("exit", () => {
  running.forEach((p) => p.kill());
  databases("stop");
});
process.on("SIGINT", () => process.exit());
process.on("SIGTERM", () => process.exit());
for (const site of SITES) console.log(`${site.padEnd(10)} ${at[site]}`);
