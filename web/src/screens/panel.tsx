import { Mic, Phone, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { beep, ring, stopRinging } from "../city/sound";
import { Call, WORDS, type CallNow, type Line } from "../room/call";
import type { BloodRequest } from "../room/room";
import { Foot } from "./parts";
import "./panel.css";

// What the blood bank's screen and the hospital's side of the call share.

export const dial = (phone: string) => `tel:${phone.replaceAll(" ", "")}`;

export interface PanelProps { tone?: "plain" | "good" | "act"; className?: string; pict?: ReactNode; title: ReactNode; line?: ReactNode; sub?: ReactNode; middle?: ReactNode; actions?: ReactNode }

/** Option B's band, with room for a big picture on a phone. */
export function Panel({ tone = "plain", className = "", pict, title, line, sub, middle, actions }: PanelProps) {
  return (
    <main className={`band panel ${tone} ${className}`}>
      <div className="row">
        <div className="head" aria-live="assertive">
          {pict}
          <h1>{title}</h1>
          {line && <p className="line">{line}</p>}
          {sub && <p className="sub">{sub}</p>}
        </div>
        {middle && <div className="middle">{middle}</div>}
        {actions && <div className="actions">{actions}</div>}
      </div>
      <Foot />
    </main>
  );
}

export function Pict({ of: Icon, shake, size = 172 }: { of: LucideIcon; shake?: boolean; size?: number }) {
  return <Icon className={`pict ${shake ? "shake" : ""}`} size={size} strokeWidth={1.5} aria-hidden="true" />;
}

/** A ringing phone (Magic UI, Ripple). */
export function Orb() {
  return <span className="orb" aria-hidden="true"><i /><i /><i /><Phone className="shake" size={80} strokeWidth={2} /></span>;
}

export function useRinging(on: boolean, tones: () => void, everyMs: number) {
  useEffect(() => {
    if (!on) return;
    ring(tones, everyMs);
    return stopRinging;
  }, [on]);
}

export const phoneRings = () => { beep(523, 0.35, 0, 0.3); beep(659, 0.35, 0.18, 0.3); beep(523, 0.35, 0.6, 0.3); beep(659, 0.35, 0.78, 0.3); };
export const otherEndRings = () => { beep(425, 0.9, 0, 0.12); };

/** The first call after Chrome starts can freeze the page for seconds while it looks for its voice and video parts.
 *  So that happens at a calm moment, once the screen is painted, and the real call then connects at once. */
export function useVoiceReady(calm: boolean) {
  useEffect(() => {
    if (!calm || !window.RTCPeerConnection) return;
    const painted = setTimeout(() => new RTCPeerConnection().close(), 500);
    return () => clearTimeout(painted);
  }, [calm]);
}

/** The voice of a request while its two sides are talking, otherwise nothing. */
export function useCall(line: Line | null, request: BloodRequest | undefined, side: "desk" | "hospital", silent = false): { call: Call; now: CallNow } | null {
  const id = request?.state === "talking" ? request.id : undefined;
  const [open, setOpen] = useState<{ call: Call; now: CallNow } | null>(null);
  useEffect(() => {
    if (!line || !id) return;
    const call = new Call(line, id, side, silent);
    call.on((now) => setOpen({ call, now }));
    return () => { call.close(); setOpen(null); };
  }, [line, id, side, silent]);
  return open;
}

const BARS = Array.from({ length: 24 }, (_, i) => 0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + 1)));

/** The bars move with the real sound of the call, and stay flat in silence. */
export function Voice({ call, now }: { call: Call; now: CallNow }) {
  const bars = useRef<HTMLSpanElement>(null);
  const [seconds, setSeconds] = useState(0);
  const live = now.voice === "live";
  useEffect(() => {
    if (!live) return;
    let frame = requestAnimationFrame(function draw() {
      bars.current?.style.setProperty("--level", call.level().toFixed(2));
      setSeconds(Math.floor((Date.now() - now.since!) / 1000));
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [live, call, now.since]);
  return (<>
    <div className="voice">
      <Mic size={26} strokeWidth={2.2} aria-hidden="true" />
      {live ? <>
        <span className="bars" ref={bars} aria-hidden="true">{BARS.map((tall, i) => <i key={i} style={{ height: `${tall * 100}%` }} />)}</span>
        <strong role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</strong>
      </> : <span role="status">{now.asking ? "Allow the microphone if your browser asks" : "Connecting the voice…"}</span>}
    </div>
    {now.silent && <p>Both sides are on this computer, so this call plays no sound.</p>}
  </>);
}

/** What was tapped, once it has really been sent or has arrived. */
export function Said({ now, other }: { now: CallNow; other: string }) {
  return (
    <ul className="said" aria-live="polite">
      {now.said.map((s, i) => <li key={i} className={s.mine ? "mine" : ""}>{!s.mine && <strong>{other}</strong>}{WORDS[s.words]}</li>)}
    </ul>
  );
}
