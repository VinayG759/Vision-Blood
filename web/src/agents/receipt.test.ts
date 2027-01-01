import { describe, expect, test } from "vitest";
import type { PlaceId } from "../data/places";
import type { BloodRequest, Step } from "../room/room";
import type { StampedMove } from "./moves";
import { asText, makeReceipt, type Story } from "./receipt";
import type { Answer } from "./reply";

const PRESSED = new Date(2027, 0, 1, 14, 2, 5).getTime();
const SERVER = PRESSED + 7_000; // the server's clock is not this computer's clock
const site = (place: PlaceId): PlaceId => (place === "hilltop" ? "register" : place);
const answer = (place: PlaceId, status: Answer["status"], units = 0): Answer => ({ place, status, units, reply: `STOCK ${place} AB- ${units} 1` });
const asked: StampedMove[] = (["lakeside", "northgate", "eastside", "riverside", "register"] as PlaceId[]).map((who) => ({ who, did: "asked", at: 1_000 }));
const replied = (place: PlaceId, at: number): StampedMove => ({ who: site(place), did: "replied", at });
const chose = (words: string, at: number, more: Partial<StampedMove> = {}): StampedMove => ({ who: "finder", did: "chose", ok: true, words, at, ...more });
const request = (id: string, place: PlaceId, state: Step, from: number, steps: Partial<Record<Step, number>>): BloodRequest => ({
  id, from: "lakeside", to: site(place), for_place: place, group: "AB-", units: 2, state,
  times: Object.fromEntries(Object.entries({ sent: 0, ...steps }).map(([step, after]) => [step, SERVER + from + after])),
});
const DELIVERED = { alarm_on: 400, calling: 9_000, talking: 12_000, confirmed: 30_000, on_the_way: 31_000, received: 90_000 };

/** Eastside is the nearest of two that have it, and brings it. */
const normal: Story = {
  home: "lakeside", need: { group: "AB-", units: 2 }, pressed: PRESSED, foundAfter: 4_000, ending: "received", before: [],
  answers: { lakeside: answer("lakeside", "no", 1), northgate: answer("northgate", "no"), eastside: answer("eastside", "has", 3), riverside: answer("riverside", "has", 2), hilltop: answer("hilltop", "old", 5) },
  moves: [...asked, replied("lakeside", 2_000), replied("northgate", 3_000), replied("riverside", 3_200), replied("hilltop", 3_500), replied("eastside", 3_900), chose("Eastside", 3_900),
    { who: "eastside", did: "told_staff", words: "Call now", at: 6_500 }, { who: "eastside", did: "told_register", words: "1 unit of AB−", at: 96_000 }],
  requests: [request("r1", "eastside", "received", 4_000, DELIVERED)],
  register: { state: "told", after: 2_000, units: 1 },
};
const told = (story: Story) => makeReceipt(story).lines.map((l) => `${l.after ?? "-"} ${l.by}: ${l.words}`);

describe("a normal delivery", () => {
  test("says every step in order, with its time from the press and who did it", () => {
    expect(told(normal)).toEqual([
      "0 person: Find blood was pressed at Lakeside",
      "1000 agent: Lakeside’s finder asked Northgate, Eastside, Riverside and the register (for Hilltop) at the same time",
      "2000 agent: Lakeside’s storage agent checked its own storage: only 1 unit",
      "3000 agent: Northgate’s agent: has none",
      "3200 agent: Riverside’s agent: has 2 units",
      "3500 agent: The register’s agent, for Hilltop: old stock list, not counted",
      "3900 agent: Eastside’s agent: has 3 units",
      "3900 code: Eastside was chosen: the nearest with enough, 4 km away",
      "4000 code: Eastside’s screen was told",
      "4400 code: Eastside’s alarm rang",
      "6500 agent: Eastside’s alert agent wrote the message for its staff",
      "13000 person: Eastside called Lakeside",
      "16000 person: Lakeside answered the call",
      "34000 person: The call ended",
      "35000 person: Eastside said it is bringing the blood",
      "94000 person: Lakeside received the blood",
      "96000 agent: Eastside’s agent told the register its new count: 1 unit of AB−",
    ]);
  });
  test("starts with what was asked for, where, when and how it ended", () => {
    expect(makeReceipt(normal)).toMatchObject({ hospital: "Lakeside Hospital", asked: "2 units of AB−", at: PRESSED, result: "Received from Eastside Blood Bank, 4 km away" });
  });
  test("other emergencies in the same room are not in it", () => {
    const earlier = request("r0", "riverside", "moved_on", -60_000, { moved_on: 46_000 }), elsewhere = { ...request("x", "eastside", "received", 0, DELIVERED), from: "northgate" as const };
    expect(told({ ...normal, before: ["r0"], requests: [earlier, elsewhere, ...normal.requests] })).toEqual(told(normal));
  });
});

test("the register: not recorded until it has answered, and a failure is said", () => {
  expect(told({ ...normal, register: undefined }).at(-1)).toBe("- unknown: The register’s new count for Eastside");
  expect(told({ ...normal, register: { state: "telling" } }).at(-1)).toBe("- unknown: The register’s new count for Eastside");
  expect(told({ ...normal, register: { state: "failed" } }).at(-1)).toBe("- agent: Eastside’s agent could not give the register its new count");
});

test("a place that did not call is named, and so is who was told next", () => {
  const story: Story = { ...normal, register: undefined,
    moves: [...normal.moves.filter((m) => !m.did.startsWith("told")), chose("Riverside", 50_050)],
    requests: [request("r1", "eastside", "moved_on", 4_000, { alarm_on: 400, moved_on: 46_000 }), request("r2", "riverside", "received", 50_100, { alarm_on: 300, calling: 5_000, talking: 6_000, confirmed: 9_000, collecting: 9_500, received: 99_000 })] };
  expect(told(story).slice(8)).toEqual([
    "4000 code: Eastside’s screen was told",
    "4400 code: Eastside’s alarm rang",
    "50000 code: Eastside did not call, so its alarm was stopped",
    "50050 code: Riverside was chosen: the next nearest with enough, 5 km away",
    "50100 code: Riverside’s screen was told",
    "50400 code: Riverside’s alarm rang",
    "55100 person: Riverside called Lakeside",
    "56100 person: Lakeside answered the call",
    "59100 person: The call ended",
    "59600 person: Riverside said Lakeside will collect the blood",
    "149100 person: The blood was marked as received",
    "- unknown: The register’s new count for Riverside",
  ]);
});

test("a place whose call was not answered did call, and who stopped the alarm is not known", () => {
  const story = { ...normal, requests: [request("r1", "eastside", "moved_on", 4_000, { alarm_on: 400, calling: 5_000, moved_on: 60_000 }), request("r2", "riverside", "received", 64_100, DELIVERED)] };
  expect(told(story)).toContain("64000 unknown: Eastside’s alarm was stopped before its call was answered");
});

test("somebody nearer who did not answer in time is not hidden", () => {
  const moves: StampedMove[] = [...asked, replied("lakeside", 2_000), { who: "eastside", did: "silent", at: 5_000 }, replied("riverside", 3_000), chose("Riverside", 5_000, { unheard: true })];
  const lines = told({ ...normal, moves, requests: [request("r1", "riverside", "received", 5_100, DELIVERED)], foundAfter: 5_100 });
  expect(lines).toContain("5000 agent: Eastside’s agent: no answer");
  expect(lines).toContain("5000 code: Riverside was chosen: the nearest with enough that answered in time, 5 km away");
  expect(lines).toContain("- unknown: An answer from Northgate"); // asked, and nothing was heard before the end
});

describe("cancelled", () => {
  test("while searching: only what had happened by then", () => {
    const receipt = makeReceipt({ ...normal, ending: "cancelled", endedAfter: 2_500, moves: [...asked, replied("lakeside", 2_000)], requests: [], foundAfter: undefined, register: undefined });
    expect(receipt.result).toBe("Cancelled by Lakeside. No blood was received.");
    expect(receipt.lines.filter((l) => l.by !== "unknown").map((l) => l.words)).toEqual([
      "Find blood was pressed at Lakeside", expect.stringMatching(/^Lakeside’s finder asked/), "Lakeside’s storage agent checked its own storage: only 1 unit", "Lakeside cancelled the request"]);
    expect(receipt.lines.map((l) => l.words).join()).not.toMatch(/register’s new count/);
  });
  test("after a place was told: the server's time", () => {
    const story: Story = { ...normal, ending: "cancelled", endedAfter: 9_999, register: undefined, requests: [request("r1", "eastside", "cancelled", 4_000, { alarm_on: 400, cancelled: 5_000 })] };
    expect(told(story).filter((l) => l.includes("cancelled"))).toEqual(["9000 person: Lakeside cancelled the request"]);
  });
  test("blood that was on its way but never came", () => {
    const story: Story = { ...normal, ending: "cancelled", register: undefined, requests: [request("r1", "eastside", "cancelled", 4_000, { ...DELIVERED, received: undefined as never, cancelled: 300_000 })] };
    delete story.requests[0]!.times.received;
    expect(told(story).at(-1)).toMatch(/^304000 person: Lakeside stopped the delivery$/);
  });
});

test("nobody had it: that is the result, with every answer", () => {
  const none = { who: "finder", did: "chose", ok: false, words: "Nobody has enough.", at: 4_000 } as const;
  const answers = Object.fromEntries((["lakeside", "northgate", "eastside", "riverside", "hilltop"] as const).map((p) => [p, answer(p, "no")]));
  const moves = [...asked, ...(["lakeside", "northgate", "eastside", "riverside", "hilltop"] as const).map((p) => replied(p, 3_000)), none];
  const story: Story = { ...normal, ending: "none", answers, moves, requests: [], foundAfter: undefined, register: undefined };
  expect(makeReceipt(story).result).toBe("Nobody had enough. No blood was received.");
  expect(told(story).at(-1)).toBe("4000 code: No place had enough, so the page showed who to call");
  const unsure = { ...story, answers: { ...answers, eastside: answer("eastside", "failed") } };
  expect(makeReceipt(unsure).result).toBe("Nobody confirmed enough. No blood was received.");
});

test("agents that did not answer are never written down as nobody having it", () => {
  const story: Story = { ...normal, ending: "failed", answers: {}, moves: asked.map((m) => ({ ...m, did: "silent", at: 5_000 })), requests: [], foundAfter: undefined, register: undefined };
  expect(makeReceipt(story).result).toBe("The other agents did not answer. No blood was received.");
  expect(told(story).join()).not.toMatch(/had enough|has none|asked Northgate/);
});

test("blood found at home: nobody else was alarmed", () => {
  const story: Story = { ...normal, ending: "here", answers: { lakeside: answer("lakeside", "has", 2) }, requests: [], foundAfter: undefined, register: undefined,
    moves: [...asked, replied("lakeside", 2_000), { who: "finder", did: "chose", ok: false, words: "…", at: 2_000 }] };
  expect(makeReceipt(story).result).toBe("Found in Lakeside’s own storage");
  expect(told(story)).toContain("2000 code: Lakeside has enough itself, so nobody else was alarmed");
  expect(told(story).join()).not.toMatch(/register’s new count/);
});

test("the other side closed the request", () => {
  const story: Story = { ...normal, ending: "not_needed", register: undefined, requests: [request("r1", "eastside", "not_needed", 4_000, { alarm_on: 400, calling: 9_000, talking: 12_000, confirmed: 30_000, not_needed: 31_000 })] };
  expect(makeReceipt(story).result).toBe("Closed by Eastside as no longer needed. No blood was received.");
  expect(told(story).at(-1)).toBe("35000 person: Eastside closed the request as no longer needed");
});

test("after a reload the search is not recorded, and nothing is made up for it", () => {
  const story: Story = { ...normal, pressed: undefined, foundAfter: undefined, answers: {}, moves: [] };
  const receipt = makeReceipt(story);
  expect(receipt.at).toBe(SERVER + 4_000);
  expect(receipt.from).toBe("the first time the server recorded");
  expect(told(story).slice(0, 3)).toEqual(["- unknown: Who was asked and what they answered, because the page was reloaded", "0 code: Eastside’s screen was told", "400 code: Eastside’s alarm rang"]);
});

test("a search that started again after a reload says where it begins", () => {
  expect(told({ ...normal, restarted: true })[0]).toBe("0 code: The search started again after the page was reloaded. What came before is not on this receipt");
});

test("the saved text has every line, says the places are made up, and holds nothing secret", () => {
  const leaky = { ...normal, answers: { ...normal.answers, eastside: { ...answer("eastside", "has", 3), reply: "STOCK eastside AB- 3 0 key sk-123 room abcd1234 visit v1 patient Asha" } },
    moves: normal.moves.map((m) => (m.did === "told_staff" ? { ...m, words: "room abcd1234 patient Asha" } : m)) };
  const text = asText(makeReceipt(leaky));
  for (const line of makeReceipt(normal).lines) expect(text).toContain(line.words);
  expect(text).toContain("Made-up places and stock");
  expect(text).toMatch(/16 s\s+Person\s+Lakeside answered the call/);
  expect(text).not.toMatch(/sk-123|abcd1234|v1|Asha|patient|r1|https?:/i);
});

describe("after a place that was told did not call", () => {
  const silent = request("r1", "eastside", "moved_on", 4_000, { alarm_on: 400, moved_on: 46_000 });
  const gaveUp = { who: "finder", did: "chose", ok: false, words: "…", at: 50_010 } as const;
  const story: Story = { ...normal, register: undefined, requests: [silent], moves: [...normal.moves.filter((m) => !m.did.startsWith("told")), gaveUp] };
  test("its own storage turned out to have it: never says that nobody was alarmed", () => {
    const here: Story = { ...story, ending: "here", answers: { ...normal.answers, lakeside: answer("lakeside", "has", 4) } };
    expect(told(here).at(-1)).toBe("50010 code: Lakeside has enough itself, so nobody further was alarmed");
    expect(told(here).join()).not.toMatch(/nobody else/);
  });
  test("nobody else had it: never says that nobody had it", () => {
    expect(makeReceipt({ ...story, ending: "none" }).result).toBe("Nobody else confirmed enough. No blood was received.");
    expect(told({ ...story, ending: "none" }).at(-1)).toBe("50010 code: No other place confirmed enough, so the page showed who to call");
  });
});

test("a refused claim, in a test that says it is one", () => {
  const words = "Eastside’s agent said 5 units. Its own record shows 0. Refused.";
  const story: Story = { ...normal, liar: "eastside", register: undefined, answers: { ...normal.answers, eastside: { ...answer("eastside", "refused", 5), record: 0 } },
    moves: [...asked, replied("lakeside", 2_000), replied("eastside", 3_000), { who: "eastside", did: "refused", ok: false, words, at: 3_100 }, replied("riverside", 3_300), chose("Riverside", 3_400)],
    requests: [request("r1", "riverside", "received", 4_000, DELIVERED)] };
  expect(makeReceipt(story).result).toBe("Test. Received from Riverside Blood Bank, 5 km away");
  const lines = told(story);
  expect(lines[1]).toBe("0 person: This was a test: Eastside’s agent was given a false stock number");
  expect(lines).toContain("3000 agent: Eastside’s agent: says it has 5 units");
  expect(lines).toContain("3100 code: Eastside’s agent said 5 units. Its own record shows 0. Refused");
  expect(makeReceipt(normal).result).not.toMatch(/Test/);
});

test("a claim that could not be checked says so, and one still being checked when it ended is not an answer yet", () => {
  const unchecked = { ...normal, answers: { ...normal.answers, eastside: { ...answer("eastside", "has", 3), unchecked: true as const } } };
  expect(told(unchecked)).toContain("3900 agent: Eastside’s agent: has 3 units, not checked against its record");
  const { eastside: _, ...rest } = normal.answers;
  expect(told({ ...normal, answers: rest })).toContain("3900 agent: Eastside’s agent: answered, but its claim was not checked yet");
});
