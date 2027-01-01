import { Bot, Database, RotateCcw, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { called, caption, latest, playback, type Move, type StampedMove, type Who } from "../agents/moves";
import { question } from "../agents/reply";
import { answersFor, PLACES, type Group, type PlaceId } from "../data/places";
import { count } from "./parts";
import "./agents.css";

export type View = "city" | "agents" | "log";
const VIEWS: [View, string][] = [["city", "City"], ["agents", "Agents"], ["log", "Log"]];

/** One switch with a mark that slides (Animate UI, Tabs). */
export function ViewSwitch({ view, onView }: { view: View; onView: (view: View) => void }) {
  return (
    <div className="views" role="tablist" aria-label="What to watch">
      {VIEWS.map(([v, name]) => <button key={v} role="tab" aria-selected={v === view} onClick={() => onView(v)}>{name}</button>)}
    </div>
  );
}

export interface AgentsProps {
  home: PlaceId;
  group: Group;
  units: number;
  /** Only what the agents really did, in order. */
  moves: StampedMove[];
  /** The search is over, so it can be watched again. */
  over: boolean;
  addresses: Partial<Record<PlaceId, string>>;
  /** An agent was pressed. */
  onAgent: (who: Who) => void;
}

/** Who talks to whom in a search. It draws the engine's own events and nothing else. */
export function Agents({ home, group, units, moves, over, addresses, onAgent }: AgentsProps) {
  const [shown, setShown] = useState<number | null>(null); // how far a replay is, or null when it follows the search
  const beams = useRef<SVGSVGElement>(null);
  const [[wide, high], setSize] = useState([0, 0]);
  useEffect(() => {
    if (!window.ResizeObserver) return;
    const watch = new ResizeObserver(([e]) => setSize([e!.contentRect.width, e!.contentRect.height]));
    watch.observe(beams.current!);
    return () => watch.disconnect();
  }, []);
  const seen = shown === null ? moves : moves.slice(0, shown);
  const now = latest(seen);
  const others = (Object.keys(addresses) as PlaceId[]).filter((id) => id !== home);
  const chosen = now.finder?.did === "chose" ? now.finder.words : undefined;

  useEffect(() => {
    if (shown === null) return;
    if (shown >= moves.length) { setShown(null); return; }
    const times = playback(moves);
    const next = setTimeout(() => setShown(shown + 1), times[shown]! - (shown ? times[shown - 1]! : 0));
    return () => clearTimeout(next);
  }, [shown, moves]);
  useEffect(() => { if (!moves.length) setShown(null); }, [moves]);

  const replied = (who: Who) => seen.filter((m) => m.who === who && m.did === "replied").at(-1);
  return (
    <section className="agents" aria-label="What the agents do">
      <div className="net">
        <div className="mine">
          <button className={`node ${busy(now.finder)}`} onClick={() => onAgent("finder")}>
            <span className="face"><Search size={24} aria-hidden="true" /></span>
            <span><strong>{PLACES[home].short}’s finder</strong><small>{now.finder ? <>Asks all {others.length}: “{question(group, units)}”</> : `Asks ${others.length} other agents`}</small></span>
          </button>
          <button className={`node ${busy(now[home])} ${replied(home)?.ok ? "has" : ""}`} onClick={() => onAgent(home)}>
            <span className="face"><Bot size={24} aria-hidden="true" /></span>
            <span><strong>{PLACES[home].short}’s storage agent</strong><small>{doing(now[home])}</small></span>
            <Database className="base" size={24} aria-hidden="true" />
          </button>
        </div>
        <svg className="beams" ref={beams} aria-hidden="true">
          {others.map((id, i) => <Beam key={id} wide={wide} from={high / 4} to={((i + 0.5) / others.length) * high} did={now[id]?.did} ok={replied(id)?.ok && now[id]?.did !== "refused"} best={isBest(id, chosen)} />)}
        </svg>
        <ul className="lanes">
          {others.map((id) => {
            const reply = replied(id);
            return (
              <li key={id}>
                <button className={`node ${busy(now[id])} ${reply?.ok && now[id]?.did !== "refused" ? "has" : ""} ${isBest(id, chosen) ? "best" : ""}`} onClick={() => onAgent(id)}>
                  <span className="face"><Bot size={24} aria-hidden="true" /></span>
                  <span><strong>{called(id)}’s agent</strong><small>{doing(now[id])}</small></span>
                  {reply && <Decrypted key={reply.words} text={reply.words!} />}
                  <Database className="base" size={24} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="telling">
        <p aria-live="polite">{caption(home, seen)}</p>
        {over && moves.length > 0 && shown === null && <button className="chip" onClick={() => setShown(0)}><RotateCcw size={19} aria-hidden="true" />Watch again slowly</button>}
        {shown !== null && <button className="chip" onClick={() => setShown(null)}><X size={19} aria-hidden="true" />Stop the replay</button>}
      </div>
    </section>
  );
}

const isBest = (site: PlaceId, chosen?: string) => chosen === PLACES[answersFor(site)].short;
const busy = (m?: Move) => (m && ["reading", "opening", "asked", "checking", "counted"].includes(m.did) ? `busy ${m.did}` : (m?.did ?? ""));

function doing(m?: Move): string {
  if (!m) return "Not asked yet";
  if (m.did === "replied") return inUnits(m.words!);
  if (m.did === "refused") return m.words!.replace(/^.*’s agent said/, "Said");
  if (m.did === "told_staff") return `Told its staff: “${m.words}”`;
  if (m.did === "told_register") return `Told the register: ${m.words}`;
  return { opening: "Its public file is being read", asked: "Got the question", reading: "Reading the question", checking: "Checking its own database", counted: "Writing its reply", silent: "No answer", chose: "" }[m.did];
}

function inUnits(line: string): string {
  const [, units, hours] = /STOCK .* (\d+) (\d+)$/i.exec(line) ?? [];
  if (!units) return line;
  return `Has ${+units ? count(+units) : "none"}, counted ${+hours! ? `${count(+hours!).replace("unit", "hour")} ago` : "just now"}`;
}

/** A pulse runs along the line while a message travels (Magic UI, Animated Beam). */
function Beam({ wide, from, to, did, ok, best }: { wide: number; from: number; to: number; did?: Move["did"]; ok?: boolean; best: boolean }) {
  const d = `M0,${from} C${wide * 0.45},${from} ${wide * 0.55},${to} ${wide},${to}`;
  const out = did === "opening" || did === "asked" || did === "reading", back = did === "replied" || did === "refused";
  return (
    <g className={best ? "best" : did === "refused" ? "refused" : ok ? "has" : ""}>
      <path className="wire" d={d} />
      {(out || back) && <path key={out ? "out" : "back"} className={`pulse ${out ? "out" : "back"}`} d={d} pathLength={1} />}
    </g>
  );
}

const SIGNS = "ABDEKNORST0123456789+-", STEP = 35;
/** The reply settles letter by letter (React Bits, Decrypted Text). */
function Decrypted({ text }: { text: string }) {
  const [clear, setClear] = useState(() => (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? text.length : 0));
  useEffect(() => {
    if (clear >= text.length) return;
    const next = setTimeout(() => setClear(clear + 1), STEP);
    return () => clearTimeout(next);
  }, [clear, text]);
  return <code aria-label={text}>{[...text].map((ch, i) => (i < clear || ch === " " ? ch : SIGNS[(i * 7 + clear * 5) % SIGNS.length])).join("")}</code>;
}
