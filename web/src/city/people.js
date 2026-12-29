// The staff at each place, and the scooter that carries the blood.
import * as T from "three";
import { signT } from "./buildings.js";
import { bake, box, C, mesh } from "./materials.js";
import { GREEN, sites } from "./sites.js";
import { S } from "./stage.js";

/* ---- characters ---- */
export function person(o) {
  const g = new T.Group(),
    skin = C(o.skin, { roughness: 0.6 }),
    coat = C(o.coat),
    hair = C(o.hair, { roughness: 0.55 }),
    pant = C(o.pant),
    shoe = C(0xf4f4f2),
    dk = C(0x1a2026, { roughness: 0.3 });
  const body = new T.Group();
  g.add(body);
  const prof = [
    [0.02, 0.92],
    [0.5, 0.94],
    [0.53, 1.1],
    [0.47, 1.5],
    [0.45, 1.85],
    [0.4, 2.08],
    [0.2, 2.22],
    [0.02, 2.24],
  ].map((a) => new T.Vector2(...a));
  const to = mesh(new T.LatheGeometry(prof, 18), coat, 0, 0, 0, body);
  to.scale.z = 0.78;
  const v = new T.Shape([new T.Vector2(-0.17, 0), new T.Vector2(0.17, 0), new T.Vector2(0, -0.5)]);
  const vn = mesh(new T.ShapeGeometry(v), C(o.shirt, { side: 2 }), 0, 2.12, 0.335, body);
  vn.rotation.x = -0.12;
  mesh(new T.CylinderGeometry(0.13, 0.15, 0.22, 12), skin, 0, 2.28, 0, body);
  const head = new T.Group();
  head.position.set(0, 2.95, 0);
  body.add(head);
  const sk = mesh(new T.SphereGeometry(0.66, 22, 16), skin, 0, 0, 0, head);
  sk.scale.set(1, 0.97, 0.93);
  for (const s of [-1, 1]) mesh(new T.SphereGeometry(0.13, 12, 10), skin, s * 0.65, -0.06, 0, head);
  if (o.helmet) {
    const h = mesh(new T.SphereGeometry(0.76, 22, 12, 0, 7, 0, 1.75), C(o.helmet, { roughness: 0.35 }), 0, 0.06, -0.03, head);
    h.rotation.x = -0.18;
    const vs = mesh(new T.TorusGeometry(0.7, 0.06, 8, 30, Math.PI), dk, 0, 0.2, 0.06, head);
    vs.rotation.set(1.35, 0, 0);
  } else {
    const cap = mesh(new T.SphereGeometry(0.72, 22, 14, 0, 7, 0, 1.72), hair, 0, 0.06, -0.07, head);
    cap.rotation.x = -0.5;
    for (const [a, b, c, r] of [
      [-0.4, 0.42, 0.42, 0.24],
      [-0.12, 0.5, 0.48, 0.26],
      [0.2, 0.49, 0.47, 0.26],
      [0.46, 0.38, 0.36, 0.22],
    ]) {
      const b1 = mesh(new T.SphereGeometry(r, 16, 12), hair, a, b, c, head);
      b1.scale.set(1.2, 0.75, 0.7);
    }
    if (o.bun) {
      mesh(new T.SphereGeometry(0.3, 14, 10), hair, 0, 0.72, -0.32, head);
      for (const s of [-1, 1]) {
        const l = mesh(new T.CapsuleGeometry(0.1, 0.4, 4, 10), hair, s * 0.6, -0.12, 0.12, head);
        l.rotation.z = s * 0.1;
      }
    }
  }
  for (const s of [-1, 1]) {
    const e = mesh(new T.SphereGeometry(0.085, 14, 12), dk, s * 0.23, -0.05, 0.58, head);
    e.scale.set(0.85, 1.25, 0.5);
    mesh(new T.SphereGeometry(0.028, 8, 8), new T.MeshBasicMaterial({ color: 0xffffff }), s * 0.23 + 0.03, 0, 0.635, head);
    const br = mesh(new T.CapsuleGeometry(0.022, 0.15, 2, 5), hair, s * 0.24, 0.15, 0.59, head);
    br.rotation.z = Math.PI / 2 + s * 0.18;
    const bl = mesh(new T.SphereGeometry(0.09, 12, 8), C(0xe58a7a, { transparent: true, opacity: 0.55 }), s * 0.38, -0.2, 0.5, head);
    bl.scale.set(1, 0.6, 0.3);
    bl.castShadow = false;
  }
  const mo = mesh(new T.TorusGeometry(0.09, 0.02, 8, 16, Math.PI), C(0x7a2f2a), 0, -0.21, 0.59, head);
  mo.rotation.z = Math.PI;
  mesh(new T.SphereGeometry(0.045, 10, 8), skin, 0, -0.1, 0.63, head);
  const limb = (x, y, r, l1, l2, m1, end, par) => {
    const a = new T.Group();
    a.position.set(x, y, 0);
    par.add(a);
    mesh(new T.CapsuleGeometry(r, l1, 4, 10), m1, 0, -l1 / 2, 0, a);
    const e = new T.Group();
    e.position.y = -l1;
    a.add(e);
    mesh(new T.CapsuleGeometry(r * 0.92, l2, 4, 10), m1, 0, -l2 / 2, 0, e);
    end(e, l2);
    return { a, e };
  };
  const hand = (e, l) => mesh(new T.SphereGeometry(0.13, 14, 12), skin, 0, -l - 0.1, 0, e),
    foot = (e, l) => {
      const f = mesh(new T.CapsuleGeometry(0.14, 0.2, 6, 12), shoe, 0, -l - 0.04, 0.1, e);
      f.rotation.x = Math.PI / 2;
    };
  const L = limb(-0.47, 1.98, 0.135, 0.46, 0.42, coat, hand, body),
    Rr = limb(0.47, 1.98, 0.135, 0.46, 0.42, coat, hand, body),
    LL = limb(-0.2, 1, 0.16, 0.4, 0.38, pant, foot, g),
    RL = limb(0.2, 1, 0.16, 0.4, 0.38, pant, foot, g);
  const ph = mesh(new T.BoxGeometry(0.13, 0.42, 0.07), dk, 0.02, -0.62, 0.1, Rr.e);
  ph.visible = false;
  const jt = [L.a, L.e, Rr.a, Rr.e, LL.a, LL.e, RL.a, RL.e, head, body, ph];
  jt.forEach((j) => (j.userData.joint = 1));
  jt.forEach((j) => bake(j));
  const c = { g, body, head, L, R: Rr, LL, RL, ph, pose: "idle", cur: {} };
  g.scale.setScalar(o.s || 1.15);
  return c;
}
const POSE = {
  idle: { la: [0, 0.12], le: -0.25, ra: [0, -0.12], re: -0.25 },
  alarm: { la: [-2.7, 0.35], le: -0.35, ra: [-2.7, -0.35], re: -0.35 },
  wave: { la: [0, 0.12], le: -0.25, ra: [-2.75, -0.3], re: -0.3 },
  phone: { la: [-0.5, 0.18], le: -1.1, ra: [-0.85, -0.75], re: -2.25 },
  ride: { la: [-1.05, 0.05], le: -0.35, ra: [-1.05, -0.05], re: -0.35 },
};
export function pose(c, t, dt) {
  const p = POSE[c.pose],
    k = 1 - Math.exp(-dt * 9),
    m = (n, v) => (c.cur[n] = (c.cur[n] ?? v) + (v - (c.cur[n] ?? v)) * k),
    sw = Math.sin(t * 2.1);
  const fl = c.pose == "alarm" ? Math.sin(t * 15) * 0.35 : 0;
  c.L.a.rotation.set(m("lx", p.la[0]) + fl, 0, -m("lz", p.la[1]));
  c.L.e.rotation.x = m("le", p.le);
  c.R.a.rotation.set(m("rx", p.ra[0]) - fl, 0, -m("rz", p.ra[1]));
  c.R.e.rotation.x = m("re", p.re);
  c.R.e.rotation.z = m("rw", c.pose == "wave" ? 1 : 0) * Math.sin(t * 9) * 0.6;
  c.ph.visible = c.pose == "phone";
  if (c.pose == "ride") return;
  const j = c.pose == "alarm" ? Math.abs(Math.sin(t * 7)) : 0;
  c.g.position.y = 0.24 + j * 0.8;
  c.LL.a.rotation.x = -j * 0.5;
  c.LL.e.rotation.x = j * 0.9;
  c.RL.a.rotation.x = -j * 0.3;
  c.RL.e.rotation.x = j * 0.7;
  c.body.scale.y = 1 + sw * 0.012;
  c.head.rotation.set(Math.sin(t * 1.3) * 0.05, Math.sin(t * 0.7) * 0.25, c.pose == "phone" ? -0.16 : Math.sin(t * 1.1) * 0.05);
}

const blobM = new T.MeshBasicMaterial({ color: 0x0a1520, transparent: true, opacity: 0.4, depthWrite: false }),
  blob = (r, par) => {
    const b = new T.Mesh(new T.CircleGeometry(r, 20), blobM);
    b.rotation.x = -Math.PI / 2;
    b.position.y = 0.06;
    par.add(b);
    return b;
  };
const put = (id, o, dx = -2.9) => {
  const p = sites[id],
    c = person({ s: 1.3, ...o });
  c.g.position.set(p.x + dx, 0.24, p.z + 3.1);
  S.add(c.g);
  c.sh = blob(1, S);
  c.sh.position.set(p.x + dx, 0.3, p.z + 3.1);
  p.who = c;
};
export function placePeople() {
  put("lakeside", { skin: 0xb97a56, coat: 0xffffff, shirt: 0x3f87a8, hair: 0x1f1712, pant: 0x3f87a8, bun: 1 }, 2.4);
  put("northgate", { skin: 0xe0ab86, coat: 0xffffff, shirt: 0x4f8a78, hair: 0x3a241a, pant: 0x4f8a78 }, 2.4);
  put("eastside", { skin: 0x8d5a3c, coat: 0x2f7f8f, shirt: 0xffffff, hair: 0x17120f, pant: 0x2b3a48 });
  put("riverside", { skin: 0xc98f69, coat: 0x2f7f8f, shirt: 0xffffff, hair: 0x2a201a, pant: 0x2b3a48, bun: 1 });
  put("hilltop", { skin: 0xa36b48, coat: 0x2f7f8f, shirt: 0xffffff, hair: 0x201815, pant: 0x2b3a48 });
}
/* ---- scooter and rider: forward is +z ---- */
export const bike = new T.Group();
export const wh = [];
{
  const b = C(0xf6f8f9, { roughness: 0.35 }),
    d = C(0x1a2026),
    t = C(0x1d6f94, { roughness: 0.35 });
  for (const z of [-0.95, 1.05]) {
    const w = new T.Group();
    w.position.set(0, 0.42, z);
    bike.add(w);
    const ty = mesh(new T.TorusGeometry(0.32, 0.12, 12, 28), d, 0, 0, 0, w);
    ty.rotation.y = Math.PI / 2;
    for (let k = 0; k < 3; k++) {
      const s = mesh(new T.BoxGeometry(0.05, 0.56, 0.07), b, 0, 0, 0, w);
      s.rotation.x = (k * Math.PI) / 3;
    }
    wh.push(w);
  }
  const bs = new T.Shape();
  bs.moveTo(-1.35, 0.65);
  bs.bezierCurveTo(-1.35, 1.25, -0.9, 1.32, -0.3, 1.25);
  bs.lineTo(-0.15, 0.62);
  bs.lineTo(0.55, 0.55);
  bs.bezierCurveTo(0.75, 0.6, 0.75, 1.2, 0.72, 1.75);
  bs.lineTo(0.92, 1.75);
  bs.bezierCurveTo(1.15, 1.1, 1.2, 0.7, 1.05, 0.5);
  bs.lineTo(0.6, 0.32);
  bs.lineTo(-0.5, 0.32);
  bs.closePath();
  const bd = mesh(
    new T.ExtrudeGeometry(bs, { depth: 0.5, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 3 }),
    t,
    0,
    0,
    0,
    bike,
  );
  bd.rotation.y = -Math.PI / 2;
  bd.position.x = 0.25;
  const st = mesh(new T.CapsuleGeometry(0.24, 0.7, 6, 12), d, 0, 1.32, -0.62, bike);
  st.rotation.x = Math.PI / 2;
  st.scale.set(1.1, 1, 0.5);
  const hb = mesh(new T.CapsuleGeometry(0.05, 1, 4, 8), d, 0, 1.95, 0.72, bike);
  hb.rotation.z = Math.PI / 2;
  mesh(new T.SphereGeometry(0.16, 12, 10), new T.MeshBasicMaterial({ color: 0xfff1cf }), 0, 1.5, 1.02, bike);
  box(1.05, 1, 0.95, b, 0, 1.45, -1.5, bike);
  box(1.1, 0.14, 1, t, 0, 2.4, -1.5, bike);
  for (const [x, r] of [
    [0.54, 1.57],
    [-0.54, -1.57],
  ]) {
    const s = mesh(
      new T.PlaneGeometry(0.7, 0.7),
      new T.MeshBasicMaterial({ map: signT("drop", "#f6f8f9", "#20384a") }),
      x,
      1.95,
      -1.5,
      bike,
    );
    s.rotation.y = r;
  }
  const r = person({ skin: 0xb97a56, coat: 0xe9b949, shirt: 0xffffff, hair: 0x1a1512, pant: 0x2b3a48, helmet: 0xf6f8f9, s: 0.95 });
  r.pose = "ride";
  r.g.position.set(0, 0.52, -0.45);
  bike.add(r.g);
  for (const l of [r.LL, r.RL]) {
    l.a.rotation.x = -1.25;
    l.e.rotation.x = 1.2;
  }
  bike.who = r;
  wh.forEach((w) => {
    w.userData.joint = 1;
    bake(w);
  });
  r.g.userData.joint = 1;
  bake(bike);
  bike.scale.setScalar(1.15);
  bike.visible = false;
  S.add(bike);
}

blob(1.5, bike).scale.y = 1.6;
export const routeOf = (p, h) => {
  const vx = h.x + 5 * (Math.sign(p.x - h.x) || 1);
  return [
    [p.x, p.z + 5],
    [vx, p.z + 5],
    [vx, h.z + 5],
    [h.x, h.z + 5],
  ].map((a) => new T.Vector3(a[0], 0.08, a[1]));
};
export const along = (pts, u) => {
  let L = 0;
  const s = [];
  for (let i = 1; i < pts.length; i++) {
    const l = pts[i].distanceTo(pts[i - 1]);
    s.push(l);
    L += l;
  }
  let d = u * L;
  for (let i = 0; i < s.length; i++) {
    if (d <= s[i] || i == s.length - 1) {
      const f = s[i] ? Math.min(1, d / s[i]) : 1;
      return { p: pts[i].clone().lerp(pts[i + 1], f), d: pts[i + 1].clone().sub(pts[i]).normalize() };
    }
    d -= s[i];
  }
};
export const trail = new T.InstancedMesh(new T.CylinderGeometry(0.4, 0.4, 0.05, 12), new T.MeshBasicMaterial({ color: GREEN }), 200);
trail.count = 0;
trail.frustumCulled = false;
S.add(trail);
