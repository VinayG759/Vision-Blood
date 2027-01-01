import type { Room } from "./room";

/** What can be said by tapping when there is no voice. */
export const WORDS = { still_need: "We have it. Do you still need it?", yes: "Yes, bring it here.", no: "No, we no longer need it." } as const;
export type Tap = keyof typeof WORDS;

export interface CallNow {
  /** "none" means both sides agree by tapping instead. */
  voice: "connecting" | "live" | "none";
  /** The browser is still asking this person for the microphone. */
  asking: boolean;
  muted: boolean;
  /** Both sides are on one computer, so this one sends silence and plays nothing: two open microphones would howl. */
  silent: boolean;
  /** When the two could first hear each other. */
  since?: number;
  said: { mine: boolean; words: Tap }[];
}

type Signal =
  | { type: "ask"; voice: boolean }
  | { type: "ready"; voice: boolean; me: string }
  | { type: "offer" | "answer"; sdp: RTCSessionDescriptionInit }
  | { type: "ice"; candidate: RTCIceCandidateInit }
  | { type: "text" }
  | { type: "say"; words: Tap };

export type Line = Pick<Room, "signal" | "onSignal" | "ice">;
/** Someone has to read the browser's question and press Allow. Only after that does the time to connect begin. */
const ALLOW_WITHIN = 40_000, CONNECT_WITHIN = 12_000;

const openMicrophone = async () => navigator.mediaDevices.getUserMedia({ audio: true });
const openSilence = async () => new AudioContext().createMediaStreamDestination().stream;

/**
 * The voice between two pages, from the moment the hospital answers. The bank's side ("desk") always makes the
 * offer: it asks, the hospital says it is ready, and the desk offers once for each hospital page that is ready.
 * So it does not matter who is first, and either page can be reloaded. If either side has no microphone, or the
 * voice does not connect in time, both turn to tapping.
 */
export class Call {
  now: CallNow = { voice: "connecting", asking: true, muted: false, silent: false, said: [] };
  private me = Math.random().toString(36).slice(2);
  private other?: string;
  private peer?: RTCPeerConnection;
  private mic: MediaStream | null = null;
  private audio?: HTMLAudioElement;
  private meter?: { context: AudioContext; analyser: AnalyserNode; samples: Uint8Array<ArrayBuffer> };
  private listeners = new Set<(now: CallNow) => void>();
  private over = false;
  private limit?: ReturnType<typeof setTimeout>;
  private stopWaiting!: () => void;
  /** Signals are handled one at a time and in order, after the microphone question is settled. */
  private queue: Promise<void>;
  private stopHearing: () => void;

  constructor(private line: Line, private id: string, private side: "desk" | "hospital", silent = false, microphone = silent ? openSilence : openMicrophone) {
    this.now.silent = silent;
    const waited = new Promise<void>((done) => { this.stopWaiting = done; });
    const opened = microphone().then((mic) => {
      if (this.over || this.now.voice === "none") mic.getTracks().forEach((t) => t.stop());
      else this.mic = mic;
    }, () => {});
    this.queue = Promise.race([opened, waited]).then(() => this.begin());
    this.stopHearing = line.onSignal((from, data) => {
      if (from === id) this.queue = this.queue.then(() => this.handle(data as Signal)).catch(() => this.tapping(true));
    });
    this.startLimit(ALLOW_WITHIN);
  }

  on(listener: (now: CallNow) => void): () => void {
    this.listeners.add(listener);
    listener(this.now);
    return () => { this.listeners.delete(listener); };
  }

  mute(muted: boolean) {
    this.mic?.getTracks().forEach((t) => { t.enabled = !muted; });
    this.tell({ muted });
  }

  say(words: Tap) {
    if (this.pass({ type: "say", words })) this.tell({ said: [...this.now.said, { mine: true, words }] });
  }

  /** How loud the line is right now, 0 to 1, from both voices. */
  level(): number {
    if (!this.meter) return 0;
    const { analyser, samples } = this.meter;
    analyser.getByteTimeDomainData(samples);
    return Math.min(1, samples.reduce((most, s) => Math.max(most, Math.abs(s - 128)), 0) / 64);
  }

  close() {
    this.over = true;
    this.stopHearing();
    this.listeners.clear();
    this.hush();
  }

  private begin() {
    if (this.over) return;
    this.tell({ asking: false });
    if (!this.mic) return this.tapping(true);
    this.pass(this.side === "desk" ? { type: "ask", voice: true } : { type: "ready", voice: true, me: this.me });
  }

  private async handle(data: Signal) {
    if (this.over) return;
    if (data.type === "text") return this.tapping(false);
    if (data.type === "say") {
      if (Object.hasOwn(WORDS, data.words)) this.tell({ said: [...this.now.said, { mine: false, words: data.words }] });
      return;
    }
    if (this.now.voice === "none") {
      if (data.type === "ask" || data.type === "ready") this.pass({ type: "text" }); // it just arrived and does not know yet
      return;
    }
    if (data.type === "ask") this.pass({ type: "ready", voice: true, me: this.me });
    if (data.type === "ready" && data.me !== this.other) {
      this.other = data.me;
      const peer = await this.connect();
      await peer.setLocalDescription();
      this.pass({ type: "offer", sdp: peer.localDescription! });
    }
    if (data.type === "offer") {
      const peer = await this.connect();
      await peer.setRemoteDescription(data.sdp);
      await peer.setLocalDescription();
      this.pass({ type: "answer", sdp: peer.localDescription! });
    }
    if (data.type === "answer") await this.peer?.setRemoteDescription(data.sdp);
    // One address that does not work is normal: the others are tried.
    if (data.type === "ice") await this.peer?.addIceCandidate(data.candidate).catch(() => {});
  }

  private async connect(): Promise<RTCPeerConnection> {
    this.peer?.close();
    this.tell({ voice: "connecting" });
    this.startLimit(CONNECT_WITHIN);
    const iceServers = await this.line.ice();
    if (this.over || !this.mic) throw new Error("The call ended while it was connecting.");
    const peer = new RTCPeerConnection({ iceServers });
    this.peer = peer;
    this.mic!.getTracks().forEach((t) => peer.addTrack(t, this.mic!));
    peer.onicecandidate = (e) => { if (e.candidate) this.pass({ type: "ice", candidate: e.candidate }); };
    peer.ontrack = (e) => this.play(e.streams[0]!);
    peer.onconnectionstatechange = () => {
      if (peer !== this.peer) return;
      if (peer.connectionState === "connected") {
        clearTimeout(this.limit);
        this.tell({ voice: "live", since: this.now.since ?? Date.now() });
      }
      if (peer.connectionState === "failed") this.tapping(true);
    };
    return peer;
  }

  private play(theirs: MediaStream) {
    this.audio ??= new Audio();
    this.audio.muted = this.now.silent;
    this.audio.srcObject = theirs;
    void this.audio.play().catch(() => {});
    if (!window.AudioContext) return;
    void this.meter?.context.close();
    const context = new AudioContext(), analyser = context.createAnalyser();
    for (const voice of [theirs, this.mic!]) context.createMediaStreamSource(voice).connect(analyser);
    this.meter = { context, analyser, samples: new Uint8Array(analyser.fftSize) };
  }

  private startLimit(within: number) {
    clearTimeout(this.limit);
    this.limit = setTimeout(() => this.tapping(true), within);
  }

  private tapping(tellOther: boolean) {
    if (this.over) return;
    this.tell({ voice: "none" });
    this.hush();
    this.stopWaiting();
    if (tellOther) this.pass({ type: "text" });
  }

  private hush() {
    clearTimeout(this.limit);
    this.peer?.close();
    this.peer = undefined;
    this.mic?.getTracks().forEach((t) => t.stop());
    this.mic = null;
    if (this.audio) this.audio.srcObject = null;
    void this.meter?.context.close();
    this.meter = undefined;
  }

  private pass(signal: Signal): boolean {
    return this.line.signal(this.id, signal);
  }

  private tell(change: Partial<CallNow>) {
    this.now = { ...this.now, ...change };
    this.listeners.forEach((listener) => listener(this.now));
  }
}
