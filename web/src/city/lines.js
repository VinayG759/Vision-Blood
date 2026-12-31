// The dotted line that carries one request from one building to another.
import * as T from "three";
import { dum, tex } from "./materials.js";
import { S } from "./stage.js";

const env = tex(128, 92, (g) => {
  g.fillStyle = "#fff";
  g.beginPath();
  g.roundRect(4, 4, 120, 84, 12);
  g.fill();
  g.strokeStyle = "#0b1e2d";
  g.lineWidth = 8;
  g.stroke();
  g.beginPath();
  g.moveTo(10, 14);
  g.lineTo(64, 54);
  g.lineTo(118, 14);
  g.stroke();
});
const topOf = (p) => new T.Vector3(p.x, p.top - 0.6, p.z - 0.6),
  dotG = new T.IcosahedronGeometry(0.4, 1);
export class Line {
  constructor(a, b, sec, hit) {
    const A = topOf(a),
      B = topOf(b),
      m = A.clone().lerp(B, 0.5);
    m.y += 7 + A.distanceTo(B) * 0.26;
    this.q = new T.QuadraticBezierCurve3(A, m, B);
    this.n = Math.max(12, Math.round(this.q.getLength() / 1.9));
    this.pt = this.q.getPoints(this.n * 4);
    this.o = new T.InstancedMesh(dotG, new T.MeshBasicMaterial({ color: 0xffffff, fog: false }), this.n);
    this.o.frustumCulled = false;
    this.s = new T.Sprite(new T.SpriteMaterial({ map: env, fog: false }));
    this.s.scale.set(4.4, 3.2, 1);
    S.add(this.o, this.s);
    this.sec = sec;
    this.hit = hit;
    this.u = 0;
    this.dir = 1;
    this.dim = 1;
    this.goal = 1;
    this.size = 1;
    this.voice = null; // during a call: how loud each dot is, newest first
    this.since = 0;
  }
  /** The loudness of the call right now, 0 to 1. It travels along the line, dot by dot. Null ends it. */
  hear(level, dt) {
    if (level === null) { this.voice = null; return; }
    this.voice ??= new Array(this.n).fill(0);
    this.since += dt;
    if (this.since < 0.045) return;
    this.since = 0;
    this.voice.unshift(Math.sqrt(level));
    this.voice.length = this.n;
  }
  tick(t, dt, distance, still) {
    if (this.u < 1) {
      this.u = Math.min(1, this.u + dt / this.sec);
      this.s.position.copy(this.q.getPoint(this.u));
      if (this.u >= 1) {
        this.s.visible = false;
        this.dir = -1;
        this.hit();
      }
    }
    this.dim += (this.goal - this.dim) * Math.min(1, dt * 5);
    const f = still ? 0 : (((t * 1.7 * this.dir) % 1) + 1) % 1,
      z = Math.max(0.42, Math.min(1.35, distance / 110));
    for (let i = 0; i < this.n; i++) {
      const w = (i + f) / this.n,
        loud = this.voice ? 0.7 + 1.4 * this.voice[i] : 1,
        e = w <= this.u ? this.size * loud * this.dim * z * Math.min(1, w * 8, (1 - w) * 8 + 0.2) : 0;
      dum.position.copy(this.pt[Math.min(this.n * 4, Math.round(w * this.n * 4))]);
      dum.rotation.set(0, 0, 0);
      dum.scale.setScalar(Math.max(0.0001, e));
      dum.updateMatrix();
      this.o.setMatrixAt(i, dum.matrix);
    }
    this.o.instanceMatrix.needsUpdate = true;
  }
  kill() {
    S.remove(this.o, this.s);
    this.o.dispose();
  }
}
