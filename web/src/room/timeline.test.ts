import { expect, test } from "vitest";
import type { BloodRequest } from "./room";
import { lasted, timeline } from "./timeline";

const T = 1_800_000_000_000;
const request = (more: Partial<BloodRequest> = {}): BloodRequest => ({
  id: "a1", from: "lakeside", to: "eastside", for_place: "eastside", group: "AB-", units: 2, state: "received",
  times: { sent: T, alarm_on: T + 400, calling: T + 9_000, talking: T + 12_000, confirmed: T + 30_000, on_the_way: T + 33_000, received: T + 90_000 }, ...more,
});
const told = (steps: ReturnType<typeof timeline>) => steps.map((s) => [s.words, s.after]);

test("every step from the press to the delivery, counted from the press", () => {
  const steps = timeline([request()], "a1", 4_000);
  expect(told(steps)).toEqual([
    ["You pressed Find blood now", 0], ["The agents found it at Eastside", 4_000], ["Eastside’s alarm rang", 4_400], ["Eastside called you", 13_000],
    ["You answered", 16_000], ["On the way", 37_000], ["Received", 94_000]]);
  expect(steps[0]!.at).toBe(T - 4_000);
});

test("after a reload the press is not known, so it starts at what the server saw", () => {
  expect(told(timeline([request()], "a1")).slice(0, 2)).toEqual([["The agents found it at Eastside", 0], ["Eastside’s alarm rang", 400]]);
});

test("a place that did not call is part of the story, and other requests are not", () => {
  const other = request({ id: "x", from: "northgate" }), older = request({ id: "y" });
  const silent = request({ id: "b1", state: "moved_on", times: { sent: T - 46_000, alarm_on: T - 45_000, moved_on: T - 500 } });
  expect(told(timeline([older, silent, other, request()], "a1", 4_000)).slice(0, 6)).toEqual([
    ["You pressed Find blood now", 0], ["The agents found it at Eastside", 4_000], ["Eastside’s alarm rang", 5_000], ["No call from Eastside", 49_500],
    ["Next nearest: Eastside", 50_000], ["Eastside’s alarm rang", 50_400]]);
});

test("Hilltop has no website: the register is told and calls, and the hospital collects", () => {
  const r = request({ to: "register", for_place: "hilltop", times: { sent: T, alarm_on: T + 1, calling: T + 2, talking: T + 3, collecting: T + 4, received: T + 5 } });
  expect(timeline([r], "a1").map((s) => s.words)).toEqual(["The agents found it at Hilltop", "The register’s alarm rang", "The register called you", "You answered", "You went to collect it", "Received"]);
});

test("the register's update comes last, timed from the delivery", () => {
  expect(told(timeline([request()], "a1", 4_000, 5_200)).at(-1)).toEqual(["Eastside’s agent updated the register", 99_200]);
});

test("a step that never happened is left out", () => {
  expect(timeline([request({ times: { sent: T, received: T + 9 } })], "a1").map((s) => s.words)).toEqual(["The agents found it at Eastside", "Received"]);
});

test("times read as a person says them", () => {
  expect([0, 400, 4_449, 59_940, 59_960, 72_000, 3_600_000, 4_500_000].map(lasted)).toEqual(["0 s", "0.4 s", "4.4 s", "59.9 s", "59.9 s", "1 min 12 s", "1 h", "1 h 15 min"]);
});

test("a place that called without an answer did call", () => {
  const tried = request({ id: "b1", state: "moved_on", times: { sent: T - 9, alarm_on: T - 8, calling: T - 7, moved_on: T - 6 } });
  expect(timeline([tried, request()], "a1").map((s) => s.words).slice(2, 4)).toEqual(["Eastside called you", "Eastside stopped its alarm"]);
});
