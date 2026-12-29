import './address.js';
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Knot } from './stage/knot.js';
import { Bird, RING as BR } from './stage/bird.js';
import { Flight } from './stage/flight.js';
import { Line, Tube, thickBraid } from './stage/cord.js';
import RIG from './stage/rig.js';
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)],
  calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const S = { len: 0.62, ring: 0, sign: [0, 0], back: 0 };

/* page controls */
const len = $('#len'),
  upd = () => {
    S.len = len.value / 100;
    $('#c0').textContent = (0.001 + S.len * 0.009).toFixed(3) + ' ETH';
    $('#c1').textContent = (0.005 + S.len * 0.045).toFixed(3) + ' ETH';
  };
len.oninput = upd;
upd();
const FT = [
  'The most it can pay in one go. A bigger payment is refused by the contract.',
  'The most it can pay in one day. The count starts again at midnight UTC.',
  'The most it can ever pay. This one never starts again.',
];
$('#ft').textContent = FT[0];
$$('.tabs button').forEach(
  (b) =>
    (b.onclick = () => {
      S.ring = +b.dataset.r;
      $$('.tabs button').forEach((q) => q.setAttribute('aria-pressed', q === b));
      $('#ft').textContent = FT[S.ring];
    })
);
[0, 1].forEach(
  (i) =>
    ($('#h' + i).onclick = () => {
      S.sign[i] ^= 1;
      $('#h' + i).setAttribute('aria-pressed', !!S.sign[i]);
      $('#hs').textContent = [
        'Close the clasp: sign with both keys.',
        'One hand is not enough.',
        'Clasp closed. The change can go through.',
      ][S.sign[0] + S.sign[1]];
    })
);
$('#fz').onclick = (e) => {
  S.back ^= 1;
  e.target.setAttribute('aria-pressed', !!S.back);
  e.target.textContent = S.back ? 'Let it fly' : 'Freeze';
  $('#fs').textContent = S.back ? 'On the glove. It cannot spend.' : 'The agent is out.';
};
// fill these in when they exist; an empty value keeps "Coming soon" on the page
const LIVE = __SITE__;
for (const [id, k, n] of [
  ['sx', 'x', 'X'],
  ['st', 'telegram', 'Telegram'],
])
  if (LIVE[k]) {
    const a = $('#' + id);
    a.href = LIVE[k];
    a.target = '_blank';
    a.rel = 'noopener';
    a.setAttribute('aria-label', n);
    a.removeAttribute('aria-disabled');
    a.removeAttribute('role');
    a.querySelector('small').remove();
  }
if (LIVE.ticker) $('#tk').textContent = '$' + LIVE.ticker;
if (LIVE.ca) {
  const b = document.createElement('button'),
    s = LIVE.ca.slice(0, 6) + '…' + LIVE.ca.slice(-4);
  b.type = 'button';
  b.textContent = s;
  b.title = LIVE.ca;
  b.setAttribute('aria-label', 'Copy contract address ' + LIVE.ca);
  b.onclick = () =>
    navigator.clipboard.writeText(LIVE.ca).then(() => {
      b.textContent = 'Copied';
      setTimeout(() => (b.textContent = s), 1500);
    });
  $('#ca').replaceChildren(b);
}
const links = $$('.rail nav a.in'),
  io = new IntersectionObserver(
    (es) =>
      es.forEach((e) => {
        if (e.isIntersecting) {
          document.body.dataset.at = e.target.id;
          links.forEach((a) => a.classList.toggle('on', a.hash === '#' + e.target.id));
        }
      }),
    { rootMargin: '-45% 0px -45%' }
  );
$$('section').forEach((s) => io.observe(s));

try {
  start();
} catch (e) {
  console.warn('No 3D here:', e.message);
  document.body.classList.add('flat');
}
function start() {
  const r = new T.WebGLRenderer({
    canvas: $('#gl'),
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  r.toneMapping = T.NeutralToneMapping;
  r.shadowMap.enabled = true;
  r.shadowMap.type = T.PCFSoftShadowMap;
  const sc = new T.Scene(),
    cam = new T.PerspectiveCamera(30, 1, 0.1, 60);
  cam.position.z = 10;
  sc.environment = new T.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
  sc.environmentIntensity = 0.62;
  sc.add(new T.HemisphereLight('#f3f7ff', '#a9a2a4', 0.75));
  const sun = new T.DirectionalLight('#fff0dd', 2.05);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0012;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 16 });
  sc.add(sun, sun.target);
  const L = new T.TextureLoader(),
    tex = (u) => {
      const t = L.load(u);
      t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    };
  const lerp = T.MathUtils.lerp,
    V = (x, y, z = 0) => new T.Vector3(x, y, z),
    ss = (x) => {
      x = Math.min(1, Math.max(0, x));
      return x * x * (3 - 2 * x);
    };

  const bird = new Bird(RIG, tex);
  sc.add(bird.group);

  /* gauntlet: the picture on a rounded relief, so it turns a little with the pointer */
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
  const steel = new T.MeshStandardMaterial({
    color: '#d3d9e0',
    metalness: 1,
    roughness: 0.2,
    envMapIntensity: 1.3,
  });
  const GP = (x, y, z = 0.1) => V((x / 1536 - 0.5) * 3, (0.5 - y / 1024) * 2, z),
    RING = GP(706, 281),
    PERCH = GP(985, 350);

  /* cord */
  const N = 70,
    rope = new Line(N),
    cord = new Tube(320, 0.03);
  cord.m.renderOrder = 4;
  cord.m.material.depthTest = false;
  sc.add(cord.m);
  const tieRing = new Knot(),
    tiePost = new Knot();
  sc.add(tieRing.g, tiePost.g);
  const sil = bird.sil.map(() => ({ x: 0, y: 0, r: 0 }));

  /* limit rings with a swivel post in the middle */
  const rg = new T.Group();
  sc.add(rg);
  const RR = [0.85, 1.4, 1.95];
  const rings = RR.map((R) => {
    const m = new T.Mesh(
      new T.TorusGeometry(R, 0.011, 10, 200),
      new T.MeshBasicMaterial({ color: '#D92C16', transparent: true })
    );
    m.rotation.x = Math.PI / 2;
    rg.add(m);
    return m;
  });
  {
    const a = new T.Mesh(new T.CylinderGeometry(0.035, 0.06, 0.3, 28), steel);
    a.position.y = 0.1;
    const b = new T.Mesh(new T.SphereGeometry(0.06, 28, 20), steel);
    b.position.y = 0.27;
    const c = new T.Mesh(new T.CylinderGeometry(0.13, 0.15, 0.03, 40), steel);
    c.position.y = -0.05;
    rg.add(a, b, c);
  }

  /* clasp */
  const cl = new T.Group();
  sc.add(cl);
  const dark = new T.MeshStandardMaterial({ color: '#8d96a3', metalness: 1, roughness: 0.3 });
  const ringSteel = new T.MeshStandardMaterial({
    color: '#c6cdd5',
    metalness: 1,
    roughness: 0.3,
    envMapIntensity: 1,
  });
  const side = (d) => {
    const g = new T.Group(),
      add = (ge, m, x) => {
        const q = new T.Mesh(ge, m);
        q.position.x = x * d;
        q.rotation.z = Math.PI / 2;
        g.add(q);
        return q;
      };
    add(new T.CylinderGeometry(0.27, 0.27, 0.62, 48), steel, 0.95);
    for (const x of [0.67, 1.24])
      add(new T.TorusGeometry(0.27, 0.045, 16, 56), dark, x).rotation.set(0, Math.PI / 2, 0);
    for (const x of [0.85, 0.95, 1.05])
      add(new T.TorusGeometry(0.27, 0.012, 10, 56), dark, x).rotation.set(0, Math.PI / 2, 0);
    add(new T.CylinderGeometry(0.13, 0.2, 0.2, 40), steel, 0.55).rotation.z = (d * Math.PI) / 2;
    // a rounded oval ring: no flat face that turns white in the light, and no seam
    const e = new T.TorusGeometry(1, 0.1, 40, 120),
      pp = e.attributes.position,
      U = e.attributes.uv;
    for (let i = 0; i < pp.count; i++) {
      const a = U.getX(i) * Math.PI * 2,
        b = U.getY(i) * Math.PI * 2,
        nx = Math.cos(a) * 0.25,
        ny = Math.sin(a) * 0.355,
        n = Math.hypot(nx, ny);
      pp.setXYZ(
        i,
        0.355 * Math.cos(a) + (nx / n) * Math.cos(b) * 0.13,
        0.25 * Math.sin(a) + (ny / n) * Math.cos(b) * 0.13,
        Math.sin(b) * 0.09
      );
    }
    {
      const w = 120,
        h = 40;
      e.computeVertexNormals();
      const N = e.attributes.normal,
        mix = (a, b) => {
          const x = N.getX(a) + N.getX(b),
            y = N.getY(a) + N.getY(b),
            z = N.getZ(a) + N.getZ(b),
            l = Math.hypot(x, y, z);
          N.setXYZ(a, x / l, y / l, z / l);
          N.setXYZ(b, x / l, y / l, z / l);
        };
      for (let k = 0; k <= h; k++) mix(k * (w + 1), k * (w + 1) + w);
      for (let k = 0; k <= w; k++) mix(k, h * (w + 1) + k);
    }
    const l = new T.Mesh(e, ringSteel);
    l.position.x = 0.1 * d;
    l.rotation.x = d < 0 ? 0 : Math.PI / 2;
    g.add(l);
    cl.add(g);
    return g;
  };
  const hands = [side(-1), side(1)];
  const thick = [new Tube(110, 0.2, 28), new Tube(110, 0.2, 28)];
  {
    const m = thickBraid();
    thick.forEach((t) => {
      t.m.material = m;
      cl.add(t.m);
    });
  }
  // words that leave at the top fade out before the falcon or the cord comes by
  const leaving = [
    ['.hands', innerWidth <= 820 ? 0.5 : 0.24, innerWidth <= 820 ? 0.66 : 0.44],
    ['.back>div', 0.42, 0.6],
  ].map(([q, a, b]) => ({ e: $(q), a, b, y: 0, o: 1 }));

  // drop resolution when the device cannot keep up
  // fewer pixels on a slow machine; when that does not make it faster (a window in the background is held back by the browser) it goes back to full sharpness
  let qn = 0,
    qt = 0,
    q = 1,
    qms = 0,
    qoff = 0;
  function adapt(dt) {
    if (qoff || !document.hasFocus()) {
      qn = qt = 0;
      return;
    }
    qn++;
    qt += dt;
    if (qn < 45) return;
    const ms = (qt / qn) * 1000;
    qn = qt = 0;
    if (qms && ms > qms * 0.93) {
      q = 1;
      qoff = 1;
      size();
      return;
    }
    qms = 0;
    if (ms > 24 && q > 0.6) {
      qms = ms;
      q = Math.max(0.6, q - 0.15);
      size();
    }
  }
  const REACH = 1.75;
  let W,
    H,
    A,
    hw,
    mob,
    mid = [],
    tops = [],
    textR = 0,
    textL = 0,
    gut = 0,
    backL = 0,
    actB = 0,
    actR = 0,
    cardL = 0,
    cardT = 0,
    cardB = 0,
    proofR = 0,
    proofT = 0,
    barB = 0,
    handsT = 0,
    railR = -9,
    fit = 1,
    hh = 10 * Math.tan(T.MathUtils.degToRad(15));
  const secs = $$('section'),
    above = (k, y) => hh * (1 - (2 * (tops[k] - y)) / H);
  function size() {
    W = innerWidth;
    H = innerHeight;
    A = W / H;
    mob = W <= 820;
    hw = hh * A;
    r.setPixelRatio(Math.min(devicePixelRatio, mob ? 1.75 : 2) * q);
    r.setSize(W, H, false);
    cam.aspect = A;
    cam.updateProjectionMatrix();
    {
      const g = document.createRange();
      g.selectNodeContents($('.hero h1'));
      const b = g.getBoundingClientRect(),
        wx = (x) => ((x / W) * 2 - 1) * hw,
        rl = $('.rail').offsetWidth;
      railR = mob ? -9 : wx(rl);
      textR = wx(b.right);
      textL = wx(b.left);
      backL = wx($('.back h2').getBoundingClientRect().left);
      gut = wx(rl * 0.65 + b.left * 0.35);
      {
        const a = $('.act .lnk').getBoundingClientRect(),
          c = $('.side').getBoundingClientRect();
        actR = wx(a.right);
        cardL = wx(c.left);
        cardT = hh * (1 - (2 * (c.top + scrollY)) / H);
        cardB = c.bottom + scrollY - (mob ? 62 : 0);
      }
      actB = hh * (1 - (2 * ($('.act').getBoundingClientRect().bottom + scrollY)) / H);
    }
    tops = secs.map((s) => (s.querySelector('h1,h2') || s).getBoundingClientRect().top + scrollY);
    for (const f of leaving) f.y = f.e.getBoundingClientRect().bottom + scrollY;
    {
      const g = document.createRange();
      g.selectNodeContents($('.proof h2'));
      proofR = ((g.getBoundingClientRect().right / W) * 2 - 1) * hw;
      proofT =
        hh *
        (1 -
          (2 *
            (document.querySelector('.proof table').getBoundingClientRect().top +
              scrollY -
              (document.documentElement.scrollHeight - H))) /
            H);
    }
    mid = secs.map((s) => s.offsetTop + s.offsetHeight / 2 - H / 2);
    // on a phone the hand and the falcon share the room between the top bar and the headline: as big as fits, wings up
    handsT = $('.hands').getBoundingClientRect().top + scrollY;
    barB = hh * (1 - (2 * ($('.top').getBoundingClientRect().bottom + scrollY)) / H);
    fit = mob ? Math.max(0.6, Math.min(1, (barB - (above(0, 0) + 0.46) - 0.13) / (1.09 + REACH * 0.62))) : 1;
  }
  addEventListener('resize', size);
  size();
  document.fonts.ready.then(size);
  let mx = 0,
    my = 0;
  addEventListener('pointermove', (e) => {
    mx = e.clientX / W - 0.5;
    my = e.clientY / H - 0.5;
  });

  const bp = V(0, 0),
    G = bird.group,
    E = new T.Euler(0, 0, 0, 'YZX'),
    Q = new T.Quaternion(),
    Qa = new T.Quaternion(),
    Qb = new T.Quaternion(),
    ck = new T.Clock(),
    A0 = V(0, 0),
    B0 = V(0, 0),
    A1 = V(0, 0),
    tmp = V(0, 0);
  const flight = new Flight(),
    aim = V(0, 0),
    as = { s: 1, rz: 0, ry: 0 };
  let dts = 1 / 60,
    ld = 0,
    ld1 = 0,
    restL = 0,
    wait = 0,
    sink = 0,
    t = 0,
    first = 1,
    land = 0,
    rr = RR[0],
    ph = 0,
    cl0 = 1.05,
    Lc = 1,
    was = 0,
    len0 = S.len,
    sp = 0;
  const quat = (o, yaw, pitch, roll) => o.setFromEuler(E.set(roll, yaw, pitch));
  // target of the bird per section: position of its harness ring, attitude, scale
  function pose(i, o) {
    const k = mob;
    let s,
      rz = 0,
      ry = 0;
    if (i == 0) {
      const u = t * 0.5,
        w = (0.13 + len0 * 0.12) * (k ? 0.6 : 1);
      s = k ? 0.62 * fit : Math.max(0.7, Math.min(1.5, hw / 2.95, (hw - textR - 0.66) / 2.36));
      o.set(
        (k ? hw * 0.28 : Math.min(textR + 1.5 * s + 0.3 + w, hw - 1.06 * s - 0.08)) + Math.sin(u) * w,
        (k
          ? above(0, scrollY) + 0.46 + 1.09 * fit + 0.05
          : lerp(hh * 0.31, hh * 0.4, len0) + (scrollY / H) * hh * 2) +
          Math.sin(u * 2) * w * 0.5,
        Math.cos(u) * (k ? 0.25 : 0.5)
      );
      ry = Math.sin(u) * 0.2 + mx * 0.3;
      rz = Math.cos(u * 2) * 0.07 - 0.02;
    } else if (i == 1) {
      const a = 0.18 + Math.sin(t * 0.45) * 0.3;
      o.set(
        Math.cos(a) * rr * (k ? 0.86 : 0.94),
        (k ? 1.08 : 1) + Math.sin(t * 0.9) * 0.05,
        Math.sin(a) * rr * 0.6
      )
        .applyQuaternion(rg.quaternion)
        .multiplyScalar(rg.scale.x)
        .add(rg.position);
      ry = -Math.sin(t * 0.45) * 0.2 + mx * 0.2;
      rz = 0.05 + Math.sin(t * 0.6) * 0.04;
      s = k ? 0.38 : 0.62;
    } else if (i == 2) {
      o.set(hw * 0.5, hh * 2.4, 0);
      s = k ? 0.5 : 0.9;
    } else if (i == 3) {
      const u = t * 0.55;
      s = k ? 0.58 : Math.max(0.6, Math.min(1.05, (backL - gut) / 3.35));
      o.set(
        (k ? hw * 0.2 : Math.min(-hw * 0.1, backL - 2 * s - 0.25)) + Math.sin(u) * 0.14,
        (k ? hh * 0.62 : hh * 0.42) + Math.sin(u * 2) * 0.08,
        0
      );
      ry = Math.cos(u) * 0.14 + mx * 0.3;
      rz = Math.sin(u) * 0.05;
      if (land > 0.001) {
        const g = glove.scale.x,
          ps = g * 1.36,
          e = ss(land / 0.82); // the feet stand 0.52 below the ring
        tmp.copy(PERCH).multiplyScalar(g).applyAxisAngle(ZA, glove.rotation.z).add(glove.position);
        tmp.y -= sink;
        tmp.x -= (BR.x - 0.14) * ps;
        tmp.y += (BR.y + 0.86) * ps;
        // it glides down first, levels out a little above the hand, then lets itself down onto it
        const up = 0.62 * ps;
        o.set(
          lerp(o.x, tmp.x, e),
          lerp(o.y, tmp.y + up, ss(land / 0.74)) - up * ss((land - 0.64) / 0.36),
          lerp(o.z, tmp.z, e)
        );
        ry = lerp(ry, mx * 0.15, e);
        rz = lerp(rz, 0, e);
        s = lerp(s, ps, e);
      }
    } else {
      o.set(
        k ? hw * 0.6 : Math.min(hw - 0.95 * 0.72, Math.max(hw * 0.62, proofR + 1.1 * 0.72)),
        (k ? Math.max(hh * 0.86, proofT + 0.5) : hh * 0.46) + Math.sin(t * 0.8) * 0.06,
        0
      );
      ry = Math.sin(t * 0.5) * 0.15 + mx * 0.3;
      rz = Math.sin(t * 0.6) * 0.04;
      s = k ? 0.25 : 0.72;
    }
    at2.s = s;
    at2.rz = rz;
    at2.ry = ry;
    return at2;
  }
  const handY = (y, k) =>
    k
      ? mob
        ? Math.max(hh * 0.16 + ((y - mid[3]) / H) * hh * 2, above(3, y) + 0.46)
        : -hh * 0.46 + ((y - mid[3]) / H) * hh * 2
      : mob
      ? above(0, y) + 0.46
      : Math.min(-hh * 0.74, actB - 1.2 * glove.scale.x - 0.22) + (y / H) * hh * 2;
  const postY = (y) => {
    const d = ((y - mid[1]) / H) * hh * 2;
    const p = (mob ? hh * 0.4 : hh * 0.02) + (d < 0 ? d * 1.3 : d);
    return mob ? Math.max(p, above(1, y) + Math.min(0.62, hw / 2.4) + 0.1) : p;
  };
  const when = (f, v) => {
    let a = -3 * H,
      b = mid.at(-1) + 3 * H;
    for (let i = 0; i < 26; i++) {
      const m = (a + b) / 2;
      f(m) < v ? (a = m) : (b = m);
    }
    return (a + b) / 2;
  };
  // a way around the outside of the screen: the end of the cord changes place there, never in view
  const legs = [];
  const around = (o, u, ...q) => {
    let n = 0;
    for (let i = 1; i < q.length; i++) n += legs[i] = q[i].distanceTo(q[i - 1]);
    n *= u;
    for (let i = 1; i < q.length; i++) {
      if (n <= legs[i] || i == q.length - 1)
        return o.lerpVectors(q[i - 1], q[i], Math.min(1, n / (legs[i] || 1)));
      n -= legs[i];
    }
  };
  let lastY = 0,
    st = -1,
    early = 0,
    glY = 0,
    stay = 0;
  const hold = (u) => ss(Math.min(u, 1 - u) * 5),
    trip = (u) => ss((u - 0.2) / 0.6);
  let rgY = 0;
  const at2 = {},
    ZA = V(0, 0, 1),
    YA = V(0, 1, 0),
    cur = { s: 1, rz: 0, ry: 0 };
  const UP = V(0, 1),
    tmp2 = V(0, 0),
    p1 = V(0, 0),
    p2 = V(0, 0);
  function frame(now, fix) {
    const raw = ck.getDelta(),
      dt = fix || (dts += (Math.min(raw, 0.05) - dts) * 0.2);
    if (!fix) adapt(Math.min(raw, 0.2));
    const e = calm || first ? 1 : 1 - Math.exp(-dt * 3.4);
    t += calm ? 0 : dt * 0.65;
    const y = scrollY;
    let i = 0;
    while (i < mid.length - 2 && y > mid[i + 1]) i++;
    const fr = (y - mid[i]) / (mid[i + 1] - mid[i]);
    let p = ss(fr);
    const at = i + p,
      near = (k) => Math.max(0, 1 - Math.abs(at - k) * 1.5),
      pg = (k) => ((y - mid[k]) / H) * hh * 2;
    const goal = S.back && at < 3.5 && ((at > 2.5 && (st < 0 || st > 1.5)) || stay) ? 1 : 0,
      rush = first || goal || st > 1.5 ? 0 : Math.max(0, Math.abs(y - lastY) / H - 0.03) * 10;
    if (!goal && land == 1 && !first && !calm && wait < 0.42 && st > 1.5 && !rush) wait += dt;
    else
      land +=
        Math.sign(goal - land) *
        Math.min(Math.abs(goal - land), calm || first ? 1 : dt / (st < 1.5 ? 0.5 : 3.3) + rush * 0.3);
    if (goal) wait = 0;
    rr += (RR[S.ring] - rr) * (calm ? 1 : 1 - Math.exp(-dt * 1.5));
    len0 += (S.len - len0) * (calm ? 1 : 1 - Math.exp(-dt * 1.7));
    // gauntlet keeps to the page
    const gs = mob ? 0.6 * (st < 1 ? fit : 1) : Math.max(0.7, Math.min(1.22, hw / 3.5, (actB + hh) / 1.5));
    glove.scale.setScalar(gs);
    glove.rotation.y = mx * 0.12;
    glove.rotation.z = (mob ? 0.02 : 0.1) + Math.sin(t * 0.7) * 0.008;
    // the moments when a holder of the cord leaves or enters the screen. st: 0 hand, 1 post, 2 hand again, 1.22 parked above the screen, 3 below the screen.
    // On the way from one to the next the holders wait outside the screen until the cord has arrived.
    const roff = gs * (RING.y * Math.cos(glove.rotation.z) + RING.x * Math.sin(glove.rotation.z)),
      top = hh + 0.28,
      low = -hh - 0.4;
    const y0 = when((q) => handY(q, 0) + roff, top),
      y2 = when(postY, hh + 0.35),
      y3 = when((q) => handY(q, 1) + roff, -hh - 0.3),
      y4 = when((q) => handY(q, 1) + roff, top),
      end = document.documentElement.scrollHeight - H;
    if (y != lastY) early = y < lastY ? 0.45 * H : 0; // on a phone, going up, the cord leaves the post only when the words below the post are off the screen
    const back0 = Math.max(y0, cardB) + early;
    let to =
      y < (mob && early > 0 ? Math.min(back0, Math.max(y0, cardB, tops[1] - H)) : back0)
        ? 0
        : y < y2 + early * 0.7
        ? 1
        : y < y3 - (early ? 0 : 0.3 * H)
        ? 1.22
        : y < Math.max(y4, Math.min(y4 + early, end - 0.12 * H))
        ? 2
        : 3;
    // a landing that has begun goes on, down to the hand, even when the hand has just left the screen
    stay = !calm && st == 2 && to < 2 && S.back && ld > 0.25 && bp.y > -hh - 0.35 * cur.s ? 1 : 0;
    if (stay) to = 2;
    if (st < 0 || calm || Math.abs(y - lastY) > 1.3 * H) {
      st = to;
      rope.fresh = 1;
      first = 1;
      land = ld = ld1 = restL = goal;
    }
    const hurry = Math.min(0.12, (Math.abs(y - lastY) / H) * 1.6);
    lastY = y;
    st +=
      Math.sign(to - st) *
      Math.min(
        Math.abs(to - st),
        (dt / (mob && st < 1 ? 0.8 : 1.6) + hurry) * Math.max(1, Math.abs(to - st))
      );
    const hand = st > 1.5 ? 1 : 0,
      k = st >= 3 ? 1 : st % 1,
      keepOut = (v, o, u) => (u ? lerp(v, o > 0 ? Math.max(v, o) : Math.min(v, o), u) : v),
      off = st % 1 ? 1 : 0;
    // a perched bird stays on the hand while the page moves
    if (i == 0) p = ss((fr - 0.6) / 0.4);
    if (i == 3) p = lerp(p, ss((fr - 0.52) / 0.48), ss(ld * 2));
    else if (i == 2) p = lerp(p, 1, ss(ld * 1.5));
    glove.position.set(
      Math.max(
        -hw + 1.1 * gs - (hand ? 0.06 : 0),
        railR + (hand ? 0.62 : 0.36) * gs
      ) /* the knot stays clear of the menu */,
      keepOut(
        handY(y, hand) + roff,
        st < 1 || st > 2 ? top : low - 0.35 - (ld > 0.5 ? 0.6 * gs : 0),
        (hand || st < 1) && off && hold(k)
      ) - roff,
      0
    );
    if (hand && ld > 0 && !first) {
      const d = (glove.position.y - glY) * ss(ld * 2);
      bp.y += d;
      aim.y += d;
    }
    glY = glove.position.y;
    // the hand gives way a little under the weight
    sink = calm ? 0 : flight.dip * 0.55;
    glove.position.y += sink;
    rg.position.set(
      mob ? 0 : hw * 0.34,
      keepOut(postY(y), st < 1 ? low : hh + 0.4, off && (st > 0 && st < 2 ? hold(k) : 0)),
      0
    );
    rg.rotation.set(0.52, 0, mx * 0.05);
    rg.scale.setScalar(mob ? Math.min(0.62, hw / 2.4) : Math.min(1, hw / 4.3));
    rg.visible = near(1) > 0;
    rings.forEach((m, j) => {
      m.material.opacity = lerp(0.28, 1, j == S.ring ? 1 : 0);
    });
    // bird: the ring on its chest is the point that is steered
    let q = pose(i, p1);
    const a0 = q.s,
      b0 = q.rz,
      c0 = q.ry;
    q = pose(i + 1, p2);
    {
      const x = p1.x;
      p1.lerp(p2, p);
      if (i == 3) p1.x = lerp(x, p2.x, ss(p * 1.9));
    }
    // hand and bird are both below the screen: bird and cord change place there and wait above
    if (st > 1.22 && !hand && ld > 0 && bp.y < -hh - 0.1 * cur.s) {
      first = 1;
      land = ld = ld1 = restL = 0;
      st = 1.22;
      rope.fresh = 1;
    }
    const f = calm || first ? 1 : 1 - Math.exp(-dt * 5.5 - rush);
    if (at > 0.6 && at < 1.6) {
      bp.y += rg.position.y - rgY;
      aim.y += rg.position.y - rgY;
    }
    rgY = rg.position.y;
    tmp.copy(bp);
    ld1 += (land - ld1) * f;
    ld += (ld1 - ld) * f;
    aim.lerp(p1, f);
    bp.lerp(aim, f);
    as.s = lerp(as.s, lerp(a0, q.s, p), f);
    as.rz = lerp(as.rz, lerp(b0, q.rz, p), f);
    as.ry = lerp(as.ry, lerp(c0, q.ry, p), f);
    for (const k in as) cur[k] = lerp(cur[k], as[k], f);
    const face = at < 2 ? 1 : -1,
      vy = (bp.y - tmp.y) / Math.max(dt, 0.001);
    sp +=
      (Math.min(1, Math.max(0, (bp.distanceTo(tmp) / Math.max(dt, 0.001)) * 0.14 + vy * 0.3)) - sp) *
      (1 - Math.exp(-dt * 2.5));
    const bell = (a, b) => {
        const u = Math.min(1, Math.max(0, (ld - a) / (b - a)));
        return Math.sin(u * Math.PI) ** 2 * (2 - Math.sin(u * Math.PI) ** 2);
      },
      grip = goal && ld > 0.955 ? 1 : 0,
      leave = !goal && land == 1 ? 1 : 0;
    restL = calm
      ? goal
      : Math.min(1, Math.max(0, restL + (grip ? dt / 1.5 : goal ? 0 : -dt / 0.95 - rush * 0.3)));
    const rest = ss(restL),
      fl = flight.step(dt, {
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
    tmp.set(BR.x, BR.y, 0.0).applyMatrix4(G.matrixWorld);
    G.position.copy(bp).sub(tmp);
    G.position.x += fl.x * cur.s * face;
    G.position.y += fl.y * cur.s + sink * ss((ld - 0.8) / 0.18);
    // while hand and bird share the screen the hand never comes close enough to touch the cord: it carries the bird up
    {
      glove.updateMatrixWorld(true);
      A1.copy(RING).applyMatrix4(glove.matrixWorld);
      const on = 1 - ss((hand ? st - 2 : st) * 1.25 - 0.25);
      const need = Math.min(A1.y + 1.56 * gs + 0.25 * cur.s, hh + 1.75 * cur.s) - bp.y;
      if (need > 0) G.position.y += need * on * (1 - ss(ld * 1.6));
    }
    G.updateMatrixWorld(true);
    glove.updateMatrixWorld(true);
    rg.updateMatrixWorld(true);
    // cord: a drawn sweep between two fixed ends
    // it is always tied: to the hand, to the post, or (between two scenes) to a point that travels around the outside of the screen
    const zone = st == 0 ? 0 : st == 2 ? 2 : 1,
      post = st == 1,
      ox = -hw - 0.9,
      rx = hw + 0.9;
    A1.copy(RING).applyMatrix4(glove.matrixWorld);
    p1.set(0.05, 0.17, 0.03).applyMatrix4(rg.matrixWorld);
    if (zone != 1) A0.copy(A1);
    else if (post) A0.copy(p1);
    else if (st < 1)
      around(A0, trip(k), A1, V(A1.x, top, 0.1), V(rx, top, 0.1), V(rx, low, 0.1), V(p1.x, low, 0.1), p1);
    else if (st < 2) {
      if (!hand) A1.y = low;
      around(
        A0,
        trip(k),
        p1,
        V(p1.x, hh + 0.4, 0.1),
        V(ox, hh + 0.4, 0.1),
        V(ox, low, 0.1),
        V(A1.x, low, 0.1),
        A1
      );
    } else
      around(
        A0,
        trip(k),
        A1,
        V(A1.x, top, 0.1),
        V(rx, top, 0.1),
        V(rx, Math.max(hh * 0.22, proofT + 0.35), 0.1)
      );
    const show = true;
    cord.m.visible = true;
    {
      tmp.copy(rope.fresh ? tmp.set(-0.25, -1, 0).multiplyScalar(cur.s).add(bp) : rope.r[N - 8]);
      G.worldToLocal(tmp).sub(bird.pivot);
      tmp.z *= 0.3;
      const fw = zone == 2 ? ss(ld * 1.5) : 0;
      tmp.y = Math.min(tmp.y, -0.3);
      tmp.normalize();
      if (fw) tmp.lerp(A1.copy(bird.hang), ss(fw)).normalize();
      bird.pull.lerp(tmp, first || rope.fresh || calm ? 1 : 1 - Math.exp(-dt * 7)).normalize();
      B0.copy(bird.pivot).addScaledVector(bird.pull, bird.hook * (1 + bird.long * fw));
      bird.girth = cord.rad / cur.s;
      bird.clip(1 + bird.long * fw);
      G.localToWorld(B0);
      tmp.copy(bird.pull).negate();
      bird.swivel.quaternion.setFromUnitVectors(UP, tmp);
    }
    if (show) {
      const dx = B0.x - A0.x,
        dy = B0.y - A0.y,
        P = (u, v) => V(A0.x + dx * u, A0.y + dy * v, lerp(A0.z, B0.z, Math.max(0, Math.min(1, u)))),
        sg = lerp(-0.06, 0.2, len0);
      let c;
      if (zone == 0 && !mob) {
        // slack in the air: up from the wrist, over the thumb, down in one long bow below the text, and up to the bird
        const up = (y / H) * hh * 2,
          g = gs,
          K = V(A0.x + 1.0 * g, Math.min(A0.y + 0.8 * g, Math.max(A0.y + 0.7 * g, actB + up - 0.16))),
          wx = B0.x - K.x,
          wy = B0.y - K.y,
          line = (u) => K.y + wy * (u + (u ** 3 - u) * 0.38),
          q = (u) => 4 * u * (1 - u),
          at = (x) => Math.min(0.97, Math.max(0.03, (x - K.x) / wx));
        const ut = at(actR),
          uc = at(cardL),
          least = ut < 0.9 ? (line(ut) - (actB + up - 0.2)) / q(ut) : 0,
          most = uc < 0.96 ? (line(uc) - (cardT + up + 0.52)) / q(uc) : 9,
          uf = at(A0.x + 2.05 * g),
          free = (line(uf) - A0.y - 0.47 * g) / q(uf),
          bow = Math.max(0.04, least, Math.min(most, free, lerp(0.45, 1.2, len0)));
        c = [
          A0,
          V(A0.x + 0.05 * g, A0.y + 0.3 * g),
          V(A0.x + 0.26 * g, A0.y + 0.6 * g),
          V(A0.x + 0.6 * g, K.y - 0.05 * g),
          K,
        ];
        for (let j = 1; j < 9; j++) {
          const u = j / 9;
          c.push(V(K.x + wx * u, line(u) - bow * q(u), lerp(A0.z, B0.z, u)));
        }
        c.push(B0);
      } else if (zone == 0)
        c = [
          A0,
          P(-0.15, 0.24),
          P(-0.24, 0.56),
          P(-0.17, 0.92),
          P(0.05, 1.03),
          P(0.34, 0.95 - sg * 0.4),
          P(0.68, 0.59 - sg * 0.9),
          P(0.93, 0.63 - sg * 0.5),
          B0,
        ];
      else if (zone == 1) {
        const d = Math.hypot(dx, dy); // one arc that sags off the post and enters the clasp along its own direction, clear of the tail
        tmp.copy(bird.pivot);
        G.localToWorld(tmp);
        tmp.subVectors(B0, tmp).setZ(0).normalize();
        tmp.y -= 0.9;
        tmp.normalize();
        const h = d * 0.4,
          x1 = lerp(A0.x, B0.x, 0.3),
          y1 = lerp(A0.y, B0.y, 0.2) - 0.3 * d,
          x2 = B0.x + tmp.x * h,
          y2 = B0.y + tmp.y * h;
        c = [A0];
        for (let j = 1; j < 7; j++) {
          const k = j / 7,
            q = 1 - k,
            b0 = q * q * q,
            b1 = 3 * q * q * k,
            b2 = 3 * q * k * k,
            b3 = k * k * k;
          c.push(
            V(
              b0 * A0.x + b1 * x1 + b2 * x2 + b3 * B0.x,
              b0 * A0.y + b1 * y1 + b2 * y2 + b3 * B0.y,
              lerp(A0.z, B0.z, k)
            )
          );
        }
        if (!post) {
          const lo =
            st > 2
              ? Math.max(Math.min(A0.y, B0.y) - 0.55, Math.min(B0.y - 0.02, proofT + 0.16))
              : Math.min(hh + 0.12, Math.min(A0.y, B0.y) - 0.3);
          for (const v of c) if (v !== A0) v.y = Math.max(v.y, lo);
        }
        c.push(B0);
      } else {
        const e = ss(ld),
          wide = ss(
            (dx / Math.max(0.1, Math.abs(dy)) - 0.35) / 0.45
          ) /* little room beside the hand: one bow, without the dip */,
          far = mob
            ? [P(-0.2, 0.2), P(-0.3, 0.5), P(-0.12, 0.78), P(0.35, 0.8), P(0.78, 0.7)]
            : [
                V(gut, A0.y + dy * 0.24),
                V(gut, A0.y + dy * 0.52),
                P(0.12, lerp(0.7, 0.76, wide)),
                P(0.42, lerp(0.78, 0.74, wide)),
                P(0.8, lerp(0.84, 0.66, wide)),
              ],
          w = gs,
          ex = B0.x - A0.x,
          ey = B0.y - A0.y,
          near = [];
        // on the hand: one clean arc, up from the ring and into the clasp along its own direction
        tmp.copy(bird.pivot);
        G.localToWorld(tmp);
        tmp.subVectors(B0, tmp).setZ(0).normalize();
        {
          const h = Math.hypot(ex, ey) * 0.42,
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
        c = [
          A0,
          ...far.map((q, j) => {
            q.lerp(near[j], e);
            const m = Math.sin(e * Math.PI) * gs;
            q.x -= m * (mob ? 0.1 : 0.18);
            q.y += mob ? -m * 0.07 : m * 0.03;
            return q;
          }),
          B0,
        ];
      }
      bird.sil.forEach((b, j) => {
        const o = sil[j];
        tmp.set(b[0], b[1], 0).applyMatrix4(G.matrixWorld);
        o.x = tmp.x;
        o.y = tmp.y;
        o.r = b[2] * cur.s * (zone == 2 ? 1.06 - 1.06 * ss((ld - 0.4) * 1.8) : post ? 1 : 1.16);
      });
      // the cord always runs over the top of the hand, never through the fingers
      p2.copy(RING).applyMatrix4(glove.matrixWorld);
      rope.lift =
        (zone != 1 || st < 1 || hand) && ld < 0.33
          ? (q) => {
              const x = (q.x - p2.x) / gs;
              if (x <= 0 || x > 2) return;
              const lo = p2.y + gs * 0.42 * ss(x / 0.3) * ss((2 - x) / 0.45) * (1 - ss(ld * 3));
              if (q.y < lo && q.y > p2.y - gs) q.y = lo;
            }
          : null;
      if (zone == 0 || zone == 2)
        for (const v of c) if (v !== A0 && v !== B0) v.x = Math.max(v.x, -hw + (mob ? 0.12 : 0.42));
      rope.update(c, sil, cord.rad + (post ? 0.025 : 0.065), calm ? 0 : dt, t);
      if (calm) {
        rope.fresh = 1;
        rope.update(c, sil, cord.rad + 0.03, 0, t);
      }
      {
        const n = ss(1 - Math.abs(Math.min(st, 2) - 1));
        cord.rad = mob ? lerp(0.021, 0.0135, n) : lerp(0.03, 0.0175, n);
      }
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
      A1.copy(RING).applyMatrix4(glove.matrixWorld);
      p1.set(0.05, 0.17, 0.03).applyMatrix4(rg.matrixWorld);
      // the knots: one on the ring of the glove, one on the neck of the post
      const kd = tieRing.lead(tmp, rope.r, cord.rad);
      tieRing.g.visible = zone != 1 || A0.distanceTo(A1) < 0.001;
      tiePost.g.visible = post || (zone == 1 && A0.distanceTo(p1) < 0.001);
      if (tieRing.g.visible)
        tieRing.set(A0, kd, tmp2.set(1, 0.12, 0).applyAxisAngle(ZA, glove.rotation.z), 0.0185 * gs, cord.rad);
      if (tiePost.g.visible)
        tiePost.set(
          A0,
          kd,
          tmp2.set(0, 1, 0).transformDirection(rg.matrixWorld),
          0.04 * rg.scale.x,
          cord.rad,
          p2.set(0, 0.17, 0).applyMatrix4(rg.matrixWorld),
          1
        );
    }
    vis = show;
    // clasp
    const shut = S.sign[0] && S.sign[1] ? 0 : (S.sign[0] || S.sign[1] ? 0.62 : 1.05) * (mob ? 0.7 : 1);
    cl0 += (shut - cl0) * (calm ? 1 : 1 - Math.exp(-dt * 5));
    cl.visible = Math.abs(at - 2) < 0.95;
    if (cl.visible) {
      const cs = mob ? Math.min(0.5, hw / 2.75) : Math.min(1.12, hw / 3.6);
      cl.position.set(
        mob ? 0 : hw * 0.08,
        mob ? Math.max(pg(2) - hh * 0.02, hh * (1 - (2 * (handsT - y)) / H) + 0.42 * cs) : pg(2) - hh * 0.02,
        1
      );
      cl.scale.setScalar(cs);
      cl.rotation.set(Math.sin(t * 0.6) * 0.1 + my * 0.25, mx * 0.35 + Math.sin(t * 0.5) * 0.1, 0);
      hands.forEach((g, j) => {
        const d = j ? 1 : -1;
        g.position.x = d * (cl0 + 0.2);
        g.rotation.x = cl0 * d * 0.35;
        const x0 = d * (cl0 + 1.4),
          x1 = d * (hw / cs + 3),
          pts = [];
        for (let k = 0; k <= 8; k++) {
          const u = k / 8;
          pts.push(
            V(lerp(x0, x1, u), -d * 0.9 * u * u + Math.sin(u * 4 + t * 0.8 + j) * 0.08 * u * u, -u * 0.5)
          );
        }
        thick[j].set(pts);
      });
    }
    for (const f of leaving) {
      const o = Math.min(1, Math.max(0, ((f.y - y) / H - f.a) / (f.b - f.a)));
      if (o !== f.o) {
        f.o = o;
        f.e.style.opacity = o;
        f.e.style.visibility = o ? '' : 'hidden';
      }
    }
    $('.sky').style.transform = `translate3d(${-mx * 18}px,${(-my * 12 - at * 7).toFixed(1)}px,0)`;
    first = 0;
    r.render(sc, cam);
    if (!fix) requestAnimationFrame(frame);
  }
  let vis = false;
  const tmpQ1 = new T.Quaternion();
  if (__DEV__)
    window.L = {
      ties: [tieRing, tiePost],
      end: () => B0,
      r,
      start() {
        t = 0;
      },
      frame,
      bird,
      rope,
      cord,
      glove,
      rg,
      G,
      sil,
      T,
      cam,
      sc,
      get at() {
        return scrollY;
      },
    };
  requestAnimationFrame(frame);
}
