// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { FinderEvent } from "../agents/finder";
import type { City } from "../city/city";
import type { PlaceId } from "../data/places";
import type { BloodRequest, RoomNow, Step } from "../room/room";
import { Hospital } from "./Hospital";

const ADDRESSES = { lakeside: "https://l.test", northgate: "https://n.test", eastside: "https://e.test", riverside: "https://r.test", register: "https://reg.test" };

/** The switchboard as this page sees it. */
class FakeRoom {
  code = "abcd1234"; visit = "v1";
  now: RoomNow = { link: "live", requests: [], present: ["lakeside", "eastside", "riverside"] };
  sent: string[] = [];
  asked: unknown[][] = [];
  private all = new Set<(now: RoomNow) => void>();
  on(l: (now: RoomNow) => void) { this.all.add(l); l(this.now); return () => { this.all.delete(l); }; }
  tell(change: Partial<RoomNow>) { act(() => { this.now = { ...this.now, ...change }; this.all.forEach((l) => l(this.now)); }); }
  async requestBlood(to: PlaceId, for_place: PlaceId, group: string, units: number) {
    this.asked.push([to, for_place, group, units]);
    const id = `r${this.asked.length}`;
    this.now = { ...this.now, requests: [...this.now.requests, { id, from: "lakeside", to, for_place, group, units, state: "sent", times: { sent: Date.now() } } as BloodRequest] };
    this.all.forEach((l) => l(this.now));
    return { id, state: "sent" as Step, screen_open: true };
  }
  step(id: string, state: Step) { this.tell({ requests: this.now.requests.map((r) => (r.id === id ? { ...r, state, times: { ...r.times, [state]: Date.now() } } : r)) }); }
  send(id: string, event: string) { this.sent.push(`${id} ${event}`); return true; }
  signal() { return true; }
  onSignal() { return () => {}; }
  async ice() { return []; }
}

let tell: (e: FinderEvent) => void, room: FakeRoom, finder: any, city: Record<keyof City, ReturnType<typeof vi.fn>>;
const show = async (openRoom: () => Promise<any> = async () => room) => {
  render(<Hospital home="lakeside" finder={finder} openCity={async () => city as unknown as City} say={vi.fn()} addresses={ADDRESSES} newEngine={vi.fn()} openRoom={openRoom} />);
  await act(async () => {});
};
const has = (place: PlaceId, units: number) => tell({ type: "replied", answer: { place, status: "has", units, reply: "" } });
const found = async (place: PlaceId, units: number, km: number) => { tell({ type: "decided", decision: { state: "found", place, units, km } }); await act(async () => {}); };
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
/** Pressed, and Eastside is the nearest of the two that have it. */
async function eastside() {
  await show();
  press("Find blood now");
  has("eastside", 3);
  has("riverside", 2);
  await found("eastside", 3, 4);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  room = new FakeRoom();
  finder = { search: vi.fn(async (_g, _u, on) => { tell = (e) => act(() => on(e)); }), cancel: vi.fn(), next: vi.fn() };
  city = Object.fromEntries(["setHome", "need", "ask", "reply", "highlight", "none", "ring", "talk", "ride", "guest", "reset", "destroy", "speed"].map((k) => [k, vi.fn()])) as typeof city;
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

test("the nearest place, and only that one, is told", async () => {
  await eastside();
  expect(room.asked).toEqual([["eastside", "eastside", "AB-", 2]]);
  expect(screen.getByText("Telling Eastside’s staff…")).toBeTruthy();
});

test("the register is told for Hilltop", async () => {
  room.now.present = ["lakeside", "register"];
  await show();
  press("Find blood now");
  await found("hilltop", 2, 9);
  expect(room.asked).toEqual([["register", "hilltop", "AB-", 2]]);
  expect(screen.getByText(/Telling the register’s staff/)).toBeTruthy();
});

test("blood in its own storage tells nobody", async () => {
  await show();
  press("Find blood now");
  tell({ type: "decided", decision: { state: "here", units: 2 } });
  expect(room.asked).toEqual([]);
});

test("the alarm is on only when the other screen says so", async () => {
  await eastside();
  expect(screen.queryByText(/They’ll call you/)).toBeNull();
  room.step("r1", "alarm_on");
  expect(screen.getByText("Eastside has it. They’ll call you in a minute.")).toBeTruthy();
});

test("nobody at their screen: says so at once, with the number and a code to open it", async () => {
  room.now.present = ["lakeside"];
  await eastside();
  expect(screen.getByText("Eastside has it, but no one is at their screen.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Call 000 555 0187" })).toBeTruthy();
  expect(screen.getByRole("link", { name: /Open Eastside/ }).getAttribute("href")).toBe("https://e.test/?desk&room=abcd1234&visit=v1");
  room.tell({ present: ["lakeside", "eastside"] });
  room.step("r1", "alarm_on");
  expect(screen.getByText("Eastside has it. They’ll call you in a minute.")).toBeTruthy();
});

test("an open screen that does not ring counts as nobody there", async () => {
  await eastside();
  await act(async () => { vi.advanceTimersByTime(8_100); });
  expect(screen.getByText("Eastside has it, but no one is at their screen.")).toBeTruthy();
});

test("45 seconds without a call moves to the next nearest, and says so", async () => {
  await eastside();
  room.step("r1", "alarm_on");
  await act(async () => { vi.advanceTimersByTime(44_000); });
  expect(room.sent).toEqual([]);
  await act(async () => { vi.advanceTimersByTime(1_100); });
  expect(room.sent).toEqual(["r1 move_on"]);
  expect(finder.next).toHaveBeenCalledExactlyOnceWith("eastside");
  await found("riverside", 2, 5);
  expect(room.asked[1]).toEqual(["riverside", "riverside", "AB-", 2]);
  expect(screen.getByText("No answer from Eastside. Asking Riverside.")).toBeTruthy();
});

test("the last place that has it is never told to stand down", async () => {
  await show();
  press("Find blood now");
  has("eastside", 3);
  await found("eastside", 3, 4);
  room.step("r1", "alarm_on");
  await act(async () => { vi.advanceTimersByTime(60_000); });
  expect(room.sent).toEqual([]);
  expect(screen.getByText("Eastside has not called yet. Nobody else has it, so call them.")).toBeTruthy();
});

test("a call stops the clock, and the city follows it to the end", async () => {
  await eastside();
  room.step("r1", "alarm_on");
  room.step("r1", "calling");
  await act(async () => { vi.advanceTimersByTime(60_000); });
  expect(room.sent).toEqual([]);
  expect(city.ring).toHaveBeenCalledWith("eastside");
  press("Answer");
  expect(room.sent).toEqual(["r1 answer"]);
  room.step("r1", "talking");
  expect(city.talk).toHaveBeenCalledWith("eastside");
  room.step("r1", "confirmed");
  room.step("r1", "on_the_way");
  expect(city.ride).toHaveBeenCalledWith("eastside", "lakeside");
  room.step("r1", "received");
  press("New request");
  expect(screen.getByRole("heading", { name: "Which blood do you need?" })).toBeTruthy();
});

test("the record afterwards starts at the press and includes the place that did not call", async () => {
  await eastside();
  room.step("r1", "alarm_on");
  act(() => { vi.advanceTimersByTime(45_000); });
  room.step("r1", "moved_on");
  await found("riverside", 2, 6);
  for (const step of ["alarm_on", "calling", "talking", "on_the_way", "received"] as Step[]) room.step("r2", step);
  const words = screen.getAllByRole("listitem").map((l) => l.querySelector("span")!.textContent);
  expect(words).toEqual(["You pressed Find blood now", "The agents found it at Eastside", "Eastside’s alarm rang", "No call from Eastside",
    "Next nearest: Riverside", "Riverside’s alarm rang", "Riverside called you", "You answered", "On the way", "Received"]);
  expect(screen.getByText(/^The alarm rang [\d.]+ s after the press$/)).toBeTruthy();
});

test("cancelling tells the other side to stand down", async () => {
  await eastside();
  room.step("r1", "alarm_on");
  press("Cancel request");
  press("Yes, cancel it");
  expect(room.sent).toEqual(["r1 cancel"]);
  expect(screen.getByRole("heading", { name: "Which blood do you need?" })).toBeTruthy();
});

test("a lost connection says to call", async () => {
  await eastside();
  room.tell({ link: "lost" });
  expect(screen.getByText("Connection lost. Call Eastside now.")).toBeTruthy();
});

test("without the switchboard the search still ends with a number to call", async () => {
  await show(async () => { throw new Error("down"); });
  press("Find blood now");
  await found("eastside", 3, 4);
  expect(screen.getByText("Connection lost. Call Eastside now.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Call 000 555 0187" })).toBeTruthy();
});

test("reloading in the middle comes back to the same request", async () => {
  room.now.requests = [{ id: "r9", from: "lakeside", to: "eastside", for_place: "eastside", group: "O-", units: 1, state: "on_the_way", times: {} }];
  await show();
  expect(screen.getByRole("button", { name: "We received it" })).toBeTruthy();
  expect(room.asked).toEqual([]);
});

test("connecting your own site replaces the request form, and shows its building", async () => {
  await show();
  press("Connect your own site");
  expect(screen.getByRole("heading", { name: "Connect your own site" })).toBeTruthy();
  expect(screen.queryByLabelText("Or type it")).toBeNull();
  press("Back");
  expect(city.guest).toHaveBeenLastCalledWith(null);
  expect(screen.getByRole("button", { name: "Find blood now" })).toBeTruthy();
});

test("phones can be connected before anything happens", async () => {
  await show();
  press("Connect a phone");
  expect(screen.getAllByRole("link", { name: /^Open/ }).map((a) => a.getAttribute("href"))).toEqual(
    ["n", "e", "r", "reg"].map((s) => `https://${s}.test/?desk&room=abcd1234&visit=v1`));
  press("Back");
  expect(screen.getByRole("button", { name: "Find blood now" })).toBeTruthy();
});
