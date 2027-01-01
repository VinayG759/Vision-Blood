import type { Group } from "../data/places";
import { minus } from "../screens/parts";

/** One bag of blood. `n` only makes sure that no two bags sway in step. */
export function Bag({ group, n }: { group: Group; n?: number }) {
  return (
    <svg className={n ? "bag" : "small"} viewBox="0 0 80 124" aria-hidden="true" style={n ? { animationDelay: `${-((n * 0.37) % 3).toFixed(2)}s` } : undefined}>
      <path fill="none" stroke="#8aa3ad" strokeWidth="3" d="M40 2v10" />
      <path fill="#d5e4ea" d="M12 12h56a8 8 0 0 1 8 8v70c0 10-7 16-16 16H20c-9 0-16-6-16-16V20a8 8 0 0 1 8-8z" />
      <path fill="#7c1d2b" d="M9 34c10-5 20 4 31 0s21-4 31 0v55c0 8-5 12-12 12H21c-7 0-12-4-12-12z" />
      <path fill="#611421" d="M59 31c5 0 8 1 12 3v55c0 8-5 12-12 12h-6c5-2 6-6 6-12z" />
      <path fill="#fff" d="M17 48h40v34H17z" />
      <text x="37" y="72" textAnchor="middle" fontSize={group.length > 2 ? 20 : 23} fontWeight="800" fill="#0b1e2d">{minus(group)}</text>
      <path fill="none" stroke="#8aa3ad" strokeWidth="5" strokeLinecap="round" d="M30 106v12M50 106v8" />
    </svg>
  );
}

const Gap = () => (
  <svg className="gap" viewBox="0 0 80 124" aria-hidden="true">
    <path fill="none" stroke="#ffd58a" strokeWidth="2.5" strokeDasharray="6 6" d="M12 12h56a8 8 0 0 1 8 8v70c0 10-7 16-16 16H20c-9 0-16-6-16-16V20a8 8 0 0 1 8-8z" />
  </svg>
);

const BAGS: [Group, number][] = [["O+", 3], ["A+", 3], ["B+", 3], ["AB+", 2], ["O-", 2], ["A-", 1], ["B-", 1], ["AB-", 2]];

/** A fridge with a bin for every group. AB negative stands empty, has just arrived, or is there as on any good morning. */
export function Shelf({ rare, label }: { rare: "missing" | "landed" | "there"; label: string }) {
  let n = rare === "there" ? 18 : 1;
  return (
    <div className="shelf" role="img" aria-label={label}>
      {BAGS.map(([group, bags]) => {
        const here = Array.from({ length: bags }, () => n++).map((n) => <Bag key={n} group={group} n={n} />);
        const night = group === "AB-" && rare !== "there";
        return (
          <div key={group} className={night ? "bin none" : "bin"}>
            <div className="bags">{!night ? here : rare === "landed" ? <span className="lands">{here}</span> : <Gap />}</div>
            <strong>{minus(group)}</strong>
          </div>
        );
      })}
    </div>
  );
}
