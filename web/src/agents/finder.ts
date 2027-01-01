import { answersFor, PLACES, type Group, type PlaceId } from "../data/places";
import { decide, type Decision } from "./decide";
import type { EngineEvent } from "./log";
import type { Did, Move } from "./moves";
import { checkClaim, question, readStockLines, refusal, stockLine, type Answer } from "./reply";

export type FinderEvent =
  | { type: "asked"; place: PlaceId }
  | { type: "replied"; answer: Answer }
  | { type: "decided"; decision: Decision }
  | { type: "failed"; reason: string };

/** The parts of the organisers' engine this uses. */
export interface FinderEngine {
  trace: EventTarget;
  onConsent: ((ask: { peerOrigin: string; requestText: string }) => Promise<"allow" | "decline">) | null;
  runTurn(message: string): Promise<{ text: string }>;
}

/** How many units a place's own record shows now. This is the record its staff see, not what its agent says. */
export type ReadRecord = (place: PlaceId, group: Group) => Promise<number>;

export const recordReader = (server: string, visit: () => string | undefined): ReadRecord => async (place, group) => {
  const at = new URL(`${server}/api/bags/${place}`);
  at.search = new URLSearchParams({ group, visit: visit() ?? "" }).toString();
  const reply = await fetch(at);
  if (!reply.ok) throw new Error("The record cannot be read right now.");
  return (await reply.json()).units;
};

/** In "Test: one bank lies" the agents carry this mark, and the server gives the bank's own agent a false number. */
export const visitFor = (visit?: string, liar?: PlaceId) => (visit && liar ? `${visit}~${liar}` : visit);

const DECIDE_AFTER_MS = 25_000;
const CHECK_WITHIN_MS = 1_500;
const CHECKS = { "tool start website_check_stock": "checking", "tool end website_check_stock": "counted" };
const NO_ONE_ANSWERED = "No agent answered.";

/**
 * One search, two agents at the same time: one asks the other places, one checks this hospital's own storage.
 * Plain code reads their answers and picks the nearest. Nobody is chosen until the own storage has answered.
 */
class Search {
  private answers = new Map<PlaceId, Answer>();
  /** Places whose claim is being compared with their record. Calling one ends its check with what is known. */
  private checking = new Map<PlaceId, () => void>();
  /** What each record showed at the press. */
  private before = new Map<PlaceId, number>();
  private own: Answer | null = null;
  private skipped: PlaceId[] = [];
  private timedOut = false;
  private said = "waiting";
  private reason = NO_ONE_ANSWERED;
  private readonly timer: ReturnType<typeof setTimeout>;
  over = false;

  constructor(private home: PlaceId, private sites: Map<string, PlaceId>, private group: Group, private units: number, private on: (e: FinderEvent) => void, private onMove: (m: Move) => void, private onEvent: (e: EngineEvent) => void, private readRecord: ReadRecord) {
    this.timer = setTimeout(() => {
      for (const finish of [...this.checking.values()]) finish(); // first, so that the nearest of them is still waited for
      this.timedOut = true;
      this.settle();
    }, DECIDE_AFTER_MS);
    for (const place of [...sites.values()].map(answersFor)) readRecord(place, group).then((units) => this.before.set(place, units), () => {});
  }

  /** The finder agent: asks every other place. */
  async askOthers(engine: FinderEngine): Promise<void> {
    if (this.over) return;
    const agreed = question(this.group, this.units);
    const notYetAsked = new Set(this.sites.keys());
    // One press agreed to these sites, this question, once each. Everything else is refused.
    engine.onConsent = async ({ peerOrigin, requestText }) => (requestText === agreed && notYetAsked.delete(peerOrigin) ? "allow" : "decline");
    engine.trace.addEventListener("event", (e) => this.hear((e as CustomEvent<EngineEvent>).detail));
    await engine.runTurn(`FIND: ${agreed}`).catch((e: Error) => { this.reason = e.message; });
    for (const site of this.sites.values()) if (!this.answers.has(answersFor(site)) && !this.checking.has(answersFor(site))) this.heard(silent(answersFor(site)));
    this.settle();
  }

  /** The storage agent: checks this hospital's own database. It contacts no one. */
  async checkOwn(engine: FinderEngine): Promise<void> {
    if (this.over) return;
    engine.onConsent = async () => "decline";
    engine.trace.addEventListener("event", (event) => {
      const e = (event as CustomEvent<EngineEvent>).detail;
      this.showOwn(e);
      if (e.kind !== "tool" || e.phase !== "end" || e.tool !== "storage_agent") return;
      this.recordOwn(e.status === "error" ? silent(this.home) : readStockLines(this.home, this.group, this.units, e.resultPreview ?? "")[0]!);
    });
    await engine.runTurn(`OWN: ${question(this.group, this.units)}`).catch(() => {});
    if (!this.own) this.recordOwn(silent(this.home));
  }

  /** Tells the Agents view what the engine says an agent is doing. The search itself does not depend on it. */
  private show(e: EngineEvent): void {
    if (this.over) return;
    const peer = this.sites.get(e.peerOrigin ?? e.origin ?? "");
    const step = `${e.kind} ${e.phase} ${e.tool ?? ""}`.trim();
    if (step === "agent start" && !peer) return this.onMove({ who: "finder", did: "reading" });
    const did = ({ "remote_fetch start": "opening", "remote_call start": "asked", "agent start": "reading", ...CHECKS } as Record<string, Did>)[step];
    if (peer && did) this.onMove({ who: peer, did });
  }

  private showOwn(e: EngineEvent): void {
    const did = ({ "tool start storage_agent": "asked", ...CHECKS } as Record<string, Did>)[`${e.kind} ${e.phase} ${e.tool ?? ""}`];
    if (did && !this.over) this.onMove({ who: this.home, did });
  }

  private showReply(who: PlaceId, { status, reply }: Answer): void {
    this.onMove(status === "failed" ? { who, did: "silent" } : { who, did: "replied", ok: status === "has", words: stockLine(reply) });
  }

  private hear(e: EngineEvent): void {
    this.show(e);
    const site = e.kind === "remote_call" && this.sites.get(e.peerOrigin ?? "");
    if (this.over || !site) return;
    if (e.phase === "start") this.on({ type: "asked", place: answersFor(site) });
    if (e.phase !== "end") return;
    if (e.status === "error") this.heard(silent(answersFor(site)));
    else readStockLines(site, this.group, this.units, e.responsePreview ?? "").forEach((a) => this.heard(a));
    this.settle();
  }

  /** A place that says it has enough counts only after its claim was checked. Nobody is told before that. */
  private heard(answer: Answer): void {
    if (this.over) return;
    this.showReply(this.siteOf(answer.place), answer);
    if (answer.status === "has") this.check(answer);
    else this.record(answer);
  }

  private siteOf(place: PlaceId): PlaceId {
    return [...this.sites.values()].find((site) => answersFor(site) === place)!;
  }

  private check(claim: Answer): void {
    const { place } = claim, start = Date.now();
    const finish = (now?: number) => {
      if (this.over || this.checking.get(place) !== finish) return;
      this.checking.delete(place);
      clearTimeout(late);
      const before = this.before.get(place), answer = checkClaim(claim, this.units, before, now);
      const verdict = answer.unchecked ? "unchecked" : answer.status === "refused" ? "refused" : answer.units < claim.units ? "changed" : "matches";
      const peerOrigin = [...this.sites].find(([, site]) => answersFor(site) === place)![0];
      this.onEvent({ kind: "record_check", phase: "end", id: `check-${place}`, peerOrigin, wall: start, durationMs: Date.now() - start, check: { place, group: this.group, said: claim.units, before, now, verdict } });
      if (verdict === "refused") this.onMove({ who: this.siteOf(place), did: "refused", ok: false, words: refusal(PLACES[place].short, answer) });
      this.record(answer);
      this.settle();
    };
    const late = setTimeout(finish, CHECK_WITHIN_MS);
    this.checking.set(place, finish);
    this.readRecord(place, this.group).then(finish, () => finish());
  }

  private record(answer: Answer): void {
    if (this.over) return;
    this.answers.set(answer.place, answer);
    this.on({ type: "replied", answer });
  }

  private recordOwn(answer: Answer): void {
    if (this.over || this.own) return;
    this.own = answer;
    this.showReply(this.home, answer);
    this.on({ type: "replied", answer });
    this.settle();
  }

  private decision(): Decision {
    if (this.own?.status === "has") return { state: "here", units: this.own.units };
    if (!this.own && !this.timedOut) return { state: "waiting" };
    const pending = [...this.sites.values()].filter((s) => !this.answers.has(answersFor(s)));
    return decide(this.home, [...this.answers.values()], pending, this.skipped, this.timedOut);
  }

  /** Tells the page when the outcome changes. Once a place is chosen, only skip() can change it. */
  private settle(): Decision {
    const decision = this.decision();
    const heardNothing = [...this.answers.values()].every((a) => a.status === "failed");
    const now = decision.state === "found" ? decision.place : decision.state === "none" && heardNothing ? "failed" : decision.state;
    if (this.over || now === this.said || decision.state === "waiting" || this.sites.size === 0 || this.chosen()) return decision;
    this.said = now;
    this.on(now === "failed" ? { type: "failed", reason: this.reason } : { type: "decided", decision });
    if (decision.state === "here") this.stop();
    return decision;
  }

  private chosen(): boolean {
    return this.answers.has(this.said as PlaceId);
  }

  skip(place: PlaceId): Decision {
    this.skipped.push(place);
    this.said = "waiting";
    return this.settle();
  }

  stop(): void {
    this.over = true;
    clearTimeout(this.timer);
  }
}

const silent = (place: PlaceId): Answer => ({ place, status: "failed", units: 0, reply: "" });

export class Finder {
  private current: Search | null = null;
  private readonly sites: Map<string, PlaceId>;

  /** `makeEngine` gives a fresh engine each time, so an old search can never speak into a new one. */
  constructor(private makeEngine: (liar?: PlaceId) => Promise<FinderEngine>, private home: PlaceId, addresses: Partial<Record<PlaceId, string>>, private readRecord: ReadRecord) {
    this.sites = new Map(Object.entries(addresses).filter(([site]) => site !== home).map(([site, url]) => [new URL(url).host, site as PlaceId]));
  }

  /** `liar`: the bank whose agent is given a false number in this one search, for the test. */
  async search(group: Group, units: number, on: (e: FinderEvent) => void, onMove: (m: Move) => void = () => {}, onEvent: (e: EngineEvent) => void = () => {}, liar?: PlaceId): Promise<void> {
    if (this.current) return;
    const search = (this.current = new Search(this.home, this.sites, group, units, on, onMove, onEvent, this.readRecord));
    try {
      const [others, own] = await Promise.all([this.makeEngine(liar), this.makeEngine(liar)]);
      for (const { trace } of [others, own]) trace.addEventListener("event", (e) => onEvent((e as CustomEvent<EngineEvent>).detail));
      await Promise.all([search.askOthers(others), search.checkOwn(own)]);
    } catch (e) {
      if (!search.over) on({ type: "failed", reason: (e as Error).message });
    }
  }

  next(skip: PlaceId): Decision {
    return this.current?.skip(skip) ?? { state: "none" };
  }

  cancel(): void {
    this.current?.stop();
    this.current = null;
  }
}
