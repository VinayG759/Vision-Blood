import { ArrowLeft, Columns2, FlaskConical, Globe, KeyRound, Minus, Phone, Plus, ReceiptText, RotateCcw, Smartphone, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Finder } from "../agents/finder";
import { Recorder, type Entry } from "../agents/log";
import type { Move, StampedMove, Who } from "../agents/moves";
import { makeReceipt, type Ending, type RegisterNews, type Story } from "../agents/receipt";
import { question, type Answer } from "../agents/reply";
import type { City } from "../city/city";
import { wakeSound } from "../city/sound";
import { GROUPS, km, PLACES, type Group, type PlaceId } from "../data/places";
import { CLOSED, openRequest, toldFor, useAlarm, type Alarm, type RoomLine } from "../room/alarm";
import type { Step } from "../room/room";
import { Agents, ViewSwitch, type View } from "./Agents";
import { Beside, useWide } from "./Beside";
import { Connect, type ConnectProps } from "./Connect";
import { Codes } from "./Codes";
import { HospitalCall } from "./HospitalCall";
import { Log } from "./Log";
import { Keys } from "./Keys";
import { useVoiceReady } from "./panel";
import { Receipt } from "./Receipt";
import { linkTo, SiteName, useBuildings } from "./Sites";
import { Band, count, Flaps, Mark, minus, TypeIt, Words, type Look } from "./parts";

type Stage =
  | { name: "ask" }
  | { name: "asking" }
  | { name: "here"; units: number }
  /** `units` is what it said it has. A reloaded page no longer knows. */
  | { name: "near"; place: PlaceId; units?: number; unheard?: true }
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
  /** The room this page's address names, known before it has connected. */
  joined: RoomLine | null;
  /** A fresh engine to ask the visitor's own site. */
  newEngine: ConnectProps["newEngine"];
  /** Goes to another site. */
  visit: (link: string) => void;
  /** What the request form starts with. It never starts a search. */
  first?: Need;
}

/** "Test: one bank lies": a request Eastside really cannot meet, and another place can. */
const LIAR: PlaceId = "eastside", LIE: Need = { group: "O-", units: 2 };
const MOST_UNITS = 10; // as many as the server and the agents take
interface Need { group: Group; units: number }
/** From here on the call panel has the screen. */
const IN_CALL: Step[] = ["calling", "talking", "confirmed", "on_the_way", "collecting", "received", "not_needed"];

export function Hospital({ home, finder, openCity, say, addresses, openRoom, joined, newEngine, visit, first = { group: "AB-", units: 2 } }: HospitalProps) {
  const me = PLACES[home];
  const [form, setForm] = useState<Need>(first);
  /** What was asked for. Nothing typed later can change it. */
  const [need, setNeed] = useState<Need>(form);
  const [stage, setStage] = useState<Stage>({ name: "ask" });
  const { group, units } = stage.name === "ask" ? form : need;
  const setGroup = (to: Group) => setForm((was) => ({ ...was, group: to }));
  const setUnits = (to: number) => setForm((was) => ({ ...was, units: to }));
  const [answers, setAnswers] = useState<Partial<Record<PlaceId, Answer>>>({});
  const [asked, setAsked] = useState<PlaceId[]>([]);
  const [cancelling, setCancelling] = useState<"ask" | "yes" | null>(null);
  const [unanswered, setUnanswered] = useState<PlaceId[]>([]);
  const pressedAt = useRef<number>(undefined);
  const [view, setView] = useState<View>("city");
  const [moves, setMoves] = useState<StampedMove[]>([]);
  const did = (m: Move) => setMoves((all) => [...all, { ...m, at: Date.now() - (pressedAt.current ?? Date.now()) }]);
  const recorder = useRef<Recorder>(undefined);
  const [log, setLog] = useState<Entry[]>([]);
  const [logOf, setLogOf] = useState<Who | null>(null); // whose requests the log shows, or everybody's
  const [foundAfter, setFoundAfter] = useState<number>();
  const [register, setRegister] = useState<RegisterNews>();
  const search = useRef<Pick<Story, "pressed" | "restarted" | "before">>(undefined); // not known after a reload
  const [lastStory, setLastStory] = useState<Story>();
  const [receipt, setReceipt] = useState<"this" | "last" | null>(null);
  const [testing, setTesting] = useState(false); // one bank's agent is given a false number, for one emergency
  const receivedAt = useRef(0);
  const [room, setRoom] = useState<RoomLine | null>();
  const [opened, setOpened] = useState(false);
  const wide = useWide();
  const host = useRef<HTMLDivElement>(null);
  const city = useRef<City | null>(null);
  const [cityReady, setCityReady] = useState(false);

  useEffect(() => {
    let gone = false;
    void openCity(host.current!).then((c) => {
      if (gone) return c.destroy();
      city.current = c;
      c.setHome(home);
      setCityReady(true);
    });
    return () => { gone = true; city.current?.destroy(); };
  }, [home, openCity]);

  useEffect(() => {
    const fill = (e: Event) => { const { group, units } = (e as CustomEvent<Need>).detail; setForm({ group, units }); };
    window.addEventListener("fill-request", fill);
    return () => window.removeEventListener("fill-request", fill);
  }, []);

  // Whoever goes on to another site takes the room along, so nobody leaves before there is one or it has failed.
  const story = room ?? joined;
  const free = stage.name === "ask" && (story !== null || room === null);
  useBuildings(city, cityReady, free, { here: home, addresses, room: story }, visit);

  const reachRoom = () => { openRoom().then(setRoom, () => setRoom(null)); };
  useEffect(reachRoom, [openRoom]);

  // A room that ended is replaced at once. A reload in the middle of a request comes back to it.
  useEffect(() => room?.on((now) => {
    if (now.link === "ended") return reachRoom();
    const mine = openRequest(now, home);
    if (!mine) return;
    setStage((was) => {
      if (was.name !== "ask") return was;
      setNeed({ group: mine.group, units: mine.units });
      return { name: "near", place: mine.for_place };
    });
  }), [room, home]);

  const place = stage.name === "near" ? stage.place : undefined;
  const searched = stage.name === "near" && stage.units !== undefined;
  const elsewhere = Object.values(answers).some((a) => a.status === "has" && a.place !== place && a.place !== home && !unanswered.includes(a.place));
  const alarm = useAlarm(room, home, place, group, units, elsewhere, (silent) => {
    if (cancelling === "yes") return;
    if (!searched) return find(need, true); // who else has it was lost with the reload
    setUnanswered((all) => [...all, silent]);
    if (finder.next(silent)?.state === "waiting") setStage({ name: "asking" });
  });
  const { request } = alarm, step = request?.state;
  const had = stage.name === "near" ? stage.units : undefined;
  const inCall = request && IN_CALL.includes(request.state);
  const watchable = !cancelling && !["phones", "connect", "keys"].includes(stage.name);
  const covered = watchable && view !== "city";
  useEffect(() => { if (cityReady) city.current!.rest(covered || receipt !== null); }, [cityReady, covered, receipt]);
  useEffect(() => room?.onWire((message) => recorder.current?.wire(message)), [room]);

  // The place that was told sends on what its own agent wrote. Nothing else is taken from it.
  useEffect(() => {
    if (!room || !request) return;
    return room.onSignal((id, data) => {
      const { type, did: what, words, units: now } = (data ?? {}) as Record<string, unknown>;
      if (id !== request.id || type !== "agent" || typeof words !== "string") return;
      if (what === "told_register" && !(Number.isInteger(now) && Number(now) >= 0)) return;
      if (what === "told_staff" || what === "told_register") did({ who: request.to, did: what, words: words.slice(0, 300) });
      const tell = (news: Parameters<City["report"]>[2]) => city.current?.report(request.for_place, minus(request.group), news);
      if (what === "telling_register") { setRegister({ state: "telling" }); tell("telling"); }
      if (what === "register_failed") { setRegister({ state: "failed" }); tell("failed"); }
      if (what === "told_register") { setRegister({ state: "told", after: Date.now() - receivedAt.current, units: Number(now) }); tell({ units: Number(now), had }); }
    });
  }, [room, request?.id, had]);
  useVoiceReady(step === "alarm_on");

  // The search took until the first place was told. The next places, if it does not call, come later in the story.
  useEffect(() => {
    if (request && pressedAt.current) setFoundAfter((known) => known ?? Date.now() - pressedAt.current!);
  }, [request?.id]);

  const before = useRef<Step>(undefined);
  useEffect(() => {
    const was = before.current;
    before.current = step;
    if (!request) return;
    if (step === "alarm_on" && was === "calling" && stage.name === "near") city.current?.highlight(stage.place, stage.units ?? units); // they hung up before we answered
    if (step === "calling") city.current?.ring(request.to);
    if (step === "talking") city.current?.talk(request.to);
    if (step === "on_the_way") city.current?.ride(request.for_place, home);
    if (step === "collecting") city.current?.ride(home, request.for_place);
    if (step === "received") {
      receivedAt.current = Date.now();
      city.current?.arrived(request.for_place, request.units, had === undefined ? undefined : had - request.units);
    }
  }, [step]);

  // A cancelled request is over only when the server knows, so the other side is never left ringing.
  useEffect(() => {
    const over = !request || CLOSED.includes(request.state);
    if (step === "cancelled" || (cancelling === "yes" && over)) startOver();
    else if (cancelling === "yes" && alarm.live) room!.send(request!.id, "cancel");
  }, [cancelling, step, alarm.live]);

  const others = (Object.keys(PLACES) as PlaceId[]).filter((id) => id !== home && id !== "register").sort((a, b) => km(home, a) - km(home, b));
  const sites = Object.entries(addresses) as [PlaceId, string][];
  const nearestBank = others.find((id) => PLACES[id].kind === "bank" && id in addresses);
  const beside = opened && wide && story;

  function find(wanted: Need, restarted = false) {
    wakeSound();
    setNeed(wanted);
    if (room === null) reachRoom();
    setAnswers({});
    setAsked([]);
    setUnanswered([]);
    pressedAt.current = Date.now();
    search.current = { pressed: pressedAt.current, restarted, before: room?.now.requests.map((r) => r.id) ?? [] };
    setMoves([]);
    const mine = (recorder.current = new Recorder(home, addresses, pressedAt.current, (all) => { if (recorder.current === mine) setLog(all); }));
    setLog([]);
    if (testing) mine.underTest(LIAR);
    setFoundAfter(undefined);
    setRegister(undefined);
    setStage({ name: "asking" });
    city.current?.reset();
    city.current?.need(minus(wanted.group) as Group, wanted.units, GROUPS.indexOf(wanted.group));
    void finder.search(wanted.group, wanted.units, (e) => {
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
        did({ who: "finder", did: "chose", ok: false, words: "Nobody has enough. The page shows who to call." });
        setStage({ name: "none" });
        city.current?.none();
      }
      if (e.type === "decided" && e.decision.state === "here") {
        did({ who: "finder", did: "chose", ok: false, words: "The blood is already here, so nobody else is alarmed." });
        setStage({ name: "here", units: e.decision.units });
        city.current?.reset();
      }
      if (e.type === "decided" && e.decision.state === "found") {
        did({ who: "finder", did: "chose", ok: true, words: PLACES[e.decision.place].short, unheard: e.decision.unheard });
        setStage({ name: "near", place: e.decision.place, units: e.decision.units, unheard: e.decision.unheard });
        city.current?.highlight(e.decision.place, e.decision.units);
      }
    }, did, (e) => mine.hear(e), testing ? LIAR : undefined);
  }

  /** What is known of this emergency now. */
  const recorded = (): Story => {
    const ending: Ending = stage.name === "here" || stage.name === "none" || stage.name === "failed" ? stage.name : step === "received" || step === "not_needed" ? step : "cancelled";
    const { pressed, restarted, before = [] } = search.current ?? {};
    return { home, need, pressed, restarted, before, foundAfter, endedAfter: pressed && Date.now() - pressed, moves, answers, requests: room?.now.requests ?? [], register, ending, liar: testing ? LIAR : undefined };
  };

  function startOver() {
    if (!["ask", "phones", "connect", "keys"].includes(stage.name)) {
      setLastStory(recorded());
      setTesting(false);
    }
    search.current = undefined;
    finder.cancel();
    setCancelling(null);
    setStage({ name: "ask" });
    setMoves([]);
    setRegister(undefined);
    recorder.current = undefined;
    setLog([]);
    city.current?.reset();
  }
  const again = () => { finder.cancel(); find(need); };

  const wanted = `${count(units)} of ${minus(group)}`;
  const cards = <Cards places={[home, ...others]} home={home} answers={answers} asked={asked} best={stage.name === "near" ? stage.place : undefined} over={stage.name === "here"} />;
  const phones = <Phones places={[...others, "register"]} home={home} answers={answers} asked={asked} />;

  const seeReceipt = <button className="link" onClick={() => setReceipt("this")}>See the receipt</button>;

  return (<>
    <div className="sides" inert={receipt !== null}><div className="page">
      <div className="stage">
        <div className="city" ref={host} />
        {covered && view === "agents" && <Agents home={home} group={group} units={units} moves={moves} over={stage.name !== "asking"} addresses={addresses} onAgent={(who) => { setLogOf(who); setView("log"); }} />}
        {covered && view === "log" && <Log home={home} log={log} of={logOf} onAll={() => setLogOf(null)} addresses={addresses} />}
      </div>
      <header>
        <SiteName here={home} addresses={addresses} room={story} free={free} />
        {watchable && <ViewSwitch view={view} onView={(to) => { setLogOf(null); setView(to); }} />}
        {stage.name === "ask" && <nav className="tools" aria-label="Settings">
          {room !== null && <button className="chip" aria-label="Connect a phone" disabled={!room} onClick={() => { setOpened(false); setStage({ name: "phones", room: room! }); }}><Smartphone size={19} aria-hidden="true" /><span>Connect a phone</span></button>}
          <button className="chip" aria-label="Connect your own site" onClick={() => setStage({ name: "connect" })}><Globe size={19} aria-hidden="true" /><span>Connect your site</span></button>
          <button className="chip" aria-label="Your own AI key" onClick={() => setStage({ name: "keys" })}><KeyRound size={19} aria-hidden="true" /><span>AI key</span></button>
          {lastStory && <button className="chip" aria-label="Last receipt" onClick={() => setReceipt("last")}><ReceiptText size={19} aria-hidden="true" /><span>Last receipt</span></button>}
        </nav>}
        {(stage.name === "asking" || stage.name === "near") && !cancelling && !inCall && <button className="chip" onClick={() => setCancelling("ask")}><X size={19} aria-hidden="true" />Cancel request</button>}
      </header>
      {testing && !["ask", "phones", "connect", "keys"].includes(stage.name) && <p className="test-note"><FlaskConical size={20} aria-hidden="true" /><span><strong>This is a test: {PLACES[LIAR].short}’s agent is given a false stock number</strong>, 5 units too many. Its own record stays true. Our code can refuse a claim only where there is a record to compare with.</span></p>}

      {cancelling === "yes" && request ? (
        <Band tone="plain" title={<Words>{alarm.live ? "Cancelling…" : `${PLACES[request.for_place].short} does not know yet`}</Words>} sub="Connection lost. We tell them as soon as it is back. If you can, call them now."
          actions={<Call place={toldFor(request.for_place)} />} />
      ) : cancelling ? (
        <Band tone="plain" title={<Words>Cancel this request?</Words>} sub={request && alarm.told === "unreachable" ? `We cannot reach ${PLACES[request.for_place].short} to tell them. Call ${PLACES[request.to].phone}.` : "The search stops and the screen starts again."}
          actions={<><button className="main" onClick={() => setCancelling(null)}>Keep looking</button><button className="quiet" onClick={() => setCancelling("yes")}><X size={21} aria-hidden="true" />Yes, cancel it</button></>} />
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
            <button className="main" onClick={() => find(form)}>Find blood now</button>
            {wide && !beside && nearestBank && room !== null && <button className="quiet" disabled={!room} onClick={() => setOpened(true)}><Columns2 size={21} aria-hidden="true" />Show the blood bank beside</button>}
            <TypeIt say={say} label="Or type it" example="We need 2 units of AB negative" />
            {room && <button role="switch" aria-checked={testing} className="test-switch" onClick={() => { setTesting(!testing); if (!testing) setForm(LIE); }}><i aria-hidden="true" />Test: one bank lies</button>}
            {testing && <p className="test-what">For this request, {PLACES[LIAR].short}’s agent is given a false stock number. Watch our code check it.</p>}
          </>} />
      ) : stage.name === "asking" ? (
        <Band tone="plain" title={<><Words>{`Asking everyone for ${count(units)} of`}</Words><Flaps group={group} /></>} sub="One agent checks your storage while the other asks every place." middle={cards} />
      ) : stage.name === "here" ? (
        <Band tone="good" title={<Words>You have it here</Words>} line={`${count(stage.units)} of ${minus(group)} in your own storage`} sub={`Nobody ${unanswered.length ? "further" : "else"} was alarmed.`} middle={cards}
          actions={<><button className="main" onClick={startOver}><RotateCcw size={21} aria-hidden="true" />Start again</button><button className="quiet" onClick={() => setReceipt("this")}><ReceiptText size={21} aria-hidden="true" />See the receipt</button></>} />
      ) : stage.name === "phones" ? (
        <Band tone="plain" title={<Words>Open the other side</Words>} sub="Start the shift there. Then find blood here, and that screen rings."
          middle={<Codes sites={sites.filter(([id]) => id in PLACES && id !== home)} room={stage.room} />}
          actions={<button className="quiet" onClick={startOver}><ArrowLeft size={21} aria-hidden="true" />Back</button>} />
      ) : stage.name === "connect" ? (
        <Connect newEngine={newEngine} onSite={(site) => city.current?.guest(site)} onBack={startOver} />
      ) : stage.name === "keys" ? (
        <Keys reason={stage.reason} onDone={startOver} />
      ) : stage.name === "near" && request && inCall ? (
        <HospitalCall key={request.id} request={request} room={room!} silent={Boolean(beside)} have={stage.units} foundAfter={foundAfter} onDone={startOver} onReceipt={() => setReceipt("this")}
          register={register} registerLink={addresses.register && linkTo(addresses.register, story)} onVoice={(voice) => city.current?.voice(request.to, voice)} />
      ) : stage.name === "near" ? (
        <Band tone="good" key={stage.place} title={<Words>{`${PLACES[stage.place].short} ${searched ? "is the nearest" : "has it"}${stage.unheard ? " that answered in time" : ""}`}</Words>} line={`${stage.units === undefined ? `You asked for ${wanted}` : `${count(stage.units)} of ${minus(group)}`}, ${km(home, stage.place)} km away`}
          sub={<><span role="status">{told(alarm.told, stage.place, searched, unanswered.at(-1))}</span><Call place={stage.place} /></>}
          middle={alarm.told === "nobody" && room ? <Codes sites={sites.filter(([id]) => id === toldFor(stage.place))} room={room} /> : cards} />
      ) : stage.name === "none" ? (
        <Band tone="act" title={<><Words>{`Nobody ${others.every((id) => answers[id]?.status === "no") ? "has" : "confirmed"} ${count(units)} of`}</Words><Flaps group={group} /></>} sub={<>Everyone was asked. Start calling, nearest first. {seeReceipt}</>}
          actions={<><button className="main" onClick={again}><RotateCcw size={21} aria-hidden="true" />Ask again</button><button className="quiet" onClick={startOver}>Change the request</button></>} below={phones} />
      ) : (
        <Band tone="act" title={<Words>The agents are not answering</Words>} sub={<>Do not wait for {wanted}. Start calling, nearest first. <small>{stage.reason}</small>{OUT_OF_CREDIT.test(stage.reason) && <button className="link" onClick={() => setStage({ name: "keys", reason: "Today’s free allowance is used up" })}>Use your own AI key</button>} {seeReceipt}</>}
          actions={<><button className="main" onClick={again}><RotateCcw size={21} aria-hidden="true" />Try again</button><button className="quiet" onClick={startOver}>Change the request</button></>} below={phones} />
      )}
    </div>
    {beside && nearestBank && <Beside nearest={nearestBank} told={place && toldFor(place)} addresses={addresses} room={beside} onClose={() => setOpened(false)} />}</div>
    {receipt && <Receipt receipt={makeReceipt(receipt === "this" ? recorded() : lastStory!)} onClose={() => setReceipt(null)} />}
  </>);
}

const OUT_OF_CREDIT = /free allowance/;

function told(how: Alarm["told"], place: PlaceId, searched: boolean, movedOnFrom?: PlaceId): string {
  const { short } = PLACES[place], register = place === "hilltop";
  if (how === "telling") return movedOnFrom ? `Moved on from ${PLACES[movedOnFrom].short}. Asking ${short}.` : `Telling ${register ? "the register" : short}’s staff…`;
  if (how === "ringing") return `${short} has it. ${register ? "The register will" : "They’ll"} call you in a minute.`;
  if (how === "nobody") return `${short} has it, but no one is at ${register ? "the register’s" : "their"} screen.`;
  if (how === "late") return `${short} has not called yet. ${searched ? "Nobody else said they have it, so call them." : "Call them now."}`;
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
  if (a.status === "has") return ["has", `${place === "hilltop" ? `Has ${a.units}, says the register` : `Has ${count(a.units)}`}${a.unchecked ? ", not checked" : ""}`];
  if (a.status === "refused") return ["no", `Said ${count(a.units)}. Its record shows ${a.record}. Refused.`];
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
          <li key={id} className={id === best ? "best" : answers[id]?.status === "refused" ? "refused" : look} style={{ animationDelay: `${i * 0.12}s` }}>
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
