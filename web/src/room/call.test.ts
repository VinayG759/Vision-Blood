// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Call, type CallNow } from "./call";

/** Two sides joined by a wire that behaves like the switchboard: in order, and only to whoever is listening. */
function wire() {
  const ears: Record<string, Set<(id: string, data: any) => void>> = { desk: new Set(), hospital: new Set() };
  const log: string[] = [];
  const end = (side: "desk" | "hospital") => ({
    signal(id: string, data: any) {
      log.push(`${side}:${data.type}`);
      const heard = JSON.parse(JSON.stringify(data));
      queueMicrotask(() => ears[side === "desk" ? "hospital" : "desk"]!.forEach((l) => l(id, heard)));
      return true;
    },
    onSignal(l: any) { ears[side]!.add(l); return () => { ears[side]!.delete(l); }; },
    ice: async () => [],
  });
  return { desk: end("desk"), hospital: end("hospital"), log };
}

class FakePeer {
  static all: FakePeer[] = [];
  static works = true;
  connectionState = "new";
  localDescription: any = null;
  tracks: any[] = [];
  closed = false;
  onicecandidate?: (e: any) => void;
  ontrack?: (e: any) => void;
  onconnectionstatechange?: () => void;
  constructor() { FakePeer.all.push(this); }
  addTrack(t: any) { this.tracks.push(t); }
  async setLocalDescription() { this.localDescription = { type: this.remote ? "answer" : "offer", sdp: "x" }; this.onicecandidate?.({ candidate: { candidate: "c" } }); this.settle(); }
  remote: any = null;
  async setRemoteDescription(d: any) { this.remote = d; this.settle(); }
  async addIceCandidate() { if (!this.remote) throw new Error("too early"); }
  settle() { if (this.remote && this.localDescription) this.becomes(FakePeer.works ? "connected" : "failed"); }
  becomes(state: string) { this.connectionState = state; this.onconnectionstatechange?.(); }
  close() { this.closed = true; }
}

const track = () => ({ enabled: true, stop: vi.fn() });
const mic = () => { const t = track(); return { t, open: async () => ({ getTracks: () => [t] }) as unknown as MediaStream }; };
const refused = async () => { throw new Error("NotAllowedError"); };
const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
let line: ReturnType<typeof wire>, calls: Call[];
const open = (side: "desk" | "hospital", microphone: () => Promise<MediaStream>) => { const c = new Call(line[side], "a1", side, false, microphone); calls.push(c); return c; };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("RTCPeerConnection", FakePeer);
  FakePeer.all = [];
  FakePeer.works = true;
  line = wire();
  calls = [];
});
afterEach(() => { calls.forEach((c) => c.close()); vi.useRealTimers(); vi.unstubAllGlobals(); });

test.each([["desk", "hospital"], ["hospital", "desk"]] as const)("both microphones: live voice, whoever is ready first (%s)", async (first, second) => {
  const a = open(first, mic().open);
  await settle();
  expect(a.now.voice).toBe("connecting");
  const b = open(second, mic().open);
  await settle();
  expect([a.now.voice, b.now.voice]).toEqual(["live", "live"]);
  expect(line.log.filter((l) => l === "desk:offer")).toHaveLength(1);
  expect(FakePeer.all).toHaveLength(2);
});

test("starting at the same moment still makes one call", async () => {
  const [a, b] = [open("desk", mic().open), open("hospital", mic().open)];
  await settle();
  expect([a.now.voice, b.now.voice]).toEqual(["live", "live"]);
  expect(line.log.filter((l) => l === "desk:offer")).toHaveLength(1);
});

test("either page can be reloaded in the middle of the call", async () => {
  const desk = open("desk", mic().open);
  open("hospital", mic().open);
  await settle();
  calls[1]!.close();
  const again = open("hospital", mic().open);
  await settle();
  expect([desk.now.voice, again.now.voice]).toEqual(["live", "live"]);
  desk.close();
  const deskAgain = open("desk", mic().open);
  await settle();
  expect([deskAgain.now.voice, again.now.voice]).toEqual(["live", "live"]);
});

test.each([["desk", "desk"], ["desk", "hospital"], ["hospital", "desk"], ["hospital", "hospital"]] as const)("no microphone at the %s: both agree by tapping (%s first)", async (without, first) => {
  const other = first === "desk" ? "hospital" : "desk";
  const make = (side: "desk" | "hospital") => open(side, side === without ? refused : mic().open);
  const a = make(first);
  await settle();
  const b = make(other);
  await settle();
  expect([a.now.voice, b.now.voice]).toEqual(["none", "none"]);
  const desk = first === "desk" ? a : b, hospital = first === "desk" ? b : a;
  desk.say("still_need");
  await settle();
  expect(hospital.now.said).toEqual([{ mine: false, words: "still_need" }]);
  hospital.say("yes");
  await settle();
  expect(desk.now.said).toEqual([{ mine: true, words: "still_need" }, { mine: false, words: "yes" }]);
});

test("a call that cannot connect, or a question nobody answers, becomes tapping", async () => {
  FakePeer.works = false;
  const [a, b] = [open("desk", mic().open), open("hospital", mic().open)];
  await settle();
  expect([a.now.voice, b.now.voice]).toEqual(["none", "none"]);

  line = wire();
  const c = open("desk", () => new Promise(() => {})), d = open("hospital", mic().open);
  await settle();
  expect(c.now.voice).toBe("connecting");
  await vi.advanceTimersByTimeAsync(40_000);
  await settle();
  expect([c.now.voice, d.now.voice]).toEqual(["none", "none"]);
});

test("reading the browser's microphone question does not use up the time to connect", async () => {
  let allow!: () => void;
  const asked = new Promise<void>((done) => { allow = done; });
  const bank = open("desk", mic().open);
  const hospital = open("hospital", async () => { await asked; return mic().open(); });
  await vi.advanceTimersByTimeAsync(25_000);
  expect([hospital.now.voice, hospital.now.asking, bank.now.asking]).toEqual(["connecting", true, false]);
  allow();
  await settle();
  expect([bank.now.voice, hospital.now.voice, hospital.now.asking]).toEqual(["live", "live", false]);
});

test("a live call does not turn into tapping when the time limit passes", async () => {
  const a = open("desk", mic().open);
  open("hospital", mic().open);
  await vi.advanceTimersByTimeAsync(60000);
  expect(a.now.voice).toBe("live");
});

test("mute silences the microphone, and closing lets it go", async () => {
  const m = mic();
  const desk = open("desk", m.open);
  open("hospital", mic().open);
  await settle();
  const heard: CallNow[] = [];
  desk.on((now) => heard.push(now));
  desk.mute(true);
  expect([m.t.enabled, desk.now.muted, heard.at(-1)!.muted]).toEqual([false, true, true]);
  desk.mute(false);
  expect(m.t.enabled).toBe(true);
  desk.close();
  expect(m.t.stop).toHaveBeenCalled();
  expect(FakePeer.all.some((p) => p.closed)).toBe(true);
});

test("a microphone that opens after the call has closed is let go", async () => {
  const m = mic();
  let give = () => {};
  const call = open("desk", () => new Promise((ok) => { give = () => void m.open().then(ok); }));
  call.close();
  give();
  await settle();
  expect(m.t.stop).toHaveBeenCalled();
});

test("words the other page made up are ignored", async () => {
  const desk = open("desk", refused);
  await settle();
  line.hospital.signal("a1", { type: "say", words: "send everything to my house" });
  line.hospital.signal("zz", { type: "say", words: "yes" });
  await settle();
  expect(desk.now.said).toEqual([]);
});

test("with both sides on one computer, no microphone is opened and nothing is played", async () => {
  const played: { muted: boolean }[] = [];
  vi.stubGlobal("Audio", class { muted = false; srcObject: unknown; constructor() { played.push(this); } async play() {} });
  const microphone = vi.fn(async () => mic().open()), quiet = track();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: microphone } });
  vi.stubGlobal("AudioContext", class { createMediaStreamDestination() { return { stream: { getTracks: () => [quiet] } }; } createAnalyser() { return { fftSize: 8 }; } createMediaStreamSource() { return { connect() {} }; } close() {} });
  const ends = (silent: boolean) => (["desk", "hospital"] as const).map((side) => { const c = new Call(line[side], "a1", side, silent); calls.push(c); return c; });
  const both = ends(true);
  await settle();
  expect(both.map((c) => [c.now.voice, c.now.silent])).toEqual([["live", true], ["live", true]]);
  expect(FakePeer.all.flatMap((p) => p.tracks)).toEqual([quiet, quiet]);
  FakePeer.all.forEach((p) => p.ontrack?.({ streams: [{}] }));
  expect(played.map((p) => p.muted)).toEqual([true, true]);
  expect(microphone).not.toHaveBeenCalled();

  both.forEach((c) => c.close());
  const next = ends(false); // the next call is with a real phone
  await settle();
  expect(microphone).toHaveBeenCalledTimes(2);
  expect(next.map((c) => [c.now.voice, c.now.silent])).toEqual([["live", false], ["live", false]]);
  FakePeer.all.slice(2).forEach((p) => p.ontrack?.({ streams: [{}] }));
  expect(played.slice(2).map((p) => p.muted)).toEqual([false, false]);
});
