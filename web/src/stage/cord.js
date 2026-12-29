// Cord: fixed-step rope that is pushed out of every solid it meets, drawn as a braided tube.
import * as T from 'three';
export class Rope {
  constructor(n) {
    this.n = n;
    this.p = [...Array(n)].map(() => new T.Vector3());
    this.o = this.p.map((p) => p.clone());
    this.r = this.p.map((p) => p.clone());
    this.acc = 0;
    this.A = new T.Vector3();
    this.B = new T.Vector3();
    this.L = 0;
    this.fresh = 1;
    this.w = new T.Vector3();
    this.lA = new T.Vector3();
    this.lB = new T.Vector3();
    this.da = new T.Vector3();
    this.db = new T.Vector3();
  }
  // solids: [centre, radius, from, to] where from..to are the nodes that may touch it
  push(q, i, S, m) {
    for (const s of S) {
      if (i < s[2] || i > s[3]) continue;
      const R = s[1] + m,
        x = q.x - s[0].x,
        y = q.y - s[0].y,
        z = s[5] ? q.z - s[0].z : 0,
        d = x * x + y * y + z * z;
      if (d < R * R) {
        const l = Math.sqrt(d) || 1e-5,
          k = (R - l) / l;
        q.x += x * k;
        q.y += y * k;
        q.z += z * k;
        return 1;
      }
    }
    return 0;
  }
  reset(A, B, L, S, m) {
    const n = this.n,
      D = A.distanceTo(B),
      sag = Math.sqrt(Math.max(0, L * L - D * D)) * 0.42;
    this.p.forEach((q, i) => {
      const u = i / (n - 1);
      q.lerpVectors(A, B, u);
      q.y += Math.sin(u * Math.PI) * (sag + 0.3);
      this.o[i].copy(q);
    });
    this.A.copy(A);
    this.B.copy(B);
    this.lA.copy(A);
    this.lB.copy(B);
    this.L = L;
    this.fresh = 0;
    for (let k = 0; k < 260; k++) this.sub(A, B, L, S, m, 1 / 90, 0.93);
  }
  sub(A, B, L, S, m, h, keep) {
    const { p, o, n } = this,
      sg = L / (n - 1),
      g = -7 * h * h;
    for (let i = 1; i < n - 1; i++) {
      const a = p[i],
        b = o[i],
        x = a.x - b.x,
        y = a.y - b.y,
        z = a.z - b.z;
      b.copy(a);
      a.x += x * keep;
      a.y += y * keep + g;
      a.z += z * keep;
    }
    p[0].copy(A);
    p[n - 1].copy(B);
    for (let k = 0; k < 22; k++) {
      for (let i = 0; i < n - 1; i++) {
        const a = p[i],
          b = p[i + 1],
          x = b.x - a.x,
          y = b.y - a.y,
          z = b.z - a.z,
          d = Math.sqrt(x * x + y * y + z * z) || 1e-6,
          wa = i ? 1 : 0,
          wb = i < n - 2 ? 1 : 0;
        const f = (d - sg) / d / (wa + wb || 1);
        a.x += x * f * wa;
        a.y += y * f * wa;
        a.z += z * f * wa;
        b.x -= x * f * wb;
        b.y -= y * f * wb;
        b.z -= z * f * wb;
      }
      // stiffness: no kinks, neighbours pull each node to their middle
      if (k % 3 == 0)
        for (let i = 1; i < n - 1; i++) {
          const a = p[i - 1],
            b = p[i + 1],
            c = p[i];
          c.x += ((a.x + b.x) / 2 - c.x) * 0.1;
          c.y += ((a.y + b.y) / 2 - c.y) * 0.1;
          c.z += ((a.z + b.z) / 2 - c.z) * 0.1;
        }
      if (k > 12) for (let i = 1; i < n - 1; i++) if (this.push(p[i], i, S, m)) o[i].lerp(p[i], 0.25);
    }
  }
  update(A, B, L, S, m, dt) {
    if (this.fresh) return this.reset(A, B, L, S, m), this.smooth(S, m);
    // carry the cord along with whatever holds it, so scrolling never drags it through the hand
    const da = this.da.subVectors(A, this.lA),
      db = this.db.subVectors(B, this.lB);
    this.lA.copy(A);
    this.lB.copy(B);
    for (let i = 0; i < this.n; i++) {
      let u = i / (this.n - 1);
      u = Math.min(1, Math.max(0, (u - 0.4) / 0.6));
      u = u * u * (3 - 2 * u);
      for (const q of [this.p[i], this.o[i], this.r[i]]) q.addScaledVector(da, 1 - u).addScaledVector(db, u);
    }
    this.A.add(da);
    this.B.add(db);
    const h = 1 / 90;
    this.acc = Math.min(this.acc + dt, 0.1);
    const N = Math.floor(this.acc / h),
      a0 = this.A.clone(),
      b0 = this.B.clone(),
      l0 = this.L;
    const a = this.w,
      b = new T.Vector3();
    for (let k = 1; k <= N; k++) {
      const u = k / N;
      this.sub(a.lerpVectors(a0, A, u), b.lerpVectors(b0, B, u), l0 + (L - l0) * u, S, m, h, 0.985);
    }
    if (N) {
      this.acc -= N * h;
      this.A.copy(A);
      this.B.copy(B);
      this.L = L;
    }
    this.smooth(S, m, A, B, dt);
  }
  smooth(S, m, A, B, dt) {
    const { p, r, n } = this,
      f = dt === undefined ? 1 : 1 - Math.exp(-dt * 26);
    for (let i = 0; i < n; i++) f == 1 ? r[i].copy(p[i]) : r[i].lerp(p[i], f);
    if (A) {
      r[0].copy(A);
      r[n - 1].copy(B);
    }
    for (let k = 0; k < 4; k++) {
      for (let i = 1; i < n - 1; i++) {
        const a = r[i - 1],
          b = r[i + 1],
          c = r[i];
        c.x += ((a.x + b.x) / 2 - c.x) * 0.5;
        c.y += ((a.y + b.y) / 2 - c.y) * 0.5;
        c.z += ((a.z + b.z) / 2 - c.z) * 0.5;
      }
      for (let i = 1; i < n - 1; i++) this.push(r[i], i, S, m);
    }
  }
}
// Line: the cord keeps a drawn sweep. Every node follows the sweep on its own soft spring, so moves travel along it as a slow wave.
export class Line {
  constructor(n) {
    this.n = n;
    const a = () => [...Array(n)].map(() => new T.Vector3());
    this.r = a();
    this.v = a();
    this.g = a();
    this.fresh = 1;
    this.c = new T.CatmullRomCurve3([], false, 'centripetal');
    this.d = new T.Vector3();
    this.a = new T.Vector3();
    this.b = new T.Vector3();
  }
  update(ctrl, sil, m, dt, t) {
    const { n, r, v, g, d } = this;
    this.c.points = ctrl;
    const wob = Math.min(1, Math.max(0, ctrl[0].distanceTo(ctrl[ctrl.length - 1]) - 0.35) / 1.4);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      this.c.getPoint(u, g[i]);
      const w = Math.sin(u * Math.PI) * wob;
      g[i].y += Math.sin(u * 7 - t * 1.1) * 0.035 * w;
      g[i].x += Math.sin(u * 5 - t * 0.8) * 0.025 * w;
    }
    this.keep(g, sil, m);
    const moved = !this.fresh;
    if (this.fresh) {
      this.fresh = 0;
      g.forEach((q, i) => {
        r[i].copy(q);
        v[i].set(0, 0, 0);
      });
    }
    // scrolling carries the whole cord along with hand and bird; only slow moves are left to the springs
    {
      const A = g[0],
        B = g[n - 1],
        da = d.subVectors(A, this.a),
        dx = B.x - this.b.x,
        dy = B.y - this.b.y,
        k = Math.min(1, 0.4 + (Math.hypot(dx, dy) / Math.max(dt, 0.001)) * 0.4);
      if (moved)
        for (let i = 1; i < n - 1; i++) {
          const u = i / (n - 1);
          r[i].x += da.x * (1 - u) + dx * u * k;
          r[i].y += da.y * (1 - u) + dy * u * k;
        }
      this.a.copy(A);
      this.b.copy(B);
    }
    const N = Math.max(1, Math.ceil(dt / 0.009)),
      h = dt / N;
    for (let k = 0; k < N && dt; k++)
      for (let i = 1; i < n - 1; i++) {
        const u = i / (n - 1),
          e = Math.min(u, 1 - u) * 2,
          w = 17 - 10.5 * Math.sqrt(e);
        d.subVectors(g[i], r[i])
          .multiplyScalar(w * w)
          .addScaledVector(v[i], -1.7 * w);
        v[i].addScaledVector(d, h);
        r[i].addScaledVector(v[i], h);
      }
    r[0].copy(g[0]);
    r[n - 1].copy(g[n - 1]);
    for (let k = 0; k < 3; k++)
      for (let i = 1; i < n - 1; i++) {
        const a = r[i - 1],
          b = r[i + 1],
          c = r[i];
        c.x += ((a.x + b.x) / 2 - c.x) * 0.5;
        c.y += ((a.y + b.y) / 2 - c.y) * 0.5;
        c.z += ((a.z + b.z) / 2 - c.z) * 0.5;
      }
    this.keep(r, sil, m, 1);
  }
  // stay outside the outline of the bird: circles in the picture plane
  keep(q, sil, m) {
    for (let k = 0; k < 5; k++) {
      for (let i = 1; i < this.n - 7; i++)
        for (const s of sil) {
          const x = q[i].x - s.x,
            y = q[i].y - s.y,
            R = s.r + m;
          if (s.r && Math.abs(x) < R) {
            const dy = -Math.sqrt(R * R - x * x) - y;
            if (dy < 0) q[i].y += dy;
          }
        }
      if (sil.length && k < 4)
        for (let i = 2; i < this.n - 2; i++) {
          const c = q[i];
          c.y += ((q[i - 1].y + q[i + 1].y) / 2 - c.y) * 0.4;
        }
    }
    if (this.lift) for (let i = 2; i < this.n - 3; i++) this.lift(q[i], i);
  }
}
const braid = (() => {
  const N = 256,
    c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = '#8a1509';
  g.fillRect(0, 0, N, N);
  const one = (cx, cy, d) => {
    g.save();
    g.translate(cx, cy);
    g.rotate((d * Math.PI) / 4);
    const L = 62,
      W = 21;
    g.beginPath();
    g.roundRect(-L / 2, -W, L, W * 2, 20);
    g.clip();
    const q = g.createLinearGradient(0, -W, 0, W);
    q.addColorStop(0, '#9c1b0c');
    q.addColorStop(0.3, '#cf2f1b');
    q.addColorStop(0.5, '#ee4a33');
    q.addColorStop(0.75, '#c42a17');
    q.addColorStop(1, '#8e170a');
    g.fillStyle = q;
    g.fillRect(-L, -W, L * 2, W * 2);
    g.lineWidth = 1;
    for (let i = -W; i < W; i += 3) {
      g.strokeStyle = i % 2 ? '#ff8a7455' : '#5a0c0566';
      g.beginPath();
      g.moveTo(-L, i);
      g.bezierCurveTo(-L / 3, i + 3, L / 3, i - 3, L, i);
      g.stroke();
    }
    const e = g.createLinearGradient(-L / 2, 0, L / 2, 0);
    e.addColorStop(0, '#4a0a0488');
    e.addColorStop(0.22, '#2a050200');
    e.addColorStop(0.78, '#2a050200');
    e.addColorStop(1, '#4a0a0488');
    g.fillStyle = e;
    g.fillRect(-L, -W, L * 2, W * 2);
    g.restore();
  };
  const s = N / 4;
  for (let i = -1; i <= 4; i++)
    for (let j = -1; j <= 4; j++) one(i * s + s / 2, j * s + s / 2, (i + j) % 2 ? 1 : -1);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 8;
  return t;
})();
export const cordMaterial = () =>
  new T.MeshStandardMaterial({
    map: braid,
    bumpMap: braid,
    bumpScale: 2.4,
    roughness: 0.58,
    emissive: '#c4200c',
    emissiveMap: braid,
    emissiveIntensity: 0.5,
    transparent: true,
  }); /* drawn in order with the falcon: over its belly, under the clip */
// the same braid seen from close by: strands with real relief, as in the logo. One tile is one crossing long and goes once around the cord.
export const thickBraid = () => {
  const W = 128,
    H = 512,
    c = document.createElement('canvas'),
    b = document.createElement('canvas');
  c.width = b.width = W;
  c.height = b.height = H;
  const g = c.getContext('2d'),
    e = b.getContext('2d'),
    C = g.createImageData(W, H),
    B = e.createImageData(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = x / W,
        q = (y / H) * 4,
        P = s + q + 100,
        Q = s - q + 100,
        over = (Math.floor(P) + Math.floor(Q)) & 1,
        fa = P - Math.floor(P),
        fb = Q - Math.floor(Q),
        ac = over ? fa : fb,
        al = over ? fb : fa,
        h = Math.sqrt(Math.max(0, 1 - (2 * ac - 1) ** 2)) * (0.62 + 0.38 * Math.sin(Math.PI * al)),
        k = 0.3 + 0.7 * Math.min(1, h * 1.15),
        f = 0.96 + 0.04 * Math.sin(ac * 44),
        i = (y * W + x) * 4;
      C.data[i] = 228 * k * f;
      C.data[i + 1] = 40 * k * f;
      C.data[i + 2] = 22 * k * f;
      C.data[i + 3] = 255;
      B.data[i] = B.data[i + 1] = B.data[i + 2] = 255 * h;
      B.data[i + 3] = 255;
    }
  g.putImageData(C, 0, 0);
  e.putImageData(B, 0, 0);
  const t = (v) => {
      const x = new T.CanvasTexture(v);
      x.wrapS = x.wrapT = T.RepeatWrapping;
      x.repeat.set(9.42, 1);
      x.anisotropy = 8;
      return x;
    },
    map = t(c);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({ map, bumpMap: t(b), bumpScale: 5, roughness: 0.55 });
};
export class Tube {
  constructor(n, rad, k = 12) {
    this.n = n;
    this.rad = rad;
    this.k = k;
    const V = (n + 1) * (k + 1),
      ix = [];
    this.p = new Float32Array(V * 3);
    this.nn = new Float32Array(V * 3);
    this.uv = new Float32Array(V * 2);
    this.c = [...Array(n + 1)].map(() => new T.Vector3());
    for (let i = 0; i < n; i++)
      for (let j = 0; j < k; j++) {
        const a = i * (k + 1) + j,
          b = a + k + 1;
        ix.push(a, a + 1, b, b, a + 1, b + 1);
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.BufferAttribute(this.nn, 3));
    g.setAttribute('uv', new T.BufferAttribute(this.uv, 2));
    g.setIndex(ix);
    this.m = new T.Mesh(g, cordMaterial());
    this.m.frustumCulled = false;
    this.m.castShadow = true;
    this.t = new T.Vector3();
    this.u = new T.Vector3();
    this.v = new T.Vector3();
  }
  set(pts) {
    const { n, k, rad, c, t, u, v } = this,
      C = new T.CatmullRomCurve3(pts, false, 'centripetal');
    for (let i = 0; i <= n; i++) C.getPoint(i / n, c[i]);
    u.set(0, 0, 1);
    let len = 0;
    for (let i = 0; i <= n; i++) {
      t.subVectors(c[Math.min(n, i + 1)], c[Math.max(0, i - 1)]).normalize();
      u.addScaledVector(t, -u.dot(t));
      if (u.lengthSq() < 1e-6) u.set(0, 1, 0).addScaledVector(t, -t.y);
      u.normalize();
      v.crossVectors(t, u);
      if (i) len += c[i].distanceTo(c[i - 1]);
      for (let j = 0; j <= k; j++) {
        const A = (j / k) * 6.28318,
          a = Math.cos(A),
          b = Math.sin(A),
          q = i * (k + 1) + j;
        const x = u.x * a + v.x * b,
          y = u.y * a + v.y * b,
          z = u.z * a + v.z * b;
        this.nn[q * 3] = x;
        this.nn[q * 3 + 1] = y;
        this.nn[q * 3 + 2] = z;
        this.p[q * 3] = c[i].x + x * rad;
        this.p[q * 3 + 1] = c[i].y + y * rad;
        this.p[q * 3 + 2] = c[i].z + z * rad;
        this.uv[q * 2] = len / (rad * 6.28);
        this.uv[q * 2 + 1] = j / k;
      }
    }
    for (const a of ['position', 'normal', 'uv']) this.m.geometry.attributes[a].needsUpdate = true;
  }
}
