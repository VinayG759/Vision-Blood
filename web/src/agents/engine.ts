import type { Group, PlaceId } from "../data/places";
import type { FinderEngine } from "./finder";
import { savedKey } from "./key";
import type { OutsideEngine } from "./outside";

/** The organisers' runtime is served next to the page, unbundled, exactly as they publish it.
 *  It is fetched when the page opens, so the press in an emergency does not wait for it. */
const RUNTIME = "/runtime";
let runtime = load();
runtime.catch(() => {}); // newEngine tries again and reports it

async function load() {
  const [{ Engine }, { setActionWindowPrompt }] = await Promise.all([
    import(/* @vite-ignore */ `${RUNTIME}/index.js`),
    import(/* @vite-ignore */ `${RUNTIME}/action-transport.js`),
  ]);
  // When a site does not connect, the runtime offers to open it in a window. We only ever read stock,
  // so that site simply did not answer, and the search goes on.
  setActionWindowPrompt(async () => { throw new Error("This site did not connect."); });
  return Engine;
}

/** `visit` says whose copy of the stock the agents read. It travels as private context, so no AI sees it. */
export async function newEngine(visit?: string): Promise<FinderEngine & OutsideEngine> {
  runtime = runtime.catch(load);
  const Engine = await runtime;
  const own = savedKey();
  const engine = new Engine({ originUrl: location.origin, sandboxWorkerUrl: `${RUNTIME}/sandbox-worker.js`, byokKey: own?.key, routerOverride: own?.router, modelOverride: own?.model });
  if (visit) engine.keepSlyData({ visit });
  return engine;
}

/** Typed words go to this site's own agent only. It may not ask other sites: that takes the button. */
export async function askOwnAgent(words: string, visit?: string): Promise<string> {
  const engine = await newEngine(visit);
  engine.onConsent = async () => "decline";
  return (await engine.runTurn(words)).text;
}

/** One line of the register: what a bank last told it, and how long ago. */
export interface Count { place: PlaceId; group: Group; units: number; minutesAgo: number }

const REPORT_WAIT = 20_000;

/** This site's own agent tells the register the new count. Only the register's receipt counts as done, never the agent's words. */
export async function reportCount(group: Group, visit?: string): Promise<Count> {
  const over = new AbortController();
  try {
    return await new Promise<Count>((done, fail) => {
      const missed = () => fail(new Error("The register did not get this count."));
      addEventListener("count-reported", (e) => { const receipt = (e as CustomEvent<Count>).detail; if (receipt.group === group) done(receipt); }, { signal: over.signal });
      const late = setTimeout(missed, REPORT_WAIT);
      over.signal.addEventListener("abort", () => clearTimeout(late));
      askOwnAgent(`REPORT: ${group}`, visit).then(missed, missed);
    });
  } finally { over.abort(); }
}
