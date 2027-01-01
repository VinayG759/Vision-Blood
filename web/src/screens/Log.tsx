import { ArrowRight, Bot, BrainCircuit, Check, ChevronRight, Database, Download, FileText, LoaderCircle, Scale, Server, X, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { agentName, inOrder, totals, type Entry, type Kind } from "../agents/log";
import type { Who } from "../agents/moves";
import { PLACES, type PlaceId } from "../data/places";
import "./log.css";

const KINDS: [Kind, string, LucideIcon][] = [["agent", "Agent to agent", Bot], ["ai", "AI", BrainCircuit], ["database", "Database", Database], ["check", "Record checks", Scale], ["server", "Our server", Server]];
const ICONS = Object.fromEntries(KINDS.map(([kind, , icon]) => [kind, icon])) as Record<Kind, LucideIcon>;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export interface LogProps {
  home: PlaceId;
  log: Entry[];
  /** Only what this agent sent, got or did. */
  of: Who | null;
  onAll: () => void;
  addresses: Partial<Record<PlaceId, string>>;
}

/** Every request of the search and its answer, as they happen. Each row opens to the exact data. */
export function Log({ home, log, of, onAll, addresses }: LogProps) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const all = totals(log);
  const rows = inOrder(log.filter((e) => (!kind || e.kind === kind) && (!of || e.who === of || e.peer === of)));
  const site = of && addresses[of === "finder" ? home : of];
  return (
    <section className="agents log" aria-label="Every request and answer">
      <div className="log-bar">
        <p><strong>{all.requests}</strong> requests <strong>{all.ai}</strong> to the AI <strong>{all.tokens.toLocaleString("en-IN")}</strong> tokens <strong>{seconds(all.ms)}</strong> to the last answer{all.failed > 0 && <span className="failed"><strong>{all.failed}</strong> failed</span>}</p>
        <div className="kinds" role="group" aria-label="Show only">
          <button aria-pressed={!kind} onClick={() => setKind(null)}>All</button>
          {KINDS.map(([id, name, Icon]) => <button key={id} aria-pressed={id === kind} onClick={() => setKind(id)}><Icon size={17} aria-hidden="true" />{name}</button>)}
        </div>
        <button className="save" aria-label="Download the log" title="Download the log" disabled={!log.length} onClick={() => save(home, log)}><Download size={19} aria-hidden="true" /></button>
      </div>
      {of && <div className="log-of">
        <span>Only {agentName(of, home)}</span>
        <button onClick={onAll}><X size={17} aria-hidden="true" />Show everyone</button>
        {site && <a href={new URL("/agent-manifest.json", site).href} target="_blank" rel="noopener"><FileText size={17} aria-hidden="true" />Its public agent file</a>}
      </div>}
      {rows.length === 0 && <p className="log-none">{log.length ? "Nothing of this kind yet." : "Press Find blood now. Every request the agents send, and every answer, is listed here."}</p>}
      <ol>
        {rows.map(({ entry: e, depth }) => <Row key={e.id} entry={e} depth={depth} end={Math.max(1, all.ms)} open={open === e.id} onOpen={() => setOpen(open === e.id ? null : e.id)} />)}
      </ol>
    </section>
  );
}

function Row({ entry: e, depth, end, open, onOpen }: { entry: Entry; depth: number; end: number; open: boolean; onOpen: () => void }) {
  const Icon = ICONS[e.kind], State = { waiting: LoaderCircle, ok: Check, failed: X }[e.state];
  const left = (e.at / end) * 100, width = e.state === "waiting" ? 100 - left : ((e.took ?? 0) / end) * 100;
  return (
    <li className={e.state}>
      <button className="log-row" aria-expanded={open} onClick={onOpen}>
        <ChevronRight className="turn" size={16} aria-hidden="true" />
        <time>{seconds(e.at)}</time>
        <span className="who" style={{ paddingLeft: depth * 24 }}><Icon className={`kind of-${e.kind}`} size={18} aria-hidden="true" />{e.from}<ArrowRight className="to" size={14} aria-label="to" />{e.to}</span>
        <code className="what">{e.what}</code>
        <code className="result">{e.state === "waiting" ? "waiting" : e.result}</code>
        <State className="state" size={17} aria-label={e.state === "ok" ? "answered" : e.state} />
        <span className="took">{e.took === undefined ? "" : e.took < 100 ? `${Math.round(e.took)} ms` : seconds(e.took)}</span>
        <span className={`span of-${e.kind}`} aria-hidden="true"><i style={{ left: `${left}%`, width: `${width}%` }} /></span>
      </button>
      {open && <div className="log-data">
        {e.sent !== undefined && <Data name="Sent" value={e.sent} />}
        <Data name={e.sent === undefined ? "Received" : "Answer"} value={e.got ?? (e.state === "waiting" ? "Waiting for the answer." : "No content.")} />
      </div>}
    </li>
  );
}

const Data = ({ name, value }: { name: string; value: unknown }) => <div><strong>{name}</strong><pre tabIndex={0}>{typeof value === "string" ? value : JSON.stringify(value, null, 2)}</pre></div>;

function save(home: PlaceId, log: Entry[]) {
  const file = URL.createObjectURL(new Blob([JSON.stringify({ hospital: PLACES[home].name, note: "Made-up places and stock. Times are milliseconds since the press.", requests: log }, null, 2)], { type: "application/json" }));
  Object.assign(document.createElement("a"), { href: file, download: "vision-blood-log.json" }).click();
  URL.revokeObjectURL(file);
}
