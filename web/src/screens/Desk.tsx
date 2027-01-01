import { BellOff, BellRing, Bike, Bot, Check, CircleCheck, CircleHelp, Droplet, Hospital, Landmark, LoaderCircle, Package, RotateCcw, Trash2, TriangleAlert, MicOff, Phone, PhoneOff, Unlink, WifiOff, X } from "lucide-react";
import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import type { Count } from "../agents/report";
import type { City } from "../city/city";
import { beep, wakeSound } from "../city/sound";
import { GROUPS, km, PLACES, type Group, type PlaceId } from "../data/places";
import type { BloodRequest, Room, RoomNow, Step } from "../room/room";
import { WORDS } from "../room/call";
import { dial, Orb, otherEndRings, Panel, Pict, Said, useCall, useRinging, useVoiceReady, Voice } from "./panel";
import { SiteName, useBuildings, type SitesProps } from "./Sites";
import { count, Flaps, minus, TypeIt, Words } from "./parts";
import "./desk.css";

/** One blood group in this place's storage. `days` until a bag expires; it may still be used on day 0. */
export interface Fridge { units: number; bags: { number: string; days: number }[]; expired: string[] }
type ReadStock = (group: Group) => Promise<Fridge>;
type Report = (group: Group) => Promise<Count>;
type ReadRegister = () => Promise<Count[]>;
type Say = (words: string) => Promise<string>;

export interface DeskProps {
  site: PlaceId;
  /** Null when the page was opened without a hospital's link: then no alarm can reach it. */
  room: Pick<Room, "code" | "visit" | "on" | "send" | "signal" | "onSignal" | "ice"> | null;
  readStock: ReadStock;
  /** The bank's agent tells the register the new count, and returns the register's receipt. */
  report: Report;
  readRegister: ReadRegister;
  /** Gives words to this site's own agent and returns what it said. */
  say: Say;
  /** Shown next to the hospital on one computer, opened by the same visitor: ready at once, and silent but for the alarm. */
  beside?: boolean;
  /** The city above the band on a computer. Phones never load it, and beside the hospital one city is enough. */
  openCity?: (host: HTMLElement) => Promise<City>;
  addresses: SitesProps["addresses"];
  /** Goes to another site. */
  visit: (link: string) => void;
}

const WAITING: Step[] = ["sent", "alarm_on"];
const CALL: Step[] = ["calling", "talking", "confirmed"];
const NEWS: Step[] = ["received", "moved_on", "cancelled"];

interface Heard { now: RoomNow; news: string[] }
type Hearing = { now: RoomNow } | { read: string };

/** Remembers what ended since we last looked, so the staff are told once, also after a lost connection. */
function hearing(was: Heard, heard: Hearing): Heard {
  if ("read" in heard) return { ...was, news: was.news.filter((id) => id !== heard.read) };
  const open = new Set(was.now.requests.filter((r) => r.state !== "sent" && !NEWS.includes(r.state)).map((r) => r.id));
  const ended = heard.now.requests.filter((r) => open.has(r.id) && NEWS.includes(r.state)).map((r) => r.id);
  return { now: heard.now, news: [...was.news, ...ended] };
}

const NOTHING: Heard = { now: { link: "connecting", requests: [], present: [] }, news: [] };

export function Desk({ site, beside = false, room, readStock, report, readRegister, say, openCity, addresses, visit }: DeskProps) {
  const [{ now, news }, hear] = useReducer(hearing, NOTHING);
  const [onShift, setOnShift] = useState(beside);
  const lines = useRef(new Map<string, Promise<string>>());
  const receipts = useRef(new Map<string, Promise<Count>>());

  useEffect(() => room?.on((next) => hear({ now: next })), [room]);
  useAwake(onShift);
  useVoiceReady(onShift);

  // On shift, leaving would silence the alarm. Without a hospital's link there is no alarm to silence.
  const free = !beside && (!onShift || !room || now.link === "ended");
  const host = useRef<HTMLDivElement>(null);
  const city = useRef<City | null>(null);
  const [cityReady, setCityReady] = useState(false);
  useEffect(() => {
    if (!openCity) return;
    let gone = false;
    void openCity(host.current!).then((c) => {
      if (gone) return c.destroy();
      city.current = c;
      c.setHome(site);
      setCityReady(true);
    });
    return () => { gone = true; city.current?.destroy(); };
  }, [site, openCity]);
  useBuildings(city, cityReady, free, { here: site, addresses, room }, visit);

  const mine = now.requests.filter((r) => r.to === site);
  const waiting = mine.filter((r) => WAITING.includes(r.state));
  const call = mine.find((r) => CALL.includes(r.state));
  const delivery = mine.find((r) => r.state === "collecting") ?? mine.find((r) => r.state === "on_the_way");
  const ended = mine.find((r) => news.includes(r.id));
  const alarm = onShift && !call && waiting.length > 0;

  const voice = useCall(onShift ? room : null, call, "desk", beside);
  const talking = voice?.now.voice === "live"; // the voice goes from page to page, so it survives a lost switchboard

  useRinging(alarm, alarmSounds, 1500);
  useEffect(() => { if (alarm) return () => { navigator.vibrate?.(0); }; }, [alarm]);
  useRinging(onShift && !beside && call?.state === "calling", otherEndRings, 3000);
  useTellOnceSeen(alarm && now.link === "live" ? waiting.filter((r) => r.state === "sent") : [], room);

  /** The hospital's Agents view shows what our agent wrote, word for word. */
  const passOn = (r: BloodRequest, did: "told_staff" | "telling_register" | "register_failed" | "told_register", words = "", units?: number) => { room?.signal(r.id, { type: "agent", did, words, units }); };
  async function tellRegister(r: BloodRequest) {
    passOn(r, "telling_register");
    try {
      const got = await report(r.group);
      passOn(r, "told_register", `${count(got.units)} of ${minus(got.group)}`, got.units);
      return got;
    } catch (e) {
      passOn(r, "register_failed");
      throw e;
    }
  }

  function start() {
    wakeSound();
    navigator.vibrate?.(200);
    // Asked for now, so that no question pops up in the middle of an emergency. The shift does not depend on it.
    navigator.mediaDevices?.getUserMedia({ audio: true }).then((mic) => mic.getTracks().forEach((t) => t.stop()), () => {});
    setOnShift(true);
  }

  const bank = PLACES[site].kind !== "hospital";
  const register = site === "register" && <RegisterList readRegister={readRegister} />;
  const ask = bank && <>{register}<TypeIt say={say} label="Ask our agent" example="How much O+ do you have?" /></>;

  function view(): ReactNode {
    if (!onShift) return <Panel pict={<Pict of={BellRing} shake />} title={<Words>Start your shift</Words>} sub="Turns on the alarm, vibration and microphone. Keep this page open."
      middle={ask}
      actions={<button className="main" onClick={start}><BellRing aria-hidden="true" />Start shift</button>} />;
    if (!room) return <Panel pict={<Pict of={Unlink} />} title={<Words>No hospital is connected</Words>} sub="Scan the code on a hospital’s screen to open this page. Until then no alarm can ring here." middle={ask} />;
    if (now.link === "ended") return <Panel pict={<Pict of={Unlink} />} title={<Words>This link has ended</Words>} sub="No alarm can ring here. Scan the code on the hospital’s screen again." />;
    if (now.link === "connecting") return <Panel title={<Words>Connecting…</Words>} sub="No alarm can ring until this page is connected." />;
    if (now.link === "lost" && !talking) return <Lost request={waiting[0] ?? call} />;

    const send = (r: BloodRequest, event: Parameters<Room["send"]>[1]) => () => { room.send(r.id, event); };
    if (call) {
      const { short, phone } = PLACES[call.from];
      const also = waiting.map((r) => <p key={r.id} className="also" role="status">{`${PLACES[r.from].short} also needs ${count(r.units)} of ${minus(r.group)}. It comes up next.`}</p>);
      const hangUp = <button className="quiet" onClick={send(call, "hang_up")}><PhoneOff aria-hidden="true" />Hang up</button>;
      if (call.state === "calling") return <Panel key="calling" pict={<Orb />} title={<Words>{`Calling ${short}…`}</Words>} sub={phone} middle={also} actions={hangUp} />;
      if (call.state === "talking" && voice?.now.voice === "none") {
        const answer = voice.now.said.filter((w) => !w.mine).at(-1)?.words, asked = voice.now.said.length > 0;
        const agree = (event: "on_the_way" | "collect" | "not_needed") => () => { room.send(call.id, "hang_up"); room.send(call.id, event); };
        return <Panel key="tapping" pict={<Pict of={MicOff} size={112} />} title={<Words>No voice on this call</Words>} sub={`Agree with ${short} by tapping instead.`}
          middle={<>{also}<Said now={voice.now} other={short} />{asked && !answer && <p role="status">Waiting for {short} to tap an answer.</p>}</>}
          actions={answer === "yes" ? <>
            <button className="main" onClick={agree("on_the_way")}><Bike aria-hidden="true" />{site === "register" ? "Hilltop is on its way" : "We are on our way"}</button>
            <button className="quiet" onClick={agree("collect")}><Hospital aria-hidden="true" />They will collect it</button></>
          : answer === "no" ? <button className="main" onClick={agree("not_needed")}>OK, stand down</button>
          : <>{!asked && <button className="main" onClick={() => voice.call.say("still_need")}>{WORDS.still_need}</button>}{hangUp}</>} />;
      }
      if (call.state === "talking") return <Panel key="talking" pict={<Pict of={Phone} size={130} />} title={<Words>{`${short} is on the line`}</Words>}
        middle={<>{also}{voice && <Voice {...voice} />}{now.link === "lost"
          ? <p role="status">The page lost its connection, but the call goes on. Keep talking. You can hang up when it is back.</p>
          : <p className="ask-them">Ask them:<strong>“We have it. Do you still need it?”</strong></p>}</>}
        actions={<button className="quiet" disabled={now.link === "lost"} onClick={send(call, "hang_up")}><PhoneOff aria-hidden="true" />Hang up</button>} />;
      return <Panel key="confirmed" pict={<Pict of={CircleHelp} size={104} />} title={<Words>{`Did ${short} say yes?`}</Words>} middle={<>{also}<GiveFirst request={call} readStock={readStock} check /></>} actions={<>
        <button className="main" onClick={send(call, "on_the_way")}><Bike aria-hidden="true" />{site === "register" ? "Hilltop is bringing it" : "We are bringing it"}</button>
        <button className="quiet" onClick={send(call, "collect")}><Hospital aria-hidden="true" />They will collect it</button>
        <button className="quiet" onClick={send(call, "not_needed")}><X aria-hidden="true" />They no longer need it</button></>} />;
    }
    if (waiting.length > 1) return <Panel tone="act" title={<Words>{`${waiting.length} hospitals need blood`}</Words>} sub="In the order they asked. You choose who to call first."
      middle={<ul className="calls">{waiting.map((r) => <Waiting key={r.id} request={r} readStock={readStock} onCall={send(r, "call")} onStop={send(r, "stop_alarm")} />)}</ul>} />;
    if (waiting[0]) return <Alarm key={waiting[0].id} request={waiting[0]} readStock={readStock} say={say} lines={lines.current} onLine={(words) => { if (words) passOn(waiting[0]!, "told_staff", words); }} onCall={send(waiting[0], "call")} onStop={send(waiting[0], "stop_alarm")} />;
    if (delivery) return <Delivery request={delivery} readStock={readStock} onTaken={send(delivery, "received")} />;
    if (ended) return <Ended key={ended.id} request={ended} all={now.requests} readStock={readStock} back={beside ? "Back" : "Back to shift"} onRead={() => hear({ read: ended.id })}
      told={bank && <Told request={ended} report={() => tellRegister(ended)} receipts={receipts.current} />} />;
    const stock = register || <StockList readStock={readStock} />;
    if (beside) return <Panel title={<Words>Ready to ring</Words>} sub="You opened this screen, so its alarm is on. Find blood at the hospital, and answer it here." middle={stock} />;
    return <Panel title={<Words>You are on shift</Words>} sub="This page rings if a hospital needs blood." middle={stock}
      actions={<button className="quiet" onClick={() => setOnShift(false)}>End shift</button>} />;
  }

  return (
    <div className="page desk">
      {openCity && <div className="city" ref={host} />}
      <header><SiteName here={site} addresses={addresses} room={room} free={free} /></header>
      {view()}
    </div>
  );
}

/* ---------- what the page does while it is on ---------- */

/** Keeps the screen from sleeping. The browser drops this whenever the page is hidden, so it is asked again. */
function useAwake(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let over = false, lock: WakeLockSentinel | undefined;
    const keep = () => {
      if (document.visibilityState !== "visible") return;
      wakeSound();
      navigator.wakeLock?.request("screen").then((got) => { if (over) void got.release(); else lock = got; }, () => {});
    };
    keep();
    document.addEventListener("visibilitychange", keep);
    return () => { over = true; document.removeEventListener("visibilitychange", keep); void lock?.release(); };
  }, [on]);
}

function alarmSounds() {
  for (const at of [0, 0.36, 0.72]) { beep(960, 0.2, at, 0.6); beep(720, 0.2, at + 0.18, 0.6); }
  navigator.vibrate?.([350, 100, 350, 100, 350]);
}

/** The hospital is told "alarm on" only when this page has really been painted. A hidden page paints nothing. */
function useTellOnceSeen(shown: BloodRequest[], room: DeskProps["room"]) {
  const ids = shown.map((r) => r.id).join(" ");
  useEffect(() => {
    if (!ids) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => ids.split(" ").forEach((id) => room!.send(id, "alarm_on")));
    });
    return () => cancelAnimationFrame(frame);
  }, [ids, room]);
}

/** Undefined while reading, null when it could not be read. Never a made-up zero. */
function useFridge(readStock: ReadStock, group: Group): Fridge | null | undefined {
  const [fridge, setFridge] = useState<Fridge | null>();
  useEffect(() => {
    let gone = false;
    readStock(group).then((all) => { if (!gone) setFridge(all); }, () => { if (!gone) setFridge(null); });
    return () => { gone = true; };
  }, [group]);
  return fridge;
}
const useStock = (readStock: ReadStock, group: Group) => { const fridge = useFridge(readStock, group); return fridge && fridge.units; };

const SOON = 7; // days
const when = (days: number) => days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;

/** Which bags to take, the one closest to expiry first. Plain code picks them; the staff check them. */
function GiveFirst({ request: r, readStock, check }: { request: BloodRequest; readStock: ReadStock; check?: boolean }) {
  const bags = useFridge(readStock, r.group)?.bags.slice(0, r.units) ?? [];
  if (!bags.length) return null;
  return (
    <div className="first">
      <strong>{r.to === r.for_place ? "Give first" : `${PLACES[r.for_place].short} gives first`}</strong>
      <ul aria-label="Give these bags first">{bags.map((b) => <li key={b.number} className={b.days <= SOON ? "soon" : ""}><b>{b.number}</b><span>expires {when(b.days)}</span></li>)}</ul>
      {check && <p>Closest to expiry first. Check each bag before it leaves.</p>}
    </div>
  );
}

/** What the site's agent says about the alarm. A line with a number we did not give it is not shown: it is made up. */
async function agentLine(say: Say, facts: string): Promise<string> {
  const numbers = (words: string): string[] => words.match(/\d+/g) ?? [];
  const line = (await say(facts)).trim(), given = new Set(numbers(facts));
  return numbers(line).every((n) => given.has(n)) ? line : "";
}

/* ---------- the screens ---------- */

function Alarm({ request: r, readStock, say, lines, onLine, onCall, onStop }: { request: BloodRequest; readStock: ReadStock; say: Say; lines: Map<string, Promise<string>>; onLine: (words: string) => void; onCall: () => void; onStop: () => void }) {
  const stock = useStock(readStock, r.group);
  const [line, setLine] = useState("");
  const from = PLACES[r.from], holder = PLACES[r.for_place], forOther = r.to !== r.for_place;
  const far = km(r.from, r.for_place);

  useEffect(() => {
    if (stock === undefined) return;
    let gone = false;
    if (!lines.has(r.id)) {
      const have = stock === null ? "" : forOther ? ` ${holder.name} has ${count(stock)}.` : ` We have ${count(stock)}.`;
      lines.set(r.id, agentLine(say, `ALERT ${from.name}, ${far} km away, needs ${count(r.units)} of ${r.group}.${have} Phone ${from.phone}.`));
      lines.get(r.id)!.then(onLine, () => {});
    }
    lines.get(r.id)!.then((words) => { if (!gone) setLine(words); }, () => {}); // no line is fine: the facts are already on the screen
    return () => { gone = true; };
  }, [stock]);

  const agent = line && <div className="agent"><Bot size={24} aria-hidden="true" /><p><strong>{forOther ? "The register" : holder.short}’s agent</strong>{line}</p></div>;
  if (forOther) {
    const has = stock === undefined ? "Hilltop has no website of its own." : stock === null ? "Hilltop has no website of its own, and its stock list cannot be read." : `Hilltop has ${stock}, but no website of its own.`;
    return <Panel tone="act" className="alarm" title={<Words>{`Call ${holder.short} now`}</Words>} sub={`${from.name} needs ${count(r.units)} of ${minus(r.group)}. ${has}`} middle={<>{agent}<GiveFirst request={r} readStock={readStock} /></>}
      actions={<><a className="main ringing" href={dial(holder.phone)}><Phone aria-hidden="true" />Call {holder.phone}</a>
        <button className="quiet" onClick={onCall}>Then call {from.short}</button><StopAlarm request={r} onStop={onStop} /></>} />;
  }
  const have = stock === undefined ? "" : stock === null ? " Your stock list cannot be read, so check the fridge." : ` You have ${stock}.`;
  return <Panel tone="act" className="alarm huge" title={<><Flaps group={r.group} /> <span><Words after={0.5}>needed now</Words></span></>}
    middle={<><p className="sub">{`${from.name}, ${far} km. They need ${count(r.units)}.${have}`}</p>{agent}<GiveFirst request={r} readStock={readStock} /></>}
    actions={<><button className="main ringing" onClick={onCall}><Phone aria-hidden="true" />Call {from.phone}</button><StopAlarm request={r} onStop={onStop} /></>} />;
}

/** A hospital that does not answer cannot stop our alarm, so after one call we may. */
function StopAlarm({ request: r, onStop }: { request: BloodRequest; onStop: () => void }) {
  return r.times.calling && <button className="quiet" onClick={onStop}><BellOff aria-hidden="true" />Stop the alarm</button>;
}

function Waiting({ request: r, readStock, onCall, onStop }: { request: BloodRequest; readStock: ReadStock; onCall: () => void; onStop: () => void }) {
  const stock = useStock(readStock, r.group);
  const from = PLACES[r.from];
  const have = stock === undefined ? "" : stock === null ? " Check the fridge: your stock list cannot be read." : r.to === r.for_place ? ` You have ${stock}.` : ` Hilltop has ${stock}.`;
  return (
    <li>
      <strong>{from.name}</strong>
      <p>{`${km(r.from, r.for_place)} km. Needs ${count(r.units)} of ${minus(r.group)}.${have}`}</p>
      <button onClick={onCall}><Phone size={34} strokeWidth={2.5} aria-hidden="true" />Call {from.phone}</button>
      <StopAlarm request={r} onStop={onStop} />
    </li>
  );
}

function Lost({ request: r }: { request?: BloodRequest }) {
  if (!r) return <Panel pict={<Pict of={WifiOff} />} title={<Words>Connection lost</Words>} sub="The alarm cannot ring until it is back. Trying again by itself." />;
  const { short, phone } = PLACES[r.from];
  return <Panel tone="act" className="alarm" pict={<Pict of={WifiOff} />} title={<Words>Connection lost</Words>} line={`Call ${short}.`} sub={`The last we heard, they need ${count(r.units)} of ${minus(r.group)}.`}
    actions={<a className="main ringing" href={dial(phone)}><Phone aria-hidden="true" />Call {phone}</a>} />;
}

function Delivery({ request: r, readStock, onTaken }: { request: BloodRequest; readStock: ReadStock; onTaken: () => void }) {
  const { short } = PLACES[r.from], what = `${count(r.units)} of ${minus(r.group)}`, far = km(r.from, r.for_place);
  if (r.state === "collecting") return <Panel tone="good" pict={<Pict of={Package} />} title={<Words>{`${short} is coming`}</Words>} line="They will collect it." sub={`Pack ${what}. They are ${far} km away.`} middle={<GiveFirst request={r} readStock={readStock} check />}
    actions={<button className="main" onClick={onTaken}><Check aria-hidden="true" />They took it</button>} />;
  return <Panel tone="good" pict={<Pict of={Bike} />} title={<Words>{`On the way to ${short}`}</Words>} sub={`${what}, ${far} km. ${short} has been told.`}
    middle={<div className="road" aria-hidden="true"><span><Droplet size={26} />{PLACES[r.for_place].short}</span><i /><Bike className="travel" size={42} strokeWidth={1.9} /><span><Hospital size={26} />{short}</span></div>} />;
}

function Ended({ request: r, all, readStock, told, back: words, onRead }: { request: BloodRequest; all: BloodRequest[]; readStock: ReadStock; told: ReactNode; back: string; onRead: () => void }) {
  const { short } = PLACES[r.from];
  const back = <button className="main" onClick={onRead}>{words}</button>;
  if (r.state === "received") return <Panel tone="good" pict={<Check className="pict draw" size={172} strokeWidth={1.5} aria-hidden="true" />} title={<Words>{`${short} received it`}</Words>} sub={<Left request={r} readStock={readStock} />} middle={told} actions={back} />;
  const next = all.slice(all.findIndex((o) => o.id === r.id) + 1).find((o) => o.from === r.from && o.group === r.group);
  return <Panel pict={<Pict of={CircleCheck} />} title={<Words>You can stand down</Words>} actions={back}
    sub={r.state === "cancelled" ? `${short} cancelled its request.` : r.times.calling ? `${short} did not answer your call, so this request is closed.` : `There was no answer here, so ${short} ${next ? `asked ${PLACES[next.for_place].short}` : "moved on"}.`} />;
}

function Left({ request: r, readStock }: { request: BloodRequest; readStock: ReadStock }) {
  const left = useStock(readStock, r.group);
  return <>{`Thank you.${typeof left === "number" ? ` ${r.to === r.for_place ? "You have" : "Hilltop has"} ${count(left)} of ${minus(r.group)} left.` : ""}`}</>;
}

/** The bank's agent tells the register once per delivery. It says "has it" only with the register's receipt in hand. */
function Told({ request: r, report, receipts }: { request: BloodRequest; report: Report; receipts: Map<string, Promise<Count>> }) {
  const [state, setState] = useState<"telling" | "failed" | { count: Count; at: string }>("telling");
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let gone = false;
    const show = (next: typeof state) => { if (!gone) setState(next); };
    if (!receipts.has(r.id)) receipts.set(r.id, report(r.group));
    receipts.get(r.id)!.then(
      (got) => show({ count: got, at: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) }),
      () => { receipts.delete(r.id); show("failed"); });
    return () => { gone = true; };
  }, [tries]);

  if (state === "telling") return <div className="told" role="status"><LoaderCircle className="spin" size={28} aria-hidden="true" /><p>Our agent is telling the National Blood Register…</p></div>;
  if (state === "failed") return <div className="told" role="status"><TriangleAlert size={28} aria-hidden="true" /><p><strong>The register did not get this count</strong>It still shows the old one.</p>
    <button onClick={() => { setState("telling"); setTries(tries + 1); }}><RotateCcw size={20} aria-hidden="true" />Tell it again</button></div>;
  return <div className="told" role="status"><Landmark size={28} aria-hidden="true" /><p><strong>The register has it</strong><span>{`${minus(state.count.group)}: ${count(state.count.units)}, received at ${state.at}`}</span></p></div>;
}

const READ_AGAIN = 4000;
const ago = (minutes: number) => minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} hour${minutes < 120 ? "" : "s"} ago`;

/** What every bank last told the register. It reads the list again by itself, so a new report appears without a touch. */
function RegisterList({ readRegister }: { readRegister: ReadRegister }) {
  const [counts, setCounts] = useState<Count[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let next: ReturnType<typeof setTimeout>, gone = false;
    const read = () => readRegister().then((list) => { if (!gone) { setCounts(list); setFailed(false); } }, () => { if (!gone) setFailed(true); })
      .then(() => { if (!gone) next = setTimeout(read, READ_AGAIN); });
    void read();
    return () => { gone = true; clearTimeout(next); };
  }, []);

  const banks = [...new Set(counts.map((c) => c.place))];
  return (
    <div className="register">
      {banks.length > 0 && <table>
        <caption>What each blood bank last told this register</caption>
        <thead><tr><td />{GROUPS.map((g) => <th key={g} scope="col">{minus(g)}</th>)}</tr></thead>
        <tbody>{banks.map((place) => {
          const row = counts.filter((c) => c.place === place), oldest = Math.max(...row.map((c) => c.minutesAgo));
          return <tr key={place}><th scope="row">{PLACES[place].short}<small>{ago(oldest)}</small></th>{GROUPS.map((g) => {
            const c = row.find((o) => o.group === g), newer = c && ago(c.minutesAgo) !== ago(oldest);
            return <td key={g} className={newer ? "newer" : ""}>{c && <b key={c.units}>{c.units}</b>}{newer && <small>{ago(c.minutesAgo)}</small>}</td>;
          })}</tr>;
        })}</tbody>
      </table>}
      {failed && <p className="note" role="status">{`The list cannot be read right now.${banks.length ? " These counts may be old." : ""}`}</p>}
    </div>
  );
}

function StockList({ readStock }: { readStock: ReadStock }) {
  const [read, setRead] = useState<Partial<Record<Group, Fridge | null>>>({});
  const all = Object.entries(read) as [Group, Fridge | null][];
  const old = GROUPS.flatMap((g) => (read[g]?.expired ?? []).map((number) => `${minus(g)} bag ${number}`));
  return (
    <div>
      <ul className="stock">{GROUPS.map((g, i) => <StockCell key={g} group={g} after={i * 0.05} readStock={readStock} onRead={(fridge) => setRead((was) => ({ ...was, [g]: fridge }))} />)}</ul>
      <p className="note">Units in stock and in date.{all.some(([, f]) => f?.bags[0] && f.bags[0].days <= SOON) && " Amber: when the next bag expires."}{all.some(([, f]) => f === null) && " Counts marked ? could not be read."}</p>
      {old.length > 0 && <p className="note out"><Trash2 size={18} aria-hidden="true" /><span>{`Expired, never offered. Take out: ${old.join(", ")}.`}</span></p>}
    </div>
  );
}

function StockCell({ group, after, readStock, onRead }: { group: Group; after: number; readStock: ReadStock; onRead: (fridge: Fridge | null) => void }) {
  const fridge = useFridge(readStock, group), units = fridge && fridge.units;
  useEffect(() => { if (fridge !== undefined) onRead(fridge); }, [fridge]);
  const next = fridge?.bags[0]?.days ?? Infinity;
  return <li className={units === 0 ? "zero" : ""}><strong>{minus(group)}</strong>{units !== undefined && <span style={{ animationDelay: `${after}s` }}>{units ?? "?"}</span>}{next <= SOON && <small>{next === 0 ? "today" : next === 1 ? "1 day" : `${next} days`}</small>}</li>;
}
