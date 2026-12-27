import { Check, Clock, LoaderCircle, X } from "lucide-react";
import { Fragment, type ReactNode } from "react";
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
      <p className="foot">Made-up places and stock</p>
    </main>
  );
}
