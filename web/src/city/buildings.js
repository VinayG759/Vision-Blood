// The six places that matter, drawn bright so they stand out, and the blood bags above them.
import * as T from "three";
import { GROUPS } from "../data/places";
import { bake, box, C, L1, mesh, tex } from "./materials.js";
import { GREEN } from "./sites.js";
import { S } from "./stage.js";

const SHOWN = GROUPS.map((g) => g.replace("-", "−"));
/* ---- the places that matter: bright, so they stand out from the dark city ---- */
export const signT = (t, bg, fg) =>
  tex(256, 256, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = fg;
    if (t == "drop") {
      g.beginPath();
      g.moveTo(128, 30);
      g.bezierCurveTo(178, 100, 200, 128, 200, 160);
      g.arc(128, 160, 72, 0, Math.PI);
      g.bezierCurveTo(56, 128, 78, 100, 128, 30);
      g.fill();
    } else {
      g.font = "800 200px Outfit,Arial";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(t, 128, 140);
    }
  });
let hT, dT;
const lit = C(0xffdfa6, { basic: 1 }),
  glass = C(0x9fdcf5, { basic: 1 }),
  dim = C(0x5d7d93);
const pane = (w, h, x, y, z, p, m = lit) => box(w, h, 0.08, m, x, y, z, p);
const board = (p, t, x, y, z, s) => {
  box(s + 0.3, s + 0.3, 0.3, C(0x20384a), x, y - 0.15, z, p);
  const f = new T.Mesh(new T.PlaneGeometry(s, s), new T.MeshBasicMaterial({ map: t }));
  f.position.set(x, y + s / 2, z + 0.17);
  p.add(f);
  for (const k of [-0.5, 0.5]) box(0.16, 1.1, 0.16, C(0x20384a), x + k * s * 0.6, y - 1.1, z, p);
};
export function build(p) {
  const g = new T.Group();
  g.position.set(p.x, 0.22, p.z);
  S.add(g);
  p.g = g;
  const w = C(0xf7fafb),
    w2 = C(0xdfe9ee),
    dk = C(0x20384a),
    bl = C(0x2f86ad);
  if (p.k == "hosp") {
    box(7.6, 3.2, 4.6, w, 0, 0, -1.5, g);
    box(7.8, 0.35, 4.8, bl, 0, 3.2, -1.5, g);
    box(4.3, 5.2, 3.6, w, -1.3, 3.5, -1.8, g);
    box(4.5, 0.35, 3.8, bl, -1.3, 8.7, -1.8, g);
    box(0.5, 5.3, 0.4, bl, 1.05, 3.5, -0.1, g);
    for (let r = 0; r < 4; r++) {
      box(3.5, 0.08, 0.1, w2, -1.55, 3.9 + r * 1.2, 0.03, g);
      for (let k = 0; k < 4; k++) pane(0.6, 0.78, -2.85 + k * 0.86, 4.05 + r * 1.2, 0.01, g, (r * 5 + k * 3) % 7 == 0 ? dim : lit);
    }
    for (let k = 0; k < 3; k++) pane(0.75, 1.3, 1.35 + k * 0.95, 1.05, 0.8, g);
    for (let k = 0; k < 2; k++) pane(0.75, 1.3, -3.2 + k * 0.95, 1.05, 0.8, g, k ? lit : dim);
    box(1.9, 2.1, 0.1, dk, -0.45, 0, 0.82, g);
    pane(0.82, 1.95, -0.91, 0.05, 0.86, g, glass);
    pane(0.82, 1.95, 0.01, 0.05, 0.86, g, glass);
    box(3.1, 0.22, 1.9, C(0xd3231b), -0.45, 2.35, 1.6, g);
    for (const k of [-1.85, 0.95]) box(0.14, 2.35, 0.14, w2, k, 0, 2.4, g);
    mesh(new T.CylinderGeometry(1.45, 1.45, 0.12, 28), bl, 2.35, 3.62, -1.6, g);
    mesh(new T.TorusGeometry(1.15, 0.07, 6, 28), w, 2.35, 3.7, -1.6, g).rotation.x = Math.PI / 2;
    for (const k of [-0.35, 0.35]) box(0.18, 0.03, 1.1, w, 2.35 + k, 3.69, -1.6, g);
    box(0.7, 0.03, 0.18, w, 2.35, 3.69, -1.6, g);
    board(g, (hT ??= signT("H", "#ffffff", "#1d6f94")), -1.3, 10.1, -1.2, 2.3);
    p.top = 12.9;
  } else if (p.k == "bank") {
    const c = C(p.col);
    box(7, 3.5, 4.8, w, 0, 0, -1.4, g);
    box(7.3, 0.9, 5.1, c, 0, 3.5, -1.4, g);
    box(6.7, 0.1, 4.5, dk, 0, 4.35, -1.4, g);
    box(1.6, 1, 1.3, w2, -2.2, 4.4, -2.4, g);
    box(1.1, 0.7, 1.1, w2, 2.4, 4.4, -2.6, g);
    box(4.4, 2.5, 0.1, dk, -1, 0.35, 1.02, g);
    for (let k = 0; k < 3; k++) pane(1.3, 2.25, -2.4 + k * 1.4, 0.48, 1.06, g, glass);
    /* a cold store with bags, seen through the glass */
    for (let k = 0; k < 3; k++) for (let r = 0; r < 2; r++) box(0.5, 0.62, 0.06, C(0xb3221c), -2.4 + k * 1.4, 0.75 + r * 0.98, 1.12, g);
    box(4.3, 0.08, 0.1, dk, -1, 1.58, 1.12, g);
    box(1.35, 2.4, 0.1, dk, 2.3, 0, 1.02, g);
    pane(1.1, 2.2, 2.3, 0.05, 1.06, g);
    box(7.3, 0.16, 1.3, c, 0, 2.95, 1.6, g);
    board(g, (dT ??= signT("drop", "#ffffff", "#c32119")), 0, 5.6, -1, 2.5);
    p.top = 8.6;
  } else if (p.k == "guest") {
    const c = C(0x8a6fd1);
    box(6.4, 5.6, 4.8, w, 0, 0, -1.2, g);
    box(6.7, 0.5, 5.1, c, 0, 5.6, -1.2, g);
    for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) pane(0.9, 1, -2.25 + k * 1.5, 2.9 + r * 1.35, 1.24, g, (r + k) % 3 ? lit : dim);
    pane(1.8, 2, 0, 0.05, 1.26, g, glass);
    box(3, 0.2, 1.3, c, 0, 2.2, 1.8, g);
    p.top = 6.4;
  } else {
    box(8, 0.4, 6.2, w2, 0, 0, -0.7, g);
    box(7.6, 0.35, 5.7, w, 0, 0.4, -0.8, g);
    box(6.4, 3.4, 3.4, w, 0, 0.75, -1.7, g);
    for (let k = 0; k < 6; k++) mesh(new T.CylinderGeometry(0.24, 0.3, 3.4, 12), w, -2.85 + k * 1.14, 2.45, 1.1, g);
    for (let k = 0; k < 5; k++) pane(0.55, 1.9, -2.28 + k * 1.14, 1.2, 0.02, g);
    box(7.4, 0.55, 5.2, w2, 0, 4.15, -0.8, g);
    const sh = new T.Shape([new T.Vector2(-3.8, 0), new T.Vector2(3.8, 0), new T.Vector2(0, 1.7)]);
    mesh(new T.ExtrudeGeometry(sh, { depth: 5.2, bevelEnabled: false }), bl, 0, 4.7, -3.4, g);
    p.top = 6.8;
  }
  bake(g);
  g.children.forEach((o) => {
    if (o.material == L1) o.castShadow = o.receiveShadow = true;
  });
  p.pad = new T.Mesh(
    new T.CircleGeometry(5.6, 40),
    new T.MeshBasicMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0.2, depthWrite: false }),
  );
  p.pad.rotation.x = -Math.PI / 2;
  p.pad.position.set(p.x, 0.25, p.z);
  p.ring = new T.Mesh(
    new T.RingGeometry(5.1, 5.75, 48),
    new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }),
  );
  p.ring.rotation.x = -Math.PI / 2;
  p.ring.position.set(p.x, 0.28, p.z);
  S.add(p.pad, p.ring);
  p.g = g;
}
const beamT = tex(4, 128, (g, w, h) => {
  const q = g.createLinearGradient(0, 0, 0, h);
  q.addColorStop(0, "rgba(255,255,255,0)");
  q.addColorStop(1, "rgba(255,255,255,.8)");
  g.fillStyle = q;
  g.fillRect(0, 0, w, h);
});
export const beam = new T.Mesh(
  new T.CylinderGeometry(5.3, 5.3, 26, 40, 1, true),
  new T.MeshBasicMaterial({
    map: beamT,
    color: GREEN,
    transparent: true,
    side: T.BackSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
    opacity: 0,
    fog: false,
  }),
);
beam.position.y = 13;
S.add(beam);

/* ---- blood bags: one floating bag for each unit ---- */
const bagT = GROUPS.map(() => null);
export const bagTex = (i) =>
  (bagT[i] ??= tex(128, 176, (g) => {
    g.fillStyle = "#c5201a";
    g.fillRect(0, 0, 128, 176);
    g.fillStyle = "#e04a40";
    g.fillRect(8, 8, 14, 160);
    g.fillStyle = "#fff";
    g.beginPath();
    g.roundRect(20, 44, 88, 80, 8);
    g.fill();
    g.fillStyle = "#0b1e2d";
    g.font = "800 " + (SHOWN[i].length > 2 ? 40 : 50) + "px Outfit,Arial";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(SHOWN[i], 64, 87);
  }));
const bagG = (() => {
  const w = 0.62,
    h = 0.86,
    r = 0.2,
    s = new T.Shape();
  s.moveTo(-w + r, -h);
  s.lineTo(w - r, -h);
  s.quadraticCurveTo(w, -h, w, -h + r);
  s.lineTo(w, h - r);
  s.quadraticCurveTo(w, h, w - r, h);
  s.lineTo(-w + r, h);
  s.quadraticCurveTo(-w, h, -w, h - r);
  s.lineTo(-w, -h + r);
  s.quadraticCurveTo(-w, -h, -w + r, -h);
  const g = new T.ExtrudeGeometry(s, {
    depth: 0.22,
    bevelEnabled: true,
    bevelSize: 0.07,
    bevelThickness: 0.08,
    bevelSegments: 2,
    curveSegments: 5,
  });
  const p = g.attributes.position,
    u = g.attributes.uv;
  for (let i = 0; i < p.count; i++) u.setXY(i, (p.getX(i) + 0.7) / 1.4, (p.getY(i) + 0.93) / 1.86);
  g.translate(0, 0, -0.11);
  return g;
})();
export const bagM = new T.MeshLambertMaterial({ emissive: 0x551010 }),
  tubeG = new T.TorusGeometry(0.2, 0.055, 6, 14, Math.PI),
  tubeM = new T.MeshLambertMaterial({ color: 0xf3f6f7 });
export const showBags = (p, n) => {
  hideBags(p);
  p.bags = new T.Group();
  n = Math.min(n, 6);
  for (let i = 0; i < n; i++) {
    const b = new T.Mesh(bagG, bagM),
      t = new T.Mesh(tubeG, tubeM);
    t.position.y = 0.92;
    b.add(t);
    b.position.set((i - (n - 1) / 2) * 1.62, 0, 0);
    p.bags.add(b);
  }
  p.bags.position.set(p.x, p.top + 2.4, p.z);
  p.bags.scale.setScalar(0.01);
  S.add(p.bags);
};
export const hideBags = (p) => {
  if (p.bags) {
    S.remove(p.bags);
    p.bags = null;
  }
};
