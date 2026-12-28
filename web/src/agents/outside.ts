// Someone else's site with its own agent: check that it can be reached, ask it one question, read its reply.
// Nothing here goes near decide() or the emergency search. An outside site is never verified.
// @ts-expect-error the organisers' runtime has no types
import { ActionBridgeClient, sameOriginAsset } from "../../toolkit/runtime/action-transport.js";
// @ts-expect-error the organisers' runtime has no types
import { parseHocon } from "../../toolkit/runtime/hocon.js";
// @ts-expect-error the organisers' runtime has no types
import { AgentNetwork, validateNetwork } from "../../toolkit/runtime/kernel.js";
// @ts-expect-error the organisers' runtime has no types
import { RemoteRegistry, resolveUrl } from "../../toolkit/runtime/remote.js";

export type Problem = "bad_link" | "not_https" | "unreachable" | "no_manifest" | "many_networks" | "network_invalid" | "bridge_missing" | "bridge_silent";
/** One agent of a site. `url` is the address our agent asks. The words are the site's own. */
export interface OutsideSite { url: string; name: string; about: string }
export type Checked = ({ ok: true } & OutsideSite) | { ok: false; problem: Problem; detail: string; choices?: OutsideSite[] };

interface Manifest { brand?: string; networks: { name: string; hocon?: string; description?: string }[]; actions?: { version?: number; bridge?: string } }

class Trouble extends Error {
  constructor(readonly problem: Problem, detail: string, readonly choices?: OutsideSite[]) { super(detail); }
}

/** What is checked, in order. */
export const STEPS = ["Site opens", "Agent file found", "Agent is set up correctly", "Bridge page answers"];

/**
 * Reads the site's public files the way our agent will, and stops at the first thing that would break the call.
 * `passed` is told how many of STEPS are done.
 */
export async function checkSite(link: string, passed: (steps: number) => void = () => {}, bridge = bridgeAnswers): Promise<Checked> {
  try {
    const { folder, manifest, picked } = await findManifest(readLink(link));
    const agents = manifest.networks.map((n) => ({
      url: `${folder}/${encodeURIComponent(n.name)}`,
      name: short(manifest.networks.length === 1 ? manifest.brand || n.name : n.name, 60),
      about: short(n.description, 160),
    }));
    const at = picked ? manifest.networks.findIndex((n) => n.name === picked) : 0;
    if (!picked && agents.length > 1) throw new Trouble("many_networks", `This site has ${agents.length} agents.`, agents);
    passed(2);
    await checkNetwork(folder, manifest.networks[at]!);
    passed(3);
    await checkBridge(folder, manifest, bridge);
    passed(4);
    return { ok: true, ...agents[at]! };
  } catch (e) {
    if (!(e instanceof Trouble)) throw e;
    return { ok: false, problem: e.problem, detail: e.message, ...(e.choices && { choices: e.choices }) };
  }
}

const short = (words: unknown, most: number) => String(words ?? "").replace(/\s+/g, " ").trim().slice(0, most);

function readLink(link: string): URL {
  const typed = link.trim();
  const url = URL.canParse(typed) ? new URL(typed) : null;
  if (!url || !["http:", "https:"].includes(url.protocol)) throw new Trouble("bad_link", typed ? `“${short(typed, 80)}” is not a full web address.` : "The link is empty.");
  if (url.protocol === "http:" && !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Trouble("not_https", "This link starts with http://. A site needs https:// to be asked.");
  return url;
}

/** The link may be a home page, a page on it, the manifest itself, or one agent's own address. */
async function findManifest(url: URL): Promise<{ folder: string; manifest: Manifest; picked?: string }> {
  const parent = new URL("./", url).href.replace(/\/$/, "");
  const last: string = RemoteRegistry.decodedSegment(url.pathname.split("/").pop());
  const beside = await readManifest(parent);
  const picked = beside?.networks.find((n) => n.name === last)?.name;
  if (beside && picked) return { folder: parent, manifest: beside, picked };
  const inside = last && last !== "agent-manifest.json" ? `${parent}/${encodeURIComponent(last)}` : "";
  const below = inside && await readManifest(inside);
  if (below) return { folder: inside, manifest: below };
  if (beside) return { folder: parent, manifest: beside };
  throw new Trouble("no_manifest", `There is no agent-manifest.json that lists an agent at ${parent}/`);
}

async function readManifest(folder: string): Promise<Manifest | null> {
  const text = await read(`${folder}/agent-manifest.json`);
  try {
    const manifest = JSON.parse(text ?? "") as Manifest;
    return manifest.networks.some((n) => typeof n.name === "string" && n.name) ? manifest : null;
  } catch {
    return null; // many sites answer every address with their home page
  }
}

/** The text of a public file, or null when the site says it has none. */
async function read(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(10_000) });
    return response.ok ? await response.text() : null;
  } catch {
    throw new Trouble("unreachable", `We could not read ${url}. The site may be down, may not have this file, or may not let other sites read it.`);
  }
}

async function checkNetwork(folder: string, agent: Manifest["networks"][number]) {
  if (!agent.hocon) throw new Trouble("network_invalid", `The manifest names no file for the agent “${short(agent.name, 60)}”.`);
  const url = resolveUrl(folder, agent.hocon);
  const text = await read(url);
  if (text === null) throw new Trouble("network_invalid", `The agent’s file is missing: ${url}`);
  let errors: string[];
  try {
    errors = validateNetwork(new AgentNetwork(parseHocon(text), agent.name)).errors;
  } catch (e) {
    errors = [(e as Error).message];
  }
  if (errors.length) throw new Trouble("network_invalid", short(errors[0], 300));
}

async function checkBridge(folder: string, { actions }: Manifest, bridge: (url: string) => Promise<void>) {
  if (!actions) return; // no actions, so nothing needs a bridge
  if (actions.version !== 1) throw new Trouble("network_invalid", `actions.version in the manifest is ${short(JSON.stringify(actions.version), 20)}. It must be 1.`);
  let url: string;
  try {
    if (!actions.bridge) throw new Error("none");
    url = sameOriginAsset(folder, actions.bridge);
  } catch {
    throw new Trouble("bridge_missing", actions.bridge ? "actions.bridge in the manifest points to another site. It must be on the same one." : "The manifest has actions but no actions.bridge.");
  }
  await bridge(url).catch(() => { throw new Trouble("bridge_silent", `${url} did not answer in 10 seconds. It may not load the bridge script, or may not allow other sites to open it in a frame.`); });
}

/** Opens the bridge page in a hidden frame and asks what it offers, as our agent will. */
async function bridgeAnswers(url: string): Promise<void> {
  const client = new ActionBridgeClient(url);
  try {
    await client.connect();
    await client.request("catalog");
  } finally {
    client.dispose();
  }
}

export interface OutsideReply {
  /** Everything the site's agent wrote. */
  raw: string;
  status: "has" | "no" | "cannot_help" | "unclear" | "timed_out" | "failed";
  units?: number;
  quote?: string;
  seconds: number;
  /** Why there is no reply. */
  reason?: string;
}

/** The parts of the organisers' engine this uses. */
export interface OutsideEngine {
  trace: EventTarget;
  onConsent: ((ask: { kind: string; peerOrigin: string; requestText: string }) => Promise<"allow" | "decline">) | null;
  onLinkRequired: ((need: { reference: string }) => Promise<string | null>) | null;
  runtimeAllowedPeers: Set<string>;
  runTurn(message: string): Promise<{ text: string }>;
}

interface TraceEvent { id?: string; parent?: string; text?: string; kind: string; phase: string; status?: string; peerOrigin?: string; responsePreview?: string; error?: string }

export const MOST_LETTERS = 140;
const GIVE_UP_MS = 60_000;
const LINK = "outside_site";

/**
 * Asks one outside site one question. Needs a fresh engine: a used one remembers the last site.
 * `onRaw` gets the reply the moment it arrives, before our agent has read it.
 */
export async function askSite(engine: OutsideEngine, url: string, text: string, onRaw: (raw: string) => void = () => {}): Promise<OutsideReply> {
  const question = text.trim();
  if (!question || question.length > MOST_LETTERS) throw new Error(`The question must be 1 to ${MOST_LETTERS} characters.`);
  const { origin, host } = new URL(url);
  const start = performance.now();
  let raw = "", seconds = 0, reason = "", record: unknown, open = true, asked = false;

  let recorded = () => {};
  const done = new Promise<void>((resolve) => { recorded = resolve; });
  // The engine tells what each agent wrote, under the call it belongs to, just before that call ends.
  // The end of the call itself carries only the first 300 characters.
  const written = new Map<string | undefined, string | undefined>();
  const hear = (e: Event) => {
    const event = (e as CustomEvent<TraceEvent>).detail;
    if (event.kind === "agent_result") written.set(event.parent, event.text);
    if (event.peerOrigin !== host || event.phase !== "end") return;
    if (event.status === "error") reason = event.error ?? "";
    else if (event.kind === "remote_call" && !raw) {
      raw = written.get(event.id) || event.responsePreview || "";
      seconds = (performance.now() - start) / 1000;
      onRaw(raw);
    }
  };
  // Our reading counts only once there is a reply to have read.
  const note = (e: Event) => { if (raw) { record = (e as CustomEvent).detail; recorded(); } };

  forgetLink();
  engine.runtimeAllowedPeers.add(origin);
  engine.onLinkRequired = async () => (open ? url : null);
  engine.onConsent = async ({ kind, peerOrigin, requestText }) => {
    const agreed = open && !asked && kind === "network" && peerOrigin === host && requestText === question;
    asked ||= agreed;
    return agreed ? "allow" : "decline";
  };
  engine.trace.addEventListener("event", hear);
  window.addEventListener("record-reply", note);
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<"late">((resolve) => { timer = setTimeout(() => resolve("late"), GIVE_UP_MS); });
  try {
    const run = engine.runTurn(`OUTSIDE: ${question}`).then(() => {}, (e: Error) => { reason ||= e.message; });
    const ended = await Promise.race([run, done, late]);
    if (raw) return { raw, seconds, ...readRecord(record, raw) };
    return { raw, seconds: (performance.now() - start) / 1000, status: ended === "late" ? "timed_out" : "failed", reason: reason || "Our agent got no reply from this site." };
  } finally {
    clearTimeout(timer!);
    open = false;
    engine.runtimeAllowedPeers.delete(origin);
    engine.trace.removeEventListener("event", hear);
    window.removeEventListener("record-reply", note);
    forgetLink();
  }
}

/** The runtime writes a site's link to this browser's storage. An outside site is for one question only. */
function forgetLink() {
  try {
    for (const name of Object.keys(localStorage)) if (name.startsWith("nsdeploy-link-") && name.endsWith(`::${LINK}`)) localStorage.removeItem(name);
  } catch { /* storage is switched off, so nothing was written */ }
}

const plain = (words: string) => words.toLowerCase().replace(/[−–]/g, "-").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

/** Our agent's reading counts only if it can point to the words in the reply, and to the number for a yes. */
export function readRecord(record: unknown, raw: string): Pick<OutsideReply, "status" | "units" | "quote"> {
  const { status, units, quote } = (record ?? {}) as { status?: string; units?: number; quote?: string };
  const words = plain(String(quote ?? ""));
  if (!words || !plain(raw).includes(words)) return { status: "unclear" };
  if (status === "no" || status === "cannot_help") return { status, quote };
  const said = (words.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  return status === "has" && units && said.includes(units) ? { status, units, quote } : { status: "unclear" };
}
