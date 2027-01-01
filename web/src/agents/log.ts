import { PLACES, type Group, type PlaceId } from "../data/places";
import { called, type Who } from "./moves";

export type Kind = "agent" | "ai" | "database" | "check" | "server";

/** One request and its answer. */
export interface Entry {
  id: string;
  /** The request that caused this one. */
  parent?: string;
  kind: Kind;
  /** The agent that made the request, and the one it went to. */
  who?: Who;
  peer?: Who;
  from: string;
  to: string;
  what: string;
  /** Milliseconds since the press, and how long the answer took. */
  at: number;
  took?: number;
  state: "waiting" | "ok" | "failed";
  result: string;
  sent?: unknown;
  got?: unknown;
  tokens?: number;
}

/** A message between this page and our own server. Most go one way, so only a request has `took`. */
export interface Wire { what: string; result: string; sent?: unknown; got?: unknown; ok: boolean; took?: number; peer?: PlaceId }

/** A place's claim compared with its own record. Undefined means the record could not be read. */
export interface Check { place: PlaceId; group: Group; said: number; before?: number; now?: number; verdict: "matches" | "changed" | "refused" | "unchecked" }

/** What the engine reports. Only the fields named here are ever read, so nothing else can reach the log. */
export interface EngineEvent {
  kind: string; phase: string; id?: string; parent?: string | null; wall?: number; durationMs?: number; status?: string; error?: string;
  origin?: string; peerOrigin?: string; agent?: string;
  tool?: string; toolKind?: string; callId?: string; args?: { request?: string }; resultPreview?: string;
  method?: string; url?: string; fetchedUrls?: Record<string, string | null>; requestPayload?: { user_message?: { text?: string } }; responsePreview?: string;
  model?: string; endpoint?: string; toolNames?: string[]; finishReason?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  messages?: Message[]; content?: string; toolCalls?: unknown[];
  /** Not the engine's: our own code compared a claim with a record. */
  check?: Check;
}
interface Message { role: string; content?: string | null; tool_call_id?: string }
interface Span { parent?: string; origin?: string; agent?: string }

/** Turns the engine's events of one search, and the messages with our server, into a list of requests. */
export class Recorder {
  private entries: Entry[] = [];
  private spans = new Map<string, Span>();
  private hosts: Map<string, PlaceId>;
  private toSend = new Map<string, Message[]>();
  private calls = new Map<string, string>(); // a tool call's own id -> its entry

  constructor(private home: PlaceId, addresses: Partial<Record<PlaceId, string>>, private pressedAt: number, private changed: (entries: Entry[]) => void) {
    this.hosts = new Map(Object.entries(addresses).map(([id, url]) => [new URL(url).host, id as PlaceId]));
  }

  hear(e: EngineEvent): void {
    if (e.kind === "ai_request") return this.aiRequest(e);
    if (e.kind === "ai_reply") return this.aiReply(e);
    if (e.check) return this.checked(e, e.check);
    if (e.phase === "start") this.start(e);
    if (e.phase === "end") this.end(e);
  }

  wire({ what, result, sent, got, ok, took, peer }: Wire, now = Date.now()): void {
    const page = `${PLACES[this.home].short}’s page`, [from, to] = sent ? [page, "Our server"] : ["Our server", page];
    this.add({ id: `w${this.entries.length}`, kind: "server", peer, from, to, what, at: now - (took ?? 0) - this.pressedAt, took, state: ok ? "ok" : "failed", result, sent, got });
  }

  /** Written first, so that the false number further down is never taken for a real one. */
  underTest(place: PlaceId, now = Date.now()): void {
    const { short } = PLACES[place];
    this.add({ id: "test", kind: "server", peer: place, from: `${PLACES[this.home].short}’s page`, to: "Our server", what: "Test: one bank lies", at: now - this.pressedAt, state: "ok", result: `${short} gets a false number`,
      sent: { test: `For this search only, the stock number our server gives to ${short}’s agent is false: 5 units too many. ${short}’s own record and every other place stay true.` } });
  }

  private checked(e: EngineEvent, { place, group, said, before, now, verdict }: Check): void {
    const record = now ?? before, page = `${PLACES[this.home].short}’s page`;
    const result = { matches: `Said ${said}, record shows ${record}: fine`, changed: `Said ${said}, record shows ${record} now and ${before} at the press: blood left`, refused: `Said ${said}, record shows ${record}: refused`, unchecked: `Said ${said}, record not read in time: not checked` }[verdict];
    this.add({ id: e.id!, kind: "check", peer: this.hosts.get(e.peerOrigin!), from: page, to: `${PLACES[place].short}’s own record`, what: `GET /api/bags/${place}`, at: e.wall! - this.pressedAt, took: e.durationMs,
      state: verdict === "unchecked" ? "failed" : "ok", result, sent: { place, group }, got: { agent_said: said, record_now: now ?? "not read", record_at_press: before ?? "not read", verdict, decided_by: "plain code" } });
  }

  private start(e: EngineEvent): void {
    this.spans.set(e.id!, { parent: e.parent ?? undefined, origin: e.origin, agent: e.agent });
    const request = this.describe(e);
    if (request) this.open(e, request);
  }

  private open(e: EngineEvent, request: Pick<Entry, "kind" | "to" | "what" | "peer" | "sent">): void {
    const who = this.owner(e);
    this.add({ id: e.id!, parent: this.cause(e.parent), who, from: agentName(who, this.home), at: (e.wall ?? Date.now()) - (e.durationMs ?? 0) - this.pressedAt, state: "waiting", result: "", ...request });
    if (e.callId) this.calls.set(e.callId, e.id!);
  }

  private describe(e: EngineEvent): Pick<Entry, "kind" | "to" | "what" | "peer" | "sent"> | undefined {
    const peer = this.hosts.get(e.peerOrigin ?? "");
    const site = peer ? called(peer) : e.peerOrigin ?? "";
    if (e.kind === "remote_fetch") return { kind: "agent", peer, to: `${site}’s site`, what: "GET /agent-manifest.json", sent: { GET: e.url } };
    if (e.kind === "remote_call") {
      const text = e.requestPayload?.user_message?.text ?? "";
      return { kind: "agent", peer, to: `${site}’s agent`, what: `“${text}”`, sent: { message: text, method: e.method } };
    }
    if (e.kind === "model_call") {
      const messages = this.toSend.get(e.parent!);
      return { kind: "ai", to: "AI model", what: `POST ${new URL(e.endpoint!).pathname}`, sent: { model: e.model, messages, tools: e.toolNames } };
    }
    if (e.kind !== "tool") return;
    if (e.tool === "storage_agent") return { kind: "agent", peer: this.home, to: agentName(this.home, this.home), what: `“${e.args?.request ?? ""}”`, sent: { message: e.args?.request } };
    if (e.tool === "website_check_stock") return { kind: "database", to: `${called(this.hosts.get(e.origin ?? "") ?? this.home)}’s database`, what: `check_stock ${JSON.stringify(e.args)}`, sent: e.args };
  }

  private end(e: EngineEvent): void {
    if (e.status === "error") return this.fail(e);
    const done = { state: "ok" as const, took: e.durationMs };
    if (e.kind === "remote_fetch") this.change(e.id!, { ...done, result: "ok", sent: { GET: Object.values(e.fetchedUrls ?? {}).filter(Boolean) } });
    if (e.kind === "remote_call") this.change(e.id!, { ...done, result: e.responsePreview ?? "", got: e.responsePreview });
    if (e.kind === "model_call") this.change(e.id!, { ...done, tokens: (e.usage?.prompt_tokens ?? 0) + (e.usage?.completion_tokens ?? 0), got: { finish_reason: e.finishReason, usage: e.usage } });
    if (e.kind === "tool") {
      const units = /"units":(\d+)/.exec(e.resultPreview ?? "")?.[1], text = /"text":"([^"]*)"/.exec(e.resultPreview ?? "")?.[1];
      this.change(e.id!, { ...done, result: units ? `${units} ${units === "1" ? "unit" : "units"}` : text ?? "ok", got: parsed(e.resultPreview) });
    }
  }

  private fail(e: EngineEvent): void {
    // A question that never left, such as one the page refused, has no other entry.
    if (e.kind === "tool" && e.toolKind === "remote network" && !this.entries.some((one) => this.isUnder(one.id, e.id!)))
      this.open(e, { kind: "agent", to: e.tool!, what: `“${e.args?.request ?? ""}”`, sent: { message: e.args?.request } });
    this.change(e.id!, { state: "failed", took: e.durationMs, result: e.error ?? "failed", got: { error: e.error } });
  }

  private aiRequest(e: EngineEvent): void {
    this.toSend.set(e.parent!, e.messages!);
    // The engine shortens what a tool returned. The agent passes on all of it here.
    for (const m of e.messages!) {
      const id = m.role === "tool" && this.calls.get(m.tool_call_id!);
      if (id) this.change(id, { got: parsed(m.content) });
    }
  }

  private aiReply(e: EngineEvent): void {
    const mine = this.entries.filter((one) => one.kind === "ai" && this.spans.get(one.id)?.parent === e.parent).at(-1);
    const tools = (e.toolCalls ?? []) as { name: string }[];
    if (mine) this.change(mine.id, { result: tools.length ? `Calls ${tools.map((t) => t.name).join(", ")}` : e.content ?? "", got: { content: e.content, tool_calls: tools, ...(mine.got as object) } });
  }

  private owner(e: EngineEvent): Who {
    const place = this.hosts.get(e.origin ?? "") ?? this.home;
    return place !== this.home || this.spans.get(e.parent ?? "")?.agent === "storage_agent" ? place : "finder";
  }

  private cause(id?: string | null): string | undefined {
    for (let at = id ?? undefined; at; at = this.spans.get(at)?.parent) if (this.entries.some((one) => one.id === at)) return at;
  }

  private isUnder(id: string, above: string): boolean {
    for (let at: string | undefined = id; at; at = this.spans.get(at)?.parent) if (at === above) return true;
    return false;
  }

  private add(entry: Entry): void { this.tell([...this.entries, entry]); }
  private change(id: string, more: Partial<Entry>): void { this.tell(this.entries.map((one) => (one.id === id ? { ...one, ...more } : one))); }
  private tell(entries: Entry[]): void { this.entries = entries; this.changed(entries); }
}

export const agentName = (who: Who, home: PlaceId) => (who === "finder" ? `${PLACES[home].short}’s finder` : who === home ? `${PLACES[home].short}’s storage agent` : `${called(who)}’s agent`);

function parsed(text?: string | null): unknown {
  try { return JSON.parse(text!); } catch { return text; }
}

/** By time, with everything one request caused right under it. */
export function inOrder(log: Entry[]): { entry: Entry; depth: number }[] {
  const here = new Set(log.map((e) => e.id));
  const under = (parent: string | undefined, depth: number): { entry: Entry; depth: number }[] =>
    log.filter((e) => (here.has(e.parent ?? "") ? e.parent : undefined) === parent).sort((a, b) => a.at - b.at).flatMap((entry) => [{ entry, depth }, ...under(entry.id, depth + 1)]);
  return under(undefined, 0);
}

export function totals(log: Entry[]) {
  return {
    requests: log.length,
    ai: log.filter((e) => e.kind === "ai").length,
    tokens: log.reduce((sum, e) => sum + (e.tokens ?? 0), 0),
    failed: log.filter((e) => e.state === "failed").length,
    ms: Math.max(0, ...log.filter((e) => e.kind !== "server").map((e) => e.at + (e.took ?? 0))),
  };
}
