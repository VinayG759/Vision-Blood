import type { Wire } from "../agents/log";
import type { Group, PlaceId } from "../data/places";

export type Step = "sent" | "alarm_on" | "calling" | "talking" | "confirmed" | "on_the_way" | "collecting" | "received" | "moved_on" | "cancelled" | "not_needed";
export type StepEvent = "alarm_on" | "call" | "answer" | "hang_up" | "on_the_way" | "collect" | "not_needed" | "received" | "move_on" | "stop_alarm" | "cancel";

export interface BloodRequest {
  id: string;
  from: PlaceId;
  to: PlaceId;
  /** The place whose blood it is: Hilltop when the register is asked, otherwise the same as `to`. */
  for_place: PlaceId;
  group: Group;
  units: number;
  state: Step;
  /** When each step first happened, by the server's clock, in milliseconds. */
  times: Partial<Record<Step, number>>;
}

export interface RoomNow {
  /** "lost" keeps trying by itself. "ended" means the room is gone and only a new link helps. */
  link: "connecting" | "live" | "lost" | "ended";
  /** In the order the hospitals asked. While the link is lost, this is the last we heard. */
  requests: BloodRequest[];
  /** Sites with an open screen in this room. */
  present: PlaceId[];
}

const WAITS = [1000, 2000, 5000];
const RELAY_GOOD_FOR = 2 * 3600_000;
const FINAL = ["no_room", "bad_site", "origin"];

/** One visitor's private room on the switchboard. The server's state is the truth; this repeats it and stays connected. */
export class Room {
  now: RoomNow = { link: "connecting", requests: [], present: [] };
  private listeners = new Set<(now: RoomNow) => void>();
  private signalled = new Set<(id: string, data: unknown) => void>();
  private watchers = new Set<(message: Wire) => void>();
  private socket?: WebSocket;
  private retry?: ReturnType<typeof setTimeout>;
  private tries = 0;
  private relay?: { at: number; servers: Promise<RTCIceServer[]> };

  static async create(server: string, site: PlaceId): Promise<Room> {
    const { room, visit } = await post(`${server}/api/rooms`);
    return new Room(server, room, visit, site);
  }

  static join(server: string, code: string, visit: string, site: PlaceId): Room {
    return new Room(server, code, visit, site);
  }

  private constructor(private server: string, readonly code: string, readonly visit: string, readonly site: PlaceId) {
    window.addEventListener("offline", this.drop);
    window.addEventListener("online", this.connect);
    this.connect();
  }

  on(listener: (now: RoomNow) => void): () => void {
    this.listeners.add(listener);
    listener(this.now);
    return () => { this.listeners.delete(listener); };
  }

  async requestBlood(to: PlaceId, forPlace: PlaceId, group: Group, units: number): Promise<{ id: string; state: Step; screen_open: boolean }> {
    const sent = { from: this.site, to, for_place: forPlace, group, units }, start = Date.now();
    const note = (ok: boolean, result: string, got: unknown) => this.show({ what: "POST /api/rooms/…/requests", result, sent, got, ok, took: Date.now() - start, peer: to });
    try {
      const got = await post(`${this.server}/api/rooms/${this.code}/requests`, sent);
      note(true, got.state, got);
      return got;
    } catch (e) {
      note(false, (e as Error).message, { error: (e as Error).message });
      throw e;
    }
  }

  /** What goes to and comes from the switchboard, for the Log. The room's code and the call set-up stay out of it. */
  onWire(listener: (message: Wire) => void): () => void {
    this.watchers.add(listener);
    return () => { this.watchers.delete(listener); };
  }

  private toldAbout(id: string) { return this.now.requests.find((r) => r.id === id)?.to; }
  private show(message: Wire) { this.watchers.forEach((listener) => listener(message)); }

  /** False when there is no connection: nothing was sent, and nothing is kept to send later. */
  send(id: string, event: StepEvent): boolean {
    const message = { type: "event", id, event }, ok = this.pass(message);
    this.show({ what: "WebSocket: event", result: ok ? event : "Not connected", sent: message, ok, peer: this.toldAbout(id) });
    return ok;
  }

  /** Call set-up for the other side of one request. The switchboard passes it on without reading or keeping it. */
  signal(id: string, data: object): boolean {
    return this.pass({ type: "signal", id, data });
  }

  onSignal(listener: (id: string, data: unknown) => void): () => void {
    this.signalled.add(listener);
    return () => { this.signalled.delete(listener); };
  }

  /** Relay addresses for a voice call. Without them, two devices on the same Wi-Fi still connect directly. */
  async ice(): Promise<RTCIceServer[]> {
    if (!this.relay || Date.now() - this.relay.at > RELAY_GOOD_FOR) this.relay = { at: Date.now(), servers: this.askRelay() };
    const servers = await this.relay.servers;
    if (!servers.length) this.relay = undefined;
    return servers;
  }

  private async askRelay(): Promise<RTCIceServer[]> {
    try {
      const reply = await fetch(`${this.server}/api/ice`, { signal: AbortSignal.timeout(4000) });
      return (await reply.json()).iceServers ?? [];
    } catch {
      return [];
    }
  }

  close() {
    window.removeEventListener("offline", this.drop);
    window.removeEventListener("online", this.connect);
    this.listeners.clear();
    this.signalled.clear();
    this.watchers.clear();
    this.leave();
  }

  private connect = () => {
    if (this.socket || this.now.link === "ended") return;
    clearTimeout(this.retry);
    const socket = new WebSocket(`${this.server.replace(/^http/, "ws")}/ws/${this.code}/${this.site}`);
    this.socket = socket;
    socket.onclose = () => { if (socket === this.socket) this.drop(); };
    socket.onmessage = (e) => { if (socket === this.socket) this.hear(JSON.parse(e.data)); };
  };

  private pass(message: object): boolean {
    if (this.now.link !== "live") return false;
    this.socket!.send(JSON.stringify(message));
    return true;
  }

  private hear(message: { type: string; reason?: string; requests?: BloodRequest[]; present?: PlaceId[]; id?: string; data?: unknown }) {
    if (message.type === "signal") {
      const { type, did, words } = (message.data ?? {}) as Record<string, unknown>;
      if (type === "agent") this.show({ what: `WebSocket: ${did}`, result: String(words), got: { did, words }, ok: true, peer: this.toldAbout(message.id!) });
      this.signalled.forEach((listener) => listener(message.id!, message.data));
    }
    if (message.type === "state") {
      for (const r of message.requests!) if (this.now.requests.find((was) => was.id === r.id)?.state !== r.state) this.show({ what: "WebSocket: state", result: r.state, got: r, ok: true, peer: r.to });
      if (this.now.link !== "live") void this.ice(); // now, so that an answered call does not wait for it
      this.tries = 0;
      this.tell({ link: "live", requests: message.requests!, present: message.present! });
    }
    if (message.type === "error" && FINAL.includes(message.reason!)) {
      this.leave();
      this.tell({ ...this.now, link: "ended" });
    }
  }

  private drop = () => {
    if (this.now.link === "ended") return;
    this.leave();
    this.retry = setTimeout(this.connect, WAITS[Math.min(this.tries++, WAITS.length - 1)]);
    this.tell({ ...this.now, link: "lost" });
  };

  /** Forgets the socket first, so a late message or close from it changes nothing. */
  private leave() {
    clearTimeout(this.retry);
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
  }

  private tell(now: RoomNow) {
    this.now = now;
    this.listeners.forEach((listener) => listener(now));
  }
}

async function post(url: string, body?: object) {
  const reply = await fetch(url, { method: "POST", ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const said = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(typeof said.detail === "string" ? said.detail : "The switchboard did not answer.");
  return said;
}
