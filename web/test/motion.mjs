// Steps the falcon frame by frame through take-off, short and long cord, a refused payment and landing. node test/motion.mjs <folder>
import { browser, wait } from './cdp.mjs';
const out = process.argv[2],
  B = await browser({ reduced: false });
for (const [w, h] of [
  [1440, 900],
  [1024, 768],
  [390, 844],
  [320, 640],
]) {
  await B.size(w, h, w < 700);
  await B.open('http://localhost:5996/app?demo');
  await B.until('window.L&&document.querySelector(".sky.ready")', 'scene', 20000);
  const r =
    await B.ev(`L.stop();await new Promise(r=>setTimeout(r,200));const S=L.S,dt=1/30,R=L.r.render;L.r.render=()=>{};let prev=null,t=0;const o={hit:0,deep:0,jump:0,loose:0,off:0,out:0,frames:0,vmax:0};let bp=null;
   const run=(sec,reach,perch)=>{S.reach=reach;S.perch=perch;for(let i=0;i<sec/dt;i++){L.frame(0,dt);o.frames++;const p=L.rope.r,k=L.k,q=p.map(v=>v.clone());
    for(let i=1;i<66;i++)for(const s of L.sil)if(s.r&&Math.hypot(p[i].x-s.x,p[i].y-s.y)<s.r-.02){o.hit++;o.deep=Math.max(o.deep,s.r-Math.hypot(p[i].x-s.x,p[i].y-s.y))}
    o.loose=Math.max(o.loose,p[0].distanceTo(k.A0),p[69].distanceTo(k.B0));for(let i=1;i<70;i++)o.off=Math.max(o.off,p[i].distanceTo(p[i-1]));for(const v of p)if(Math.abs(v.x)>k.hw||Math.abs(v.y)>k.hh)o.out++;
    if(prev&&t>5)o.jump=Math.max(o.jump,...q.map((v,i)=>v.distanceTo(prev[i])));prev=q;const g=L.bird.group.position.clone();if(bp&&t>5)o.vmax=Math.max(o.vmax,g.distanceTo(bp)/dt);bp=g;if(L.knot.g.visible===false)o.loose=9;t++}};
   run(6,.75,false);run(5,.1,false);run(6,1,false);run(6,1,true);run(3,1,true);run(6,.3,false);run(6,.3,true);run(6,.02,false);L.r.render=R;for(const k in o)o[k]=+(+o[k]).toFixed(3);return JSON.stringify(o)`);
  console.log(w, h, r);
  for (const [n, reach, perch, sec] of [
    ['far', 1, false, 7],
    ['near', 0.02, false, 7],
    ['mid', 0.5, false, 6],
    ['land1', 0.5, true, 1.6],
    ['land2', 0.5, true, 1.2],
    ['sit', 0.5, true, 4],
  ]) {
    await B.ev(
      `L.S.reach=${reach};L.S.perch=${perch};const R=L.r.render;L.r.render=()=>{};for(let i=0;i<${sec}*30;i++)L.frame(0,1/30);L.r.render=R;L.frame(0,1/60)`
    );
    await B.shot(`${out}/m${w}-${n}.jpg`);
  }
}
// the picture for browsers without WebGL
if (process.argv[3]) {
  await B.size(1440, 900);
  await B.open('http://localhost:5996/app?demo');
  await B.until('document.querySelector(".sky.ready")', 'scene');
  const d = await B.ev(
    `L.stop();await new Promise(r=>setTimeout(r,200));const R=L.r.render;L.r.render=()=>{};for(let i=0;i<240;i++)L.frame(0,1/30);L.r.render=R;L.frame(0,1/60);return document.querySelector('#gl').toDataURL('image/webp',.86)`
  );
  (await import('node:fs')).writeFileSync(process.argv[3], Buffer.from(d.split(',')[1], 'base64'));
}
console.log('errors', B.errors);
await B.close();
