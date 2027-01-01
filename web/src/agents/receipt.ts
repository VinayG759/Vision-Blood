import { answersFor, km, PLACES, type Group, type PlaceId } from "../data/places";
import type { BloodRequest, Step } from "../room/room";
import { lasted } from "../room/timeline";
import { called, type StampedMove } from "./moves";
import type { Answer } from "./reply";

export type Ending = "received" | "here" | "none" | "failed" | "cancelled" | "not_needed";
/** `after`: milliseconds since the delivery. `units`: what the register said it now has. */
export type RegisterNews = { state: "telling" | "failed" } | { state: "told"; after: number; units: number };

/** Everything the hospital's page recorded about one emergency. */
export interface Story {
  home: PlaceId;
  need: { group: Group; units: number };
  /** When the button was pressed, by this computer's clock. Not known after a reload. */
  pressed?: number;
  /** The page was reloaded and searched again by itself. */
  restarted?: boolean;
  /** Milliseconds from the press until the first place was told, and until the end when no server saw it. */
  foundAfter?: number;
  endedAfter?: number;
  moves: StampedMove[];
  answers: Partial<Record<PlaceId, Answer>>;
  requests: BloodRequest[];
  /** Requests that were already in the room before this emergency. */
  before: string[];
  register?: RegisterNews;
  ending: Ending;
  /** "Test: one bank lies" was on, with this bank. */
  liar?: PlaceId;
}

export type By = "agent" | "code" | "person" | "unknown";
/** `after` is in milliseconds since the start. Without it the time was not recorded. */
export interface Line { by: By; words: string; after?: number }
export interface Receipt { hospital: string; asked: string; result: string; at?: number; /** What the times count from. */ from: string; lines: Line[] }

export const BY: Record<By, string> = { agent: "Agent", code: "Plain code", person: "Person", unknown: "Not recorded" };
export const NOTES = ["Made-up places and stock.", "An agent can be wrong: staff check the blood itself. Plain code chose the place, not AI."];

const count = (n: number) => `${n} unit${n === 1 ? "" : "s"}`;
const minus = (group: Group) => group.replace("-", "−");
const short = (id: PlaceId) => PLACES[id].short;
const inList = (names: string[]) => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

function said(a?: Answer): string {
  if (!a || a.status === "failed") return "no answer";
  if (a.status === "has") return `has ${count(a.units)}${a.unchecked ? ", not checked against its record" : ""}`;
  if (a.status === "refused") return `says it has ${count(a.units)}`;
  if (a.status === "no") return a.units ? `only ${count(a.units)}` : "has none";
  return a.status === "old" ? "old stock list, not counted" : "unclear reply, not counted";
}

/** The places told for this emergency, in order. After a reload only the last one and those that did not call before it are sure to belong to it. */
function told({ requests, home, before }: Story): BloodRequest[] {
  const mine = requests.filter((r) => r.from === home && !before.includes(r.id)), last = mine.at(-1);
  let start = mine.length - 1;
  while (start > 0 && mine[start - 1]!.state === "moved_on" && mine[start - 1]!.group === last!.group && mine[start - 1]!.units === last!.units) start--;
  return mine.slice(Math.max(0, start));
}

/** The question, and what every place answered. */
function search({ home, pressed, restarted, moves, answers, liar }: Story): Line[] {
  if (pressed === undefined) return [{ by: "unknown", words: "Who was asked and what they answered, because the page was reloaded" }];
  const lines: Line[] = [restarted
    ? { by: "code", after: 0, words: "The search started again after the page was reloaded. What came before is not on this receipt" }
    : { by: "person", after: 0, words: `Find blood was pressed at ${short(home)}` }];
  if (liar) lines.push({ by: "person", after: 0, words: `This was a test: ${short(liar)}’s agent was given a false stock number` });
  const asked = moves.filter((m) => m.did === "asked" && m.who !== home), places = [...new Set(asked.map((m) => m.who as PlaceId))];
  if (places.length) lines.push({ by: "agent", after: asked[0]!.at, words: `${short(home)}’s finder asked ${inList(places.map((id) => (id === "register" ? "the register (for Hilltop)" : short(id))))} at the same time` });
  for (const m of moves) {
    if (m.did === "refused") lines.push({ by: "code", after: m.at, words: m.words!.replace(/\.$/, "") });
    if (m.did !== "replied" && m.did !== "silent") continue;
    const who = m.who as PlaceId, answer = answers[answersFor(who)];
    const words = who === home ? `${short(home)}’s storage agent ${answer?.status === "failed" || m.did === "silent" ? "could not check its own storage" : `checked its own storage: ${said(answer)}`}`
      : `${called(who)}’s agent${who === "register" ? ", for Hilltop" : ""}: ${m.did === "silent" ? (places.includes(who) ? "no answer" : "could not be asked") : answer ? said(answer) : "answered, but its claim was not checked yet"}`;
    lines.push({ by: "agent", after: m.at, words });
  }
  for (const who of places) if (!moves.some((m) => m.who === who && (m.did === "replied" || m.did === "silent"))) lines.push({ by: "unknown", words: `An answer from ${who === "register" ? "the register" : short(who)}` });
  return lines;
}

/** What plain code chose, and why. */
const choices = ({ home, moves }: Story) => moves.filter((m) => m.did === "chose" && m.ok).map((m, i) => {
  const place = (Object.keys(PLACES) as PlaceId[]).find((id) => short(id) === m.words)!;
  return { place, line: { by: "code", after: m.at, words: `${m.words} was chosen: the ${i ? "next " : ""}nearest with enough${m.unheard ? " that answered in time" : ""}, ${km(home, place)} km away` } satisfies Line };
});

/** What happened with one place that was told. `since` turns the server's clock into time since the start. */
function steps(r: BloodRequest, home: PlaceId, since: (at: number) => number | undefined): Line[] {
  const caller = called(r.to), owner = r.to === "register" ? "The register" : short(r.for_place);
  const delivering = r.times.on_the_way ?? r.times.collecting;
  const words: Partial<Record<Step, [By, string]>> = {
    sent: ["code", `${caller}’s screen was told`],
    alarm_on: ["code", `${caller}’s alarm rang`],
    calling: ["person", `${caller} called ${short(home)}`],
    talking: ["person", `${short(home)} answered the call`],
    confirmed: ["person", "The call ended"],
    moved_on: r.times.calling ? ["unknown", `${caller}’s alarm was stopped before its call was answered`] : ["code", `${caller} did not call, so its alarm was stopped`],
    on_the_way: ["person", `${owner} said it is bringing the blood`],
    collecting: ["person", `${owner} said ${short(home)} will collect the blood`],
    received: ["person", r.times.collecting ? "The blood was marked as received" : `${short(home)} received the blood`],
    cancelled: ["person", delivering ? `${short(home)} stopped the delivery` : `${short(home)} cancelled the request`],
    not_needed: ["person", `${caller} closed the request as no longer needed`],
  };
  return (Object.entries(words) as [Step, [By, string]][]).filter(([step]) => r.times[step]).sort(([a], [b]) => r.times[a]! - r.times[b]!)
    .map(([step, [by, text]]) => ({ by, words: text, after: since(r.times[step]!) }));
}

function registerLine(last: BloodRequest, group: Group, received: number | undefined, news?: RegisterNews): Line {
  const agent = `${called(last.to)}’s agent`;
  if (news?.state === "told") return { by: "agent", after: received === undefined ? undefined : received + news.after, words: `${agent} told the register its new count: ${count(news.units)} of ${minus(group)}` };
  if (news?.state === "failed") return { by: "agent", words: `${agent} could not give the register its new count` };
  return { by: "unknown", words: `The register’s new count for ${short(last.for_place)}` };
}

function result({ home, ending, answers }: Story, last?: BloodRequest): string {
  const nothing = "No blood was received.";
  if (ending === "received") return `Received from ${PLACES[last!.for_place].name}, ${km(home, last!.for_place)} km away`;
  if (ending === "here") return `Found in ${short(home)}’s own storage`;
  if (ending === "cancelled") return `Cancelled by ${short(home)}. ${nothing}`;
  if (ending === "not_needed") return `Closed by ${called(last!.to)} as no longer needed. ${nothing}`;
  if (ending === "failed") return `The other agents did not answer. ${nothing}`;
  return `Nobody ${last ? "else " : ""}${allSaidNo(home, answers) ? "had" : "confirmed"} enough. ${nothing}`;
}
const allSaidNo = (home: PlaceId, answers: Story["answers"]) => (Object.keys(PLACES) as PlaceId[]).every((id) => id === home || id === "register" || answers[id]?.status === "no");

/** In order of time. Two clocks are involved, so a line never comes before the one that caused it. Lines without a time stay at their end. */
function inOrder(story: Line[], caused: Line[]): Line[] {
  let latest = 0;
  const keyed = [...story.map((line) => ({ line, key: line.after ?? (story.length === 1 ? -1 : Infinity) })), ...caused.map((line) => ({ line, key: (latest = Math.max(latest, line.after ?? latest)) }))];
  return keyed.sort((a, b) => a.key - b.key).map(({ line }) => line);
}

/** The record of one emergency, built only from what was recorded. What was not is said, never guessed. */
export function makeReceipt(story: Story): Receipt {
  const { home, need, pressed, foundAfter, endedAfter, moves, answers, register, ending } = story;
  const requests = told(story), last = requests.at(-1), start = requests[0]?.times.sent;
  const since = (at: number) => (start === undefined || (pressed !== undefined && foundAfter === undefined) ? undefined : at - start + (foundAfter ?? 0));
  const caused: Line[] = [], chosen = choices(story);
  for (const r of requests) {
    const at = chosen.findIndex((c) => c.place === r.for_place);
    if (at >= 0) caused.push(chosen.splice(at, 1)[0]!.line);
    const wrote = moves.find((m) => m.did === "told_staff" && m.who === r.to);
    const lines = steps(r, home, since);
    if (wrote) lines.push({ by: "agent", after: wrote.at, words: `${called(r.to)}’s alert agent wrote the message for its staff` });
    caused.push(...lines.sort((a, b) => (a.after ?? 0) - (b.after ?? 0)));
  }
  caused.push(...chosen.map((c) => c.line)); // chosen, but no server could tell them
  if (ending === "received") caused.push(registerLine(last!, need.group, since(last!.times.received!), register));
  if (ending === "cancelled" && !last?.times.cancelled) caused.push({ by: "person", after: endedAfter, words: `${short(home)} cancelled the request` });
  const gaveUp = moves.filter((m) => m.did === "chose" && !m.ok).at(-1);
  if (ending === "here") caused.push({ by: "code", after: gaveUp?.at, words: `${short(home)} has enough itself, so nobody ${last ? "further" : "else"} was alarmed` });
  if (ending === "none") caused.push({ by: "code", after: gaveUp?.at, words: `No ${last ? "other " : ""}place ${allSaidNo(home, answers) ? "had" : "confirmed"} enough, so the page showed who to call` });
  if (ending === "failed") caused.push({ by: "code", words: "No other place’s agent answered, so the page showed who to call" });
  return {
    hospital: PLACES[home].name, asked: `${count(need.units)} of ${minus(need.group)}`, result: `${story.liar ? "Test. " : ""}${result(story, last)}`,
    at: pressed ?? start, from: pressed === undefined ? "the first time the server recorded" : story.restarted ? "the new search" : "the press",
    lines: inOrder(search(story), caused),
  };
}

export const when = (at: number) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const timeOf = ({ after }: Line) => (after === undefined ? "" : lasted(after));

/** The receipt as a plain text file, which opens anywhere. */
export function asText(r: Receipt): string {
  return [
    "VISION BLOOD: EMERGENCY RECEIPT", "",
    `Hospital    ${r.hospital}`, `Asked for   ${r.asked}`, `Started     ${r.at === undefined ? "Not recorded" : when(r.at)}`, `Result      ${r.result}`, "",
    `Times count from ${r.from}.`, "",
    ...r.lines.map((l) => `${timeOf(l).padEnd(13)}${BY[l.by].padEnd(14)}${l.words}`), "",
    ...NOTES, "",
  ].join("\r\n");
}
