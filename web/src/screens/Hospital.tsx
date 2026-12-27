import { Hospital as HospitalIcon, Minus, Phone, Plus, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Finder } from "../agents/finder";
import { question, type Answer } from "../agents/reply";
import type { City } from "../city/city";
import { wakeSound } from "../city/sound";
import { GROUPS, km, PLACES, type Group, type PlaceId } from "../data/places";
import { Band, count, Flaps, Mark, minus, Words, type Look } from "./parts";

type Stage =
  | { name: "ask" }
  | { name: "asking" }
  | { name: "here"; units: number }
  | { name: "near"; place: PlaceId; units: number }
  | { name: "none" }
  | { name: "failed"; reason: string };

export interface HospitalProps {
  home: PlaceId;
  finder: Pick<Finder, "search" | "cancel" | "next">;
  openCity: (host: HTMLElement) => Promise<City>;
  /** Gives typed words to this site's own agent and returns what it said. */
  say: (words: string) => Promise<string>;
  /** Where every site lives. One press asks all of them but this one. */
  addresses: Partial<Record<PlaceId, string>>;
}

const MOST_UNITS = 6;

export function Hospital({ home, finder, openCity, say, addresses }: HospitalProps) {
  const me = PLACES[home];
  const [group, setGroup] = useState<Group>("AB-");
  const [units, setUnits] = useState(2);
  const [stage, setStage] = useState<Stage>({ name: "ask" });
  const [answers, setAnswers] = useState<Partial<Record<PlaceId, Answer>>>({});
  const [asked, setAsked] = useState<PlaceId[]>([]);
  const [cancelling, setCancelling] = useState(false);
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

  const others = (Object.keys(PLACES) as PlaceId[]).filter((id) => id !== home && id !== "register").sort((a, b) => km(home, a) - km(home, b));
  const sites = Object.entries(addresses) as [PlaceId, string][];
  const hospitals = sites.filter(([id]) => PLACES[id]?.kind === "hospital");

  function find() {
    wakeSound();
    setAnswers({});
    setAsked([]);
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
            {hospitals.map(([id, url]) => <a key={id} href={url} aria-current={id === home ? "page" : undefined}>{PLACES[id].name}</a>)}
          </nav>
        ) : <strong className="where"><HospitalIcon size={21} aria-hidden="true" />{me.name}</strong>}
        {(stage.name === "asking" || stage.name === "near") && !cancelling && <button className="chip" onClick={() => setCancelling(true)}><X size={19} aria-hidden="true" />Cancel request</button>}
      </header>

      {cancelling ? (
        <Band tone="plain" title={<Words>Cancel this request?</Words>} sub="The search stops and the screen starts again."
          actions={<><button className="main" onClick={() => setCancelling(false)}>Keep looking</button><button className="quiet" onClick={startOver}><X size={21} aria-hidden="true" />Yes, cancel it</button></>} />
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
      ) : stage.name === "near" ? (
        <Band tone="good" key={stage.place} title={<Words>{`${PLACES[stage.place].short} is the nearest`}</Words>} line={`${count(stage.units)} of ${minus(group)}, ${km(home, stage.place)} km away`}
          sub={<Call place={stage.place} />} middle={cards} />
      ) : stage.name === "none" ? (
        <Band tone="act" title={<><Words>{`Nobody has ${count(units)} of`}</Words><Flaps group={group} /></>} sub="Everyone was asked. Start calling, nearest first."
          actions={<><button className="main" onClick={again}><RotateCcw size={21} aria-hidden="true" />Ask again</button><button className="quiet" onClick={startOver}>Change the request</button></>} below={phones} />
      ) : (
        <Band tone="act" title={<Words>The agents are not answering</Words>} sub={<>Do not wait for {wanted}. Start calling, nearest first. <small>{stage.reason}</small></>}
          actions={<><button className="main" onClick={again}><RotateCcw size={21} aria-hidden="true" />Try again</button><button className="quiet" onClick={startOver}>Change the request</button></>} below={phones} />
      )}
    </div>
  );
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
