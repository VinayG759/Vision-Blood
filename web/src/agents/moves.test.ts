import { expect, test } from "vitest";
import { caption, latest, playback, type StampedMove } from "./moves";

const at = (seconds: number, who: StampedMove["who"], did: StampedMove["did"], more: Partial<StampedMove> = {}): StampedMove => ({ at: seconds * 1000, who, did, ...more });

test("a replay runs three times slower, and long waits for people are cut short", () => {
  const moves = [at(1, "finder", "reading"), at(2, "eastside", "asked"), at(2, "riverside", "asked"), at(30, "eastside", "told_staff")];
  expect(playback(moves)).toEqual([600, 3600, 3600, 7200]);
});

test("in a replay every step of an agent stays long enough to be seen, and agents that acted together still do", () => {
  const moves = [at(1, "eastside", "asked"), at(1, "riverside", "asked"), at(1, "eastside", "reading"), at(1, "riverside", "reading"), at(1.1, "eastside", "checking")];
  expect(playback(moves)).toEqual([600, 600, 1400, 1400, 2200]);
});

test("the latest thing each agent did", () => {
  const now = latest([at(1, "eastside", "asked"), at(2, "eastside", "checking"), at(2, "northgate", "asked")]);
  expect([now.eastside?.did, now.northgate?.did, now.riverside]).toEqual(["checking", "asked", undefined]);
});

test("one sentence says what is happening, and never gives the AI or the agents credit for more than they do", () => {
  const say = (...moves: StampedMove[]) => caption("lakeside", moves);
  expect(say()).toBe("Press Find blood now and watch what the agents really do.");
  expect(say(at(3, "eastside", "asked"))).toBe("The finder asks every agent the same question at the same moment.");
  expect(say(at(4, "eastside", "checking"))).toBe("Each agent checks its own site’s database.");
  expect(say(at(7, "finder", "chose", { words: "Eastside", ok: true }))).toBe("Eastside is the nearest that has enough. Plain code picks it, not AI.");
  expect(say(at(25, "finder", "chose", { words: "Riverside", ok: true, unheard: true }))).toBe("Riverside is the nearest that answered in time and has enough. Plain code picks it, not AI.");
  expect(say(at(9, "eastside", "told_staff", { words: "Call now." }))).toBe("Eastside’s alert agent wrote to its staff. The alarm and the call go through our own server, not from agent to agent.");
  expect(say(at(9, "eastside", "told_register", { words: "1 unit of AB−" }))).toBe("Eastside’s agent told the register its new count.");
});

test("a refusal says what the code saw, and where it works", () => {
  expect(caption("lakeside", [{ who: "eastside", did: "refused", ok: false, words: "Eastside’s agent said 5 units. Its own record shows 0. Refused." }])).toBe(
    "Eastside’s agent said 5 units. Its own record shows 0. Refused. Plain code compared them, not AI. This works only where there is a record to compare with.");
});
