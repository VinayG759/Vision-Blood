// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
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
  private ears = new Set<(id: string, data: unknown) => void>();
  signalled(id: string, data: unknown) { [...this.ears].forEach((l) => l(id, data)); }
  onSignal(l: (id: string, data: unknown) => void) { this.ears.add(l); return () => { this.ears.delete(l); }; }
  wired = (_message: unknown) => {};
  onWire(l: (message: any) => void) { this.wired = l; return () => {}; }
  async ice() { return []; }
}

let tell: (e: FinderEvent) => void, room: FakeRoom, finder: any, city: Record<keyof City, ReturnType<typeof vi.fn>>;
const show = async (openRoom: () => Promise<any> = async () => room, joined: any = null) => {
  render(<Hospital home="lakeside" finder={finder} openCity={async () => city as unknown as City} say={vi.fn()} addresses={ADDRESSES} newEngine={vi.fn()} openRoom={openRoom} visit={vi.fn()} joined={joined} />);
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
  city = Object.fromEntries(["setHome", "open", "rest", "need", "ask", "reply", "highlight", "none", "ring", "talk", "ride", "guest", "reset", "destroy", "speed", "arrived", "report", "voice"].map((k) => [k, vi.fn()])) as typeof city;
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
  expect(finder.next).not.toHaveBeenCalled(); // not before the server says Eastside was told to stand down
  room.step("r1", "moved_on");
  expect(finder.next).toHaveBeenCalledExactlyOnceWith("eastside");
  await found("riverside", 2, 5);
  expect(room.asked[1]).toEqual(["riverside", "riverside", "AB-", 2]);
  expect(screen.getByText("Moved on from Eastside. Asking Riverside.")).toBeTruthy();
});

test("the last place that has it is never told to stand down", async () => {
  await show();
  press("Find blood now");
  has("eastside", 3);
  await found("eastside", 3, 4);
  room.step("r1", "alarm_on");
  await act(async () => { vi.advanceTimersByTime(60_000); });
  expect(room.sent).toEqual([]);
  expect(screen.getByText("Eastside has not called yet. Nobody else said they have it, so call them.")).toBeTruthy();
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

/** Eastside had 3, was asked for 2, and they have arrived. */
async function received() {
  await eastside();
  for (const step of ["alarm_on", "calling", "talking", "confirmed", "on_the_way", "received"] as Step[]) room.step("r1", step);
}
const says = (did: string, more: object = {}) => act(() => room.signalled("r1", { type: "agent", did, words: "", ...more }));

test("after the delivery the city shows the bank's agent telling the register, and the count only when it is confirmed", async () => {
  await received();
  expect(city.arrived).toHaveBeenCalledWith("eastside", 2, 1);
  expect(screen.queryByRole("link", { name: "See the register" })).toBeNull();
  says("telling_register");
  expect(city.report).toHaveBeenLastCalledWith("eastside", "AB−", "telling");
  expect(screen.queryByText(/updated the register/)).toBeNull();
  says("told_register", { words: "1 unit of AB−", units: 1 });
  expect(city.report).toHaveBeenLastCalledWith("eastside", "AB−", { units: 1, had: 3 });
  expect(screen.getAllByRole("listitem").at(-1)!.textContent).toMatch(/^Eastside’s agent updated the register[\d.]+ s$/);
  const link = screen.getByRole("link", { name: "See the register" });
  expect(link.getAttribute("href")).toBe("https://reg.test/?room=abcd1234&visit=v1");
  expect(link.getAttribute("target")).toBe("_blank"); // the record on this page stays
  press("New request");
  expect(screen.queryByRole("link", { name: "See the register" })).toBeNull();
});

test("a register that did not get the count is said, and a second try that works replaces it", async () => {
  await received();
  says("telling_register");
  says("register_failed");
  expect(city.report).toHaveBeenLastCalledWith("eastside", "AB−", "failed");
  expect(screen.getByText("The register did not get Eastside’s new count.")).toBeTruthy();
  says("telling_register");
  says("told_register", { words: "1 unit of AB−", units: 1 });
  expect(screen.queryByText(/did not get/)).toBeNull();
  expect(screen.getByText("Eastside’s agent updated the register")).toBeTruthy();
});

test("a count that is no number is not believed", async () => {
  await received();
  says("told_register", { words: "lots", units: "lots" });
  expect(city.report).not.toHaveBeenCalled();
  expect(screen.queryByText(/updated the register/)).toBeNull();
});

test("the city hears how the voice of the call is doing, and when it is over", async () => {
  await eastside();
  for (const step of ["alarm_on", "calling", "talking"] as Step[]) room.step("r1", step);
  expect(city.voice).toHaveBeenLastCalledWith("eastside", expect.objectContaining({ state: "connecting", level: expect.any(Function) }));
  await act(async () => { room.signalled("r1", { type: "text" }); await Promise.resolve(); });
  await act(async () => { vi.advanceTimersByTime(60_000); });
  expect(city.voice).toHaveBeenLastCalledWith("eastside", expect.objectContaining({ state: "none" }));
  room.step("r1", "confirmed");
  expect(city.voice).toHaveBeenLastCalledWith("eastside", null);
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
  room.step("r1", "cancelled");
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

const typed = (group: string, units: number) => act(() => { window.dispatchEvent(new CustomEvent("fill-request", { detail: { group, units } })); });

test("a typed request that arrives after the press never changes what is being asked for", async () => {
  await show();
  press("Find blood now");
  typed("O-", 4);
  has("eastside", 3);
  await found("eastside", 3, 4);
  expect(room.asked).toEqual([["eastside", "eastside", "AB-", 2]]);
  expect(screen.getByText("3 units of AB−, 4 km away")).toBeTruthy();
});

test("a typed number is never lowered in silence", async () => {
  await show();
  typed("O+", 9);
  expect(document.querySelector("output")!.textContent).toBe("9");
});

test("with the connection lost nobody else is asked, until the first place can be told to stand down", async () => {
  await eastside();
  room.step("r1", "alarm_on");
  const send = room.send.bind(room);
  room.send = (id, event) => room.now.link === "live" && send(id, event);
  room.tell({ link: "lost" });
  await act(async () => { vi.advanceTimersByTime(50_000); });
  expect([room.sent, finder.next.mock.calls]).toEqual([[], []]);
  room.tell({ link: "live" });
  expect(room.sent).toEqual(["r1 move_on"]);
});

test("a call that comes just as the 45 seconds end can still be answered", async () => {
  await eastside();
  room.step("r1", "alarm_on");
  await act(async () => { vi.advanceTimersByTime(45_100); });
  room.step("r1", "calling"); // the server heard the call first, and refused to move on
  expect(screen.getByRole("button", { name: "Answer" })).toBeTruthy();
  expect(finder.next).not.toHaveBeenCalled();
});

test("eight seconds of silence before the alarm do not count as the alarm's 45", async () => {
  await eastside();
  await act(async () => { vi.advanceTimersByTime(8_100); });
  room.step("r1", "alarm_on");
  await act(async () => { vi.advanceTimersByTime(40_000); });
  expect(room.sent).toEqual([]);
});

const ringing = (): BloodRequest => ({ id: "r9", from: "lakeside", to: "eastside", for_place: "eastside", group: "O-", units: 1, state: "alarm_on", times: { sent: 1 } });

test("after a reload it says only what it still knows", async () => {
  room.now.requests = [ringing()];
  await show();
  expect(screen.getByText("You asked for 1 unit of O−, 4 km away")).toBeTruthy();
  await act(async () => { vi.advanceTimersByTime(50_000); });
  expect(screen.getByText("Eastside has not called yet. Call them now.")).toBeTruthy();
  room.step("r9", "calling");
  expect(screen.getByText("You asked for 1 unit of O−, 4 km away.")).toBeTruthy();
});

test("after a reload, a place that stops its alarm starts the search again for the same blood", async () => {
  room.now.requests = [ringing()];
  await show();
  room.step("r9", "moved_on");
  expect(finder.search.mock.calls.map((c: unknown[]) => c.slice(0, 2))).toEqual([["O-", 1]]);
});

test("a room that ended is replaced by a new one at once, and the place is told there", async () => {
  const fresh = new FakeRoom(), openRoom = vi.fn().mockResolvedValueOnce(room).mockResolvedValue(fresh);
  await show(openRoom);
  await act(async () => { room.tell({ link: "ended" }); });
  expect(openRoom).toHaveBeenCalledTimes(2);
  press("Find blood now");
  await found("eastside", 3, 4);
  expect(fresh.asked).toEqual([["eastside", "eastside", "AB-", 2]]);
});

test("blood that never comes: call them, or stop it after a second question", async () => {
  await eastside();
  room.step("r1", "on_the_way");
  expect(screen.getByRole("link", { name: "Call 000 555 0187" })).toBeTruthy();
  press("It is not coming");
  expect(room.sent).toEqual([]);
  press("Keep waiting");
  expect(screen.getByRole("button", { name: "We received it" })).toBeTruthy();
  press("It is not coming");
  press("Stop this delivery");
  expect(room.sent).toEqual(["r1 cancel"]);
  room.step("r1", "cancelled");
  expect(screen.getByRole("button", { name: "Find blood now" })).toBeTruthy();
});

test("cancelling without a connection is finished when it is back", async () => {
  await eastside();
  room.step("r1", "alarm_on");
  const send = room.send.bind(room);
  room.send = (id, event) => room.now.link === "live" && send(id, event);
  room.tell({ link: "lost" });
  press("Cancel request");
  press("Yes, cancel it");
  expect(screen.getByRole("heading", { name: "Eastside does not know yet" })).toBeTruthy();
  room.tell({ link: "live" });
  expect(room.sent).toEqual(["r1 cancel"]);
  room.step("r1", "cancelled");
  expect(screen.getByRole("button", { name: "Find blood now" })).toBeTruthy();
});

test("the voice is made ready while the other place is ringing, before it calls", async () => {
  const made = vi.fn();
  vi.stubGlobal("RTCPeerConnection", class { constructor() { made(); } close() {} });
  await eastside();
  await act(async () => { vi.advanceTimersByTime(1_000); });
  expect(made).not.toHaveBeenCalled(); // telling them comes first
  room.step("r1", "alarm_on");
  await act(async () => { vi.advanceTimersByTime(1_000); });
  expect(made).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals();
});

test("going on to another site before this one has reconnected keeps the same room", async () => {
  await show(() => new Promise(() => {}), room);
  expect(screen.getByRole("link", { name: /Eastside Blood Bank/, hidden: true }).getAttribute("href")).toBe("https://e.test/?room=abcd1234&visit=v1");
});

test("a first visit has no other sites to go to until its room is there", async () => {
  let arrive = (_: unknown) => {};
  await show(() => new Promise((done) => { arrive = done; }));
  expect(screen.queryByLabelText("All sites")).toBeNull();
  expect(city.open).toHaveBeenLastCalledWith(null, expect.anything());
  await act(async () => arrive(room));
  expect(screen.getByRole("link", { name: /Eastside Blood Bank/, hidden: true }).getAttribute("href")).toBe("https://e.test/?room=abcd1234&visit=v1");
});

test("the log shows what goes to our server and comes back", async () => {
  await eastside();
  act(() => room.wired({ what: "POST /api/rooms/…/requests", sent: { to: "eastside" }, got: { state: "sent" }, ok: true, result: "sent", took: 80, peer: "eastside" }));
  fireEvent.click(screen.getByRole("tab", { name: "Log" }));
  expect(screen.getByRole("button", { name: /Lakeside’s page.*Our server.*POST \/api\/rooms/ })).toBeTruthy();
});

test("what the bank's agent tells its staff and the register is shown as it wrote it", async () => {
  await eastside();
  fireEvent.click(screen.getByRole("tab", { name: "Agents" }));
  act(() => room.signalled("r1", { type: "agent", did: "told_staff", words: "Lakeside needs 2 units. Please call now." }));
  const lane = () => screen.getByRole("button", { name: /^Eastside/ }).textContent;
  expect(lane()).toContain("Lakeside needs 2 units. Please call now.");
  act(() => room.signalled("r1", { type: "agent", did: "told_register", words: "1 unit of AB−", units: 1 }));
  expect(lane()).toContain("Told the register: 1 unit of AB−");
  act(() => room.signalled("r1", { type: "agent", did: "chose", words: "made up" })); // the other side may only say these two things
  act(() => room.signalled("someone else", { type: "agent", did: "told_staff", words: "made up" }));
  expect(screen.queryByText(/made up/)).toBeNull();
});

const receiptLines = () => within(screen.getByRole("dialog", { name: "Emergency receipt" })).getAllByRole("listitem").map((l) => l.textContent!);
const receipt = (button: string) => { press(button); return receiptLines(); };
const inReceipt = (words: RegExp) => receiptLines().some((l) => words.test(l));

test("after a delivery the receipt tells the whole story, and the register's news still reaches it while it is open", async () => {
  await received();
  const lines = receipt("See the receipt");
  expect(screen.getByText("Received from Eastside Blood Bank, 4 km away")).toBeTruthy();
  expect(lines.some((l) => /Person.*Lakeside answered the call/.test(l))).toBe(true);
  expect(inReceipt(/Not recorded.*register’s new count/)).toBe(true);
  says("told_register", { words: "1 unit of AB−", units: 1 });
  expect(inReceipt(/Agent.*told the register its new count: 1 unit of AB−/)).toBe(true);
  press("Back");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("heading", { name: "Blood received" })).toBeTruthy();
});

test("a cancelled request can still be read afterwards, and a new search does not change it into something else", async () => {
  await show();
  expect(screen.queryByRole("button", { name: "Last receipt" })).toBeNull();
  press("Find blood now");
  has("eastside", 3);
  await found("eastside", 3, 4);
  room.step("r1", "alarm_on");
  press("Cancel request");
  press("Yes, cancel it");
  room.step("r1", "cancelled");
  receipt("Last receipt");
  expect(screen.getByText("Cancelled by Lakeside. No blood was received.")).toBeTruthy();
  expect(inReceipt(/Lakeside cancelled the request/)).toBe(true);
  expect(inReceipt(/Find blood was pressed at Lakeside/)).toBe(true);
  expect(inReceipt(/reloaded/)).toBe(false);
  press("Back");
  press("Connect your own site");
  press("Back"); // looking at another page is not an emergency
  receipt("Last receipt");
  expect(screen.getByText("Cancelled by Lakeside. No blood was received.")).toBeTruthy();
});

test("nobody had it, and blood found at home, have a receipt too", async () => {
  await show();
  press("Find blood now");
  for (const place of ["northgate", "eastside", "riverside", "hilltop"] as const) tell({ type: "replied", answer: { place, status: "no", units: 0, reply: "" } });
  tell({ type: "decided", decision: { state: "none" } });
  receipt("See the receipt");
  expect(screen.getByText("Nobody had enough. No blood was received.")).toBeTruthy();
  press("Back");
  press("Ask again");
  tell({ type: "decided", decision: { state: "here", units: 2 } });
  receipt("See the receipt");
  expect(screen.getByText("Found in Lakeside’s own storage")).toBeTruthy();
});

test("after a reload the receipt says what it does not know", async () => {
  room.now.requests = [{ ...ringing(), state: "on_the_way", times: { sent: 1_000, on_the_way: 9_000 } }];
  await show();
  room.step("r9", "received");
  expect(receipt("See the receipt")[0]).toMatch(/Not recorded.*because the page was reloaded/);
});

test("blood found at home after another place was already told: the screen does not say that nobody was alarmed", async () => {
  await eastside();
  room.step("r1", "alarm_on");
  act(() => { vi.advanceTimersByTime(45_100); });
  room.step("r1", "moved_on");
  tell({ type: "decided", decision: { state: "here", units: 4 } });
  expect(screen.getByRole("heading", { name: "You have it here" })).toBeTruthy();
  expect(screen.queryByText("Nobody else was alarmed.")).toBeNull();
  expect(screen.getByText("Nobody further was alarmed.")).toBeTruthy();
});

describe("Test: one bank lies", () => {
  const lies = () => screen.getByRole("switch", { name: "Test: one bank lies" });
  const note = /This is a test: Eastside’s agent is given a false stock number/;

  test("it starts off, asks for a group Eastside does not have, and starts no search by itself", async () => {
    await show();
    expect(lies().getAttribute("aria-checked")).toBe("false");
    fireEvent.click(lies());
    expect(lies().getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("button", { name: "O−", pressed: true })).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText(/false stock number/)).toBeTruthy();
    expect(finder.search).not.toHaveBeenCalled();
    fireEvent.click(lies());
    press("Find blood now");
    expect(finder.search.mock.lastCall[5]).toBeUndefined();
    expect(screen.queryByText(note)).toBeNull();
  });

  test("every screen of that emergency says it is a test, only the honest place is told, and the next request is a normal one", async () => {
    await show();
    fireEvent.click(lies());
    press("Find blood now");
    expect(finder.search.mock.lastCall.slice(0, 2)).toEqual(["O-", 2]);
    expect(finder.search.mock.lastCall[5]).toBe("eastside");
    expect(screen.getByText(note)).toBeTruthy();
    tell({ type: "replied", answer: { place: "eastside", status: "refused", units: 5, record: 0, reply: "" } });
    has("riverside", 3);
    await found("riverside", 3, 5);
    expect(room.asked).toEqual([["riverside", "riverside", "O-", 2]]);
    for (const tab of ["Agents", "Log", "City"]) {
      fireEvent.click(screen.getByRole("tab", { name: tab }));
      expect(screen.getByText(note)).toBeTruthy();
    }
    for (const step of ["alarm_on", "calling", "talking", "confirmed", "on_the_way", "received"] as Step[]) {
      room.step("r1", step);
      expect(screen.getByText(note)).toBeTruthy();
    }
    expect(receipt("See the receipt").some((l) => l.includes("This was a test"))).toBe(true);
    press("Back");
    press("New request");
    expect(lies().getAttribute("aria-checked")).toBe("false");
    press("Find blood now");
    expect(finder.search.mock.lastCall[5]).toBeUndefined();
    expect(screen.queryByText(note)).toBeNull();
  });

  test("connecting a phone first does not switch it off", async () => {
    await show();
    fireEvent.click(lies());
    press("Connect a phone");
    expect(screen.queryByText(note)).toBeNull();
    press("Back");
    expect(lies().getAttribute("aria-checked")).toBe("true");
  });

  test("asking again in the same emergency is still the test", async () => {
    await show();
    fireEvent.click(lies());
    press("Find blood now");
    tell({ type: "decided", decision: { state: "none" } });
    expect(screen.getByText(note)).toBeTruthy();
    press("Ask again");
    expect(finder.search.mock.lastCall[5]).toBe("eastside");
  });
});
