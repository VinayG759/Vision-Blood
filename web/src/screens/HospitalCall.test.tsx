// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as sound from "../city/sound";
import type { BloodRequest, RoomNow } from "../room/room";
import { HospitalCall } from "./HospitalCall";

vi.mock("../city/sound", () => ({ wakeSound: vi.fn(), beep: vi.fn(), ring: vi.fn((tones: () => void) => tones()), stopRinging: vi.fn() }));

const user = userEvent.setup();
let hear: (now: RoomNow) => void, signal: (data: unknown) => Promise<void>, signals: any[], sent: unknown[][];
const onStep = vi.fn(), onDone = vi.fn();
const T = 1_800_000_000_000;
const TIMES = { sent: T, alarm_on: T + 400, calling: T + 9_000, talking: T + 12_000, on_the_way: T + 33_000, received: T + 90_000 };
const request = (state: BloodRequest["state"]): BloodRequest => ({ id: "a1", from: "lakeside", to: "eastside", for_place: "eastside", group: "AB-", units: 2, state, times: TIMES });
const at = (state: BloodRequest["state"], link: RoomNow["link"] = "live"): RoomNow => ({ link, requests: [request(state)], present: [] });
const tell = (now: RoomNow) => act(async () => { hear(now); await new Promise((d) => setTimeout(d, 5)); });
const title = () => screen.getByRole("heading").textContent!.trim();
const press = (name: string | RegExp) => user.click(screen.getByRole("button", { name }));

async function open(state: BloodRequest["state"], microphone: () => Promise<unknown> = async () => ({ getTracks: () => [{ stop() {}, enabled: true }] }), more: Partial<BloodRequest> = {}) {
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: microphone } });
  const first = { ...at(state), requests: [{ ...request(state), ...more }] };
  const room = {
    on(l: (now: RoomNow) => void) { hear = l; l(first); return () => {}; },
    send: (...e: unknown[]) => { sent.push(e); return true; },
    signal: (_: string, data: unknown) => { signals.push(data); return true; },
    onSignal(l: (id: string, data: unknown) => void) { signal = (data) => act(async () => { l("a1", data); await new Promise((d) => setTimeout(d, 5)); }); return () => {}; },
    ice: async () => [],
  };
  render(<HospitalCall request={first.requests[0]!} room={room} have={3} foundAfter={4_000} onStep={onStep} onDone={onDone} />);
  await act(async () => { await new Promise((d) => setTimeout(d, 5)); });
}
beforeEach(() => { signals = []; sent = []; vi.clearAllMocks(); });
afterEach(cleanup);

test("rings with one big Answer button, and stops ringing when answered", async () => {
  await open("calling");
  expect(title()).toBe("Eastside is calling");
  expect(screen.getByText("They have 3 units of AB−, 4 km away.")).toBeTruthy();
  expect(sound.ring).toHaveBeenCalled();
  await press("Answer");
  expect(sent).toEqual([["a1", "answer"]]);
  await tell(at("talking"));
  expect(sound.stopRinging).toHaveBeenCalled();
  expect(title()).toBe("On the phone with Eastside");
});

test.each(["alarm_on", "calling"] as const)("the ringing also stops when the caller hangs up or the connection is lost (%s)", async (state) => {
  await open("calling");
  await tell(state === "alarm_on" ? at("alarm_on") : at("calling", "lost"));
  expect(sound.stopRinging).toHaveBeenCalled();
});

test("on the call: mute, hang up, and what to say", async () => {
  await open("talking");
  expect(screen.getByText("“Yes, we need it. Bring it here.”")).toBeTruthy();
  await press("Mute");
  expect(screen.getByRole("button", { name: "Unmute" })).toBeTruthy();
  await press("Hang up");
  expect(sent).toEqual([["a1", "hang_up"]]);
});

test("without a voice it answers by tapping", async () => {
  await open("talking", async () => { throw new Error("no"); });
  expect(title()).toBe("No voice on this call");
  await signal({ type: "say", words: "still_need" });
  expect(screen.getByText("We have it. Do you still need it?")).toBeTruthy();
  await press("Yes, bring it here.");
  expect(signals).toContainEqual({ type: "say", words: "yes" });
  expect(screen.queryByRole("button", { name: "Yes, bring it here." })).toBeNull();
});

test("after hanging up it does not claim that blood is coming until the bank says so", async () => {
  await open("confirmed");
  expect(title()).toBe("Waiting for Eastside to confirm");
  await press("We no longer need it");
  expect(sent).toEqual([["a1", "cancel"]]);
});

test("on the way, then received with the times that were really seen", async () => {
  await open("calling");
  await tell(at("talking"));
  await tell(at("on_the_way"));
  expect(title()).toBe("AB− is on the way");
  expect(screen.getByText("2 units from Eastside Blood Bank, 4 km away. Agreed on the call.")).toBeTruthy();
  await press("We received it");
  expect(sent).toEqual([["a1", "received"]]);
  await tell(at("received"));
  expect(title()).toBe("Blood received");
  expect(screen.getByText("The alarm rang 4.4 s after the press")).toBeTruthy();
  expect(screen.getByText("2 units of AB− from Eastside Blood Bank, 4 km away.")).toBeTruthy();
  const rows = screen.getAllByRole("listitem").map((l) => l.textContent);
  expect(rows).toHaveLength(7);
  expect(rows[0]).toMatch(/^You pressed Find blood now\d\d:\d\d:\d\d$/);
  expect(rows[2]).toMatch(/^Eastside’s alarm rang4\.4 s$/);
  expect(rows[6]).toMatch(/^Received1 min 34 s$/);
  await press("New request");
  expect(onDone).toHaveBeenCalled();
  expect(onStep.mock.calls.map((c) => c[0])).toEqual(["calling", "talking", "on_the_way", "received"]);
});

test("the steps come from the server, so a page opened late shows them too", async () => {
  await open("received");
  expect(screen.getAllByRole("listitem")).toHaveLength(7);
});

test("collecting it themselves", async () => {
  await open("collecting");
  expect(title()).toBe("Go and collect it");
  expect(screen.getByText("2 units of AB− at Eastside, 4 km")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Call 000 555 0187" })).toBeTruthy();
});

test("the bank closing the request is shown, in case it misheard", async () => {
  await open("confirmed");
  await tell(at("not_needed"));
  expect(title()).toBe("Eastside closed the request");
  expect(screen.getByRole("link", { name: "Call 000 555 0187" })).toBeTruthy();
});

test("connection lost: the number to call; on the way it stays, but nothing can be pressed", async () => {
  await open("calling");
  await tell(at("calling", "lost"));
  expect(title()).toBe("Connection lost");
  expect(screen.getByText("Call Eastside now.")).toBeTruthy();
  await tell(at("on_the_way"));
  await tell(at("on_the_way", "lost"));
  expect((screen.getByRole("button", { name: "We received it" }) as HTMLButtonElement).disabled).toBe(true);
});

test("the register is calling about Hilltop's blood", async () => {
  await open("calling", undefined, { to: "register", for_place: "hilltop" });
  expect(title()).toBe("The register is calling");
  expect(screen.getByText("Hilltop has 3 units of AB−, 9 km away.")).toBeTruthy();
});

test("before the call there is nothing here to show", async () => {
  await open("alarm_on");
  expect(screen.queryByRole("heading")).toBeNull();
});
