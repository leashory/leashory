// Looks for kinks in the cord and for a clip that leaves its ring, at rest, with every length of the cord, and in the landing. node test/bend.mjs [w h] [folder for pictures]
import { browser, wait } from './cdp.mjs';
import fs from 'node:fs';
const [w = 1440, h = 860] = process.argv.slice(2, 4).map(Number),
  out = process.argv[4],
  B = await browser({ width: w, height: h, mobile: w < 700, reduced: false });
await B.send('Page.navigate', { url: 'http://localhost:5996/' });
await B.until('window.L&&document.fonts.status==="loaded"', 'scene', 20000);
await wait(1500);
await B.ev(`window.requestAnimationFrame=()=>0;await new Promise(r=>setTimeout(r,100));window.R=L.r.render;L.r.render=()=>{};
window.worst={};window.see=k=>{const c=L.cord.c,r=L.cord.rad,o=worst[k]=worst[k]||{tightest:99,where:0,gap:0};
 // the bend radius over a stretch of one cord width, in cord widths
 for(let i=8;i<c.length-8;i++){let a=i,b=i;while(a>0&&c[a].distanceTo(c[i])<2*r)a--;while(b<c.length-1&&c[b].distanceTo(c[i])<2*r)b++;if(!a||b==c.length-1)continue;const u=c[i].clone().sub(c[a]).setZ(0),v=c[b].clone().sub(c[i]).setZ(0),t=u.angleTo(v),R=(u.length()+v.length())/2/Math.max(t,1e-4)/(2*r);if(R<o.tightest){o.tightest=+R.toFixed(1);o.where=+(i/(c.length-1)).toFixed(2);if(R<1.4&&!window.bad?.[k]){(window.bad||={})[k]=c.filter((_,j)=>j%8==0).map(v=>[+v.x.toFixed(2),+v.y.toFixed(2)]).slice(-14).join(' ')}}}
 o.gap=Math.max(o.gap,+L.bird.ring.position.distanceTo(L.bird.swivel.position).toFixed(4),+c[c.length-1].distanceTo(L.end()).toFixed(4))};
window.step=(n,k)=>{for(let i=0;i<n;i++){L.frame(0,1/30);if(k&&i%4==0)see(k)}}`);
const pic = async (n) => {
  if (!out) return;
  await B.ev('L.r.render=R;L.frame(0,1/60);L.r.render=()=>{}');
  for (let k = 0; k < 8; k++)
    try {
      await B.shot(`${out}/${n}.jpg`);
      break;
    } catch {
      await wait(300);
    }
};
if (out) fs.mkdirSync(out, { recursive: true });
await B.ev(`L.rope.fresh=1;step(120,'just opened')`);
await pic('open');
for (const v of [0, 50, 100]) {
  await B.ev(
    `const r=document.querySelector('#len');r.value=${v};r.dispatchEvent(new Event('input',{bubbles:true}));step(150);step(500,'hero, length ${v}')`
  );
  await pic('hero' + v);
}
const go = (q) =>
  `const e=document.querySelector('${q}');scrollTo({top:e.getBoundingClientRect().top+scrollY,behavior:'instant'});step(150);`;
await B.ev(go('.far') + `step(400,'rings')`);
await pic('rings');
await B.ev(go('.back') + `step(400,'over the hand')`);
await pic('over');
await B.ev(`document.querySelector('#fz').click();step(60,'landing')`);
await pic('land1');
await B.ev(`step(36,'landing')`);
await pic('land2');
await B.ev(`step(10,'landing')`);
await pic('land3');
await B.ev(`step(150,'landing');step(200,'on the hand')`);
await pic('sits');
await B.ev(`document.querySelector('#fz').click();step(50,'take-off')`);
await pic('off');
await B.ev(`step(120,'take-off')`);
await B.ev(go('.proof') + `step(100,'last page')`);
await pic('last');
const r = await B.ev('return worst');
let bad = 0;
for (const [k, o] of Object.entries(r)) {
  const f = o.gap > 0.002 || o.tightest < (/hero|open/.test(k) ? (w < 700 ? 1.7 : 6) : 0.85);
  bad += f;
  if (f) console.log(await B.ev(`return window.bad?.['${k}']`));
  console.log(
    `${f ? 'LOOK' : 'ok  '} ${w}x${h} ${k}: tightest bend ${o.tightest} cord widths at ${o.where}, gap ${
      o.gap
    }`
  );
}
if (B.errors.length) console.log(B.errors);
process.exitCode = bad ? 1 : 0;
await B.close();
process.exit();
