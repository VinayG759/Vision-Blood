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
