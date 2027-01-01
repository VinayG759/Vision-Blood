// Builds the page once, then makes the five sites from it, each with its own agent.
//   node scripts/build-sites.mjs <local|live>
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { PLACES } from "../src/data/places.ts";
import { addresses, buildAgentFiles, SITES } from "./agent-files.mjs";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const page = path.join(WEB, "dist", "page");
export const folder = (site) => path.join(WEB, "dist", "sites", site);

export async function buildSites(env) {
  await rm(path.join(WEB, "dist"), { recursive: true, force: true });
  const [at] = await Promise.all([addresses(env), build({ root: WEB, logLevel: "warn" })]);
  const html = await readFile(path.join(page, "index.html"), "utf8");
  await Promise.all(SITES.map(async (site) => {
    const out = folder(site);
    await cp(page, out, { recursive: true });
    const fill = {
      KIND: PLACES[site].kind,
      TITLE: site === "lakeside" ? "Vision Blood: finds the blood a hospital does not have" : `${PLACES[site].name} | Vision Blood`,
      ADDRESS: at[site],
      DESCRIPTION: PLACES[site].kind === "hospital" ? "In an emergency, one press asks the agents of every connected hospital and blood bank for blood at the same time. A demonstration with made-up places." : "Its agent tells hospitals how much blood it has. A demonstration with made-up places.",
      SITE: JSON.stringify({ site, switchboard: at.switchboard, addresses: Object.fromEntries(SITES.map((s) => [s, at[s]])) }),
    };
    await writeFile(path.join(out, "index.html"), html.replace(/%([A-Z]+)%/g, (_, key) => fill[key]));
    await buildAgentFiles(site, env, out);
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildSites(process.argv[2] ?? "local");
