// The falcon over the hand. The length of the cord is what the agent can still pay today; when nothing can be paid it sits on the hand.
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Knot } from './knot.js';
import { Bird, RING as BR } from './bird.js';
import { Flight } from './flight.js';
import { Line, Tube } from './cord.js';
import RIG from './rig.js';
const V = (x, y, z = 0) => new T.Vector3(x, y, z),
  lerp = T.MathUtils.lerp,
  ss = (x) => {
    x = Math.min(1, Math.max(0, x));
    return x * x * (3 - 2 * x);
  };
const GP = (x, y, z = 0.1) => V((x / 1536 - 0.5) * 3, (0.5 - y / 1024) * 2, z),
  RING = GP(706, 281),
  PERCH = GP(985, 350),
  N = 70,
  ZA = V(0, 0, 1),
  UP = V(0, 1),
  BASE = 10 * Math.tan(T.MathUtils.degToRad(15));

export function stage(canvas, box) {
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches,
    S = { reach: 0, perch: true };
  const r = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  r.toneMapping = T.NeutralToneMapping;
  const sc = new T.Scene(),
    cam = new T.PerspectiveCamera(30, 1, 0.1, 60);
  cam.position.z = 10;
  {
    const p = new T.PMREMGenerator(r);
    sc.environment = p.fromScene(new RoomEnvironment(), 0.04).texture;
    p.dispose();
  }
  sc.environmentIntensity = 0.62;
  sc.add(new T.HemisphereLight('#f3f7ff', '#a9a2a4', 0.75));
  const sun = new T.DirectionalLight('#fff0dd', 2.05);
  sun.position.set(-3, 5, 6);
  sc.add(sun);
  const man = new T.LoadingManager(),
    L = new T.TextureLoader(man),
    tex = (u) => {
      const t = L.load(u);
      t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    };
  const bird = new Bird(RIG, tex),
    G = bird.group;
  sc.add(G);
  const glove = new T.Group();
  sc.add(glove);
  {
    const { nx, ny, z } = RIG.glove,
      g = new T.PlaneGeometry(3, 2, nx, ny),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, z[i] / 1000);
    const m = new T.Mesh(
      g,
      new T.MeshBasicMaterial({
        map: tex('/img/b-glove.webp'),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      })
    );
    m.renderOrder = -1;
    glove.add(m);
  }
  const rope = new Line(N),
    cord = new Tube(320, 0.03);
  cord.m.renderOrder = 4;
  cord.m.material.depthTest = false;
  cord.m.frustumCulled = false;
  const knot = new Knot();
  sc.add(cord.m, knot.g);
  const sil = bird.sil.map(() => ({ x: 0, y: 0, r: 0 }));

  let W = 1,
    H = 1,
    hh = BASE,
    hw = 1,
    gs = 1,
    q = 1,
    qn = 0,
    qt = 0;
  const size = () => {
    W = box.clientWidth || 1;
    H = box.clientHeight || 1;
    r.setPixelRatio(Math.min(devicePixelRatio, 2) * q);
    r.setSize(W, H, false);
    cam.aspect = W / H;
    cam.updateProjectionMatrix();
    hw = (hh * W) / H;
    gs = Math.max(0.5, Math.min(1.12, hw / 2.9, hh / 2.45));
    if (calm) once();
  };
  const adapt = (dt) => {
    if (!document.hasFocus()) {
      qn = qt = 0;
      return;
    }
    qt += dt;
    if (++qn < 60) return;
    const ms = (qt / qn) * 1000;
    qn = qt = 0;
    if (ms > 26 && q > 0.6) {
      q = Math.max(0.6, q - 0.15);
      size();
    }
  };
  let mx = 0;
  if (!calm)
    addEventListener('pointermove', (e) => {
      mx = e.clientX / innerWidth - 0.5;
    });

  const flight = new Flight(),
    ck = new T.Clock(),
    bp = V(0, 0),
    aim = V(0, 0),
    o = V(0, 0),
    tmp = V(0, 0),
    t2 = V(0, 0),
    A0 = V(0, 0),
    B0 = V(0, 0),
    A1 = V(0, 0),
    cur = { s: 1, rz: 0, ry: 0 },
    as = { s: 1, rz: 0, ry: 0 };
  let t = 0,
    dts = 1 / 60,
    first = 1,
    land = 1,
    ld = 1,
    ld1 = 1,
    restL = 1,
    rest = 1,
    sink = 0,
    sp = 0,
    len = 0,
    tug = 9,
    wait = 1;
  function pose() {
    const u = t * 0.55,
      s = Math.max(0.42, Math.min(1.14, hw / 2.7, hh / 2.45)),
      a = 0.3 + 0.7 * len,
      ps = gs * 1.36,
      P = (x, y) => o.set(x, y, 0);
    const pull = tug < 1.4 ? Math.sin((tug / 1.4) * Math.PI) ** 2 * 0.16 * s : 0,
      nx = glove.position.x + gs * 0.95,
      ny = glove.position.y + gs * 2.15,
      fx = Math.max(nx, hw - 1.9 * s),
      fy = Math.max(ny, hh - 1.56 * s);
    P(
      lerp(nx, fx, len) + pull + Math.sin(u) * 0.13 * a,
      lerp(ny, fy, len) + pull * 0.4 + Math.sin(u * 2) * 0.07 * a
    );
    let rz = Math.sin(u) * 0.05,
      ry = Math.cos(u) * 0.14 + mx * 0.3,
      sc2 = s;
    if (land > 0.001) {
      const e = ss(land / 0.82),
        g = gs;
      tmp.copy(PERCH).multiplyScalar(g).applyAxisAngle(ZA, glove.rotation.z).add(glove.position);
      tmp.y -= sink;
      tmp.x -= (BR.x - 0.14) * ps;
      tmp.y += (BR.y + 0.86) * ps;
      const up = 0.62 * ps;
      o.set(lerp(o.x, tmp.x, e), lerp(o.y, tmp.y + up, ss(land / 0.74)) - up * ss((land - 0.64) / 0.36), 0);
      ry = lerp(ry, mx * 0.15, e);
      rz = lerp(rz, 0, e);
      sc2 = lerp(s, ps, e);
    }
    return [sc2, rz, ry];
  }
  function frame(now, fix) {
    const raw = ck.getDelta(),
      dt = fix || (dts += (Math.min(raw, 0.05) - dts) * 0.2);
    if (!fix && !calm) adapt(Math.min(raw, 0.2));
    t += calm ? 0 : dt * 0.65;
    tug += dt;
    const goal = S.perch ? 1 : 0;
    if (!goal && land === 1 && !first && !calm && wait < 0.42) wait += dt;
    else land += Math.sign(goal - land) * Math.min(Math.abs(goal - land), calm || first ? 1 : dt / 3.3);
    if (goal) wait = 0;
    len += (S.reach - len) * (calm || first ? 1 : 1 - Math.exp(-dt * 1.1));
    glove.scale.setScalar(gs);
    glove.rotation.y = mx * 0.12;
    glove.rotation.z = 0.06 + Math.sin(t * 0.7) * 0.008;
    sink = calm ? 0 : flight.dip * 0.55;
    glove.position.set(
      -hw + 1.12 * gs,
      -hh + 0.92 * gs + Math.max(0, hh - hw) * 0.75 + sink,
      0
    ) /* a tall column: the hand stands higher, so the wings pass over the number */;
    const [ps, prz, pry] = pose(),
      f = calm || first ? 1 : 1 - Math.exp(-dt * 5.5);
    tmp.copy(bp);
    ld1 += (land - ld1) * f;
    ld += (ld1 - ld) * f;
    aim.lerp(o, f);
    bp.lerp(aim, f);
    as.s = lerp(as.s, ps, f);
    as.rz = lerp(as.rz, prz, f);
    as.ry = lerp(as.ry, pry, f);
    for (const k in as) cur[k] = lerp(cur[k], as[k], f);
    const face = -1,
      vy = (bp.y - tmp.y) / Math.max(dt, 0.001);
    sp +=
      (Math.min(1, Math.max(0, (bp.distanceTo(tmp) / Math.max(dt, 0.001)) * 0.14 + vy * 0.3)) - sp) *
      (1 - Math.exp(-dt * 2.5));
    const bell = (a, b) => {
        const u = Math.min(1, Math.max(0, (ld - a) / (b - a))),
          k = Math.sin(u * Math.PI) ** 2;
        return k * (2 - k);
      },
      grip = goal && ld > 0.955 ? 1 : 0,
      leave = !goal && land === 1 ? 1 : 0;
    restL =
      calm || first ? goal : Math.min(1, Math.max(0, restL + (grip ? dt / 1.5 : goal ? 0 : -dt / 0.95)));
    rest = ss(restL);
    const fl = flight.step(dt, {
      speed: sp,
      brake: goal ? bell(0.4, 0.97) : 0.55 * bell(0.1, 1),
      glide: goal ? bell(-0.12, 0.56) : 0,
      rest,
      land: ld,
      grip,
      leave,
      side: (bp.x - tmp.x) / Math.max(dt, 0.001),
      calm,
    });
    bird.pose({ ...fl.pose, rest });
    G.scale.set(cur.s * face, cur.s, cur.s);
    G.rotation.set(0, cur.ry + fl.ry * face, (cur.rz + fl.rz) * face);
    G.position.set(0, 0, 0);
    G.updateMatrixWorld(true);
    tmp.set(BR.x, BR.y, 0).applyMatrix4(G.matrixWorld);
    G.position.copy(bp).sub(tmp);
    G.position.x += fl.x * cur.s * face;
    G.position.y += fl.y * cur.s + sink * ss((ld - 0.8) / 0.18);
    G.updateMatrixWorld(true);
    glove.updateMatrixWorld(true);
    // the cord: tied to the ring of the glove at one end, to the harness at the other
    A0.copy(RING).applyMatrix4(glove.matrixWorld);
    {
      if (rope.fresh) tmp.set(-0.25, -1, 0).multiplyScalar(cur.s).add(bp);
      else tmp.copy(rope.r[N - 8]);
      G.worldToLocal(tmp).sub(bird.pivot);
      tmp.z *= 0.3;
      const fw = ss(ld * 1.5);
      tmp.y = Math.min(tmp.y, -0.3);
      tmp.normalize();
      if (fw) tmp.lerp(A1.copy(bird.hang), ss(fw)).normalize();
      bird.pull.lerp(tmp, rope.fresh || calm ? 1 : 1 - Math.exp(-dt * 7)).normalize();
      B0.copy(bird.pivot).addScaledVector(bird.pull, bird.hook * (1 + bird.long * fw));
      bird.girth = cord.rad / cur.s;
      bird.clip(1 + bird.long * fw);
      G.localToWorld(B0);
      tmp.copy(bird.pull).negate();
      bird.swivel.quaternion.setFromUnitVectors(UP, tmp);
    }
    const dx = B0.x - A0.x,
      dy = B0.y - A0.y,
      P = (u, v) => V(A0.x + dx * u, A0.y + dy * v, lerp(A0.z, B0.z, Math.max(0, Math.min(1, u)))),
      e = ss(ld),
      gut = Math.max(-hw + 0.14, A0.x - gs * 0.42),
      far = [V(gut, A0.y + dy * 0.24), V(gut, A0.y + dy * 0.52), P(0.12, 0.76), P(0.42, 0.74), P(0.8, 0.66)],
      near = [];
    tmp.copy(bird.pivot);
    G.localToWorld(tmp);
    tmp.subVectors(B0, tmp).setZ(0).normalize();
    {
      const h = Math.hypot(dx, dy) * 0.42,
        k0 = bird.sat,
        x1 = lerp(A0.x - h * 0.25, A0.x - gs * 0.1, k0),
        y1 = lerp(A0.y + h, A0.y + gs * 0.36, k0),
        x2 = lerp(B0.x + tmp.x * h, B0.x - gs * 0.3, k0),
        y2 = lerp(B0.y + tmp.y * h, B0.y - gs * 0.26, k0);
      for (let j = 1; j < 6; j++) {
        const k = j / 6,
          a = 1 - k,
          b0 = a * a * a,
          b1 = 3 * a * a * k,
          b2 = 3 * a * k * k,
          b3 = k * k * k;
        near.push(
          V(
            b0 * A0.x + b1 * x1 + b2 * x2 + b3 * B0.x,
            b0 * A0.y + b1 * y1 + b2 * y2 + b3 * B0.y,
            lerp(A0.z, B0.z, k)
          )
        );
      }
    }
    const c = [
      A0,
      ...far.map((v, j) => {
        v.lerp(near[j], e);
        const m = Math.sin(e * Math.PI) * gs;
        v.x = Math.max(v.x - m * 0.14, -hw + 0.12);
        v.y += m * 0.03;
        return v;
      }),
      B0,
    ];
    bird.sil.forEach((b, j) => {
      const z = sil[j];
      tmp.set(b[0], b[1], 0).applyMatrix4(G.matrixWorld);
      z.x = tmp.x;
      z.y = tmp.y;
      z.r = b[2] * cur.s * (1.06 - 1.06 * ss((ld - 0.4) * 1.8));
    });
    rope.lift =
      ld < 0.33
        ? (v) => {
            const x = (v.x - A0.x) / gs;
            if (x <= 0 || x > 2) return;
            const lo = A0.y + gs * 0.42 * ss(x / 0.3) * ss((2 - x) / 0.45) * (1 - ss(ld * 3));
            if (v.y < lo && v.y > A0.y - gs) v.y = lo;
          }
        : null;
    cord.rad = Math.max(0.02, 0.029 * Math.min(1, gs));
    if (calm) rope.fresh = 1;
    rope.update(c, sil, cord.rad + 0.065, calm ? 0 : dt, t);
    tmp.copy(bird.pivot);
    G.localToWorld(tmp);
    cord.set(
      bird.straighten(
        rope.r.map((q) => q.clone()),
        B0,
        tmp.subVectors(B0, tmp).normalize(),
        cur.s
      )
    );
    knot.lead(tmp, rope.r, cord.rad);
    knot.set(A0, tmp, t2.set(1, 0.12, 0).applyAxisAngle(ZA, glove.rotation.z), 0.0185 * gs, cord.rad);
    first = 0;
    r.render(sc, cam);
    if (!fix && !calm && !dead) requestAnimationFrame(frame);
  }
  let dead = false;
  const once = () => requestAnimationFrame((n) => frame(n, 1 / 60));
  size();
  new ResizeObserver(size).observe(box);
  man.onLoad = () => {
    box.classList.add('ready');
    if (calm) once();
  };
  if (calm) once();
  else requestAnimationFrame(frame);
  canvas.addEventListener('webglcontextlost', () => {
    dead = true;
    box.classList.add('still');
  });
  const api = {
    set(reach, perch) {
      S.reach = Math.min(1, Math.max(0, reach));
      S.perch = perch;
      if (calm) once();
    },
    tug() {
      tug = 0;
    },
  };
  if (__DEV__)
    window.L = {
      r,
      cam,
      frame,
      knot,
      RING,
      V,
      T,
      rope,
      sil,
      S,
      bird,
      G,
      glove,
      get ld() {
        return ld;
      },
      get k() {
        return { gs, hw, hh, cur, A0, B0 };
      },
      stop() {
        dead = true;
      },
    };
  return api;
}
