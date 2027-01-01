// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as sound from "../city/sound";
import type { Group, PlaceId } from "../data/places";
import type { BloodRequest, RoomNow } from "../room/room";
import { Desk, type DeskProps } from "./Desk";

vi.mock("../city/sound", () => ({ wakeSound: vi.fn(), beep: vi.fn(), ring: vi.fn((tones: () => void) => tones()), stopRinging: vi.fn() }));

const visit = vi.fn();
const city = { setHome: vi.fn(), open: vi.fn(), destroy: vi.fn() };
const user = userEvent.setup();
const units: Record<string, number> = { "A+": 5, "A-": 2, "B+": 6, "B-": 1, "AB+": 4, "AB-": 3, "O+": 8, "O-": 0 };
let report: ReturnType<typeof vi.fn>, readRegister: ReturnType<typeof vi.fn>;
let hear: (now: RoomNow) => void, send: ReturnType<typeof vi.fn>, say: ReturnType<typeof vi.fn>, readStock: ReturnType<typeof vi.fn>, vibrate: ReturnType<typeof vi.fn>, wakeLock: ReturnType<typeof vi.fn>, release: ReturnType<typeof vi.fn>, microphone: ReturnType<typeof vi.fn>, stopTrack: ReturnType<typeof vi.fn>;
const live = (requests: BloodRequest[] = []): RoomNow => ({ link: "live", requests, present: ["eastside"] });
let now: RoomNow, signals: any[], signal: (data: unknown) => Promise<void>;
const room = {
  code: "abcd1234",
  visit: "v1",
  on(listener: (now: RoomNow) => void) { hear = listener; listener(now); return () => {}; },
  signal: (_id: string, data: any) => { signals.push(data); return true; },
  onSignal(listener: (id: string, data: unknown) => void) { signal = (data) => act(async () => { listener("a1", data); await new Promise((d) => setTimeout(d, 5)); }); return () => {}; },
  ice: async () => [],
  send: (...sent: unknown[]) => (send as unknown as (...a: unknown[]) => boolean)(...sent),
};
const request = (state: BloodRequest["state"] = "sent", more: Partial<BloodRequest> = {}): BloodRequest => ({ id: "a1", from: "lakeside", to: "eastside", for_place: "eastside", group: "AB-", units: 2, state, times: {}, ...more });
const tell = (next: RoomNow) => act(async () => { now = next; hear(next); });
/** Long enough for two painted frames. */
const painted = () => act(() => new Promise((done) => setTimeout(done, 60)));
const title = () => screen.getByRole("heading").textContent!.trim();
const press = (name: string | RegExp) => user.click(screen.getByRole("button", { name }));

const listing = (told: { place: string; group: string; units: number; minutesAgo: number }[] = []) => ["eastside", "riverside", "hilltop"].flatMap((place) =>
  Object.entries(units).map(([group, n]) => told.find((t) => t.place === place && t.group === group) ?? { place, group, units: n, minutesAgo: 360 }));

function open(site: PlaceId = "eastside", theRoom: typeof room | null = room) {
  render(<Desk site={site} room={theRoom as never} readStock={readStock as DeskProps["readStock"]} report={report as DeskProps["report"]} readRegister={readRegister as DeskProps["readRegister"]} say={say as (w: string) => Promise<string>} addresses={{ lakeside: "https://l.test", eastside: "https://e.test" }} visit={visit} openCity={async () => city as never} />);
}
/** That many bags in date. The first ones expire on the given days, the others much later. */
const fridge = (n: number, days: number[] = [], expired: string[] = []) => ({ units: n, bags: Array.from({ length: n }, (_, i) => ({ number: `E-${1001 + i}`, days: days[i] ?? 20 + i })), expired });
async function onShift(...requests: BloodRequest[]) {
  now = live(requests);
  open(requests[0]?.to);
  await press("Start shift");
  await painted();
}

beforeEach(() => {
  now = live();
  signals = [];
  send = vi.fn(() => true);
  say = vi.fn(async () => "Lakeside needs 2 units of AB negative and we have 3. Please call them now.");
  report = vi.fn(async (group: Group) => ({ place: "eastside", group, units: 1, minutesAgo: 0 }));
  readRegister = vi.fn(async () => listing());
  readStock = vi.fn(async (group: Group) => fridge(units[group]!));
  vibrate = vi.fn();
  release = vi.fn(async () => {});
  wakeLock = vi.fn(async () => ({ release }));
  stopTrack = vi.fn();
  microphone = vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] }));
  Object.assign(navigator, { vibrate, wakeLock: { request: wakeLock } });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: microphone } });
  vi.clearAllMocks();
});
afterEach(cleanup);

test("one tap starts the shift: sound, vibration, screen awake, microphone", async () => {
  open();
  expect(title()).toBe("Start your shift");
  expect(screen.getByText("Made-up places and stock")).toBeTruthy();
  expect(screen.getByText("Vision Blood")).toBeTruthy();
  await press("Start shift");
  expect(title()).toBe("You are on shift");
  expect(sound.wakeSound).toHaveBeenCalled();
  expect(vibrate).toHaveBeenCalled();
  expect(wakeLock).toHaveBeenCalledWith("screen");
  expect(microphone).toHaveBeenCalledWith({ audio: true });
  expect(stopTrack).toHaveBeenCalled();
});

test.each([["before the shift", room], ["when no hospital is connected", null]])("a visitor can ask this site's own agent %s", async (when, theRoom) => {
  say.mockResolvedValue("STOCK eastside O+ 8 0");
  open("eastside", theRoom);
  if (when !== "before the shift") await press("Start shift");
  await user.type(screen.getByLabelText("Ask our agent"), "How much O+ do you have?{Enter}");
  expect(say).toHaveBeenCalledWith("How much O+ do you have?");
  expect(await screen.findByText("Eastside Blood Bank has 8 units of O+, counted just now.")).toBeTruthy();
});

test("nothing to type on while an alarm can ring", async () => {
  await onShift();
  expect(screen.queryByRole("textbox")).toBeNull();
  await tell(live([request()]));
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("a hospital's staff screen has no box: its agent is on the hospital's own page", () => {
  open("northgate");
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("shows its own stock on shift, and a count that cannot be read is never a zero", async () => {
  readStock.mockImplementation(async (g: Group) => { if (g === "AB-") throw new Error("down"); return fridge(units[g]!); });
  await onShift();
  const cells = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(cells).toEqual(["A+5", "A−2", "B+6", "B−1", "AB+4", "AB−?", "O+8", "O−0"]);
  expect(screen.getByText(/could not be read/)).toBeTruthy();
});

test("the stock list says what expires within a week, and which bags must come out", async () => {
  readStock.mockImplementation(async (g: Group) => g === "AB-" ? fridge(3, [4, 4]) : g === "B-" ? fridge(1, [0]) : g === "O-" ? fridge(0, [], ["E-1030"]) : fridge(units[g]!));
  await onShift();
  const cells = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(cells).toEqual(["A+5", "A−2", "B+6", "B−1today", "AB+4", "AB−34 days", "O+8", "O−0"]);
  expect(screen.getByText("Expired, never offered. Take out: O− bag E-1030.")).toBeTruthy();
});

test("the alarm says which bags to give first, and so do the next steps until they are packed", async () => {
  readStock.mockImplementation(async (g: Group) => fridge(units[g]!, [1, 17, 29]));
  await onShift(request());
  const first = () => screen.getByRole("list", { name: "Give these bags first" }).textContent;
  expect(first()).toBe("E-1001expires tomorrowE-1002expires in 17 days");
  await tell(live([request("confirmed")]));
  await painted();
  expect(first()).toContain("E-1001");
  expect(screen.getByText("Closest to expiry first. Check each bag before it leaves.")).toBeTruthy();
  await tell(live([request("collecting")]));
  await painted();
  expect(first()).toContain("E-1002");
  await tell(live([request("on_the_way")]));
  await painted();
  expect(screen.queryByRole("list", { name: "Give these bags first" })).toBeNull();
});

test("without the bag list the alarm works as before", async () => {
  readStock.mockRejectedValue(new Error("down"));
  await onShift(request());
  expect(title()).toBe("AB− needed now");
  expect(screen.queryByRole("list", { name: "Give these bags first" })).toBeNull();
});

test("the shift starts even when the microphone and the wake lock are refused", async () => {
  microphone.mockRejectedValue(new Error("no"));
  wakeLock.mockRejectedValue(new Error("no"));
  await onShift(request());
  expect(title()).toBe("AB− needed now");
});

test("without a shift the alarm is not claimed: nothing is sent to the hospital", async () => {
  now = live([request()]);
  open();
  await painted();
  expect(title()).toBe("Start your shift");
  expect(send).not.toHaveBeenCalled();
});

test("the alarm: who, how far, how many, and the number to press", async () => {
  await onShift(request());
  expect(title()).toBe("AB− needed now");
  expect(screen.getByText("Lakeside Hospital, 4 km. They need 2 units. You have 3.")).toBeTruthy();
  expect(sound.ring).toHaveBeenCalled();
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith("a1", "alarm_on");
  await press("Call 000 555 0142");
  expect(send).toHaveBeenLastCalledWith("a1", "call");
});

test("alarm_on is sent only after the alarm is on the screen", async () => {
  await onShift();
  const seen: string[] = [];
  send.mockImplementation(() => { seen.push(title()); return true; });
  now = live([request()]);
  act(() => hear(now));
  expect(send).not.toHaveBeenCalled();
  await painted();
  expect(seen).toEqual(["AB− needed now"]);
});

test("the agent gets the real facts and its answer is shown as its own line", async () => {
  await onShift(request());
  expect(say).toHaveBeenCalledTimes(1);
  expect(say).toHaveBeenCalledWith("ALERT Lakeside Hospital, 4 km away, needs 2 units of AB-. We have 3 units. Phone 000 555 0142.");
  expect(screen.getByText("Eastside’s agent")).toBeTruthy();
  expect(screen.getByText(/Please call them now/)).toBeTruthy();
});

test.each([["invents a number", async () => "Lakeside needs 2 units of AB- and we have 7, please call them now."], ["fails", () => Promise.reject(new Error("no credit"))], ["never answers", () => new Promise<string>(() => {})]])("the alarm is complete when the agent %s", async (_, answer) => {
  say.mockImplementation(answer);
  await onShift(request());
  expect(title()).toBe("AB− needed now");
  expect(send).toHaveBeenCalledWith("a1", "alarm_on");
  expect(screen.queryByText("Eastside’s agent")).toBeNull();
});

test("the alarm does not wait for the stock, and says so when it cannot be read", async () => {
  readStock.mockRejectedValue(new Error("down"));
  await onShift(request());
  expect(screen.getByText("Lakeside Hospital, 4 km. They need 2 units. Your stock list cannot be read, so check the fridge.")).toBeTruthy();
  expect(say.mock.calls[0]![0]).toBe("ALERT Lakeside Hospital, 4 km away, needs 2 units of AB-. Phone 000 555 0142.");
});

test("two hospitals: both shown in the order they asked, each with its own button", async () => {
  await onShift(request(), request("sent", { id: "b2", from: "northgate", group: "B-", units: 1 }));
  expect(title()).toBe("2 hospitals need blood");
  const rows = screen.getAllByRole("listitem");
  expect(rows.map((r) => within(r).getByText(/Hospital$/).textContent)).toEqual(["Lakeside Hospital", "Northgate Hospital"]);
  expect(rows[1]!.textContent).toContain("10 km. Needs 1 unit of B−. You have 1.");
  expect(send.mock.calls).toEqual([["a1", "alarm_on"], ["b2", "alarm_on"]]);
  await press("Call 000 555 0119");
  expect(send).toHaveBeenLastCalledWith("b2", "call");
});

test("a second hospital asking during a call is shown, but not told that the alarm is on", async () => {
  await onShift(request("talking"), request("sent", { id: "b2", from: "northgate", units: 1 }));
  expect(title()).toBe("Lakeside is on the line");
  expect(screen.getByText("Northgate also needs 1 unit of AB−. It comes up next.")).toBeTruthy();
  expect(send).not.toHaveBeenCalled();
});

test("requests to other places are never shown here", async () => {
  await onShift();
  await tell(live([request("sent", { to: "riverside", for_place: "riverside" })]));
  expect(title()).toBe("You are on shift");
});

test("from the call to the delivery", async () => {
  await onShift(request("alarm_on"));
  await tell(live([request("calling")]));
  expect(title()).toBe("Calling Lakeside…");
  expect(sound.stopRinging).toHaveBeenCalled();
  await press("Hang up");
  expect(send).toHaveBeenLastCalledWith("a1", "hang_up");
  await tell(live([request("talking")]));
  expect(title()).toBe("Lakeside is on the line");
  await tell(live([request("confirmed")]));
  expect(title()).toBe("Did Lakeside say yes?");
  await press("They will collect it");
  expect(send).toHaveBeenLastCalledWith("a1", "collect");
  await press("They no longer need it");
  expect(send).toHaveBeenLastCalledWith("a1", "not_needed");
  await press("We are bringing it");
  expect(send).toHaveBeenLastCalledWith("a1", "on_the_way");
  await tell(live([request("on_the_way")]));
  expect(title()).toBe("On the way to Lakeside");
  readStock.mockResolvedValue(fridge(1));
  await tell(live([request("received")]));
  expect(title()).toBe("Lakeside received it");
  expect(screen.getByText("Thank you. You have 1 unit of AB− left.")).toBeTruthy();
  await press("Back to shift");
  expect(title()).toBe("You are on shift");
});

test("they collect it: this side says when it was taken", async () => {
  await onShift(request("collecting"));
  expect(title()).toBe("Lakeside is coming");
  await press("They took it");
  expect(send).toHaveBeenLastCalledWith("a1", "received");
});

test("not needed after the call goes straight back to the shift", async () => {
  await onShift(request("confirmed"));
  await tell(live([request("not_needed")]));
  expect(title()).toBe("You are on shift");
});

test("stand down when the hospital moved on, naming the place only if it was really asked", async () => {
  await onShift(request("alarm_on"));
  await tell(live([request("moved_on")]));
  expect(title()).toBe("You can stand down");
  expect(screen.getByText("There was no answer here, so Lakeside moved on.")).toBeTruthy();
  await tell(live([request("moved_on"), request("sent", { id: "c3", to: "riverside", for_place: "riverside" })]));
  expect(screen.getByText("There was no answer here, so Lakeside asked Riverside.")).toBeTruthy();
});

test("a cancelled request says so", async () => {
  await onShift(request("alarm_on"));
  await tell(live([request("cancelled")]));
  expect(screen.getByText("Lakeside cancelled its request.")).toBeTruthy();
});

test("connection lost during an alarm: the real phone number, then the current state again", async () => {
  await onShift(request("alarm_on"));
  await tell({ ...live([request("alarm_on")]), link: "lost" });
  expect(title()).toBe("Connection lost");
  expect(screen.getByText("Call Lakeside.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Call 000 555 0142" }).getAttribute("href")).toBe("tel:0005550142");
  await tell(live([request("moved_on")]));
  expect(title()).toBe("You can stand down");
});

test("connection lost with nothing waiting: says that no alarm can ring", async () => {
  await onShift();
  await tell({ ...live(), link: "lost" });
  expect(title()).toBe("Connection lost");
  expect(screen.getByText(/The alarm cannot ring until it is back/)).toBeTruthy();
});

test.each([["connecting", "Connecting…"], ["ended", "This link has ended"]] as const)("while the room is %s it does not claim to be on shift", async (link, words) => {
  now = { ...live(), link };
  open();
  await press("Start shift");
  expect(title()).toBe(words);
});

test("opened without a hospital's link, it says that nothing can ring here", async () => {
  open("eastside", null);
  await press("Start shift");
  expect(title()).toBe("No hospital is connected");
});

test("the register passes it on to Hilltop, then confirms with the hospital", async () => {
  readStock.mockResolvedValue(fridge(2));
  say.mockResolvedValue("Lakeside Hospital needs 2 units of AB- and Hilltop Blood Bank has 2, please call now.");
  await onShift(request("sent", { to: "register", for_place: "hilltop" }));
  expect(title()).toBe("Call Hilltop now");
  expect(screen.getByText("Lakeside Hospital needs 2 units of AB−. Hilltop has 2, but no website of its own.")).toBeTruthy();
  expect(screen.getByText("The register’s agent")).toBeTruthy();
  expect(say.mock.calls[0]![0]).toBe("ALERT Lakeside Hospital, 9 km away, needs 2 units of AB-. Hilltop Blood Bank has 2 units. Phone 000 555 0142.");
  expect(screen.getByRole("link", { name: "Call 000 555 0154" }).getAttribute("href")).toBe("tel:0005550154");
  expect(send).toHaveBeenCalledWith("a1", "alarm_on");
  await press("Then call Lakeside");
  expect(send).toHaveBeenLastCalledWith("a1", "call");
});

test("ending the shift lets the screen sleep again", async () => {
  await onShift();
  await press("End shift");
  expect(title()).toBe("Start your shift");
  expect(release).toHaveBeenCalled();
});

test("without a microphone the two agree by tapping, and it still finishes", async () => {
  microphone.mockRejectedValue(new Error("no"));
  await onShift(request("talking"));
  expect(title()).toBe("No voice on this call");
  expect(signals).toContainEqual({ type: "text" });
  await press("We have it. Do you still need it?");
  expect(signals).toContainEqual({ type: "say", words: "still_need" });
  expect(screen.getByText("Waiting for Lakeside to tap an answer.")).toBeTruthy();
  await signal({ type: "say", words: "yes" });
  expect(screen.getByText("Yes, bring it here.")).toBeTruthy();
  send.mockClear();
  await press("We are on our way");
  expect(send.mock.calls).toEqual([["a1", "hang_up"], ["a1", "on_the_way"]]);
});

test("tapping no stands this side down", async () => {
  microphone.mockRejectedValue(new Error("no"));
  await onShift(request("talking"));
  await signal({ type: "say", words: "no" });
  send.mockClear();
  await press("OK, stand down");
  expect(send.mock.calls).toEqual([["a1", "hang_up"], ["a1", "not_needed"]]);
});

test("while the voice is connecting it says so", async () => {
  await onShift(request("talking"));
  expect(screen.getByText("Connecting the voice…")).toBeTruthy();
  expect(screen.queryByRole("timer")).toBeNull();
});

test("after a delivery the bank's agent tells the register, and the receipt is shown", async () => {
  await onShift(request("on_the_way"));
  readStock.mockResolvedValue(fridge(1));
  let done!: (r: unknown) => void;
  report.mockImplementation(() => new Promise((ok) => { done = ok; }));
  expect(report).not.toHaveBeenCalled();
  await tell(live([request("received")]));
  expect(report).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledWith("AB-");
  expect(screen.getByText("Our agent is telling the National Blood Register…")).toBeTruthy();
  await act(async () => done({ place: "eastside", group: "AB-", units: 1, minutesAgo: 0 }));
  expect(screen.getByText("The register has it")).toBeTruthy();
  expect(screen.getByText(/^AB−: 1 unit, received at \d/)).toBeTruthy();
  await tell(live([request("received")]));
  expect(report).toHaveBeenCalledTimes(1);
});

test("a report that did not arrive is never shown as done, and can be sent again", async () => {
  report.mockRejectedValueOnce(new Error("down"));
  await onShift(request("on_the_way"));
  await tell(live([request("received")]));
  expect(await screen.findByText("The register did not get this count")).toBeTruthy();
  expect(screen.queryByText("The register has it")).toBeNull();
  await press("Tell it again");
  expect(await screen.findByText("The register has it")).toBeTruthy();
});

test("a hospital that gives blood does not report to the register of blood banks", async () => {
  await onShift(request("on_the_way", { from: "lakeside", to: "northgate", for_place: "northgate" }));
  await tell(live([request("received", { from: "lakeside", to: "northgate", for_place: "northgate" })]));
  expect(title()).toBe("Lakeside received it");
  expect(report).not.toHaveBeenCalled();
});

test("the register shows every bank's count and when it was told", async () => {
  readRegister.mockResolvedValue(listing([{ place: "eastside", group: "AB-", units: 1, minutesAgo: 0 }]));
  open("register");
  const row = await screen.findByRole("row", { name: /^Eastside/ });
  expect(within(row).getAllByRole("cell").map((c) => c.textContent)).toEqual(["5", "2", "6", "1", "4", "1just now", "8", "0"]);
  expect(within(row).getByRole("rowheader").textContent).toBe("Eastside6 hours ago");
  expect(screen.getAllByRole("row")).toHaveLength(4);
  expect(screen.getByLabelText("Ask our agent")).toBeTruthy();
});

test("the register notices a new report by itself, and says so when its list cannot be read", async () => {
  vi.useFakeTimers();
  try {
    open("register");
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(screen.queryByText("just now")).toBeNull();
    readRegister.mockResolvedValue(listing([{ place: "hilltop", group: "O+", units: 4, minutesAgo: 0 }]));
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(screen.getByText("just now")).toBeTruthy();
    readRegister.mockRejectedValue(new Error("down"));
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(screen.getByRole("status").textContent).toBe("The list cannot be read right now. These counts may be old.");
  } finally { vi.useRealTimers(); }
});

test("an alarm can be stopped once a call was not answered, not before", async () => {
  await onShift(request("alarm_on"));
  expect(screen.queryByRole("button", { name: "Stop the alarm" })).toBeNull();
  await tell(live([request("alarm_on", { times: { alarm_on: 1, calling: 2 } })]));
  await press("Stop the alarm");
  expect(send).toHaveBeenLastCalledWith("a1", "stop_alarm");
  await tell(live([request("moved_on", { times: { alarm_on: 1, calling: 2, moved_on: 3 } })]));
  expect(title()).toBe("You can stand down");
  expect(screen.getByText("Lakeside did not answer your call, so this request is closed.")).toBeTruthy();
});

test("with two hospitals waiting, each alarm can be stopped on its own", async () => {
  await onShift(request("alarm_on", { times: { calling: 2 } }), request("alarm_on", { id: "b2", from: "northgate" }));
  await press("Stop the alarm");
  expect(send).toHaveBeenLastCalledWith("a1", "stop_alarm");
});

test("the voice is made ready when the shift starts, not when a hospital is waiting", async () => {
  const made = vi.fn(), closed = vi.fn();
  vi.stubGlobal("RTCPeerConnection", class { constructor() { made(); } close() { closed(); } });
  open();
  await new Promise((done) => setTimeout(done, 700));
  expect(made).not.toHaveBeenCalled();
  await press("Start shift");
  await act(() => new Promise((done) => setTimeout(done, 700)));
  expect([made.mock.calls.length, closed.mock.calls.length]).toEqual([1, 1]);
  vi.unstubAllGlobals();
});

test("other sites can be opened before the shift, in the same room, and never during it", async () => {
  open();
  await painted();
  const lakeside = () => screen.queryByRole("link", { name: /Lakeside Hospital/, hidden: true });
  expect(lakeside()!.getAttribute("href")).toBe("https://l.test/?room=abcd1234&visit=v1");
  const [sites, go] = city.open.mock.lastCall!;
  expect(sites).toEqual(["lakeside", "eastside"]);
  go("lakeside");
  expect(visit).toHaveBeenCalledWith("https://l.test/?room=abcd1234&visit=v1");
  await press("Start shift");
  expect(lakeside()).toBeNull();
  expect(city.open).toHaveBeenLastCalledWith(null, expect.anything());
  await press("End shift");
  expect(lakeside()).toBeTruthy();
});

test("the hospital is sent what our agent wrote to the staff and to the register, once each", async () => {
  await onShift(request());
  await painted();
  const sent = () => signals.filter((s) => s.type === "agent");
  expect(sent()).toEqual([{ type: "agent", did: "told_staff", words: "Lakeside needs 2 units of AB negative and we have 3. Please call them now." }]);
  await tell(live([request("on_the_way")]));
  await tell(live([request("received")]));
  await painted();
  expect(sent().slice(1)).toEqual([{ type: "agent", did: "telling_register", words: "" }, { type: "agent", did: "told_register", words: "1 unit of AB−", units: 1 }]);
});

describe("shown beside the hospital on one computer", () => {
  async function beside(...requests: BloodRequest[]) {
    now = live(requests);
    render(<Desk site="eastside" beside room={room as never} readStock={readStock as DeskProps["readStock"]} report={report as DeskProps["report"]} readRegister={readRegister as DeskProps["readRegister"]} say={say as (w: string) => Promise<string>} addresses={{ lakeside: "https://l.test", eastside: "https://e.test" }} visit={visit} />);
    await painted();
  }

  test("is ready without a press, and does not claim that somebody is on shift", async () => {
    await beside();
    expect(title()).toBe("Ready to ring");
    expect(screen.queryByText(/on shift/)).toBeNull();
    expect(screen.queryByRole("button", { name: /shift/ })).toBeNull();
    expect(sound.wakeSound).toHaveBeenCalled();
  });

  test("asks for no microphone and loads no city", async () => {
    await beside();
    expect(microphone).not.toHaveBeenCalled();
    expect(document.querySelector(".city")).toBeNull();
  });

  test("the alarm rings here, the phone rings only at the hospital", async () => {
    await beside(request());
    expect(sound.ring).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("a1", "alarm_on");
    await tell(live([request("calling")]));
    expect(title()).toBe("Calling Lakeside…");
    expect(sound.ring).toHaveBeenCalledTimes(1);
  });

  test("goes back to ready afterwards", async () => {
    await beside(request("alarm_on"));
    await tell(live([request("cancelled")]));
    await press("Back");
    expect(title()).toBe("Ready to ring");
  });
});
