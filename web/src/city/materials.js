// Drawing helpers. bake() folds the parts of one thing into a single mesh, so few things are drawn.
import * as T from "three";
import { S } from "./stage.js";

/* colour-only materials; bake() folds everything of one joint into a single mesh, so few things are drawn */
const mats = new Map();
export const C = (c, o = {}) => {
  const k = c + (o.transparent ? "t" : "") + (o.basic ? "b" : "");
  if (!mats.has(k)) mats.set(k, { c: new T.Color(o.transparent ? 0xd98a72 : c), basic: o.basic });
  return mats.get(k);
};
export const L1 = new T.MeshLambertMaterial({ vertexColors: true }),
  B1 = new T.MeshBasicMaterial({ vertexColors: true }),
  stub = new T.MeshBasicMaterial();
export const mesh = (g, m, x = 0, y = 0, z = 0, par = S) => {
  const o = new T.Mesh(g, m.isMaterial ? m : stub);
  if (!m.isMaterial) o.userData.c = m;
  else if (m.isMeshBasicMaterial && !m.map && par !== S) o.userData.c = { c: m.color, basic: 1 };
  o.position.set(x, y, z);
  par.add(o);
  return o;
};
export const box = (w, h, d, m, x, y, z, par) => mesh(new T.BoxGeometry(w, h, d), m, x, y + h / 2, z, par);
export function bake(root) {
  const sets = [[], []],
    gone = [];
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  (function walk(o) {
    if (o !== root && o.userData.joint) return;
    if (o.isMesh && o.userData.c) {
      sets[o.userData.c.basic ? 1 : 0].push([o.geometry, inv.clone().multiply(o.matrixWorld), o.userData.c.c]);
      gone.push(o);
    }
    o.children.forEach(walk);
  })(root);
  gone.forEach((o) => {
    if (o === root) {
      o.geometry = new T.BufferGeometry();
      o.visible = true;
      delete o.userData.c;
    } else o.parent.remove(o);
  });
  sets.forEach((l, b) => {
    if (!l.length) return;
    let nv = 0,
      ni = 0;
    for (const [g] of l) {
      nv += g.attributes.position.count;
      ni += g.index ? g.index.count : g.attributes.position.count;
    }
    const p = new Float32Array(nv * 3),
      n = new Float32Array(nv * 3),
      c = new Float32Array(nv * 3),
      ix = new Uint32Array(ni);
    let v = 0,
      i = 0;
    const a = new T.Vector3(),
      nm = new T.Matrix3();
    for (const [g, m, cc] of l) {
      const q = g.attributes.position,
        w = g.attributes.normal;
      nm.getNormalMatrix(m);
      for (let k = 0; k < q.count; k++) {
        a.fromBufferAttribute(q, k)
          .applyMatrix4(m)
          .toArray(p, (v + k) * 3);
        a.fromBufferAttribute(w, k)
          .applyMatrix3(nm)
          .normalize()
          .toArray(n, (v + k) * 3);
        cc.toArray(c, (v + k) * 3);
      }
      if (g.index) for (let k = 0; k < g.index.count; k++) ix[i++] = v + g.index.getX(k);
      else for (let k = 0; k < q.count; k++) ix[i++] = v + k;
      v += q.count;
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(p, 3));
    g.setAttribute("normal", new T.BufferAttribute(n, 3));
    g.setAttribute("color", new T.BufferAttribute(c, 3));
    g.setIndex(new T.BufferAttribute(ix, 1));
    const o = new T.Mesh(g, b ? B1 : L1);
    root.add(o);
  });
}
export const rnd = (
  (s) => () =>
    (s = (s * 16807) % 2147483647) / 2147483647
)(90210);
export const tex = (w, h, f) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  f(c.getContext("2d"), w, h);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
};

export const dum = new T.Object3D();
