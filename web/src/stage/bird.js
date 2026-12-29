// The falcon from the hero picture as a jointed puppet in 3D: shoulder, wrist and feather tips bend one after the other,
// the neck and tail move on their own, the legs unfold from the belly.
import * as T from 'three';
const px = (x, y) => new T.Vector2((x / 1536 - 0.5) * 3, (0.5 - y / 1024) * 2),
  v2 = (q) => `vec2(${q.x.toFixed(4)},${q.y.toFixed(4)})`,
  f = (x) => x.toFixed(4);
export const RING = px(880, 700),
  HR = px(878, 685),
  SHOULDER = px(872, 590),
  FARROOT = px(1010, 690);
const NEARTIP = px(90, 200),
  FARTIP = px(1470, 520);
const U = [
  'uA',
  'uH',
  'uF',
  'uFold',
  'uTw',
  'uT',
  'uGust',
  'uLift',
  'uSweep',
  'uTail',
  'uFan',
  'uHead',
  'uNeck',
  'uTurn',
  'uBlink',
  'uLegs',
  'uDip',
  'uBreath',
  'uClose',
  'uFly',
  'uHalf',
  'uSit',
];
const COMMON = `uniform float ${U.join(',')};varying vec2 vUv;varying vec3 vN;varying float vS;
vec3 rot(vec3 p,vec3 k,float a){float c=cos(a),s=sin(a);return p*c+cross(k,p)*s+k*dot(k,p)*(1.-c);}
vec2 r2(vec2 q,float a){float c=cos(a),s=sin(a);return vec2(q.x*c-q.y*s,q.x*s+q.y*c);}`;
const MAIN = `void main(){vUv=uv;vec3 P=D(position);vec3 X=D(position+vec3(.012,0.,0.)),Y=D(position+vec3(0.,.012,0.));vN=normalize(normalMatrix*cross(X-P,Y-P));vS=shade(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(P,1.);}`;
// u: 0 at the shoulder, 1 at the tip. Bends are applied from the tip inwards, the shoulder last.
const wing = (root, tip, z, sg, wr, foldAxis) => {
  const L = tip.distanceTo(root),
    n = tip.clone().sub(root).divideScalar(L),
    Z = (u) => z * u * u * (1.3 - 0.3 * u),
    at = (u) => `vec3(${f(n.x * L * u)},${f(n.y * L * u)},${f(Z(u))})`;
  return `
 const vec3 ax=vec3(.9285,-.2196,.2995);float U(vec3 v){return clamp(dot(v.xy-${v2(root)},${v2(n)})/${f(
    L
  )},0.,1.15);}
 float shade(vec3 v){float u=U(v);return clamp((uA*.12+uH*.3+uF*.25)*smoothstep(.1,.8,u),-.2,.14);}
 vec3 D(vec3 v){vec2 q=v.xy-${v2(root)};float u=U(v),c=dot(q,vec2(${f(-n.y)},${f(n.x)}));vec3 p=vec3(q,${f(
    z
  )}*u*u*(1.3-.3*u));
  float g=smoothstep(.35,1.,u);p+=vec3(.25,1.,.6)*uGust*g*.016*sin(c*21.+u*8.-uT*15.);
  vec3 J=${at(0.68)};p=J+rot(p-J,ax,${sg}uF*${sg ? '.55' : '1.'}*smoothstep(.46,1.12,u));
  J=${at(wr)};float h=smoothstep(${f(wr - 0.2)},${f(wr + 0.2)},u);p=J+rot(p-J,${foldAxis},uFold*h*${
    sg ? '.45' : '1.'
  });p=J+rot(p-J,ax,${sg}uH*${sg ? '.7' : '1.'}*h);
  p=rot(p,normalize(vec3(${v2(n)},${f(z * 0.6)})),uTw*u);
  float w=smoothstep(-.02,.26,u);p=rot(p,ax,${sg}(uA+${
    sg ? 'uLift' : '0.'
  })*w);p=rot(p,vec3(0.,1.,0.),${sg}uSweep*w);
  return vec3(${v2(root)}+p.xy,p.z);}`;
};
const body = `float shade(vec3 v){return 0.;}
 vec3 D(vec3 v){vec3 P=v;vec2 c=${v2(
   px(740, 700)
 )},t=normalize(vec2(-.95,-.3));float k=smoothstep(-.1,-.7,v.x)*step(v.y,.1);vec2 q=P.xy-c;float a=dot(q,t),b=dot(q,vec2(-t.y,t.x));
  q=t*a+vec2(-t.y,t.x)*b*(1.+uFan*k);P.xy=c+r2(q,uTail*k);P.z+=.25*uTail*k*b;
  float m=exp(-dot(v.xy-vec2(.12,-.2),v.xy-vec2(.12,-.2))*14.);P.y-=uBreath*m*.02;P.z+=uBreath*m*.05;
  float h=smoothstep(.3,.62,v.x);c=${v2(
    px(975, 650)
  )};q=P.xy-c;float ca=cos(uTurn*h),sa=sin(uTurn*h),zz=P.z-.02;P.z=.02+zz*ca-q.x*sa*.8;q.x=q.x*ca+zz*sa*1.6;P.xy=c+r2(q,uHead*h);P.y+=uNeck*h;P.x+=abs(uNeck)*h*.2;return P;}`;
const legs = `float shade(vec3 v){return -.12*(1.-uLegs);}
 vec3 D(vec3 v){vec2 c=${v2(
   px(850, 735)
 )},q=v.xy-c;float e=uLegs;q=r2(q*mix(.42,1.,e),-(1.-e)*1.25);float k=smoothstep(0.,-.42,v.y-c.y);return vec3(c+q+vec2(.05*(1.-e),.09*(1.-e)+uDip*k),v.z);}`;
const legMask = `float lm(vec2 u){vec2 p=vec2(u.x,1.-u.y)*vec2(1536.,1024.);return smoothstep(-5.,5.,p.x-735.+(p.y-742.)*.35)*smoothstep(744.,756.,p.y)*step(p.x,1060.);}`;
// The bird at rest is a picture of its own: wings half closed (first moment on the hand), then closed. FOOT is where its feet hold on, in the frame of the flying bird.
const FOOT = new T.Vector2(0.14, -0.86),
  at = (x, y, cx, cy, k) => v2(new T.Vector2(((x - cx) / 512) * k, ((cy - y) / 512) * k).add(FOOT)),
  pl = (x, y, s) => new T.Vector3(((x - s.cx) / 512) * s.k + FOOT.x, ((s.cy - y) / 512) * s.k + FOOT.y, 0.02);
const SIT = { cx: 872, cy: 866, k: 0.8 },
  HALF = { cx: 985, cy: 884, k: 0.74 };
const sit = (s, m) => `float shade(vec3 v){return 0.;}
 vec3 D(vec3 v){vec2 X=vec2((v.x/3.+.5)*1536.,(.5-v.y/2.)*1024.),P=vec2((X.x-${f(s.cx)}),(${f(
  s.cy
)}-X.y))/512.*${f(s.k)}+${v2(FOOT)};float z=0.,up=smoothstep(${f(s.cy - 20)},${f(s.cy - 420)},X.y);${m}
  P.y+=uBreath*up*.006-uDip*up*.8;return vec3(P,z);}`;
const seated = sit(
  SIT,
  `
  float br=exp(-dot(X-vec2(1060.,470.),X-vec2(1060.,470.))/26000.);P.x+=uBreath*br*.011;z+=uBreath*br*.03;
  float tl=smoothstep(760.,300.,X.x)*smoothstep(420.,700.,X.y);vec2 c=${at(
    760,
    640,
    872,
    866,
    0.8
  )};P=c+r2(P-c,(uTail*.5+uGust*.012*sin(uT*2.1))*tl);
  P+=vec2(1.,.6)*max(0.,uGust-.13)*.006*sin(uT*30.+X.y*.03)*up;
  float h=smoothstep(330.,150.,X.y);c=${at(
    1010,
    250,
    872,
    866,
    0.8
  )};vec2 q=P-c;float w=uTurn*h;q.x=q.x*cos(w*1.15)+w*.04;z+=-q.x*sin(w)*.6;P=c+r2(q,uHead*.8*h);`
);
const closing = sit(
  HALF,
  `
  vec2 S=vec2(985.,385.);float w=smoothstep(990.,820.,X.x)*smoothstep(26.,-26.,X.y-mix(660.,590.,smoothstep(950.,560.,X.x)));vec2 c=${at(
    985,
    385,
    985,
    884,
    0.74
  )},q=P-c;
  P=mix(P,c+r2(q,uClose)*(1.-.55*max(0.,uClose-.2)),w);float h=smoothstep(330.,190.,X.y)*smoothstep(1040.,1120.,X.x);c=${at(
    1160,
    270,
    985,
    884,
    0.74
  )};P=c+r2(P-c,uHead*h);`
);
const tmpH = new T.Vector3(0.5, -0.86, 0);
// where the eye is in each of the three pictures, seen from the feet: [angle, distance]. While one picture takes over from another, both are
// turned and stretched around the feet so that their heads are in the same place: the bird stands up, and is never seen twice.
const EYE = [
  [1075, 592, 768, 512, (2 / 3) * 1.5],
  [1302, 180, HALF.cx, HALF.cy, HALF.k],
  [1101, 80, SIT.cx, SIT.cy, SIT.k],
].map(([x, y, cx, cy, k], i) => {
  const a = ((x - cx) / 512) * k - (i ? 0 : FOOT.x),
    b = ((cy - y) / 512) * k - (i ? 0 : FOOT.y);
  return [Math.atan2(b, a), Math.hypot(a, b)];
});
const warp = (q, i, an, ln, at = FOOT, f = 1, b = 0) => {
  const t = an - EYE[i][0],
    k = ln / EYE[i][1],
    c = Math.cos(t) * k,
    s = Math.sin(t) * k,
    dx = at.x - FOOT.x,
    dy = at.y - FOOT.y,
    C = Math.cos(t + b) * k * f,
    D = Math.sin(t + b) * k * f;
  q.rotation.z = t + b;
  q.scale.set(k * f, k * f, 1);
  q.position.set(
    FOOT.x + c * dx - s * dy - (C * at.x - D * at.y),
    FOOT.y + s * dx + c * dy - (D * at.x + C * at.y),
    0
  );
};
export class Bird {
  constructor(R, tex) {
    this.group = new T.Group();
    this.u = Object.fromEntries(U.map((k) => [k, { value: 0 }]));
    const mk = (vs, map, map2, o, geo, frag, lit, show = 'uFly') => {
      const m = new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: T.DoubleSide,
        premultipliedAlpha: true,
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneMinusSrcAlphaFactor,
        uniforms: { ...this.u, map: { value: map }, map2: { value: map2 || map } },
        vertexShader: `${COMMON}${vs}${MAIN}`,
        fragmentShader: `uniform sampler2D map,map2;uniform float uLegs,uBlink,${show};varying vec2 vUv;varying vec3 vN;varying float vS;${legMask}
    void main(){vec4 a=texture2D(map,vUv);a.rgb*=a.a;${frag}
     vec3 col=a.a>0.?a.rgb/a.a:vec3(0.);col*=1.+vS;${
       lit
         ? `vec3 n=normalize(vN);if(n.z<0.)n=-n;float y=dot(col,vec3(.3,.59,.11)),gl=pow(max(0.,dot(n,normalize(vec3(.3,.62,.72)))),26.);col+=vec3(1.,.93,.85)*gl*y*.34;col*=.95+.09*n.y;`
         : ''
     }
     gl_FragColor=vec4(col,a.a);
    #include <colorspace_fragment>
     gl_FragColor.a*=${show};gl_FragColor.rgb*=gl_FragColor.a;}`,
      });
      const q = new T.Mesh(geo, m);
      q.renderOrder = o;
      q.frustumCulled = false;
      this.group.add(q);
      return q;
    };
    const flat = new T.PlaneGeometry(3, 2, 110, 74),
      re = new T.PlaneGeometry(3, 2, R.nx, R.ny),
      p = re.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, R.z[i] / 1000);
    const B = tex('/img/b-rigbody.webp'),
      K = tex('/img/b-riglegs.webp');
    this.far = mk(
      wing(FARROOT, FARTIP, -0.75, '-', 0.42, 'vec3(0.,1.,0.)'),
      tex('/img/b-farwing.webp'),
      0,
      1,
      flat,
      '',
      1
    );
    this.legs = mk(legs, K, 0, 1.5, re, 'a*=lm(vUv)*smoothstep(.02,.16,uLegs);');
    // body without its legs: the tucked feet go as soon as the real legs come out; the eye can close
    this.body = mk(
      body,
      B,
      K,
      2,
      re,
      `vec4 b=texture2D(map2,vUv);b.rgb*=b.a;b*=1.-lm(vUv);a=mix(a,b,smoothstep(.0,.22,uLegs));
     vec2 e=(vec2(vUv.x,1.-vUv.y)*vec2(1536.,1024.)-vec2(1075.,592.))/vec2(17.,13.);float r=dot(e,e);if(uBlink>0.&&r<1.){float lid=smoothstep(.1,-.1,e.y+1.-2.1*uBlink)*smoothstep(1.,.75,r);a.rgb=mix(a.rgb,mix(vec3(.40,.39,.41),vec3(.10,.08,.09),smoothstep(.16,.02,abs(e.y+1.-2.1*uBlink+.12)))*(1.-.3*e.y)*a.a,lid);}`
    );
    this.near = mk(
      wing(SHOULDER, NEARTIP, 0.95, '', 0.37, 'vec3(0.,0.,1.)'),
      tex('/img/b-nearwing.webp'),
      0,
      3,
      flat,
      '',
      1
    );
    const fine = new T.PlaneGeometry(3, 2, 96, 64);
    this.half = mk(closing, tex('/img/b-sit2.webp'), 0, 3.2, fine, '', 0, 'uHalf');
    this.seat = mk(
      seated,
      tex('/img/b-sit1.webp'),
      0,
      3.4,
      fine,
      `vec2 e=(vec2(vUv.x,1.-vUv.y)*vec2(1536.,1024.)-vec2(1101.,80.))/vec2(21.,17.);float r=dot(e,e);if(uBlink>0.&&r<1.){float lid=smoothstep(.12,-.12,e.y+1.-2.1*uBlink)*smoothstep(1.,.8,r);a.rgb=mix(a.rgb,vec3(.62,.58,.57)*(1.-.25*e.y)*a.a,lid);}`,
      0,
      'uSit'
    );
    this.fly = [this.far, this.legs, this.body, this.near];
    this.u.uFly.value = 1;
    // The clip that carries the cord. The steel ring of the harness is built again in 3D, exactly over the painted one, so the loop of the clip really goes through it.
    const steel = new T.MeshStandardMaterial({
        color: '#c9cfd7',
        metalness: 1,
        roughness: 0.24,
        envMapIntensity: 1.15,
        transparent: true,
      }),
      dark = steel.clone();
    dark.color.set('#7f8894');
    const gx = (HR.x / 3 + 0.5) * R.nx,
      gy = (0.5 - HR.y / 2) * R.ny,
      at0 = Math.round(gy) * (R.nx + 1) + Math.round(gx);
    this.pivot = new T.Vector3(HR.x, HR.y, (R.z[at0] || 0) / 1000);
    // the strap lies over the upper part of the painted ring, so that part is left out
    this.ring = new T.Mesh(new T.TorusGeometry(0.0475, 0.0068, 14, 64, 4.95), steel);
    this.ring.renderOrder = 5;
    this.ring.onBeforeRender = (g) => g.clearDepth();
    this.group.add(this.ring);
    this.swivel = new T.Group();
    this.group.add(this.swivel);
    this.stem = new T.Group();
    this.end = new T.Group();
    this.swivel.add(this.stem, this.end);
    const add = (to, g, y, m = steel) => {
        const q = new T.Mesh(g, m);
        q.position.y = y;
        q.renderOrder = 6;
        to.add(q);
        return q;
      },
      loop = add(this.swivel, new T.TorusGeometry(0.027, 0.0078, 14, 48), -0.0605);
    loop.rotation.y = 1.02;
    add(this.stem, new T.CylinderGeometry(0.0085, 0.0085, 1, 18), -0.5);
    add(this.end, new T.SphereGeometry(0.0165, 24, 16), -0.0935).scale.y = 0.8;
    // the sleeve is as wide as the cord that goes into it
    const pr = [
      [0, -0.104],
      [0.5, -0.105],
      [0.86, -0.112],
      [1.02, -0.122],
      [1.1, -0.13],
      [1.1, -0.138],
      [1.02, -0.143],
      [1.03, -0.19],
      [1.13, -0.195],
      [1.13, -0.206],
      [1.04, -0.211],
      [0.8, -0.211],
    ]
      .map(([x, y]) => new T.Vector2(x, y))
      .reverse();
    this.sleeve = add(this.end, new T.LatheGeometry(pr, 40), 0);
    const band = add(this.end, new T.CylinderGeometry(1.045, 1.045, 0.007, 40, 1, true), -0.166, dark);
    this.cuffs = [this.sleeve, band];
    this.girth = 0.03;
    this.hook = 0.2;
    this.sat = 0;
    this.long = 0;
    this.hang = new T.Vector3(0.95, -0.3, 0);
    this.pull = new T.Vector3(0, -1, 0);
    this.ends = [this.pivot.clone(), pl(1128, 492, HALF), pl(1082, 419, SIT)];
    this.now = this.ends.map((v) => v.clone());
    // silhouette the cord may not cross, in the picture plane: [x, y, radius]
    this.sil = R.sil;
  }
  // k: how far the clip is pulled out. Only its stem gets longer. The sleeve follows the width of the cord.
  clip(k) {
    const d = this.hook * (k - 1);
    this.stem.position.y = -0.086;
    this.stem.scale.set(1, 0.02 + d, 1);
    this.end.position.y = -d;
    for (const m of this.cuffs) m.scale.set(this.girth, 1, this.girth);
  }
  // the cord leaves the sleeve straight and only then begins to bend
  straighten(line, B, dir, s) {
    const n = line.length;
    let all = 0;
    for (let i = 1; i < n; i++) all += line[i].distanceTo(line[i - 1]);
    // a short cord has more than enough length: small folds in it are eased out
    const k = 0.5 * Math.min(1, Math.max(0, (3.4 * s - all) / (1.4 * s)));
    for (let q = 0; k > 0 && q < 60; q++)
      for (let i = n >> 1; i < n - 1; i++) {
        const a = line[i - 1],
          b = line[i + 1],
          c = line[i],
          e = k * Math.min(1, (i - (n >> 1) + 1) / 8);
        c.x += ((a.x + b.x) / 2 - c.x) * e;
        c.y += ((a.y + b.y) / 2 - c.y) * e;
        c.z += ((a.z + b.z) / 2 - c.z) * e;
      }
    all = 0;
    for (let i = 1; i < n; i++) all += line[i].distanceTo(line[i - 1]);
    // the last stretch is one curve: it takes over the course of the cord at P and arrives at B along the sleeve
    const reach = Math.min(1.35 * s, Math.max(all * 0.24, Math.min(0.55 * s, all * 0.42)));
    let i = n - 1,
      d = 0,
      l = 0;
    while (i > 4 && d + (l = line[i].distanceTo(line[i - 1])) < reach) {
      d += l;
      i--;
    }
    const f = (reach - d) / (l || 1),
      P = line[i].clone().lerp(line[i - 1], f),
      T0 = line[i]
        .clone()
        .sub(line[Math.max(0, i - 4)])
        .normalize(),
      h = P.distanceTo(B) * 1.05,
      m = n - i;
    for (let j = 0; j < m; j++) {
      const u = (j + f) / (m - 1 + f),
        v = u * u,
        w = v * u,
        a = 2 * w - 3 * v + 1,
        b = (w - 2 * v + u) * h,
        c = 3 * v - 2 * w,
        e = (v - w) * h,
        q = line[i + j];
      q.set(
        a * P.x + b * T0.x + c * B.x + e * dir.x,
        a * P.y + b * T0.y + c * B.y + e * dir.y,
        a * P.z + b * T0.z + c * B.z + e * dir.z
      );
    }
    return line;
  }
  // rest 0..1: flying, then the half closed wings, then at rest. The next picture covers the last one before that one goes, so nothing shines through.
  pose({ rest = 0, ...o }) {
    for (const k in o) this.u[k].value = o[k];
    const g = (a, b) => Math.min(1, Math.max(0, (rest - a) / (b - a))),
      s = (x) => {
        x = Math.min(1, Math.max(0, x));
        return x * x * (3 - 2 * x);
      },
      a = g(0.07, 0.13),
      b = g(0.48, 0.57),
      u = this.u;
    u.uFly.value = 1 - s(a * 2 - 1);
    u.uHalf.value = s(a * 2) * (1 - s(b * 2 - 1));
    u.uSit.value = s(b * 2);
    u.uClose.value = -0.24 + 1.06 * s(g(0.08, 0.56));
    for (const m of this.fly) m.visible = u.uFly.value > 0;
    this.half.visible = u.uHalf.value > 0;
    this.seat.visible = u.uSit.value > 0;
    const w = s(g(0, 0.36)),
      k1 = s(g(0, 0.2)),
      k2 = s(g(0.36, 0.69)),
      mx = (j) => EYE[0][j] + (EYE[1][j] - EYE[0][j]) * k1 + (EYE[2][j] - EYE[1][j]) * k2,
      an = mx(0),
      ln = mx(1);
    for (const m of this.fly) warp(m, 0, an, ln);
    if (rest) {
      warp(this.near, 0, an, ln, SHOULDER, 1 - 0.36 * s(g(0, 0.1)), 0.24 * s(g(0, 0.1)));
      warp(this.far, 0, an, ln, FARROOT, 1 - 0.75 * s(g(0, 0.08)));
    }
    warp(this.half, 1, an, ln);
    warp(this.seat, 2, an, ln);
    const e = [this.body, this.half, this.seat].map((m, i) => {
      m.updateMatrix();
      return this.now[i].copy(this.ends[i]).applyMatrix4(m.matrix);
    });
    this.pivot.lerpVectors(e[0], e[1], s(g(0.03, 0.17))).lerp(e[2], s(g(0.44, 0.6)));
    {
      const q = 1 - s(a),
        m = 0.67 * u.uBreath.value * q;
      this.pivot.y -= m * 0.02;
      this.pivot.z += m * 0.05;
    }
    this.swivel.position.copy(this.pivot);
    this.ring.position.copy(this.pivot);
    this.ring.rotation.z = 1.66 + 0.45 * s(a);
    this.ring.scale.setScalar(
      (1 + 0.09 * s(a) + 0.09 * s(b)) * (k1 && !k2 ? ln / EYE[a > 0.5 ? 1 : 0][1] : 1)
    );
    this.clip(1);
    this.sat = w;
    this.hang.set(0.35, -0.94, 0);
  }
}
