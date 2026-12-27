// The falcon from the hero picture as a jointed puppet in 3D: shoulder, wrist and feather tips bend one after the other,
// the neck and tail move on their own, the legs unfold from the belly.
import * as T from 'three';
const px = (x, y) => new T.Vector2((x / 1536 - 0.5) * 3, (0.5 - y / 1024) * 2),
  v2 = (q) => `vec2(${q.x.toFixed(4)},${q.y.toFixed(4)})`,
  f = (x) => x.toFixed(4);
export const RING = px(880, 700),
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
  P=mix(P,c+r2(q,uClose)*(1.-.22*max(0.,uClose)),w);float h=smoothstep(330.,190.,X.y)*smoothstep(1040.,1120.,X.x);c=${at(
    1160,
    270,
    985,
    884,
    0.74
  )};P=c+r2(P-c,uHead*h);`
);
const tmpH = new T.Vector3(0.5, -0.86, 0);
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
    // swivel that carries the cord
    const steel = new T.MeshStandardMaterial({
      color: '#d3d9e0',
      metalness: 1,
      roughness: 0.2,
      envMapIntensity: 1.3,
      depthTest: false,
      transparent: true,
    });
    this.swivel = new T.Group();
    this.pivot = new T.Vector3(RING.x, RING.y - 0.075, 0.3);
    this.swivel.position.copy(this.pivot);
    this.group.add(this.swivel);
    const add = (g, y, o) => {
      const m = new T.Mesh(g, steel);
      m.position.y = y;
      m.renderOrder = o;
      this.swivel.add(m);
      return m;
    };
    add(new T.TorusGeometry(0.038, 0.011, 12, 36), -0.02, 5);
    add(new T.CylinderGeometry(0.017, 0.017, 0.05, 20), -0.075, 6);
    add(new T.CylinderGeometry(0.034, 0.028, 0.1, 24), -0.14, 7);
    add(new T.TorusGeometry(0.034, 0.007, 10, 30), -0.1, 8).rotation.x = Math.PI / 2;
    this.hook = 0.18;
    this.sat = 0;
    this.long = 0.75;
    this.hang = new T.Vector3(0.95, -0.3, 0);
    this.pull = new T.Vector3(0, -1, 0);
    this.ends = [this.pivot.clone(), pl(1127, 512, HALF), pl(1083, 446, SIT)];
    // silhouette the cord may not cross, in the picture plane: [x, y, radius]
    this.sil = R.sil;
  }
  // rest 0..1: flying, then the half closed wings, then at rest. The next picture covers the last one before that one goes, so nothing shines through.
  pose({ rest = 0, ...o }) {
    for (const k in o) this.u[k].value = o[k];
    const g = (a, b) => Math.min(1, Math.max(0, (rest - a) / (b - a))),
      s = (x) => {
        x = Math.min(1, Math.max(0, x));
        return x * x * (3 - 2 * x);
      },
      a = g(0.01, 0.09),
      b = g(0.42, 0.62),
      u = this.u;
    u.uFly.value = 1 - s(a * 2 - 1);
    u.uHalf.value = s(a * 2) * (1 - s(b * 2 - 1));
    u.uSit.value = s(b * 2);
    u.uClose.value = -0.42 + 0.95 * s(g(0.02, 0.6));
    for (const m of this.fly) m.visible = u.uFly.value > 0;
    this.half.visible = u.uHalf.value > 0;
    this.seat.visible = u.uSit.value > 0;
    const w = s(g(0, 0.36));
    this.pivot.lerpVectors(this.ends[0], this.ends[1], w).lerp(this.ends[2], s(b));
    this.swivel.position.copy(this.pivot);
    this.sat = w;
    this.long = 0.75 * (1 - this.sat);
    this.hang.set(0.95, -0.3, 0).lerp(tmpH, w);
  }
}
