import { CalendarClock, ClipboardCheck, ListOrdered, Network, PhoneCall, Plug, ScrollText, Search, Truck } from "lucide-react";
import { useEffect, useState } from "react";
import { TypeIt } from "../screens/parts";
import { COMING, Demo, IDLE } from "./Demo";
import type { Need } from "./Root";
import { Shelf } from "./Shelf";
import { Morning, Night, Town } from "./Town";
import "./landing.css";

const TITLE = "Finds the blood a hospital does not have.";

/** From the first skill, at the ground, to the one that is not built. */
const FLOORS = [
  { Icon: Search, name: "Finds blood in an emergency", what: "Asks every connected place at once. Plain code picks the nearest with enough" },
  { Icon: PhoneCall, name: "Calls the right people", what: "The alarm rings there and staff call by voice. No call in 45 seconds? The next place is told" },
  { Icon: ClipboardCheck, name: "Updates the national register", what: "After a delivery the bank's agent reports its new count. Ours is a demo register" },
  { Icon: CalendarClock, name: "Tracks expiry dates", what: "Every bag has its own date. Expired blood is never offered" },
  { Icon: ListOrdered, name: "Says which bag to give first", what: "The one closest to expiry. Staff still check every bag" },
  { Icon: Truck, name: "Next: offers blood before it expires", what: "Not built yet. Blood that expires soon goes to a hospital that can use it", next: true },
];

const CHECKS = [
  { Icon: Network, name: "Watch the agents talk", what: "See who is asked and what each one answers" },
  { Icon: ScrollText, name: "Read the full log", what: "Every request and every reply, ready to download" },
  { Icon: Plug, name: "Connect your own site", what: "Our agent asks yours a question. It is marked not verified and never used in an emergency" },
];

const DAYS = 121, UPDATED = 25, IN_A_ROW = 17, APART = 27;

export interface LandingProps {
  /** Opens the hospital's screen, with this request filled in if one was typed. */
  onStart: (first?: Need) => void;
  /** Gives typed words to this site's own agent and returns what it said. */
  say: (words: string) => Promise<string>;
}

export function Landing({ onStart, say }: LandingProps) {
  const [step, go] = useState(IDLE);
  const landed = step === COMING;
  useEffect(() => {
    const typed = (e: Event) => { const { group, units } = (e as CustomEvent<Need>).detail; onStart({ group, units }); };
    window.addEventListener("fill-request", typed);
    return () => window.removeEventListener("fill-request", typed);
  }, [onStart]);
  const start = (look: string) => <button className={`btn ${look}`} onClick={() => onStart()}>Try an emergency</button>;

  return (
    <main className="landing">
      <section className="dusk">
        <Town />
        <div className="in">
          <div className="bar"><strong>Vision Blood</strong><nav aria-label="On this page"><a href="#how">How it works</a><a href="#why">Why it matters</a><a href="#story">Our story</a></nav></div>
          <div className="opening">
            <h1>{TITLE.split(" ").map((word, i) => <span key={word}><span className="rises" style={{ animationDelay: `${i * 0.07}s` }}>{word}</span> </span>)}</h1>
            <div className="offer"><p>One press asks every connected blood bank at the same time. The nearest one with enough gets an alarm, and its staff call you.</p>{start("light")}</div>
          </div>
        </div>
      </section>

      <section className="empty"><div className="in">
        <div className="two"><h2>A patient needs AB negative. The shelf is empty.</h2><p>Only about 1 in 20 Indian donors is Rh negative. When a patient needs it now, someone has to find out who has it.</p></div>
        <Shelf rare={landed ? "landed" : "missing"} label={`A blood fridge with eight groups. AB negative ${landed ? "has 2 bags" : "is empty"}.`} />
        <div className="ways">
          <strong>Today: one phone call after another</strong>
          <div className="calls-now">{["Eastside", "Riverside", "Northgate"].flatMap((name, i) => [<span key={name} className="dialled" style={{ animationDelay: `${i * 2}s` }}>Call {name}</span>, <span key={`after ${name}`}>Wait</span>])}</div>
          <strong>With Vision Blood: everyone at once</strong>
          <div className="calls-now"><span className="once">One press, four answers</span></div>
        </div>
      </div></section>

      <section id="how" aria-labelledby="how-title"><div className="in">
        <div className="two"><h2 id="how-title">Press once. Both sides move.</h2><p>Each place has its own website and its own agent, a program that answers for it. Plain code picks the nearest place with enough. The AI never makes that choice.</p></div>
        <Demo step={step} go={go} />
      </div></section>

      <section id="story" aria-labelledby="story-title"><Night /><div className="in"><div className="tale">
        <h2 id="story-title">Why I built this</h2>
        <p>Six years ago, my friend met with an accident. We carried him to a nearby hospital.</p>
        <p>He had lost a lot of blood, and he needed AB negative. It was a small hospital, and it did not have enough in reserve.</p>
        <p>The hospital started contacting other hospitals. The blood did not come in time. He was no more.</p>
        <p className="so">Vision Blood asks every connected place at the same moment, so that search does not use up the time a patient has.</p>
        <p className="by">Vinay, who built Vision Blood</p>
      </div></div></section>

      <section id="why"><div className="in two">
        <div className="stack">
          <svg className="days" viewBox="0 0 454 211" role="img" aria-label={`${DAYS} days. ${UPDATED} are filled in.`}>
            {Array.from({ length: DAYS }, (_, i) => <rect key={i} x={(i % IN_A_ROW) * APART} y={Math.floor(i / IN_A_ROW) * APART} width="22" height="22" className={i < UPDATED ? "updated" : undefined} style={i < UPDATED ? { animationRange: `entry ${20 + i * 3}% entry ${40 + i * 3}%` } : undefined} />)}
          </svg>
          <p className="small-print">Each square is one day. 25 are yellow: the days the blood bank updated its stock. They are counted, not in date order.</p>
        </div>
        <div className="stack">
          <h2>Updated on 25 of 121 days</h2>
          <p>India has a national register of blood stock. It only helps if the numbers are fresh. This is one government blood bank in Maharashtra.</p>
          <p><strong className="yellow">93 government-run blood banks there were fined over ₹12.72 lakh</strong> between December 2022 and April 2023 for not updating daily. In August 2026 the state ordered every blood centre to do it each day.</p>
          <p>Here, the blood bank's agent updates our demo register after each delivery.</p>
          <p className="sources">Sources: Free Press Journal, 17 Nov 2023. Maharashtra FDA order, 6 Aug 2026. Rh negative: a study of donors across India.</p>
        </div>
      </div></section>

      <section className="skills"><div className="in two">
        <div className="stack">
          <h2>One agent. A new floor for each skill.</h2>
          <p>We began with one job: find blood in an emergency. Every floor above it is something the same agents learned later.</p>
          <p>We think this is how agents will reach every field: a new need becomes one more skill. Ours covers blood today, and only blood.</p>
          <h3>And you can check everything</h3>
          {CHECKS.map(({ Icon, name, what }) => <div key={name} className="check"><Icon size={30} aria-hidden="true" /><p><strong>{name}</strong><br />{what}</p></div>)}
        </div>
        <div className="house">
          <ol>{FLOORS.map(({ Icon, name, what, next }) => <li key={name} className={next ? "floor next" : "floor"}><Icon size={34} aria-hidden="true" /><div><strong>{name}</strong><span>{what}</span></div></li>)}</ol>
          <div className="door" />
        </div>
      </div></section>

      <section className="dawn"><Morning /><div className="in">
        <h2>Morning. The shelf is full again.</h2>
        <Shelf rare="there" label="A full blood fridge" />
        <div className="two">
          <div className="stack">
            <h3 className="your-turn">Your turn</h3>
            <p>No account and no key needed. Pick a blood group and press once.</p>
            {start("dark")}
            <TypeIt say={say} label="Or type it" example="We need 2 units of AB negative" />
          </div>
          <div className="stack close">
            <h3>What it does not do</h3><p>It never decides which blood is safe for a patient. It never ranks patients. It holds no patient names. It cannot reserve blood: people agree by voice.</p>
            <h3>Who pays</h3><p>Hospitals pay a monthly subscription. Blood banks join free.</p>
            <h3>Where we think this goes</h3><p>No hospital today works without a phone. We believe AI agents will be the same: when every other place answers through one, a hospital cannot stay in the old era.</p>
            <p>Maharashtra already orders every blood centre to update its stock each day. We expect governments to require systems like this too.</p>
          </div>
        </div>
        <footer><span>Vision Blood. All places and stock are made up.</span><a href="https://github.com/VinayG759/Vision-Blood">Code on GitHub, MIT licence</a></footer>
      </div></section>
    </main>
  );
}
