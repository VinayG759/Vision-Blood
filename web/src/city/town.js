// The city itself: streets, buildings, lamps and a little traffic. Models: KayKit City Builder Bits, CC0.
import * as T from "three";
import { CITY } from "./city-models.js";
import { bake, box, C, dum, mesh, rnd, tex } from "./materials.js";
import { all, guest, P } from "./sites.js";
import { S } from "./stage.js";

/* ---- city from the KayKit pack: one texture, one material, one draw per model type ---- */
const b64 = (s, A) => new A(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer);
const pic = new T.TextureLoader().load(CITY.tex, () => {});
pic.colorSpace = T.SRGBColorSpace;
pic.flipY = false;
export const cityM = new T.MeshLambertMaterial({ map: pic, color: 0x9db8d8 });
const carM = new T.MeshLambertMaterial({ map: pic, color: 0xc3d3e4 });
const model = (k) => {
  const m = CITY[k],
    g = new T.BufferGeometry(),
    p = b64(m.p, Int16Array),
    f = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) f[i] = (p[i] / 32767) * m.s;
  g.setAttribute("position", new T.BufferAttribute(f, 3));
  g.setAttribute("normal", new T.BufferAttribute(b64(m.n, Int8Array), 3, true));
  g.setAttribute("uv", new T.BufferAttribute(b64(m.u, Uint16Array), 2, true));
  g.setIndex(new T.BufferAttribute(b64(m.i, Uint16Array), 1));
  return g;
};
const MID = [3, -4],
  far = (l) => Math.hypot(l.p[0] - MID[0], l.p[2] - MID[1]);
export const thin = [];
export const cityX = [];
const inst = (g, m, list, sh = true, cut = true) => {
  if (!list.length) return;
  list.sort((a, b) => far(a) - far(b));
  const o = new T.InstancedMesh(g, m, list.length);
  list.forEach((l, i) => {
    dum.position.set(...l.p);
    dum.rotation.set(l.rx || 0, l.r || 0, 0);
    dum.scale.set(...(l.s || [1, 1, 1]));
    dum.updateMatrix();
    o.setMatrixAt(i, dum.matrix);
    if (l.c) o.setColorAt(i, new T.Color(l.c));
  });
  o.castShadow = sh;
  o.receiveShadow = true;
  o.frustumCulled = false;
  S.add(o);
  if (cut) thin.push([o, list.filter((l) => far(l) < 62).length]);
  return o;
};
const ground = mesh(new T.PlaneGeometry(900, 900), new T.MeshLambertMaterial({ color: 0x1b2d3f }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
{
  const X0 = -9,
    X1 = 11,
    Z0 = -11,
    Z1 = 8,
    slab = [],
    dash = [],
    by = {},
    plain = [[], []],
    add = (k, p, s, r = 0) => (by[k] ??= []).push({ p, s: [s, s, s], r }),
    key = new Set([...all, guest].map((p) => p.c + "")),
    low = new Set([...all, guest].map((p) => [p.c[0], p.c[1] + 1] + ""));
  for (let i = X0; i <= X1; i++)
    for (let j = Z0; j <= Z1; j++) {
      const x = i * P,
        z = j * P,
        id = [i, j] + "";
      slab.push({ p: [x, 0.11, z] });
      for (const a of [-3, 0, 3]) {
        dash.push({ p: [x + a, 0.04, z + 5] });
        dash.push({ p: [x + 5, 0.04, z + a], r: Math.PI / 2 });
      }
      if ((i + j) % 2 == 0) add("streetlight", [x - 3.9, 0.2, z + 3.9], 2.6, Math.PI);
      if (key.has(id)) {
        for (const [a, b] of [
          [-3.7, -3.7],
          [3.7, -3.7],
          [-3.7, 0],
        ])
          add("bush", [x + a, 0.2, z + b], 4.4, rnd() * 6);
        continue;
      }
      const l = low.has(id);
      const away = Math.hypot(x - MID[0], z - MID[1]) > 60;
      if (l || rnd() < 0.08) {
        for (let k = 0; k < (l ? 6 : 9); k++)
          add(
            "bush",
            [x + (rnd() - 0.5) * 6.8, 0.2, z + (l ? 1 + rnd() * 2.6 : (rnd() - 0.5) * 6.6)],
            (l ? 2.6 : 3.6) + rnd() * 2.4,
            rnd() * 6,
          );
        add("bench", [x, 0.2, z + 2.6], 3);
        continue;
      }
      if (away) {
        for (const a of [-1.95, 1.95])
          for (const b of [-1.9, 1.9]) {
            const c = rnd() < 0.65 ? 0 : 1,
              h = (c ? 5.8 : 3.8) * (0.88 + rnd() * 0.24);
            plain[c].push({
              p: [x + a, 0.2 + h / 2, z + b],
              s: [2.7 + rnd() * 0.9, h, 3.1],
              c: [0x5b6a80, 0x6b5b66, 0x4e6b70, 0x707583][(rnd() * 4) | 0],
            });
          }
        continue;
      }
      const wide = rnd() < 0.28;
      for (const b of [-1.9, 1.9]) {
        const back = b < 0,
          rot = back ? Math.PI : 0;
        if (wide && !l) {
          add("EFGH"[(rnd() * 4) | 0], [x, 0.0, z + b * 1.02], 2.7, rot);
        } else for (const a of [-1.95, 1.95]) add(l ? "AB"[(rnd() * 2) | 0] : "AABBCD"[(rnd() * 6) | 0], [x + a, 0, z + b], 2.35, rot);
      }
      if (rnd() < 0.12) add("watertower", [x + 1.9, 3.6, z - 1.9], 2.2);
    }
  const road = mesh(new T.PlaneGeometry(210, 200), new T.MeshLambertMaterial({ color: 0x1b2d3f }), 10, 0.02, -15);
  road.rotation.x = -Math.PI / 2;
  road.receiveShadow = true;
  inst(new T.BoxGeometry(8.3, 0.22, 8.3), new T.MeshLambertMaterial({ color: 0x40586e }), slab, false);
  inst(new T.PlaneGeometry(1.2, 0.16).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0x5f7a90 }), dash, false);
  plain.forEach((l, c) => {
    const rows = c ? 5 : 3,
      wt = tex(64, rows * 16, (g, w, h) => {
        g.fillStyle = "#ffffff";
        g.fillRect(0, 0, w, h);
        for (let a = 0; a < 4; a++)
          for (let b = 0; b < rows; b++) {
            g.fillStyle = rnd() < 0.12 ? "#ffd9a0" : "#5c6c84";
            g.fillRect(a * 16 + 5, b * 16 + 4, 6, 9);
          }
      }),
      sd = new T.MeshLambertMaterial({ map: wt, color: 0x9db8d8 }),
      tp = new T.MeshLambertMaterial({ color: 0x66809f });
    cityX.push([sd, 1], [tp, 0.62]);
    inst(new T.BoxGeometry(1, 1, 1), [sd, sd, tp, tp, sd, sd], l, false);
  });
  for (const k in by) inst(model(k), cityM, by[k], k != "bench");
  const glow = tex(64, 64, (g) => {
    const q = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    q.addColorStop(0, "rgba(255,214,150,.75)");
    q.addColorStop(1, "rgba(255,200,130,0)");
    g.fillStyle = q;
    g.fillRect(0, 0, 64, 64);
  });
  const gl = inst(
    new T.PlaneGeometry(7, 7).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0.55 }),
    by.streetlight.map((l) => ({ p: [l.p[0] + 0.6, 0.26, l.p[2]] })),
    false,
  );
  gl.receiveShadow = false;
}
/* a little traffic */
export const cars = [];
["car_hatchback", "car_sedan", "car_stationwagon"].forEach((k, q) => {
  const g = model(k);
  for (let i = 0; i < 3; i++) {
    const c = new T.Mesh(g, carM),
      al = (i + q) % 2,
      ln = ((rnd() * 9) | 0) - 4;
    c.scale.setScalar(2.5);
    c.rotation.y = al ? Math.PI / 2 : 0;
    S.add(c);
    cars.push({ c, al, ln: ln * P + 5 + 1.05 * (al ? 1 : -1), o: rnd() * 140, v: 5 + rnd() * 3 });
  }
});
/* an ambulance on the street in front of the hospital: forward is +z, like the cars */
export const lamps = [];
{
  const g = new T.Group(),
    white = C(0xf7fafb),
    blue = C(0x1d6f94),
    dark = C(0x1a2026),
    glass = C(0x9fdcf5, { basic: 1 }),
    side = new T.Shape([[-2.1, 0.45], [2, 0.45], [2.1, 0.75], [2.05, 1.25], [1.35, 1.45], [0.85, 2.3], [0.55, 2.55], [-2.1, 2.55]].map((a) => new T.Vector2(...a))),
    body = mesh(new T.ExtrudeGeometry(side, { depth: 1.5, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 }), white, 0.75, 0, 0, g);
  body.rotation.y = -Math.PI / 2;
  for (const s of [-1, 1]) {
    box(0.04, 0.32, 4, blue, s * 0.85, 1.02, -0.05, g);
    box(0.04, 0.6, 0.75, glass, s * 0.85, 1.5, 0.62, g);
    box(0.04, 0.55, 1.1, dark, s * 0.85, 1.6, -1.2, g);
    for (const z of [-1.3, 1.3]) mesh(new T.CylinderGeometry(0.42, 0.42, 0.3, 18), dark, s * 0.72, 0.42, z, g).rotation.z = Math.PI / 2;
    mesh(new T.SphereGeometry(0.13, 10, 8), C(0xfff1cf, { basic: 1 }), s * 0.55, 0.95, 2.14, g);
  }
  const screen = box(1.35, 0.95, 0.04, glass, 0, 1.42, 1.17, g);
  screen.rotation.x = -0.53;
  box(1.3, 0.12, 0.34, dark, 0, 2.62, 0.2, g);
  bake(g);
  for (const s of [-1, 1]) {
    const lamp = new T.Mesh(new T.BoxGeometry(0.5, 0.24, 0.3), new T.MeshBasicMaterial({ color: 0x4aa8ff }));
    lamp.position.set(s * 0.36, 2.84, 0.2);
    g.add(lamp);
    lamps.push(lamp);
  }
  g.scale.setScalar(1.7); // a little larger than life, to be seen from above
  g.rotation.y = Math.PI / 2;
  S.add(g);
  const mine = P * 0 + 5 + 1.05; // the street that passes Lakeside
  for (const c of cars) if (c.al && c.ln === mine) c.ln += P;
  cars.push({ c: g, al: 1, ln: mine, o: 60, v: 9 });
}
