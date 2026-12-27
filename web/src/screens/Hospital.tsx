import { ArrowLeft, Globe, Hospital as HospitalIcon, KeyRound, Minus, Phone, Plus, RotateCcw, Smartphone, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Finder } from "../agents/finder";
import { question, type Answer } from "../agents/reply";
import type { City } from "../city/city";
import { wakeSound } from "../city/sound";
import { GROUPS, km, PLACES, type Group, type PlaceId } from "../data/places";
import { openRequest, toldFor, useAlarm, type Alarm, type RoomLine } from "../room/alarm";
import type { Step } from "../room/room";
import { Connect, type ConnectProps } from "./Connect";
import { Codes } from "./Codes";
import { HospitalCall } from "./HospitalCall";
import { Keys } from "./Keys";
import { Band, count, Flaps, Mark, minus, Words, type Look } from "./parts";

type Stage =
  | { name: "ask" }
  | { name: "asking" }
  | { name: "here"; units: number }
  | { name: "near"; place: PlaceId; units: number }
  | { name: "none" }
  | { name: "failed"; reason: string }
  | { name: "phones"; room: RoomLine }
  | { name: "connect" }
  | { name: "keys"; reason?: string };

export interface HospitalProps {
  home: PlaceId;
  finder: Pick<Finder, "search" | "cancel" | "next">;
  openCity: (host: HTMLElement) => Promise<City>;
  /** Gives typed words to this site's own agent and returns what it said. */
  say: (words: string) => Promise<string>;
  /** Where every site lives. One press asks all of them but this one. */
  addresses: Partial<Record<PlaceId, string>>;
  /** This visitor's private room, where the other places' screens are told. The search never waits for it. */
  openRoom: () => Promise<RoomLine>;
  /** A fresh engine to ask the visitor's own site. */
  newEngine: ConnectProps["newEngine"];
}

const MOST_UNITS = 6;
/** From here on the call panel has the screen. */
const IN_CALL: Step[] = ["calling", "talking", "confirmed", "on_the_way", "collecting", "received", "not_needed"];

export function Hospital({ home, finder, openCity, say, addresses, openRoom, newEngine }: HospitalProps) {
  const me = PLACES[home];
  const [group, setGroup] = useState<Group>("AB-");
  const [units, setUnits] = useState(2);
  const [stage, setStage] = useState<Stage>({ name: "ask" });
  const [answers, setAnswers] = useState<Partial<Record<PlaceId, Answer>>>({});
  const [asked, setAsked] = useState<PlaceId[]>([]);
  const [cancelling, setCancelling] = useState(false);
  const [unanswered, setUnanswered] = useState<PlaceId[]>([]);
  const [askedAt, setAskedAt] = useState<Date>();
  const [room, setRoom] = useState<RoomLine | null>();
  const host = useRef<HTMLDivElement>(null);
  const city = useRef<City | null>(null);

  useEffect(() => {
    let gone = false;
    void openCity(host.current!).then((c) => {
      if (gone) return c.destroy();
      city.current = c;
      c.setHome(home);
    });
    return () => { gone = true; city.current?.destroy(); };
  }, [home, openCity]);

  useEffect(() => {
    const fill = (e: Event) => {
      const wanted = (e as CustomEvent<{ group: Group; units: number }>).detail;
      setGroup(wanted.group);
      setUnits(Math.min(MOST_UNITS, wanted.units));
    };
    window.addEventListener("fill-request", fill);
    return () => window.removeEventListener("fill-request", fill);
  }, []);

  const reachRoom = () => { openRoom().then(setRoom, () => setRoom(null)); };
  useEffect(reachRoom, [openRoom]);

  // A reload in the middle of a request comes back to it.
  useEffect(() => room?.on((now) => {
    const mine = openRequest(now, home);
    if (!mine) return;
    setStage((was) => {
      if (was.name !== "ask") return was;
      setGroup(mine.group);
      setUnits(mine.units);
      return { name: "near", place: mine.for_place, units: mine.units };
    });
  }), [room, home]);

  const place = stage.name === "near" ? stage.place : undefined;
  const elsewhere = Object.values(answers).some((a) => a.status === "has" && a.place !== place && a.place !== home && !unanswered.includes(a.place));
  const alarm = useAlarm(room, home, place, group, units, elsewhere, (silent) => {
    setUnanswered((all) => [...all, silent]);
    finder.next(silent);
  });
  const { request } = alarm, step = request?.state;
  const inCall = request && IN_CALL.includes(request.state);

  const before = useRef<Step>(undefined);
  useEffect(() => {
    const was = before.current;
    before.current = step;
    if (!request) return;
    if (step === "alarm_on" && was === "calling" && stage.name === "near") city.current?.highlight(stage.place, stage.units); // they hung up before we answered
    if (step === "calling") city.current?.ring(request.to);
    if (step === "talking") city.current?.talk(request.to);
    if (step === "on_the_way") city.current?.ride(request.for_place, home);
    if (step === "collecting") city.current?.ride(home, request.for_place);
    if (step === "cancelled") startOver();
  }, [step]);

  const others = (Object.keys(PLACES) as PlaceId[]).filter((id) => id !== home && id !== "register").sort((a, b) => km(home, a) - km(home, b));
  const sites = Object.entries(addresses) as [PlaceId, string][];
  const hospitals = sites.filter(([id]) => PLACES[id]?.kind === "hospital");

  function find() {
    wakeSound();
    if (room === null) reachRoom();
    setAnswers({});
    setAsked([]);
    setUnanswered([]);
    setAskedAt(new Date());
    setStage({ name: "asking" });
    city.current?.reset();
    city.current?.need(minus(group) as Group, units, GROUPS.indexOf(group));
    void finder.search(group, units, (e) => {
      if (e.type === "asked") {
        setAsked((all) => [...all, e.place]);
        city.current?.ask(e.place);
      }
      if (e.type === "replied") {
        setAnswers((all) => ({ ...all, [e.answer.place]: e.answer }));
        if (e.answer.place !== home) city.current?.reply(e.answer);
      }
      if (e.type === "failed") {
        setStage({ name: "failed", reason: e.reason });
        city.current?.none();
      }
      if (e.type === "decided" && e.decision.state === "none") {
        setStage({ name: "none" });
        city.current?.none();
      }
      if (e.type === "decided" && e.decision.state === "here") {
        setStage({ name: "here", units: e.decision.units });
        city.current?.reset();
      }
      if (e.type === "decided" && e.decision.state === "found") {
        setStage({ name: "near", place: e.decision.place, units: e.decision.units });
        city.current?.highlight(e.decision.place, e.decision.units);
      }
    });
  }

  function cancel() {
    if (request) room!.send(request.id, "cancel");
    startOver();
  }
  function startOver() {
    finder.cancel();
    setCancelling(false);
    setStage({ name: "ask" });
    city.current?.reset();
  }
  const again = () => { finder.cancel(); find(); };

  const wanted = `${count(units)} of ${minus(group)}`;
  const cards = <Cards places={[home, ...others]} home={home} answers={answers} asked={asked} best={stage.name === "near" ? stage.place : undefined} over={stage.name === "here"} />;
  const phones = <Phones places={[...others, "register"]} home={home} answers={answers} asked={asked} />;

  return (
    <div className="page">
      <div className="city" ref={host} />
      <header>
        {stage.name === "ask" && hospitals.length > 1 ? (
          <nav className="switch" aria-label="Which hospital is asking">
            {hospitals.map(([id, url]) => <a key={id} href={room ? `${new URL("/", url)}?room=${room.code}&visit=${room.visit}` : url} aria-current={id === home ? "page" : undefined}>{PLACES[id].short}<span> Hospital</span></a>)}
          </nav>
        ) : <strong className="where"><HospitalIcon size={21} aria-hidden="true" />{me.name}</strong>}
        {stage.name === "ask" && <nav className="tools" aria-label="Settings">
          {room && <button className="chip" aria-label="Connect a phone" onClick={() => setStage({ name: "phones", room })}><Smartphone size={19} aria-hidden="true" /><span>Connect a phone</span></button>}
          <button className="chip" aria-label="Connect your own site" onClick={() => setStage({ name: "connect" })}><Globe size={19} aria-hidden="true" /><span>Connect your site</span></button>
          <button className="chip" aria-label="Your own AI key" onClick={() => setStage({ name: "keys" })}><KeyRound size={19} aria-hidden="true" /><span>AI key</span></button>
        </nav>}
        {(stage.name === "asking" || stage.name === "near") && !cancelling && !inCall && <button className="chip" onClick={() => setCancelling(true)}><X size={19} aria-hidden="true" />Cancel request</button>}
      </header>

      {cancelling ? (
        <Band tone="plain" title={<Words>Cancel this request?</Words>} sub={request && alarm.told === "unreachable" ? `We cannot reach ${PLACES[request.for_place].short} to tell them. Call ${PLACES[request.to].phone}.` : "The search stops and the screen starts again."}
          actions={<><button className="main" onClick={() => setCancelling(false)}>Keep looking</button><button className="quiet" onClick={cancel}><X size={21} aria-hidden="true" />Yes, cancel it</button></>} />
      ) : stage.name === "ask" ? (
        <Band tone="plain" title={<Words>Which blood do you need?</Words>}
          middle={<>
            <div className="groups" role="group" aria-label="Blood group">
              {GROUPS.map((g) => <button key={g} aria-pressed={g === group} onClick={() => setGroup(g)}>{minus(g)}</button>)}
            </div>
            <div className="units-row">
              <div className="units">
                <strong>Units</strong>
                <button aria-label="One less" onClick={() => setUnits(Math.max(1, units - 1))}><Minus size={22} aria-hidden="true" /></button>
                <output>{units}</output>
                <button aria-label="One more" onClick={() => setUnits(Math.min(MOST_UNITS, units + 1))}><Plus size={22} aria-hidden="true" /></button>
              </div>
            </div>
            <Asks sites={sites.filter(([id]) => id in PLACES && id !== home)} text={question(group, units)} />
          </>}
          actions={<>
            <button className="main" onClick={find}>Find blood now</button>
            <TypeIt say={say} />
          </>} />
      ) : stage.name === "asking" ? (
        <Band tone="plain" title={<><Words>{`Asking everyone for ${count(units)} of`}</Words><Flaps group={group} /></>} sub="One agent checks your storage while the other asks every place." middle={cards} />
      ) : stage.name === "here" ? (
        <Band tone="good" title={<Words>You have it here</Words>} line={`${count(stage.units)} of ${minus(group)} in your own storage`} sub="Nobody else was alarmed." middle={cards}
          actions={<button className="main" onClick={startOver}><RotateCcw size={21} aria-hidden="true" />Start again</button>} />
      ) : stage.name === "phones" ? (
        <Band tone="plain" title={<Words>Open the other side</Words>} sub="Start the shift there. Then find blood here, and that screen rings."
          middle={<Codes sites={sites.filter(([id]) => id in PLACES && id !== home)} room={stage.room} />}
          actions={<button className="quiet" onClick={startOver}><ArrowLeft size={21} aria-hidden="true" />Back</button>} />
      ) : stage.name === "connect" ? (
        <Connect newEngine={newEngine} onSite={(site) => city.current?.guest(site)} onBack={startOver} />
      ) : stage.name === "keys" ? (
        <Keys reason={stage.reason} onDone={startOver} />
      ) : stage.name === "near" && request && inCall ? (
        <HospitalCall key={request.id} request={request} room={room!} have={stage.units} askedAt={askedAt} onDone={startOver} />
      ) : stage.name === "near" ? (
        <Band tone="good" key={stage.place} title={<Words>{`${PLACES[stage.place].short} is the nearest`}</Words>} line={`${count(stage.units)} of ${minus(group)}, ${km(home, stage.place)} km away`}
          sub={<><span role="status">{told(alarm.told, stage.place, unanswered.at(-1))}</span><Call place={stage.place} /></>}
          middle={alarm.told === "nobody" && room ? <Codes sites={sites.filter(([id]) => id === toldFor(stage.place))} room={room} /> : cards} />
      ) : stage.name === "none" ? (
        <Band tone="act" title={<><Words>{`Nobody has ${count(units)} of`}</Words><Flaps group={group} /></>} sub="Everyone was asked. Start calling, nearest first."
          actions={<><button className="main" onClick={again}><RotateCcw size={21} aria-hidden="true" />Ask again</button><button className="quiet" onClick={startOver}>Change the request</button></>} below={phones} />
      ) : (
        <Band tone="act" title={<Words>The agents are not answering</Words>} sub={<>Do not wait for {wanted}. Start calling, nearest first. <small>{stage.reason}</small>{OUT_OF_CREDIT.test(stage.reason) && <button className="link" onClick={() => setStage({ name: "keys", reason: "Today’s free allowance is used up" })}>Use your own AI key</button>}</>}
          actions={<><button className="main" onClick={again}><RotateCcw size={21} aria-hidden="true" />Try again</button><button className="quiet" onClick={startOver}>Change the request</button></>} below={phones} />
      )}
    </div>
  );
}

const OUT_OF_CREDIT = /free allowance/;

function told(how: Alarm["told"], place: PlaceId, noAnswerFrom?: PlaceId): string {
  const { short } = PLACES[place], register = place === "hilltop";
  if (how === "telling") return noAnswerFrom ? `No answer from ${PLACES[noAnswerFrom].short}. Asking ${short}.` : `Telling ${register ? "the register" : short}’s staff…`;
  if (how === "ringing") return `${short} has it. ${register ? "The register will" : "They’ll"} call you in a minute.`;
  if (how === "nobody") return `${short} has it, but no one is at ${register ? "the register’s" : "their"} screen.`;
  if (how === "late") return `${short} has not called yet. Nobody else has it, so call them.`;
  return `Connection lost. Call ${short} now.`;
}

/** What the press agrees to: which sites are asked, and in which words. */
function Asks({ sites, text }: { sites: [PlaceId, string][]; text: string }) {
  return (
    <div className="asks">
      <p>Pressing the button sends this question to {sites.length} sites, to find blood:</p>
      <q>{text}</q>
      <ul aria-label="Sites that will be asked">
        {sites.map(([id, url]) => <li key={id}><strong>{PLACES[id].name}</strong><span>{new URL(url).host}</span></li>)}
      </ul>
    </div>
  );
}

/** This hospital's own storage. "Could not check" never reads as "none". */
function ownStatus(a?: Answer): [Look, string] {
  if (!a) return ["wait", "Checking"];
  if (a.status === "has") return ["has", `Has ${count(a.units)}`];
  if (a.status === "no") return ["no", a.units ? `Only ${count(a.units)}` : "Has none"];
  return ["old", a.status === "old" ? "Old stock list" : "Could not check, please look"];
}

const dial = (phone: string) => `tel:${phone.replaceAll(" ", "")}`;

function Call({ place }: { place: PlaceId }) {
  const { phone } = PLACES[place];
  return <a className="call" href={dial(phone)}><Phone size={24} strokeWidth={2.5} aria-hidden="true" />Call {phone}</a>;
}

function status(place: PlaceId, asked: boolean, a?: Answer, over = false): [Look, string] {
  if (!a && over) return ["old", "Not needed"];
  if (!a) return ["wait", !asked ? "About to ask" : place === "hilltop" ? "The register is checking" : "Asking its agent"];
  if (a.status === "has") return ["has", place === "hilltop" ? `Has ${a.units}, says the register` : `Has ${count(a.units)}`];
  if (a.status === "no") return ["no", a.units ? `Only ${count(a.units)}` : "Has none"];
  return a.status === "old" ? ["old", "Old stock list"] : ["no", a.status === "unclear" ? "Unclear reply, please call" : "No answer"];
}

interface ListProps { places: PlaceId[]; home: PlaceId; answers: Partial<Record<PlaceId, Answer>>; asked: PlaceId[]; best?: PlaceId; over?: boolean }

function Cards({ places, home, answers, asked, best, over }: ListProps) {
  return (
    <ul className="cards">
      {places.map((id, i) => {
        const own = id === home;
        const [look, words] = own ? ownStatus(answers[id]) : status(id, asked.includes(id), answers[id], over);
        return (
          <li key={id} className={id === best ? "best" : look} style={{ animationDelay: `${i * 0.12}s` }}>
            <span className="far">{own ? "Here" : `${km(home, id)} km`}<Mark look={look} /></span>
            <span><strong>{own ? "Your own storage" : PLACES[id].name}</strong><span>{words}</span></span>
          </li>
        );
      })}
    </ul>
  );
}

function Phones({ places, home, answers, asked }: ListProps) {
  return (
    <ul className="phones">
      {places.map((id, i) => {
        const words = status(id, asked.includes(id), answers[id])[1];
        return (
          <li key={id} style={{ animationDelay: `${i * 0.08}s` }}>
            <a href={dial(PLACES[id].phone)}>
              <strong>{PLACES[id].name}</strong>
              <span>{id === "register" ? "Can call its banks" : `${km(home, id)} km, ${answers[id] ? words.charAt(0).toLowerCase() + words.slice(1) : "no answer"}`}</span>
              <span className="number"><Phone size={23} strokeWidth={2.6} aria-hidden="true" />{PLACES[id].phone}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/** Words instead of buttons. The agent fills the form in; the person still checks it and presses. */
function TypeIt({ say }: Pick<HospitalProps, "say">) {
  const [words, setWords] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!words.trim() || busy) return;
    setBusy(true);
    setReply("Reading it…");
    setReply(await say(words.trim()).catch((error: Error) => error.message));
    setBusy(false);
  }
  return (
    <form className="type" onSubmit={send}>
      <label>Or type it<input type="text" data-agent-check="input" value={words} onChange={(e) => setWords(e.target.value)} placeholder="We need 2 units of AB negative" enterKeyHint="send" autoComplete="off" /></label>
      <p aria-live="polite">{reply}</p>
    </form>
  );
}
