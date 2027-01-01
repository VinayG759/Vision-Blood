// Agent Customs, another team's agent, inspects a visitor's site before we ask it anything.
// It gives an opinion. Whatever it says, an outside site is never verified, and the emergency search never comes here.
import addresses from "../../agents/addresses.json" with { type: "json" };
import type { OutsideEngine } from "./outside";

/** Its public address. The hospitals' agent files link to the same one. */
export const CUSTOMS = "https://montbaga.github.io/agent-customs/agent_customs";

const WARNS = { CLEARED: false, CONDITIONS: false, HOLD: true, DENIED: true, INVALID: true, RECALLED: true };
export type Verdict = keyof typeof WARNS;
export interface Finding { severity: string; title: string; where: string }
/** `could_not`: it answered, but could not inspect this site. `silent`: no answer we can read. */
export interface CustomsReport { verdict: Verdict | "could_not" | "silent"; findings: Finding[]; more: number }

const GIVE_UP_MS = 30_000;
const SHOWN = 3;
const SEVERITY = ["info", "low", "medium", "high", "critical"]; // an unknown one counts as the least
const nothing = (verdict: "could_not" | "silent"): CustomsReport => ({ verdict, findings: [], more: 0 });

/** Exactly what its agent is sent. The page shows these words before the press. */
export const customsQuestion = (url: string) => `Inspect ${url}`;

const ours = new Set(Object.values(addresses).flatMap((all) => Object.values(all)).map((url) => new URL(url).origin));
export const isOurs = (url: string) => ours.has(new URL(url).origin);

export const warns = ({ verdict }: CustomsReport) => verdict in WARNS && WARNS[verdict as Verdict];

interface TraceEvent { kind: string; phase: string; origin?: string; tool?: string; callId?: string; args?: { url?: string }; messages?: { role: string; content?: string | null; tool_call_id?: string }[] }

/** Needs a fresh engine. Plain code reads the report its own tool returned, not what any AI says about it. */
export async function askCustoms(engine: OutsideEngine, url: string, leave?: AbortSignal): Promise<CustomsReport> {
  const question = customsQuestion(url), { host } = new URL(CUSTOMS);
  let open = true, asked = false, timer: ReturnType<typeof setTimeout>;
  const inspections = new Set<string | undefined>();
  let stop: (report: CustomsReport) => void;
  const ended = new Promise<CustomsReport>((resolve) => { stop = resolve; });
  const hear = (e: Event) => {
    const event = (e as CustomEvent<TraceEvent>).detail;
    if (event.kind === "tool" && event.phase === "start" && event.origin === host && event.tool === "website_inspect_agent_network" && event.args?.url === url) inspections.add(event.callId);
    // The engine shortens what a tool returned. Its agent passes on all of it here.
    if (event.kind !== "ai_request") return;
    const report = event.messages?.find((m) => m.role === "tool" && inspections.has(m.tool_call_id));
    if (report) stop(readReport(report.content ?? ""));
  };
  const silent = () => stop(nothing("silent"));

  engine.onLinkRequired = async () => null;
  engine.onConsent = async ({ kind, peerOrigin, requestText }) => {
    const agreed = open && !leave?.aborted && !asked && kind === "network" && peerOrigin === host && requestText === question;
    asked ||= agreed;
    return agreed ? "allow" : "decline";
  };
  engine.trace.addEventListener("event", hear);
  leave?.addEventListener("abort", silent);
  timer = setTimeout(silent, GIVE_UP_MS);
  engine.runTurn(`CHECK: ${question}`).then(silent, silent);
  try {
    return await ended;
  } finally {
    open = false;
    clearTimeout(timer);
    engine.trace.removeEventListener("event", hear);
    leave?.removeEventListener("abort", silent);
  }
}

/** Its words are another site's text: they are cut short here, and only ever shown. */
export function readReport(content: string): CustomsReport {
  try {
    const { status, result } = JSON.parse(content);
    if (status !== "succeeded") return nothing("silent");
    if (result.ok === false || result.report.verdict === "UNREADABLE") return nothing("could_not");
    const { verdict, findings, moreFindings } = result.report;
    if (!Object.hasOwn(WARNS, verdict)) return nothing("silent");
    const all = (findings as Finding[]).map(({ severity, title, where }) => ({ severity: cut(severity, 20), title: cut(title, 140), where: cut(where, 80) })).sort((a, b) => SEVERITY.indexOf(b.severity) - SEVERITY.indexOf(a.severity));
    return { verdict, findings: all.slice(0, SHOWN), more: Math.max(0, all.length - SHOWN) + (Number(moreFindings) || 0) };
  } catch {
    return nothing("silent");
  }
}

const cut = (words: unknown, most: number) => String(words ?? "").replace(/\s+/g, " ").trim().slice(0, most);
