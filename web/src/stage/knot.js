// The knot that ties the cord: two turns around the bar, four slim turns around the cord itself, and a short bound end beside the cord.
import * as T from 'three';
import { Tube } from './cord.js';
const V = (x, y, z) => new T.Vector3(x, y, z),
  Y = V(0, 1, 0),
  Z = V(0, 0, 1),
  TAU = Math.PI * 2;
export class Knot {
  constructor() {
    this.g = new T.Group();
    this.turns = new Tube(90, 1, 12);
    this.coil = new Tube(200, 1, 12);
    this.tail = new Tube(24, 1, 12);
    this.bar = new T.Group();
    this.up = new T.Group();
    this.bar.add(this.turns.m);
    this.up.add(this.coil.m, this.tail.m);
    this.cap = new T.Mesh(
      new T.SphereGeometry(1, 20, 14),
      new T.MeshStandardMaterial({ color: '#7d1408', roughness: 0.7 })
    );
    this.up.add(this.cap);
    this.g.add(this.bar, this.up);
    for (const m of [this.turns.m, this.coil.m, this.tail.m, this.cap]) {
      m.renderOrder = 5;
      m.frustumCulled = false;
      m.castShadow = false;
      m.material.transparent = true;
    }
    this.key = '';
    this.q = new T.Quaternion();
    this.d = V(0, 1, 0);
    this.a = V(0, 0, 0);
    this.m = new T.Matrix4();
  }
  // sizes in cord radii; `b` = thickness of the bar
  build(b, r) {
    const k = b.toFixed(4) + r;
    if (k === this.key) return;
    this.key = k;
    const q = r * 0.8,
      R = b + q * 0.8,
      t = [],
      c = [];
    // two turns side by side around the bar, closed at the back
    for (let i = 0; i <= 44; i++) {
      const u = i / 44,
        a = u * TAU * 2 - Math.PI / 2,
        s = Math.min(1, Math.max(0, (u - 0.42) / 0.16));
      t.push(V((s * s * (3 - 2 * s) - 0.5) * q * 2.15, Math.cos(a + Math.PI) * R, Math.sin(a + Math.PI) * R));
    }
    // four slim turns lying against each other; both ends go in under them
    const w = r * 0.66,
      C = r * 1.5,
      y0 = b + r * 1.6,
      n = 4;
    for (let i = 0; i <= 72; i++) {
      const u = i / 72,
        a = u * TAU * n + 0.5,
        e = Math.min(1, Math.min(u, 1 - u) * 14),
        h = C * (0.45 + 0.55 * e);
      c.push(V(Math.cos(a) * h, y0 + u * w * 2.02 * n, Math.sin(a) * h));
    }
    this.turns.rad = q;
    this.coil.rad = w;
    this.tail.rad = w;
    this.turns.set(t);
    this.coil.set(c);
    // the short end comes out on top and lies beside the cord
    const y = y0 + w * 2.02 * n;
    this.tail.set([
      V(-r * 1.0, y - w * 2.4, r * 0.5),
      V(-r * 1.35, y - w * 0.6, r * 0.9),
      V(-r * 1.75, y + r * 1.1, r * 0.9),
      V(-r * 2.05, y + r * 1.9, r * 0.7),
    ]);
    this.cap.position.set(-r * 2.07, y + r * 1.95, r * 0.7);
    this.cap.scale.setScalar(w * 1.14);
  }
  // the way the cord leaves: towards the point where it comes out of the turns
  lead(o, line, r) {
    const p = line[0];
    let i = 1;
    while (i < line.length - 1 && line[i].distanceTo(p) < r * 7.5) i++;
    o.subVectors(line[i], p);
    o.z *= 0.3;
    return o;
  }
  // at: where the cord starts, dir: the way it leaves, axis: along the bar
  set(at, dir, axis, b, r, centre, flip) {
    this.build(b, r);
    const c = centre || at;
    this.bar.position.copy(c);
    this.bar.quaternion.setFromUnitVectors(this.a.set(1, 0, 0), this.d.copy(axis).normalize());
    this.up.position.copy(at);
    this.d
      .copy(dir)
      .setZ(dir.z * 0.3)
      .normalize();
    this.up.quaternion.setFromUnitVectors(Y, this.d);
    if (flip) this.up.quaternion.multiply(this.q.setFromAxisAngle(Y, Math.PI * 0.9));
  }
}
