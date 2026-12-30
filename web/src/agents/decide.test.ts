import { describe, expect, it } from "vitest";
import { km, PLACES, type PlaceId } from "../data/places";
import { decide } from "./decide";
import type { Answer } from "./reply";

const has = (place: PlaceId, units: number): Answer => ({ place, status: "has", units, reply: "" });

describe("km", () => {
  it("matches the distances on the designs", () => {
    expect((["eastside", "riverside", "northgate", "hilltop"] as const).map((p) => km("lakeside", p))).toEqual([4, 5, 6, 9]);
    expect((["lakeside", "riverside", "hilltop", "eastside"] as const).map((p) => km("northgate", p))).toEqual([6, 7, 9, 10]);
  });
});

describe("decide", () => {
  it("picks the nearest place that has it", () => {
    expect(decide("lakeside", [has("eastside", 3), has("riverside", 2)], [], [], false)).toEqual({ state: "found", place: "eastside", units: 3, km: 4 });
  });
  it("waits while a nearer place is still answering", () => {
    expect(decide("lakeside", [has("riverside", 2)], ["eastside"], [], false)).toEqual({ state: "waiting" });
  });
  it("stops waiting when time is up", () => {
    expect(decide("lakeside", [has("riverside", 2)], ["eastside"], [], true)).toMatchObject({ place: "riverside" });
  });
  it("says so when somebody nearer was not heard, so it may not be the nearest", () => {
    const failed: Answer = { place: "eastside", status: "failed", units: 0, reply: "" };
    expect(decide("lakeside", [has("riverside", 2)], ["eastside"], [], true)).toMatchObject({ place: "riverside", unheard: true });
    expect(decide("lakeside", [has("riverside", 2), failed], [], [], false)).toMatchObject({ place: "riverside", unheard: true });
    expect(decide("lakeside", [has("eastside", 3)], ["northgate"], [], true)).not.toHaveProperty("unheard"); // Northgate is farther
  });
  it("does not wait for a farther place", () => {
    expect(decide("lakeside", [has("eastside", 3)], ["northgate"], [], false)).toMatchObject({ place: "eastside" });
  });
  it("treats a pending register as Hilltop", () => {
    expect(decide("lakeside", [has("riverside", 2)], ["register"], [], false)).toMatchObject({ place: "riverside" });
    expect(decide("eastside", [has("northgate", 2)], ["register"], [], false)).toEqual({ state: "waiting" });
  });
  it("skips a place that did not answer the alarm", () => {
    expect(decide("lakeside", [has("eastside", 3), has("riverside", 2)], [], ["eastside"], false)).toMatchObject({ place: "riverside" });
  });
  it("never picks old, unclear, failed or too little stock", () => {
    const bad = (["old", "unclear", "failed", "no"] as const).map((status): Answer => ({ place: "eastside", status, units: 9, reply: "" }));
    for (const a of bad) expect(decide("lakeside", [a], [], [], false)).toEqual({ state: "none" });
  });
  it("says none only when nobody is left to answer", () => {
    expect(decide("lakeside", [], [], [], false)).toEqual({ state: "none" });
    expect(decide("lakeside", [], ["northgate"], [], false)).toEqual({ state: "waiting" });
    expect(decide("lakeside", [], ["northgate"], [], true)).toEqual({ state: "none" });
  });
  it("breaks an equal distance by more units, then by name", () => {
    // Hilltop is 7 km from Eastside and Riverside is 7 km from Eastside
    expect(decide("eastside", [has("hilltop", 2), has("riverside", 3)], [], [], false)).toMatchObject({ place: "riverside" });
    expect(decide("eastside", [has("riverside", 2), has("hilltop", 2)], [], [], false)).toMatchObject({ place: "hilltop" });
  });
});
