import { Check, Clock, Droplet, LoaderCircle, X } from "lucide-react";
import { Fragment, useState, type FormEvent, type ReactNode } from "react";
import { inWords } from "../agents/reply";
import type { Group } from "../data/places";

export const minus = (group: Group) => group.replace("-", "−");
export const count = (n: number) => `${n} unit${n === 1 ? "" : "s"}`;

/** Words arrive one after another (React Bits, Blur Text). */
export function Words({ children, after = 0 }: { children: string; after?: number }) {
  return children.split(" ").map((w, i) => <Fragment key={`${w}${i}`}><span className="word" style={{ animationDelay: `${after + i * 0.07}s` }}>{w}</span>{" "}</Fragment>);
}

/** The blood group on an airport board (React Bits, Split Flap). */
export function Flaps({ group }: { group: Group }) {
  return (
    <span className="flaps" role="img" aria-label={minus(group)}>
      {[...minus(group)].map((ch, i) => <span key={i} aria-hidden="true" style={{ animationDelay: `${0.12 + i * 0.12}s` }}>{ch}</span>)}
    </span>
  );
}

export type Look = "wait" | "has" | "best" | "no" | "old";
export function Mark({ look, size = 32 }: { look: Look; size?: number }) {
  const Icon = { wait: LoaderCircle, has: Check, best: Check, no: X, old: Clock }[look];
  return <Icon size={size} strokeWidth={3} aria-hidden="true" className={look === "wait" ? "spin" : look === "old" ? "" : "draw"} />;
}

/** The product's name, and what every page must admit. */
export function Foot() {
  return <footer className="foot"><strong><Droplet size={18} aria-hidden="true" />Vision Blood</strong><span>Made-up places and stock</span></footer>;
}

/** Typed words go to this site's own agent, and its answer shows below. */
export function TypeIt({ say, label, example }: { say: (words: string) => Promise<string>; label: string; example: string }) {
  const [words, setWords] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!words.trim() || busy) return;
    setBusy(true);
    setReply("Reading it…");
    setReply(await say(words.trim()).then(inWords).catch((error: Error) => error.message));
    setBusy(false);
  }
  return (
    <form className="type" onSubmit={send}>
      <label>{label}<input type="text" data-agent-check="input" value={words} onChange={(e) => setWords(e.target.value)} placeholder={example} enterKeyHint="send" autoComplete="off" /></label>
      <p aria-live="polite">{reply}</p>
    </form>
  );
}

/** Option B: the city on top, one wide band below whose colour is the status. */
export function Band({ tone, title, line, sub, middle, actions, below }: { tone: "plain" | "good" | "act"; title: ReactNode; line?: ReactNode; sub?: ReactNode; middle?: ReactNode; actions?: ReactNode; below?: ReactNode }) {
  return (
    <main className={`band ${tone}`}>
      <div className="row">
        <div className="head" aria-live="polite">
          <h1>{title}</h1>
          {line && <p className="line">{line}</p>}
          {sub && <p className="sub">{sub}</p>}
        </div>
        {middle && <div className="middle">{middle}</div>}
        {actions && <div className="actions">{actions}</div>}
      </div>
      {below}
      <Foot />
    </main>
  );
}
