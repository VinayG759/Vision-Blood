// The city on the page. It only ever shows what it is told: a line flies when a site is really asked, and a
// building changes when its real reply is in.
import * as T from "three";
import { km } from "../data/places";
import { bagM, bagTex, beam, build, hideBags, showBags } from "./buildings.js";
import { Line } from "./lines.js";
import { along, bike, placePeople, pose, routeOf, trail, wh as wheels } from "./people.js";
import { all, GREEN, guest, sites } from "./sites.js";
import { beep } from "./sound.js";
import { cam, moon, S } from "./stage.js";
import { cars, cityM, cityX, lamps, thin } from "./town.js";
import { dum } from "./materials.js";

const units = (n) => `${n} unit${n === 1 ? "" : "s"}`;
const PIXELS = [1.5, 1, 0.75, 0.55];
const RED = 0xff4436, AMBER = 0xffc648;
const DAY = new T.Color(0x9db8d8);
const HUSH = new T.Color(0x5a7294);
/** Lucide's phone. The city draws its own labels, so the icon is written out here. */
const PHONE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/></svg>';
/** A number that rolls from the old to the new one (React Bits, Counter). */
function roll(from, to) {
  const window = document.createElement("span"), column = document.createElement("span"), step = from < to ? 1 : -1;
  window.className = "roll";
  for (let n = from; ; n += step) {
    column.append(Object.assign(document.createElement("i"), { textContent: n }));
    if (n === to) break;
  }
  column.style.setProperty("--steps", String(Math.abs(to - from)));
  window.append(column);
  return window;
}

export function createCity(host) {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const canvas = document.createElement("canvas");
  let renderer = null;
  /** No 3D: a missing or too slow graphics chip must never hold up the search. The labels and the band stay. */
  function flat() {
    renderer?.dispose();
    renderer = null;
    host.classList.add("no-3d");
  }
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: devicePixelRatio < 1.5, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
  } catch {
    flat();
  }
  host.prepend(canvas);
  [...all, guest].forEach(build);
  placePeople();

  let home = sites.lakeside;
  let best = null;
  let ride = null;
  let call = null; // while two are on the phone: the line between them and how its voice is doing
  let idle = true;
  let resting = false;
  let lines = {};
  let round = 0; // goes up on every reset, so nothing from an old search can touch a new one
  const landed = {}; // per place: settles when its line has arrived

  /* labels */
  for (const p of [...all, guest]) {
    p.lab = document.createElement("div");
    host.append(p.lab);
  }
  const badge = document.createElement("div");
  badge.className = "on-call";
  badge.hidden = true;
  badge.innerHTML = `${PHONE}<span></span>`;
  host.append(badge);
  function label(p, sub, look = "") {
    p.said = { sub, look };
    write(p);
  }
  function write(p) {
    const name = document.createElement("b");
    name.textContent = p === home ? `You, ${p.s}` : p.s;
    p.lab.replaceChildren(name, ...(p === over ? [invite(p)] : [p.said.sub].flat()));
    p.lab.className = `label ${p.said.look}${p === over ? " over" : ""}`;
  }

  /* pressing a building opens its site, while `doors` says so */
  let doors = null, over = null;
  const invite = (p) => (p === home ? "You are here" : doors.ids.includes(p.id) ? "Open its site" : "No website of its own");
  const hit = new T.Box3(), ray = new T.Raycaster(), spot = new T.Vector2();
  /** The place under the pointer: its name first, then its building, the nearest one to us. */
  function under(e) {
    if (!doors || !renderer) return null;
    const X = e.offsetX, Y = e.offsetY;
    const named = all.find((p) => p.at && Math.abs(X - p.at.x) < p.at.w && Y < p.at.y + 8 && Y > p.at.y - p.at.h);
    if (named) return named;
    ray.setFromCamera(spot.set((X / W) * 2 - 1, 1 - (Y / H) * 2), cam);
    const far = (p) => {
      hit.min.set(p.x - 4.2, 0, p.z - 4.4);
      hit.max.set(p.x + 4.2, p.top, p.z + 3.6);
      return ray.ray.intersectBox(hit, v) ? v.distanceTo(cam.position) : Infinity;
    };
    const near = all.map((p) => [far(p), p]).sort((a, b) => a[0] - b[0])[0];
    return near[0] < Infinity ? near[1] : null;
  }
  function point(p) {
    if (p === over) return;
    const was = over;
    over = p;
    for (const q of [was, p]) {
      if (!q) continue;
      write(q);
      if (q.who && ["idle", "wave"].includes(q.who.pose)) q.who.pose = q === over ? "wave" : "idle";
    }
    canvas.style.cursor = p && doors.ids.includes(p.id) && p !== home ? "pointer" : "";
  }

  /* camera: a shot is "what must be in view"; this works out the rest for any screen */
  let W = 1, H = 1, yaw = 0, tier = 0, shot = null;
  const view = { t: new T.Vector3(8, 0, -6), d: 170, p: 0.95, y: -0.3 };
  const goal = { t: new T.Vector3(), d: 100 };
  const probe = new T.PerspectiveCamera(32, 1, 2, 700);
  const v = new T.Vector3();
  const aim = (c, t, d, p, y) => {
    c.position.set(t.x + Math.sin(y) * Math.cos(p) * d, t.y + Math.sin(p) * d, t.z + Math.cos(y) * Math.cos(p) * d);
    c.lookAt(t);
    c.updateMatrixWorld();
  };
  function solve() {
    if (!shot) return;
    const narrow = W <= 800, one = shot.places.length === 1, side = narrow ? 50 : 78;
    const free = { l: one ? 20 : side, r: W - (one ? 20 : side), t: H <= 380 ? 74 : 138, b: H - 14 };
    free.b = Math.max(free.t + 60, free.b);
    const points = [];
    for (const p of shot.places) {
      const e = 5.5 + shot.pad;
      for (const a of [-1, 1]) {
        points.push([p.x + a * e * 0.8, 0, p.z + 4.5]);
        points.push([p.x + a * e * 0.3, p.top + (p.bags ? 5.5 : shot.pad > 2 ? 3 : 0.8), p.z]);
      }
    }
    const t = goal.t.set(0, 0, 0);
    shot.places.forEach((p) => t.add(v.set(p.x, 2, p.z)));
    t.divideScalar(shot.places.length);
    probe.aspect = W / H;
    probe.updateProjectionMatrix();
    const y = shot.y + yaw;
    let d = 90;
    for (let i = 0; i < 22; i++) {
      aim(probe, t, d, shot.p, y);
      let l = 1e9, r = -1e9, top = 1e9, bottom = -1e9;
      for (const p of points) {
        v.set(...p).project(probe);
        const X = ((v.x + 1) / 2) * W, Y = ((1 - v.y) / 2) * H;
        l = Math.min(l, X); r = Math.max(r, X); top = Math.min(top, Y); bottom = Math.max(bottom, Y);
      }
      const fill = Math.max((r - l) / (free.r - free.l), (bottom - top) / (free.b - free.t));
      d = Math.max(24, Math.min(420, d * (1 + (fill - 1) * 0.7)));
      const px = (2 * d * Math.tan((probe.fov * Math.PI) / 360)) / H;
      const dx = ((l + r) / 2 - (free.l + free.r) / 2) * px;
      const dy = ((((top + bottom) / 2 - (free.t + free.b) / 2) * px) / Math.sin(shot.p)) * 0.8;
      t.x += Math.cos(y) * dx + Math.sin(y) * dy;
      t.z += -Math.sin(y) * dx + Math.cos(y) * dy;
    }
    goal.d = d;
  }
  const see = (places, p, y, pad = 0) => { shot = { places, p, y, pad }; solve(); };
  /** A hospital starts with everyone it can ask. A blood bank sees them too until its shift starts, then only itself. */
  const seeAll = () => (home.k === "hosp" || doors ? see(all, 0.74, 0) : see([home], 0.42, 0.3, 3));
  let drawn = all;
  function drawGuest(on) {
    drawn = on ? [...all, guest] : all;
    for (const part of [guest.g, guest.pad, guest.ring]) part.visible = on;
    guest.lab.hidden = !on;
    if (renderer) renderer.shadowMap.needsUpdate = true;
  }

  function fit() {
    if (!host.clientWidth || !host.clientHeight) return; // hidden: the last view stays right for when it is back
    W = host.clientWidth;
    H = host.clientHeight;
    renderer?.setPixelRatio(Math.min(devicePixelRatio, PIXELS[tier]));
    renderer?.setSize(W, H, false);
    cam.aspect = W / H;
    cam.updateProjectionMatrix();
    solve();
  }
  const watch = new ResizeObserver(fit);
  watch.observe(host);

  /* starts good, steps down by itself on slow computers */
  function lower() {
    if (tier === PIXELS.length - 1) return flat();
    tier++;
    if (tier === 1) {
      renderer.shadowMap.enabled = false;
      moon.castShadow = false;
      S.traverse((o) => [o.material].flat().forEach((m) => { if (m) m.needsUpdate = true; }));
    }
    if (tier === 2) {
      thin.forEach(([o, n]) => { o.count = n; });
      cars.forEach((c) => { c.c.visible = false; });
    }
    fit();
  }

  const STILL_A_PRESS = 6;
  let drag = null, from = null;
  canvas.onpointerdown = (e) => { drag = e.clientX; from = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = (e) => {
    if (drag === null) return point(under(e));
    yaw = Math.max(-1, Math.min(1, yaw - (e.clientX - drag) * 0.004));
    drag = e.clientX;
    solve();
  };
  canvas.onpointercancel = () => { drag = null; };
  canvas.onpointerleave = () => point(null);
  canvas.onpointerup = (e) => {
    drag = null;
    if (Math.hypot(e.clientX - from[0], e.clientY - from[1]) > STILL_A_PRESS) return;
    const p = under(e);
    point(p); // a finger never hovers, so it sees the answer here
    if (p && p !== home && doors.ids.includes(p.id)) doors.go(p.id);
  };

  /* each frame */
  function drawPlace(p, t, dt, people, moving) {
    const hot = p.alarm, near = p === best, live = hot || near || p === home || p === over, pulse = (t * 0.8) % 1;
    const ring = p.ring.material;
    ring.color.set(hot ? RED : near ? GREEN : p.has === true ? 0xa9f0c8 : p === home ? 0x8fd8ff : p.has === false ? 0x54697c : 0xffffff);
    p.ring.scale.setScalar(live && moving ? 1 + pulse * 0.45 : 1);
    ring.opacity = live ? 1 - (moving ? pulse * 0.85 : 0) : p.has === false ? 0.35 : 0.7;
    p.pad.material.color.copy(ring.color);
    p.pad.material.opacity = hot ? 0.45 : near ? 0.5 : p === home ? 0.3 : p.has === false ? 0.05 : 0.16;
    p.up = (p.up ?? 0) + ((p === over ? 1 : 0) - (p.up ?? 0)) * (moving ? Math.min(1, dt * 10) : 1);
    p.g.position.y = 0.22 + p.up * 0.9;
    p.g.scale.setScalar(1 + p.up * 0.28);
    if (p.who) {
      const out = people || p.up > 0.05; // seen from far away, its person only steps out to wave
      p.who.g.visible = p.who.sh.visible = out;
      p.who.g.scale.setScalar(1.3 * (1 + p.up * Math.max(0, view.d / 60 - 1)));
      if (out) pose(p.who, moving ? t : 0, dt);
    }
    if (p.bags) {
      const size = (near ? 1.5 : 1) * Math.max(1, view.d / 100);
      p.bags.scale.setScalar(p.bags.scale.x + (size - p.bags.scale.x) * Math.min(1, dt * 7));
      p.bags.rotation.y = view.y;
      p.bags.children.forEach((b, i) => { b.position.y = moving ? Math.sin(t * 2.4 + i * 0.7) * 0.16 : 0; });
    }
  }
  function drawRide(t, dt, moving) {
    ride.u = moving ? Math.min(1, ride.u + (dt * (ride.there ? 40 : 7)) / ride.length) : 1;
    const at = along(ride.route, ride.u);
    bike.position.copy(at.p);
    const turn = Math.atan2(at.d.x, at.d.z) - bike.rotation.y;
    const by = Math.atan2(Math.sin(turn), Math.cos(turn));
    bike.rotation.y += by * Math.min(1, dt * 8);
    bike.rotation.z = -by * 0.35;
    if (ride.u < 1) {
      bike.position.y = 0.08 + Math.abs(Math.sin(t * 9)) * 0.05;
      wheels.forEach((w) => { w.rotation.x += dt * 14; });
    }
    bike.scale.setScalar(1.3 * Math.max(1, view.d / 60));
    pose(bike.who, t, dt);
    if (ride.u === 1) ride.there?.();
  }
  /** The dots carry the real sound of the call, and the time floats over the middle of the line. */
  function drawCall(dt) {
    const { line, voice } = call, live = voice.state === "live";
    line.hear(live ? voice.level() : 0, dt);
    line.o.material.color.set(voice.state === "none" ? 0x9fb2c1 : GREEN);
    badge.classList.toggle("no-voice", voice.state === "none");
    const seconds = live ? Math.floor((Date.now() - voice.since) / 1000) : 0;
    const words = live ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : voice.state === "none" ? "No voice, agreeing by tapping" : "Connecting…";
    if (badge.lastChild.textContent !== words) badge.lastChild.textContent = words;
  }
  /** Labels sit above their buildings and move out of each other's way, the important ones first. */
  function placeLabels() {
    const taken = [];
    if (call) {
      v.copy(call.line.q.getPoint(0.5)).project(cam);
      const w = badge.offsetWidth / 2 + 8, h = badge.offsetHeight;
      const x = Math.max(w, Math.min(W - w, ((v.x + 1) / 2) * W)), y = Math.max(h + (W > 800 ? 66 : 8), ((1 - v.y) / 2) * H + h / 2);
      badge.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
      taken.push({ x, y, w, h });
    }
    for (const p of [...drawn].sort((a, b) => (b === home || b === best) - (a === home || a === best))) {
      v.set(p.x, p.top + (p.bags ? 2.4 + 1.6 * p.bags.scale.x : 0.7), p.z).project(cam);
      const w = p.lab.offsetWidth / 2 + 8, h = p.lab.offsetHeight;
      let x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * H - 10;
      const hidden = v.z > 1 || x < -30 || x > W + 30 || y < -10 || y > H + 60 || (shot.places.length < 4 && !shot.places.includes(p));
      x = Math.max(w, Math.min(W - w, x));
      // the name and the switch above the city need the corners, and before a request its whole width
      const under = W > 800 && (idle || x - w < 250 || x + w > W - 310) ? 66 : 8;
      y = Math.max(h + under, y);
      if (!hidden) {
        for (const b of taken) {
          if (Math.abs(b.x - x) < b.w + w - 6 && y > b.y - b.h - 6 && y - h < b.y + 6) y = b.y - b.h - 14 > h + 66 ? b.y - b.h - 14 : b.y + h + 14;
        }
        taken.push({ x, y, w, h });
      }
      p.at = hidden ? null : { x, y, w, h };
      p.lab.style.opacity = hidden ? 0 : 1;
      p.lab.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
    }
  }

  /** Every second and a half of drawing: slower than 24 pictures a second steps the quality down. */
  const JUDGE_MS = 1500, TOO_SLOW_MS = 42;
  let spent = 0, pictures = 0;
  function judge(gap) {
    spent += gap;
    pictures++;
    if (spent < JUDGE_MS) return;
    if (spent / pictures > TOO_SLOW_MS) lower();
    spent = pictures = 0;
  }
  const back = () => { last = performance.now(); spent = pictures = 0; }; // a hidden tab draws nothing, which is not slowness
  document.addEventListener("visibilitychange", back);

  let t = 0, last = performance.now(), next = 0;
  function frame(now) {
    next = requestAnimationFrame(frame);
    const gap = now - last;
    if (idle && gap < 30 && drag === null) return; // a calm city needs only half the frames
    last = now;
    const dt = Math.min(0.05, gap / 1000), moving = !still.matches;
    t += dt;
    if (renderer && !resting && t > 1) judge(gap);
    const k = moving ? 1 - Math.exp(-dt * 3) : 1;
    view.t.lerp(goal.t, k);
    view.d += (goal.d - view.d) * k;
    view.p += (shot.p - view.p) * k;
    view.y += (shot.y + yaw - view.y) * k;
    S.fog.near = view.d * 1.02;
    S.fog.far = view.d * 1.9 + 40;
    aim(cam, view.t, view.d, view.p, view.y);
    cityM.color.lerp(idle ? DAY : HUSH, Math.min(1, dt * 3));
    for (const [m, f] of cityX) m.color.copy(cityM.color).multiplyScalar(f);
    for (const p of drawn) drawPlace(p, t, dt, view.d < 130, moving);
    if (best) beam.position.set(best.x, beam.position.y, best.z);
    beam.material.opacity += ((best && (!ride || best === sites.register) ? 0.85 : 0) - beam.material.opacity) * Math.min(1, dt * 5);
    beam.visible = beam.material.opacity > 0.02;
    for (const c of cars) {
      const q = (((moving ? t * c.v : 0) + c.o) % 170) - 80;
      c.al ? c.c.position.set(q + 10, 0.05, c.ln) : c.c.position.set(c.ln, 0.05, q - 10);
    }
    lamps.forEach((l, i) => l.material.color.set(!moving || Math.sin(t * 10 + i * Math.PI) > 0 ? 0x4aa8ff : 0x12324f));
    if (ride) drawRide(t, dt, moving);
    if (call) drawCall(dt);
    for (const id in lines) lines[id].tick(t, dt, view.d, !moving);
    if (resting) return;
    renderer?.render(S, cam);
    placeLabels();
  }

  /** Runs `then` once this place's line has arrived, unless the search has been reset since. */
  function whenLanded(id, then) {
    const mine = round;
    landed[id] = (landed[id] ?? Promise.resolve()).then(() => (mine === round ? then() : undefined));
  }
  const fly = (from, to, id, seconds) => new Promise((hit) => { lines[id] = new Line(from, to, seconds, hit); });

  function show({ place, status, units: n, record }) {
    const p = sites[place], away = `${km(home.id, place)} km`;
    p.has = status === "has";
    p.refused = status === "refused";
    if (p.has) showBags(p, n);
    label(p, p.has ? `${units(n)}, ${away}` : { refused: `Said ${n}, its record shows ${record}. Refused`, no: n ? `Only ${units(n)}` : "None", old: "Old stock list", unclear: "Unclear reply", failed: "No answer" }[status], p.has ? "yes" : status === "refused" ? "news refused" : "no");
    if (lines[place] && status === "refused") lines[place].o.material.color.set(AMBER);
    if (lines[place]) lines[place].goal = p.has || status === "refused" ? 0.5 : 0.25; // a site that was never reached has no line
    p.has ? beep(700, 0.12) : beep(280, 0.2);
  }

  const city = {
    setHome(id) {
      home = sites[id];
      city.reset();
    },
    open(ids, go) {
      point(null);
      doors = ids && { ids, go };
      if (idle) seeAll();
    },
    rest(on) {
      resting = on;
      if (!on) back();
    },
    need(group, n, index) {
      idle = false;
      bagM.map = bagTex(index);
      bagM.needsUpdate = true;
      label(home, `Needs ${units(n)} of ${group}`, "you");
    },
    ask(id) {
      const first = id === "hilltop" ? sites.register : sites[id];
      whenLanded(id, async () => {
        await fly(home, first, first.id, 0.5 + km(home.id, first.id) * 0.3);
        label(first, id === "hilltop" ? "Checking its banks" : "Asking its agent");
      });
    },
    reply(answer) {
      whenLanded(answer.place, async () => {
        if (answer.place === "hilltop" && answer.status !== "failed") {
          await fly(sites.register, sites.hilltop, "hilltop", 1.2);
          label(sites.register, answer.status === "has" ? "Hilltop has it" : answer.status === "refused" ? "Its claim was refused" : "Its bank does not");
        }
        show(answer);
      });
    },
    highlight(id, n) {
      whenLanded(id, () => {
        best = sites[id];
        for (const key in lines) lines[key].goal = key === id || (id === "hilltop" && key === "register") ? 1 : 0.15;
        lines[id].size = 1.4;
        lines[id].o.material.color.set(GREEN);
        label(best, `${units(n)}, ${km(home.id, id)} km`, "near");
        see([home, best, ...all.filter((p) => p.refused)], 0.62, 0.08, 3); // a refused claim stays in view beside the honest one
        beep(780, 0.18);
        beep(1040, 0.3, 0.14);
      });
    },
    none() {
      best = null;
      seeAll();
      beep(300, 0.5);
      beep(240, 0.6, 0.4);
    },
    ring(id) {
      sites[id].who.pose = "phone";
      home.who.pose = "alarm";
      home.alarm = true;
      label(home, "Phone ringing", "hot");
      see([home], 0.3, 0.28, 1.5);
    },
    talk(id) {
      home.alarm = false;
      home.who.pose = sites[id].who.pose = "phone";
      label(home, "On the phone", "you");
      label(sites[id], "On the phone");
      see([home, sites[id]], 0.62, 0.08, 3);
    },
    ride(fromId, toId) {
      const from = sites[fromId], to = sites[toId];
      label(from, from === home ? "Going to collect it" : "Sent it", from === home ? "you" : "");
      label(to, to === home ? "Blood is coming" : "Getting it ready", to === home ? "you" : "");
      const route = routeOf(from, to);
      const length = route.reduce((sum, p, i) => (i ? sum + p.distanceTo(route[i - 1]) : 0), 0);
      trail.count = Math.min(200, Math.floor(length / 1.7));
      for (let i = 0; i < trail.count; i++) {
        dum.position.copy(along(route, i / trail.count).p);
        dum.rotation.set(0, 0, 0);
        dum.scale.setScalar(1);
        dum.updateMatrix();
        trail.setMatrixAt(i, dum.matrix);
      }
      trail.instanceMatrix.needsUpdate = true;
      ride = { route, u: 0, length };
      bike.visible = true;
      for (const p of all) if (p.who) p.who.pose = "idle";
      for (const id in lines) lines[id].goal = 0;
      see([from, to], 0.62, 0.08, 3);
    },
    voice(id, voice) {
      call?.line.hear(null);
      badge.hidden = !voice;
      if (!voice) { call = null; return; }
      if (!lines[id]) { // a reloaded page never sent a request along this line
        lines[id] = new Line(home, sites[id], 0.01, () => {});
        lines[id].s.visible = false;
      }
      lines[id].goal = 1;
      call = { line: lines[id], voice };
    },
    arrived(from, n, left) {
      const p = sites[from];
      label(p, `Gave ${units(n)}`);
      label(home, "Blood received", "you");
      left > 0 ? showBags(p, left) : hideBags(p);
      trail.count = 0;
      if (ride) landed.report = new Promise((there) => { ride.there = there; }); // one thing at a time: first the bike is home
    },
    report(bank, group, news) {
      const p = sites[bank], register = sites.register;
      if (news === "telling") {
        whenLanded("report", async () => {
          lines.report?.kill();
          label(register, `${p.s}’s agent is telling it`, "news");
          see([p, register, home], 0.62, 0.08, 3);
          await fly(p, register, "report", 1.2);
        });
        return;
      }
      whenLanded("report", () => {
        if (lines.report) lines.report.goal = news === "failed" ? 0.15 : 0.6;
        if (news === "failed") return label(register, `Did not get ${p.s}’s new count`, "no news");
        const { units: now, had } = news;
        best = register;
        lines.report?.o.material.color.set(GREEN);
        label(register, [`${p.s} ${group}: `, ...(had === undefined || had === now ? [`${now}`] : [`${had} → `, roll(had, now)]), ", just now"], "near");
        beep(780, 0.15);
        beep(1170, 0.25, 0.12);
      });
    },
    guest(site) {
      const asked = site?.state === "asking";
      drawGuest(!!site);
      lines.guest?.kill();
      delete lines.guest;
      if (site) label(guest, site.note, site.state === "silent" ? "no" : "");
      if (asked) void fly(home, guest, "guest", 1.4);
      site ? see([home, guest], 0.6, 0.1, 2) : seeAll();
    },
    reset() {
      round++;
      drawGuest(false);
      for (const id in lines) lines[id].kill();
      lines = {};
      for (const id in landed) delete landed[id];
      best = ride = call = null;
      badge.hidden = true;
      idle = true;
      bike.visible = false;
      trail.count = 0;
      for (const p of all) {
        hideBags(p);
        p.has = undefined;
        p.refused = false;
        p.alarm = false;
        if (p.who) p.who.pose = "idle";
        p === home ? label(p, { hosp: "Emergency room", bank: "Blood bank", reg: "Passes requests on" }[p.k], "you") : label(p, p.k === "reg" ? "National Blood Register" : `${km(home.id, p.id)} km away`);
      }
      seeAll();
    },
    destroy() {
      cancelAnimationFrame(next);
      watch.disconnect();
      document.removeEventListener("visibilitychange", back);
    },
    speed: () => ({ tier, distance: Math.round(view.d) }),
  };
  city.reset();
  fit();
  next = requestAnimationFrame(frame);
  return city;
}
