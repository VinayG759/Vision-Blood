import { answersFor, type Group, type PlaceId } from "../data/places";
import { decide, type Decision } from "./decide";
import { question, readStockLines, type Answer } from "./reply";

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

interface TraceEvent { kind: string; phase: string; status?: string; peerOrigin?: string; responsePreview?: string; tool?: string; resultPreview?: string }

const DECIDE_AFTER_MS = 25_000;
const NO_ONE_ANSWERED = "No agent answered.";

/**
 * One search, two agents at the same time: one asks the other places, one checks this hospital's own storage.
 * Plain code reads their answers and picks the nearest. Nobody is chosen until the own storage has answered.
 */
class Search {
  private answers = new Map<PlaceId, Answer>();
  private own: Answer | null = null;
  private skipped: PlaceId[] = [];
  private timedOut = false;
  private said = "waiting";
  private reason = NO_ONE_ANSWERED;
  private readonly timer: ReturnType<typeof setTimeout>;
  over = false;

  constructor(private home: PlaceId, private sites: Map<string, PlaceId>, private group: Group, private units: number, private on: (e: FinderEvent) => void) {
    this.timer = setTimeout(() => { this.timedOut = true; this.settle(); }, DECIDE_AFTER_MS);
  }

  /** The finder agent: asks every other place. */
  async askOthers(engine: FinderEngine): Promise<void> {
    if (this.over) return;
    const agreed = question(this.group, this.units);
    const notYetAsked = new Set(this.sites.keys());
    // One press agreed to these sites, this question, once each. Everything else is refused.
    engine.onConsent = async ({ peerOrigin, requestText }) => (requestText === agreed && notYetAsked.delete(peerOrigin) ? "allow" : "decline");
    engine.trace.addEventListener("event", (e) => this.hear((e as CustomEvent<TraceEvent>).detail));
    await engine.runTurn(`FIND: ${agreed}`).catch((e: Error) => { this.reason = e.message; });
    for (const site of this.sites.values()) if (!this.answers.has(answersFor(site))) this.record(silent(answersFor(site)));
    this.settle();
  }

  /** The storage agent: checks this hospital's own database. It contacts no one. */
  async checkOwn(engine: FinderEngine): Promise<void> {
    if (this.over) return;
    engine.onConsent = async () => "decline";
    engine.trace.addEventListener("event", (event) => {
      const e = (event as CustomEvent<TraceEvent>).detail;
      if (e.kind !== "tool" || e.phase !== "end" || e.tool !== "storage_agent") return;
      this.recordOwn(e.status === "error" ? silent(this.home) : readStockLines(this.home, this.group, this.units, e.resultPreview ?? "")[0]!);
    });
    await engine.runTurn(`OWN: ${question(this.group, this.units)}`).catch(() => {});
    if (!this.own) this.recordOwn(silent(this.home));
  }

  private hear(e: TraceEvent): void {
    const site = e.kind === "remote_call" && this.sites.get(e.peerOrigin ?? "");
    if (this.over || !site) return;
    if (e.phase === "start") this.on({ type: "asked", place: answersFor(site) });
    if (e.phase !== "end") return;
    if (e.status === "error") this.record(silent(answersFor(site)));
    else readStockLines(site, this.group, this.units, e.responsePreview ?? "").forEach((a) => this.record(a));
    this.settle();
  }

  private record(answer: Answer): void {
    if (this.over) return;
    this.answers.set(answer.place, answer);
    this.on({ type: "replied", answer });
  }

  private recordOwn(answer: Answer): void {
    if (this.over || this.own) return;
    this.own = answer;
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
  constructor(private makeEngine: () => Promise<FinderEngine>, private home: PlaceId, addresses: Partial<Record<PlaceId, string>>) {
    this.sites = new Map(Object.entries(addresses).filter(([site]) => site !== home).map(([site, url]) => [new URL(url).host, site as PlaceId]));
  }

  async search(group: Group, units: number, on: (e: FinderEvent) => void): Promise<void> {
    if (this.current) return;
    const search = (this.current = new Search(this.home, this.sites, group, units, on));
    try {
      const [others, own] = await Promise.all([this.makeEngine(), this.makeEngine()]);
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
