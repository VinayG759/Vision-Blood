import { BellRing, Bike, Bot, Check, CircleCheck, CircleHelp, Hourglass, Landmark, MicOff, Package, Phone, PhoneCall, PhoneMissed, PhoneOff, Pointer, ReceiptText, WifiOff, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { wakeSound } from "../city/sound";
import type { CallVoice } from "../city/city";
import { km, PLACES } from "../data/places";
import { WORDS } from "../room/call";
import type { BloodRequest, Room, RoomNow, Step, StepEvent } from "../room/room";
import { lasted, timeline, type Moment } from "../room/timeline";
import { dial, Orb, Panel, phoneRings, Pict, Said, useCall, useRinging, Voice } from "./panel";
import { count, Flaps, minus, Words } from "./parts";

export interface HospitalCallProps {
  /** This hospital's request. Its progress is read from the room. */
  request: BloodRequest;
  room: Pick<Room, "on" | "send" | "signal" | "onSignal" | "ice">;
  /** Units the place said it has. Not known after a reload. */
  have?: number;
  /** How long the search took, in milliseconds. Not known after a reload. */
  foundAfter?: number;
  /** What this page has heard of the bank's agent telling the register. `after`: milliseconds since the delivery. */
  register?: { state: "telling" | "failed" } | { state: "told"; after: number };
  /** Where the register can be seen, once it has the count. */
  registerLink?: string;
  /** How the call's voice is doing, and null when it is over, so the city can show it. */
  onVoice?: (voice: CallVoice | null) => void;
  /** The other side is on this computer too, so the call plays no sound. */
  silent?: boolean;
  /** Each new step, so the city can follow. */
  onStep?: (step: Step) => void;
  /** See the receipt was pressed. */
  onReceipt?: () => void;
  /** New request was pressed. */
  onDone: () => void;
}

const clock = (at: number) => new Date(at).toLocaleTimeString("en-GB");

/** The hospital's side from the ringing until the blood is here. Before that it shows nothing. */
export function HospitalCall({ request, room, have, foundAfter, register, registerLink, silent, onVoice, onStep, onReceipt, onDone }: HospitalCallProps) {
  const [now, setNow] = useState<RoomNow>({ link: "live", requests: [request], present: [] });
  useEffect(() => room.on(setNow), [room]);
  const r = now.requests.find((one) => one.id === request.id) ?? request;
  const lost = now.link !== "live";
  const [stopping, setStopping] = useState(false);

  useEffect(() => onStep?.(r.state), [r.state]);

  const voice = useCall(room, r, "hospital", silent);
  const talk = voice?.call, state = voice?.now.voice, since = voice?.now.since;
  useEffect(() => {
    if (!talk || !state) return;
    onVoice?.({ state, since, level: () => talk.level() });
  }, [talk, state, since]);
  useEffect(() => { if (talk) return () => onVoice?.(null); }, [talk]);
  useRinging(r.state === "calling" && !lost, phoneRings, 2200);

  const { phone } = PLACES[r.to], holder = PLACES[r.for_place], far = km(r.from, r.for_place);
  const caller = r.to === "register" ? "The register" : holder.short;
  const inLine = r.to === "register" ? "the register" : holder.short;
  const what = `${count(r.units)} of ${minus(r.group)}`;
  const send = (event: StepEvent) => () => { wakeSound(); room.send(r.id, event); };
  const callThem = (look: "main" | "quiet") => <a className={look} href={dial(phone)}><Phone aria-hidden="true" />Call {phone}</a>;
  const gotIt = <button className="main" disabled={lost} onClick={send("received")}><Check aria-hidden="true" />We received it</button>;
  const offer = have === undefined ? `You asked for ${what}` : `${r.to === "register" ? "Hilltop has" : "They have"} ${count(have)} of ${minus(r.group)}`;
  const never = <button className="quiet" onClick={() => setStopping(true)}>It is not coming</button>;
  const receipt = onReceipt && <button className="quiet" onClick={onReceipt}><ReceiptText aria-hidden="true" />See the receipt</button>;
  const waiting = lost && <p role="status">Connection lost. Trying again by itself.</p>;

  if (lost && (r.state === "calling" || r.state === "confirmed" || (r.state === "talking" && voice?.now.voice !== "live")))
    return <Panel tone="act" pict={<Pict of={WifiOff} />} title={<Words>Connection lost</Words>} line={`Call ${inLine} now.`} sub={`${offer}, ${far} km away. We keep trying to reconnect.`} actions={callThem("main")} />;

  if (stopping && (r.state === "on_the_way" || r.state === "collecting"))
    return <Panel key="stopping" pict={<Pict of={CircleHelp} size={104} />} title={<Words>Is it not coming?</Words>} sub={`${caller} will be told that you no longer expect it. After that you can search again.`} middle={waiting}
      actions={<><button className="main" onClick={() => setStopping(false)}>Keep waiting</button><button className="quiet" disabled={lost} onClick={send("cancel")}>Stop this delivery</button></>} />;

  switch (r.state) {
    case "calling":
      return <Panel key="calling" tone="act" pict={<Orb />} title={<Words>{`${caller} is calling`}</Words>} sub={`${offer}, ${far} km away.`}
        actions={<button className="main answer" onClick={send("answer")}><Phone aria-hidden="true" />Answer</button>} />;

    case "talking": {
      const hangUp = <button className="quiet" disabled={lost} onClick={send("hang_up")}><PhoneOff aria-hidden="true" />Hang up</button>;
      if (voice?.now.voice === "none") {
        const answered = voice.now.said.at(-1)?.mine;
        return <Panel key="tapping" pict={<Pict of={MicOff} size={112} />} title={<Words>No voice on this call</Words>} sub={`Agree with ${inLine} by tapping instead.`}
          middle={<><Said now={voice.now} other={caller} />{answered && <p role="status">Waiting for {inLine} to confirm.</p>}</>}
          actions={answered ? hangUp : <>
            <button className="main" onClick={() => voice.call.say("yes")}>{WORDS.yes}</button>
            <button className="quiet" onClick={() => voice.call.say("no")}>{WORDS.no}</button></>} />;
      }
      return <Panel key="talking" className="in-call" pict={<Pict of={Phone} size={112} />} title={<Words>{`On the phone with ${inLine}`}</Words>}
        middle={<>{voice && <Voice {...voice} />}{lost
          ? <p role="status">The page lost its connection, but the call goes on. Keep talking. You can hang up when it is back.</p>
          : <p className="ask-them">They will ask if you still need it. Say:<strong>“Yes, we need it. Bring it here.”</strong></p>}</>}
        actions={<>{!silent && <button className="quiet" disabled={!voice} onClick={() => voice!.call.mute(!voice!.now.muted)}><MicOff aria-hidden="true" />{voice?.now.muted ? "Unmute" : "Mute"}</button>}{hangUp}</>} />;
    }

    case "confirmed":
      return <Panel key="confirmed" pict={<Pict of={Hourglass} size={112} />} title={<Words>{`Waiting for ${inLine} to confirm`}</Words>} sub="The call has ended. They now say whether they bring it or you collect it."
        actions={<>{callThem("main")}<button className="quiet" onClick={send("cancel")}>We no longer need it</button></>} />;

    case "on_the_way":
      return <Panel key="ride" tone="good" pict={<Pict of={Bike} size={150} />} title={<><Flaps group={r.group} /> <Words after={0.4}>is on the way</Words></>} sub={`${count(r.units)} from ${holder.name}, ${far} km away. Agreed on the call.`} middle={waiting} actions={<>{gotIt}{callThem("quiet")}{never}</>} />;

    case "collecting":
      return <Panel key="collect" tone="good" pict={<Pict of={Package} size={150} />} title={<Words>Go and collect it</Words>} line={`${what} at ${holder.short}, ${far} km`} sub="Agreed on the call." middle={waiting}
        actions={<>{gotIt}{callThem("quiet")}{never}</>} />;

    case "received": {
      const moments = timeline(now.requests, r.id, foundAfter, register?.state === "told" ? register.after : undefined), rang = moments.find((m) => m.step === "alarm_on");
      return <Panel key="got" tone="good" title={<Words>Blood received</Words>} line={foundAfter !== undefined && rang && `The alarm rang ${lasted(rang.after)} after the press`}
        sub={`${what} from ${holder.name}, ${far} km away.`} middle={<><Timeline moments={moments} />{register?.state === "failed" && <p role="status">{`The register did not get ${holder.short}’s new count.`}</p>}</>}
        actions={<><button className="main" onClick={onDone}>New request</button>{register?.state === "told" && registerLink && <a className="quiet" href={registerLink} target="_blank" rel="noreferrer"><Landmark aria-hidden="true" />See the register</a>}{receipt}</>} />;
    }

    case "not_needed":
      return <Panel key="closed" pict={<Pict of={CircleCheck} />} title={<Words>{`${caller} closed the request`}</Words>} sub="They understood that you no longer need it. If that is wrong, call them."
        actions={<><button className="main" onClick={onDone}>New request</button>{callThem("quiet")}{receipt}</>} />;

    default:
      return null; // the search, the alarm and cancelling belong to the hospital's own screen
  }
}

const ICONS: Partial<Record<Moment["step"], LucideIcon>> = { pressed: Pointer, sent: Bot, alarm_on: BellRing, calling: PhoneCall, talking: Phone, moved_on: PhoneMissed, on_the_way: Bike, collecting: Package, received: Check, reported: Landmark };

/** Every step with its time: the clock for the first one, then how long after it (React Bits, Animated List). */
function Timeline({ moments }: { moments: Moment[] }) {
  return (
    <ol className="timeline" aria-label="What happened">
      {moments.map((m, i) => {
        const Icon = ICONS[m.step]!;
        return <li key={i} style={{ animationDelay: `${0.15 + i * 0.12}s` }}><Icon size={18} strokeWidth={2.4} aria-hidden="true" /><span>{m.words}</span><time dateTime={new Date(m.at).toISOString()}>{i ? lasted(m.after) : clock(m.at)}</time></li>;
      })}
    </ol>
  );
}
