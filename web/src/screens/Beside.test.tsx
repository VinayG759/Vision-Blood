// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { FinderEvent } from "../agents/finder";
import type { PlaceId } from "../data/places";
import type { BloodRequest, RoomNow, Step } from "../room/room";
import { Hospital } from "./Hospital";
import { Voice } from "./panel";

const ADDRESSES = { lakeside: "https://l.test", northgate: "https://n.test", eastside: "https://e.test", riverside: "https://r.test", register: "https://reg.test" };
const city = new Proxy({}, { get: (_, name) => (name === "then" ? undefined : () => {}) });

let tell: (e: FinderEvent) => void, finder: any, room: ReturnType<typeof makeRoom>, width: number, resized: () => void;

/** The switchboard as this page sees it, with every place's screen open. */
function makeRoom(code = "abcd1234") {
  const ears = new Set<(now: RoomNow) => void>(), sent: string[] = [];
  const it = {
    code, visit: "v1", sent,
    now: { link: "live", requests: [], present: ["eastside", "riverside", "register"] } as RoomNow,
    on(l: (now: RoomNow) => void) { ears.add(l); l(it.now); return () => { ears.delete(l); }; },
    change(now: Partial<RoomNow>) { act(() => { it.now = { ...it.now, ...now }; ears.forEach((l) => l(it.now)); }); },
    async requestBlood(to: PlaceId, for_place: PlaceId, group: string, units: number) {
      const id = `r${it.now.requests.length + 1}`;
      it.change({ requests: [...it.now.requests, { id, from: "lakeside", to, for_place, group, units, state: "sent", times: {} } as BloodRequest] });
      return { id, state: "sent" as Step, screen_open: true };
    },
    step(id: string, state: Step) { it.change({ requests: it.now.requests.map((r) => (r.id === id ? { ...r, state } : r)) }); },
    send(id: string, event: string) { sent.push(`${id} ${event}`); return true; },
    signal: () => true, onSignal: () => () => {}, onWire: () => () => {}, ice: async () => [],
  };
  return it;
}

const open = async (openRoom: () => Promise<any> = async () => room) => {
  render(<Hospital home="lakeside" finder={finder} openCity={async () => city as never} say={vi.fn()} addresses={ADDRESSES} newEngine={vi.fn()} openRoom={openRoom} visit={vi.fn()} joined={null} />);
  await act(async () => {});
};
const offer = () => screen.queryByRole<HTMLButtonElement>("button", { name: "Show the blood bank beside" });
const frame = () => document.querySelector("iframe");
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const found = async (place: PlaceId) => {
  tell({ type: "replied", answer: { place, status: "has", units: 3, reply: "" } });
  tell({ type: "decided", decision: { state: "found", place, units: 3, km: 4 } });
  await act(async () => {});
};
const link = (address: string, code = "abcd1234") => `${address}/?desk&room=${code}&visit=v1&beside`;

beforeEach(() => {
  width = 1366;
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() { return width >= Number(/min-width: (\d+)px/.exec(query)![1]); },
    addEventListener: (_: string, l: () => void) => { resized = l; }, removeEventListener() {},
  }));
  room = makeRoom();
  finder = { search: vi.fn(async (_g, _u, on) => { tell = (e) => act(() => on(e)); }), cancel: vi.fn(), next: vi.fn() };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

test.each([[1099, false], [1100, true]])("offered only where there is room: %i px", async (wide, there) => {
  width = wide;
  await open();
  expect(Boolean(offer())).toBe(there);
});

test("waits for the private room, and is not offered when there is none", async () => {
  await open(() => new Promise(() => {}));
  expect(offer()!.disabled).toBe(true);
  cleanup();
  await open(() => Promise.reject(new Error("no switchboard")));
  expect(offer()).toBeNull();
});

test("opens the nearest blood bank's own site, in the same room", async () => {
  await open();
  expect(frame()).toBeNull();
  press("Show the blood bank beside");
  expect(frame()!.src).toBe(link("https://e.test"));
  expect(frame()!.title).toBe("Eastside Blood Bank");
  expect(frame()!.getAttribute("allow")).toBe("autoplay; screen-wake-lock");
  expect(screen.getByText("Eastside Blood Bank’s own site. You play its staff.")).toBeTruthy();
  expect(offer()).toBeNull();
  expect(screen.getByRole("button", { name: "Find blood now" })).toBeTruthy();
});

test("a new room, when the old one ended, reaches the frame too", async () => {
  await open();
  press("Show the blood bank beside");
  const old = room;
  room = makeRoom("new45678");
  await act(async () => old.change({ link: "ended" }));
  expect(frame()!.src).toBe(link("https://e.test", "new45678"));
});

test("the place that is told is the one shown, and it stays until another is told", async () => {
  await open();
  press("Show the blood bank beside");
  press("Find blood now");
  const same = frame();
  await found("eastside");
  expect(frame()).toBe(same); // not loaded again
  press("Cancel request");
  press("Yes, cancel it");
  room.step("r1", "cancelled");
  press("Find blood now");
  await found("riverside");
  expect(frame()!.src).toBe(link("https://r.test"));
});

test("Hilltop has no site, so the register is shown", async () => {
  await open();
  press("Show the blood bank beside");
  press("Find blood now");
  await found("hilltop");
  expect(frame()!.src).toBe(link("https://reg.test"));
});

test("when the first place does not call, the next one is shown", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await open();
  press("Show the blood bank beside");
  press("Find blood now");
  tell({ type: "replied", answer: { place: "riverside", status: "has", units: 2, reply: "" } });
  await found("eastside");
  room.step("r1", "alarm_on");
  act(() => vi.advanceTimersByTime(45_000));
  expect(room.sent).toEqual(["r1 move_on"]);
  expect(frame()!.src).toBe(link("https://e.test"));
  room.step("r1", "moved_on");
  await found("riverside");
  expect(frame()!.src).toBe(link("https://r.test"));
});

test("closing goes back to full width and keeps the emergency", async () => {
  await open();
  press("Show the blood bank beside");
  press("Find blood now");
  await found("eastside");
  room.step("r1", "calling");
  press("Close");
  expect(frame()).toBeNull();
  expect(screen.getByRole("heading", { name: "Eastside is calling" })).toBeTruthy();
  expect(room.sent).toEqual([]);
});

test("no microphone question while both sides are here, and the normal question for a real phone after closing", async () => {
  const microphone = vi.fn(async () => { throw new Error("no microphone in this test"); });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: microphone } });
  const talk = async (id: string) => { room.step(id, "talking"); await act(async () => {}); };
  await open();
  press("Show the blood bank beside");
  press("Find blood now");
  await found("eastside");
  await talk("r1");
  expect(microphone).not.toHaveBeenCalled();
  room.step("r1", "not_needed");
  press("New request");
  press("Connect a phone"); // a real phone takes over, so the side closes by itself
  expect(frame()).toBeNull();
  press("Back");
  press("Find blood now");
  await found("eastside");
  await talk("r2");
  expect(microphone).toHaveBeenCalledTimes(1);
});

test("a window made too narrow shows the hospital alone", async () => {
  await open();
  press("Show the blood bank beside");
  act(() => { width = 900; resized(); });
  expect(frame()).toBeNull();
  expect(screen.getByRole("button", { name: "Find blood now" })).toBeTruthy();
});

test("a silent call says so", () => {
  const call = { level: () => 0 } as never, now = { voice: "live" as const, asking: false, muted: false, since: Date.now(), said: [] };
  const { rerender } = render(<Voice call={call} now={{ ...now, silent: false }} />);
  expect(screen.queryByText(/no sound/)).toBeNull();
  rerender(<Voice call={call} now={{ ...now, silent: true }} />);
  expect(screen.getByText("Both sides are on this computer, so this call plays no sound.")).toBeTruthy();
});
