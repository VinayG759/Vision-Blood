import { useEffect, useRef, type ReactNode } from "react";
import { BankStaff, Doctor } from "./People";
import { Bag } from "./Shelf";

/** The steps of the small picture of the product. Nothing here asks an agent: every place and number is made up, and the same as in the app. */
export const IDLE = 0, ASKING = 1, FOUND = 2, ALARM = 3, COMING = 4;

const PLACES = [
  { name: "Eastside Blood Bank", km: "4 km", answer: "Has 3 units", nearest: true },
  { name: "Riverside Blood Bank", km: "5 km", answer: "Has 2 units. Further away" },
  { name: "Northgate Hospital", km: "6 km", answer: "Has none" },
  { name: "Hilltop, from the register", km: "9 km", answer: "Has 2 units. Further away" },
];

export function Demo({ step, go }: { step: number; go: (step: number) => void }) {
  const later = useRef<ReturnType<typeof setTimeout>[]>([]);
  const hospital = useRef<HTMLDivElement>(null);
  const stop = () => later.current.forEach(clearTimeout);
  useEffect(() => stop, []);

  /** The pressed button goes away, so the keyboard stays at its place: the next button is one Tab on. */
  function press(now: number, then: [number, number][] = []) {
    stop();
    go(now);
    later.current = then.map(([ms, next]) => setTimeout(() => go(next), ms));
    hospital.current!.focus({ preventScroll: true });
  }
  const answered = step >= FOUND;

  return (
    <>
      <div className="places">
        {PLACES.map(({ name, km, answer, nearest }, i) => (
          <div key={name} className={`place ${answered ? (nearest ? "nearest" : "passed") : ""}`} style={{ animationDelay: `${i * 0.14}s` }}>
            <strong>{name}</strong><strong>{km}</strong><span>{step === IDLE ? "Not asked yet" : answered ? answer : "Asking now"}</span>
          </div>
        ))}
      </div>
      <div className="sides">
        <div className="side hospital">
          <div className="person"><Doctor /></div>
          <div ref={hospital} tabIndex={-1} role="group" aria-label="The hospital’s screen in this demo" aria-live="polite">
            {step === IDLE && <Sheet key={step} of="Lakeside Hospital" title="We need 2 units of AB−"><button className="btn dark" onClick={() => press(ASKING, [[1300, FOUND], [3000, ALARM]])}>Find blood now</button></Sheet>}
            {step === ASKING && <Sheet key={step} of="Lakeside Hospital" title="Asking 4 places"><span>One question, all at the same time</span></Sheet>}
            {step === FOUND && <Sheet key={step} of="Lakeside Hospital" title="Eastside, 4 km"><span>It has 3 units. Its alarm is starting</span></Sheet>}
            {step === ALARM && <Sheet key={step} of="Lakeside Hospital" title="Eastside is calling"><button className="btn urgent" onClick={() => press(COMING)}>Answer</button></Sheet>}
            {step === COMING && <Sheet key={step} tone="agreed" of="Lakeside Hospital" title="On the way: 2 units of AB−">
              <span className="lands corner"><Bag group="AB-" /><Bag group="AB-" /></span>
              <button className="btn deep" onClick={() => press(IDLE)}>Play again</button>
            </Sheet>}
          </div>
        </div>
        <div className="side bank">
          <div className="person"><BankStaff /></div>
          <div role="group" aria-label="The blood bank’s screen in this demo" aria-live="polite">
            {step < ALARM && <Sheet tone="calm" of="Eastside Blood Bank" title="On shift. All quiet"><span>3 units of AB− in the fridge</span></Sheet>}
            {step === ALARM && <Sheet key={step} tone="alerted" of="Eastside Blood Bank" title="Lakeside needs 2 units of AB−"><span>Calling the hospital now</span></Sheet>}
            {step === COMING && <Sheet key={step} tone="agreed" of="Eastside Blood Bank" title="We are bringing it"><span>The register gets the new count after delivery</span></Sheet>}
          </div>
        </div>
      </div>
    </>
  );
}

function Sheet({ tone = "", of, title, children }: { tone?: string; of: string; title: string; children: ReactNode }) {
  return <div className={`sheet ${tone}`}><strong>{of}</strong><div className="big">{title}</div>{children}</div>;
}
