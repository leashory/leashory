// Scrolls the home page like a reader and looks for the cord or the falcon running through words. node test/home.mjs [width height] [folder for pictures]
import { browser, wait } from './cdp.mjs';
const [w = 1440, h = 860] = process.argv.slice(2, 4).map(Number),
  out = process.argv[4],
  B = await browser({ width: w, height: h, mobile: w < 700, reduced: false });
await B.send('Page.navigate', { url: 'http://localhost:5996/' });
await B.until('window.L&&document.fonts.status==="loaded"', 'scene', 20000);
await wait(2500);
await B.ev(`window.words=()=>{const l=[];for(const e of document.querySelectorAll('h1,h2,main p,.act a,.tabs button,.hands b,.hands span,.btn')){let o=1;for(let q=e;q;q=q.parentElement)o*=+getComputedStyle(q).opacity;if(o<.3)continue;const r=document.createRange();r.selectNodeContents(e);for(const b of r.getClientRects())if(b.width>4&&b.bottom>0&&b.top<innerHeight)l.push([b.left,b.top+b.height*.18,b.right,b.bottom-b.height*.18,e.textContent.trim().slice(0,24)])}return l};
window.look=()=>{const W=innerWidth,H=innerHeight,v=new L.T.Vector3(),px=(p)=>{v.copy(p).project(L.cam);return[(v.x+1)/2*W,(1-v.y)/2*H]},T=words(),hit={};const pt=(x,y,k,r)=>{for(const t of T)if(x>t[0]-r&&x<t[2]+r&&y>t[1]-r&&y<t[3]+r){const n=k+' over "'+t[4]+'"';hit[n]=(hit[n]||0)+1}};for(const p of L.rope.r){const[x,y]=px(p);pt(x,y,'cord',2)}const u=H/2/(10*Math.tan(Math.PI/12));for(const s of L.sil)if(s.r){v.set(s.x,s.y,0);const[x,y]=px(v.clone());pt(x,y,'falcon',s.r*u*.6)}return hit}`);
const H = await B.ev('return document.documentElement.scrollHeight-innerHeight'),
  step = Math.round(h * 0.07),
  found = new Map();
let n = 0,
  pic = 0;
const at = async (y, k) => {
  n++;
  for (const [t, c] of Object.entries(await B.ev('return look()'))) {
    const f = found.get(t) || [0, 0, y, y];
    found.set(t, [f[0] + 1, Math.max(f[1], c), Math.min(f[2], y), Math.max(f[3], y)]);
  }
  if (out && k % 4 === 0) await B.shot(`${out}/s${w}-${String(pic++).padStart(2, '0')}.jpg`);
};
for (let y = 0, k = 0; y <= H; y += step, k++) {
  await B.ev(`scrollTo({top:${y},behavior:'instant'})`);
  await wait(k % 13 === 12 ? 900 : 130);
  await at(y, k);
}
await wait(1500);
await at(H, 1);
for (let y = H, k = 1; y >= 0; y -= step * 1.4, k++) {
  await B.ev(`scrollTo({top:${Math.round(y)},behavior:'instant'})`);
  await wait(110);
  await at(Math.round(y), 1);
}
console.log(`${w}x${h}: ${n} places looked at`);
for (const [t, f] of found)
  console.log(`  ${t}: ${f[0]} times, up to ${f[1]} points, between ${f[2]} and ${f[3]}`);
if (!found.size) console.log('  nothing runs through words');
if (B.errors.length) console.log(B.errors);
process.exitCode = [...found.values()].some((f) => f[0] > 1) ? 1 : 0; // seen once: a flash while racing back up await B.close(); process.exit();
