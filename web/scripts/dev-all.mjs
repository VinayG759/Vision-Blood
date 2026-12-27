// All five sites and the switchboard on this computer. Stop with Ctrl+C.
//   npm run dev:all              the real AI service (needs credit)
//   npm run dev:all -- --fake    a stand-in AI, to work on the page without spending
import { spawn } from "node:child_process";
import { startFakeModel } from "../tests/fake-model.mjs";
import { addresses, SITES } from "./agent-files.mjs";
import { buildSites, folder } from "./build-sites.mjs";

const at = await addresses("local");
const port = (name) => new URL(at[name]).port;
await buildSites("local");

const running = SITES.map((site) => spawn(process.execPath, ["toolkit/scripts/serve_site.mjs", folder(site), "--port", port(site), "--open-as", "localhost"], { stdio: ["ignore", "ignore", "inherit"] }));
if (process.argv.includes("--fake")) await startFakeModel(Number(port("switchboard")), 1200);
else running.push(spawn("uv", ["run", "uvicorn", "app.main:app", "--port", port("switchboard"), "--env-file", ".env"], { cwd: "../switchboard", stdio: "inherit" }));
process.on("exit", () => running.forEach((p) => p.kill()));
process.on("SIGINT", () => process.exit());
process.on("SIGTERM", () => process.exit());
for (const site of SITES) console.log(`${site.padEnd(10)} ${at[site]}`);
