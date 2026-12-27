// Pictures of the clasp and the cord for places too small for a live scene: the approval sheet, the bars in the app and the docs. Same clasp and light as the home page, same braid as the logo.
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const V = (x, y, z) => new T.Vector3(x, y, z),
  S = 4,
  r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.toneMapping = T.NeutralToneMapping;
r.localClippingEnabled = true;
r.shadowMap.enabled = true;
r.shadowMap.type = T.PCFSoftShadowMap;
const env = new T.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
const scene = () => {
  const s = new T.Scene();
  s.environment = env;
  s.environmentIntensity = 0.62;
  s.add(new T.HemisphereLight('#f3f7ff', '#a9a2a4', 0.75));
  const k = new T.DirectionalLight('#fff0dd', 2.3);
  k.position.set(-2.5, 5, 6);
  k.castShadow = true;
  k.shadow.mapSize.set(2048, 2048);
  k.shadow.normalBias = 0.01;
  Object.assign(k.shadow.camera, { left: -8, right: 8, top: 2, bottom: -2, near: 1, far: 16 });
  s.add(k);
  return s;
};
const shot = (s, x0, x1, h, px) => {
  const c = new T.OrthographicCamera(x0, x1, h / 2, -h / 2, 0.1, 40);
  c.position.z = 12;
  r.setSize(Math.round((x1 - x0) * px * S), Math.round(h * px * S), false);
  r.render(s, c);
  return r.domElement.toDataURL();
};
// a braided cord with real relief: `at(s)` gives the middle line, `n` is how many crossings it has along its length
const cord = (at, R, n, N, planes) => {
  const M = 144,
    pos = [],
    col = [],
    idx = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N,
      p = at(s),
      a = at(s - 1e-4),
      b = at(s + 1e-4),
      t = V(b.x - a.x, b.y - a.y, 0).normalize(),
      u = V(-t.y, t.x, 0);
    for (let j = 0; j <= M; j++) {
      const q = (j / M) * 2 * Math.PI,
        A = s * n + (q * 4) / 2 / Math.PI + 100,
        B = s * n - (q * 4) / 2 / Math.PI + 100,
        over = (Math.floor(A + 1e-9) + Math.floor(B + 1e-9)) & 1,
        fa = A - Math.floor(A),
        fb = B - Math.floor(B),
        ac = over ? fa : fb,
        al = over ? fb : fa,
        h = Math.sqrt(Math.max(0, 1 - (2 * ac - 1) ** 2)) * (0.62 + 0.38 * Math.sin(Math.PI * al)),
        k = R * (0.88 + 0.15 * h),
        sh = 0.3 + 0.7 * Math.min(1, h * 1.15);
      pos.push(p.x + u.x * Math.cos(q) * k, p.y + u.y * Math.cos(q) * k, Math.sin(q) * k);
      col.push(sh, sh, sh);
    }
  }
  for (let i = 0; i < N; i++)
    for (let j = 0; j < M; j++) {
      const a = i * (M + 1) + j,
        b = a + M + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new T.Mesh(
    g,
    new T.MeshPhysicalMaterial({
      color: 0xd21c08,
      vertexColors: true,
      roughness: 0.5,
      sheen: 0.45,
      sheenColor: 0xff8a6a,
      sheenRoughness: 0.5,
      side: T.DoubleSide,
      clippingPlanes: planes,
    })
  );
};
const half = (d, planes = null) => {
  const m = (color, roughness) =>
      new T.MeshStandardMaterial({
        color,
        metalness: 1,
        roughness,
        clippingPlanes: planes,
        side: T.DoubleSide,
      }),
    steel = m('#d5dae0', 0.2),
    dark = m('#8d96a3', 0.3),
    g = new T.Group();
  const add = (ge, mt, x) => {
    const q = new T.Mesh(ge, mt);
    q.position.x = x * d;
    q.rotation.z = Math.PI / 2;
    g.add(q);
    return q;
  };
  add(new T.CylinderGeometry(0.27, 0.27, 0.62, 96), steel, 0.95);
  for (const x of [0.67, 1.24])
    add(new T.TorusGeometry(0.27, 0.045, 24, 96), dark, x).rotation.set(0, Math.PI / 2, 0);
  for (const x of [0.85, 0.95, 1.05])
    add(new T.TorusGeometry(0.27, 0.012, 12, 96), dark, x).rotation.set(0, Math.PI / 2, 0);
  add(new T.CylinderGeometry(0.13, 0.2, 0.2, 64), steel, 0.55).rotation.z = (d * Math.PI) / 2;
  const s = new T.Shape();
  s.absellipse(0, 0, 0.44, 0.33, 0, Math.PI * 2);
  const h = new T.Path();
  h.absellipse(0, 0, 0.27, 0.17, 0, Math.PI * 2);
  s.holes.push(h);
  const e = new T.ExtrudeGeometry(s, {
    depth: 0.08,
    bevelEnabled: true,
    bevelSize: 0.05,
    bevelThickness: 0.05,
    bevelSegments: 14,
    curveSegments: 120,
  });
  e.translate(0, 0, -0.04);
  const l = new T.Mesh(e, steel);
  l.position.x = 0.1 * d;
  l.rotation.x = d < 0 ? -0.12 : Math.PI / 2 - 0.32;
  g.add(l);
  g.position.x = d * 0.2;
  const t = cord((u) => ({ x: d * (1.0 + u * 6), y: -0.05 * Math.sin(u * Math.PI) }), 0.2, 45, 3000, planes),
    all = new T.Group();
  all.add(g, t);
  all.traverse((o) => {
    if (o.isMesh) o.castShadow = o.receiveShadow = true;
  });
  return all;
};
const out = {},
  H = 1.08,
  P = 78;
{
  const s = scene();
  s.add(half(-1));
  out['clasp-l'] = shot(s, -6.5, 0.3, H, P);
}
{
  const s = scene();
  s.add(half(1));
  out['clasp-r'] = shot(s, -0.3, 6.5, H, P);
}
{
  const s = scene();
  s.add(half(1, [new T.Plane(V(0, 0, 1), 0)]));
  out['clasp-r-front'] = shot(s, -0.3, 6.5, H, P);
}
{
  const s = scene(),
    t = cord((u) => ({ x: u * 9 - 4, y: 0 }), 0.49, 27, 1900, null);
  t.receiveShadow = false;
  s.add(t);
  out.rope = shot(s, 0, 1, 1, 12);
}
{
  const s = scene(),
    t = cord((u) => ({ x: 0, y: u * 9 - 4.5 }), 0.49, 27, 1900, null);
  s.add(t);
  out['rope-v'] = shot(s, -0.5, 0.5, 1, 12);
}
{
  const s = scene(),
    m = new T.Mesh(
      new T.TorusGeometry(0.36, 0.12, 40, 120),
      new T.MeshStandardMaterial({ color: '#d5dae0', metalness: 1, roughness: 0.2 })
    );
  m.rotation.set(-0.15, 0.15, 0);
  s.add(m);
  out['ring'] = shot(s, -0.5, 0.5, 1, 20);
}
window.OUT = out;
