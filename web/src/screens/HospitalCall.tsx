import { Bike, Check, CircleCheck, Hourglass, MicOff, Package, Phone, PhoneOff, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { wakeSound } from "../city/sound";
import { km, PLACES } from "../data/places";
import { WORDS } from "../room/call";
import type { BloodRequest, Room, RoomNow, Step, StepEvent } from "../room/room";
import { dial, Orb, Panel, phoneRings, Pict, Said, useCall, useRinging, Voice } from "./panel";
import { count, Flaps, minus, Words } from "./parts";

export interface HospitalCallProps {
  /** This hospital's request. Its progress is read from the room. */
  request: BloodRequest;
  room: Pick<Room, "on" | "send" | "signal" | "onSignal" | "ice">;
  /** Units the place said it has. */
  have: number;
  /** When Find blood now was pressed, for the receipt. */
  askedAt?: Date;
  /** Each new step, so the city can follow. */
  onStep?: (step: Step) => void;
  /** New request was pressed. */
  onDone: () => void;
}

const clock = (at: Date) => at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The hospital's side from the ringing until the blood is here. Before that it shows nothing. */
export function HospitalCall({ request, room, have, askedAt, onStep, onDone }: HospitalCallProps) {
  const [now, setNow] = useState<RoomNow>({ link: "live", requests: [request], present: [] });
  useEffect(() => room.on(setNow), [room]);
  const r = now.requests.find((one) => one.id === request.id) ?? request;
  const lost = now.link !== "live";

  const seen = useRef<Partial<Record<Step, Date>>>({});
  const first = useRef(r.state);
  if (r.state !== first.current) seen.current[r.state] ??= new Date();
  useEffect(() => onStep?.(r.state), [r.state]);

  const voice = useCall(room, r, "hospital");
  useRinging(r.state === "calling" && !lost, phoneRings, 2200);

  const { phone } = PLACES[r.to], holder = PLACES[r.for_place], far = km(r.from, r.for_place);
  const caller = r.to === "register" ? "The register" : holder.short;
  const inLine = r.to === "register" ? "the register" : holder.short;
  const what = `${count(r.units)} of ${minus(r.group)}`;
  const send = (event: StepEvent) => () => { wakeSound(); room.send(r.id, event); };
  const callThem = (look: "main" | "quiet") => <a className={look} href={dial(phone)}><Phone aria-hidden="true" />Call {phone}</a>;
  const gotIt = <button className="main" disabled={lost} onClick={send("received")}><Check aria-hidden="true" />We received it</button>;
  const waiting = lost && <p role="status">Connection lost. Trying again by itself.</p>;

  if (lost && (r.state === "calling" || r.state === "confirmed" || (r.state === "talking" && voice?.now.voice !== "live")))
    return <Panel tone="act" pict={<Pict of={WifiOff} />} title={<Words>Connection lost</Words>} line={`Call ${inLine} now.`} sub={`${holder.short} has ${count(have)}, ${far} km away. We keep trying to reconnect.`} actions={callThem("main")} />;

  switch (r.state) {
    case "calling":
      return <Panel key="calling" tone="act" pict={<Orb />} title={<Words>{`${caller} is calling`}</Words>} sub={`${r.to === "register" ? "Hilltop has" : "They have"} ${count(have)} of ${minus(r.group)}, ${far} km away.`}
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
        actions={<><button className="quiet" disabled={!voice} onClick={() => voice!.call.mute(!voice!.now.muted)}><MicOff aria-hidden="true" />{voice?.now.muted ? "Unmute" : "Mute"}</button>{hangUp}</>} />;
    }

    case "confirmed":
      return <Panel key="confirmed" pict={<Pict of={Hourglass} size={112} />} title={<Words>{`Waiting for ${inLine} to confirm`}</Words>} sub="The call has ended. They now say whether they bring it or you collect it."
        actions={<>{callThem("main")}<button className="quiet" onClick={send("cancel")}>We no longer need it</button></>} />;

    case "on_the_way":
      return <Panel key="ride" tone="good" pict={<Pict of={Bike} size={150} />} title={<><Flaps group={r.group} /> <Words after={0.4}>is on the way</Words></>} sub={`${count(r.units)} from ${holder.name}, ${far} km away. Agreed on the call.`} middle={waiting} actions={gotIt} />;

    case "collecting":
      return <Panel key="collect" tone="good" pict={<Pict of={Package} size={150} />} title={<Words>Go and collect it</Words>} line={`${what} at ${holder.short}, ${far} km`} sub="Agreed on the call." middle={waiting}
        actions={<>{gotIt}{callThem("quiet")}</>} />;

    case "received": {
      const times: [string, Date | undefined][] = [["Asked", askedAt], ["Call answered", seen.current.talking], ["Received", seen.current.received]];
      const rows = [["Blood", what], ["From", holder.name], ...times.flatMap(([name, at]) => (at ? [[name, clock(at)]] : []))];
      return <Panel key="got" tone="good" title={<Words>Blood received</Words>} middle={<dl className="receipt">{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
        actions={<button className="main" onClick={onDone}>New request</button>} />;
    }

    case "not_needed":
      return <Panel key="closed" pict={<Pict of={CircleCheck} />} title={<Words>{`${caller} closed the request`}</Words>} sub="They understood that you no longer need it. If that is wrong, call them."
        actions={<><button className="main" onClick={onDone}>New request</button>{callThem("quiet")}</>} />;

    default:
      return null; // the search, the alarm and cancelling belong to the hospital's own screen
  }
}
