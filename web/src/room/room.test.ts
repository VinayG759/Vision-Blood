// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Room, type RoomNow } from "./room";

class FakeSocket {
  static all: FakeSocket[] = [];
  static get last() { return FakeSocket.all.at(-1)!; }
  readyState = 0;
  sent: unknown[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  constructor(public url: string) { FakeSocket.all.push(this); }
  send(text: string) { this.sent.push(JSON.parse(text)); }
  close() { this.readyState = 3; }
  hears(message: unknown) { this.readyState = 1; this.onmessage?.({ data: JSON.stringify(message) }); }
  drops() { this.readyState = 3; this.onclose?.(); }
}
const request = { id: "a1", from: "lakeside", to: "eastside", for_place: "eastside", group: "AB-", units: 2, state: "sent" };
const state = (...requests: unknown[]) => ({ type: "state", requests, present: ["eastside"] });
let room: Room, heard: RoomNow[];

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
  heard = [];
  room = Room.join("http://localhost:8790", "code1234", "visit99", "eastside");
  room.on((now) => heard.push(now));
});
afterEach(() => { room.close(); vi.useRealTimers(); vi.unstubAllGlobals(); });

test("joins its own room and only counts as live once the state has arrived", () => {
  expect(FakeSocket.last.url).toBe("ws://localhost:8790/ws/code1234/eastside");
  expect(heard.map((n) => n.link)).toEqual(["connecting"]);
  FakeSocket.last.hears(state(request));
  expect(room.now).toEqual({ link: "live", requests: [request], present: ["eastside"] });
  expect(heard.at(-1)).toBe(room.now);
});

test("creating a room gives its code and this visitor's stock", async () => {
  const fetch = vi.fn(async () => Response.json({ room: "new12345", visit: "v1" }));
  vi.stubGlobal("fetch", fetch);
  const made = await Room.create("https://s.example", "lakeside");
  expect(fetch).toHaveBeenCalledWith("https://s.example/api/rooms", { method: "POST" });
  expect([made.code, made.visit, FakeSocket.last.url]).toEqual(["new12345", "v1", "wss://s.example/ws/new12345/lakeside"]);
  made.close();
});

test("a refused room says why", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ detail: "Too many people are testing right now." }, { status: 503 }));
  await expect(Room.create("http://x", "lakeside")).rejects.toThrow("Too many people are testing right now.");
});

test("asking for blood sends the request and says whether a screen is open", async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ id: "a1", state: "sent", screen_open: false }));
  vi.stubGlobal("fetch", fetch);
  expect(await room.requestBlood("register", "hilltop", "AB-", 2)).toEqual({ id: "a1", state: "sent", screen_open: false });
  expect(fetch.mock.calls[0]![0]).toBe("http://localhost:8790/api/rooms/code1234/requests");
  expect(JSON.parse(fetch.mock.calls[0]![1].body as string)).toEqual({ from: "eastside", to: "register", for_place: "hilltop", group: "AB-", units: 2 });
});

test("a lost connection is told at once, comes back by itself and shows what is true now", () => {
  FakeSocket.last.hears(state(request));
  FakeSocket.last.drops();
  expect(room.now).toMatchObject({ link: "lost", requests: [request] });
  vi.advanceTimersByTime(1000);
  expect(FakeSocket.all).toHaveLength(2);
  FakeSocket.last.drops();
  vi.advanceTimersByTime(5000);
  expect(FakeSocket.all).toHaveLength(3);
  FakeSocket.last.hears(state({ ...request, state: "moved_on" }));
  expect(room.now).toMatchObject({ link: "live", requests: [{ state: "moved_on" }] });
});

test("losing the network counts at once, and its return does not wait for the timer", () => {
  FakeSocket.last.hears(state());
  const old = FakeSocket.last;
  window.dispatchEvent(new Event("offline"));
  expect(room.now.link).toBe("lost");
  window.dispatchEvent(new Event("online"));
  expect(FakeSocket.all).toHaveLength(2);
  old.drops();
  old.hears(state(request));
  expect(room.now.requests).toEqual([]);
  vi.advanceTimersByTime(20000);
  expect(FakeSocket.all).toHaveLength(2);
});

test("nothing is sent while the connection is down, and the caller knows", () => {
  expect(room.send("a1", "alarm_on")).toBe(false);
  FakeSocket.last.hears(state(request));
  expect(room.send("a1", "alarm_on")).toBe(true);
  expect(FakeSocket.last.sent).toEqual([{ type: "event", id: "a1", event: "alarm_on" }]);
});

test("a room that no longer exists is not tried again", () => {
  FakeSocket.last.hears({ type: "error", reason: "no_room" });
  FakeSocket.last.drops();
  expect(room.now.link).toBe("ended");
  vi.advanceTimersByTime(20000);
  window.dispatchEvent(new Event("online"));
  expect(FakeSocket.all).toHaveLength(1);
});

test("closing stops everything", () => {
  room.close();
  vi.advanceTimersByTime(20000);
  window.dispatchEvent(new Event("online"));
  expect(FakeSocket.all).toHaveLength(1);
});

test("call set-up goes to the other side of one request, and arrives from it", () => {
  const got: unknown[] = [];
  const stop = room.onSignal((id, data) => got.push([id, data]));
  expect(room.signal("a1", { type: "ready" })).toBe(false);
  FakeSocket.last.hears(state(request));
  expect(room.signal("a1", { type: "ready" })).toBe(true);
  expect(FakeSocket.last.sent).toEqual([{ type: "signal", id: "a1", data: { type: "ready" } }]);
  FakeSocket.last.hears({ type: "signal", id: "a1", from: "lakeside", data: { type: "ask" } });
  stop();
  FakeSocket.last.hears({ type: "signal", id: "a1", from: "lakeside", data: { type: "late" } });
  expect(got).toEqual([["a1", { type: "ask" }]]);
});

test("relay addresses are fetched when the page joins, so an answered call does not wait for them", async () => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ iceServers: [{ urls: "stun:x" }] }));
  vi.stubGlobal("fetch", fetch);
  FakeSocket.last.hears(state());
  FakeSocket.last.hears(state(request));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0]![0]).toBe("http://localhost:8790/api/ice");
  expect(await room.ice()).toEqual([{ urls: "stun:x" }]);
  expect(fetch).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(2 * 3600_000 + 1);
  await room.ice();
  expect(fetch).toHaveBeenCalledTimes(2); // their password runs out
});

test("without relay addresses there is still a direct call, and the next one asks again", async () => {
  vi.stubGlobal("fetch", async () => { throw new Error("down"); });
  expect(await room.ice()).toEqual([]);
  vi.stubGlobal("fetch", async () => Response.json({ detail: "Not Found" }, { status: 404 }));
  expect(await room.ice()).toEqual([]);
  vi.stubGlobal("fetch", async () => Response.json({ iceServers: [{ urls: "stun:x" }] }));
  expect(await room.ice()).toEqual([{ urls: "stun:x" }]);
});

test("the log hears what goes to and comes from the switchboard, but not the room's code or the call set-up", async () => {
  const seen: any[] = [];
  room.onWire((message) => seen.push(message));
  vi.stubGlobal("fetch", async () => Response.json({ id: "a1", state: "sent", screen_open: true }));
  FakeSocket.last.hears(state());
  await room.requestBlood("eastside", "eastside", "AB-", 2);
  FakeSocket.last.hears(state(request));
  FakeSocket.last.hears(state(request)); // nothing new
  FakeSocket.last.hears(state({ ...request, state: "alarm_on" }));
  room.signal("a1", { sdp: "network addresses" });
  FakeSocket.last.hears({ type: "signal", id: "a1", data: { sdp: "network addresses" } });
  FakeSocket.last.hears({ type: "signal", id: "a1", data: { type: "agent", did: "told_staff", words: "Please call now." } });
  room.send("a1", "answer");
  expect(seen.map((m) => [m.what, m.result, m.ok, m.peer])).toEqual([
    ["POST /api/rooms/…/requests", "sent", true, "eastside"], ["WebSocket: state", "sent", true, "eastside"], ["WebSocket: state", "alarm_on", true, "eastside"],
    ["WebSocket: told_staff", "Please call now.", true, "eastside"], ["WebSocket: event", "answer", true, "eastside"]]);
  expect(JSON.stringify(seen)).not.toMatch(/code1234|visit99|network addresses/);
});

test("a request the switchboard refuses is in the log too", async () => {
  const seen: any[] = [];
  room.onWire((message) => seen.push(message));
  vi.stubGlobal("fetch", async () => Response.json({ detail: "Too many requests." }, { status: 429 }));
  await expect(room.requestBlood("eastside", "eastside", "AB-", 2)).rejects.toThrow();
  expect(seen).toMatchObject([{ ok: false, result: "Too many requests.", got: { error: "Too many requests." } }]);
});
