import type { FinderEngine } from "./finder";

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

export async function newEngine(): Promise<FinderEngine> {
  runtime = runtime.catch(load);
  const Engine = await runtime;
  return new Engine({ originUrl: location.origin, sandboxWorkerUrl: `${RUNTIME}/sandbox-worker.js` });
}

/** Typed words go to this site's own agent only. It may not ask other sites: that takes the button. */
export async function askOwnAgent(words: string): Promise<string> {
  const engine = await newEngine();
  engine.onConsent = async () => "decline";
  return (await engine.runTurn(words)).text;
}
