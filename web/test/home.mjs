// Scrolls the home page like a reader and looks for the cord or the falcon running through words. node test/home.mjs [width height] [folder for pictures]
import { browser, wait } from './cdp.mjs';
const [w = 1440, h = 860] = process.argv.slice(2, 4).map(Number),
  out = process.argv[4],
  B = await browser({ width: w, height: h, mobile: w < 700, reduced: false });
await B.send('Page.navigate', { url: 'http://localhost:5996/' });
await B.until('window.L&&document.fonts.status==="loaded"', 'scene', 20000);
await wait(2500);
await B.ev(`window.words=()=>{const l=[];for(const e of document.querySelectorAll('h1,h2,main p,.act a,.tabs button,.hands b,.hands span,.btn')){let o=1;for(let q=e;q;q=q.parentElement)o*=+getComputedStyle(q).opacity;if(o<.3)continue;const r=document.createRange();r.selectNodeContents(e);for(const b of r.getClientRects())if(b.width>4&&b.bottom>0&&b.top<innerHeight)l.push([b.left,b.top+b.height*.18,b.right,b.bottom-b.height*.18,e.textContent.trim().slice(0,24)])}return l};
window.look=()=>{const W=innerWidth,H=innerHeight,v=new L.T.Vector3(),px=(p)=>{v.copy(p).project(L.cam);return[(v.x+1)/2*W,(1-v.y)/2*H]},T=words(),hit={};const pt=(x,y,k,r)=>{for(const t of T)if(x>t[0]-r&&x<t[2]+r&&y>t[1]-r&&y<t[3]+r){const n=k+' over "'+t[4]+'"';hit[n]=(hit[n]||0)+1}};for(const p of L.rope.r){const[x,y]=px(p);pt(x,y,'cord',2)}for(const e of document.querySelectorAll('.card,.coin,table,.proof footer')){const b=e.getBoundingClientRect();if(b.bottom<0||b.top>H)continue;for(const p of L.rope.r){const[x,y]=px(p);if(y>0&&y<H&&x<W&&x>b.left-3&&x<b.right+3&&y>b.top-3&&y<b.bottom+3){const n='cord behind panel '+(e.className||e.tagName);hit[n]=(hit[n]||0)+1}}}const u=H/2/(10*Math.tan(Math.PI/12));for(const s of L.sil)if(s.r){v.set(s.x,s.y,0);const[x,y]=px(v.clone());pt(x,y,'falcon',s.r*u*.6)}return hit}`);
// The frames are counted, not waited for: 30 to a second, at the pace of someone reading, down and back up.
const r =
  await B.ev(`window.requestAnimationFrame=()=>0;await new Promise(r=>setTimeout(r,100));const R=L.r.render,step=(n)=>{for(let i=0;i<n;i++)L.frame(0,1/30)},f={};L.r.render=()=>{};
const see=(k)=>{for(const[t,c]of Object.entries(look())){const q=f[k+': '+t]=f[k+': '+t]||[0,0,scrollY,scrollY];q[0]++;q[1]=Math.max(q[1],c);q[2]=Math.min(q[2],scrollY);q[3]=Math.max(q[3],scrollY)}};
const len=(v)=>{const r=document.querySelector('.card input');r.value=+r.min+(r.max-r.min)*v;r.dispatchEvent(new Event('input',{bubbles:true}))};
for(const v of [0,1,.5]){len(v);step(120);for(let i=0;i<60;i++){step(8);see('at rest, cord '+v)}}
const H=document.documentElement.scrollHeight-innerHeight,d=innerHeight*.025;let n=0;for(let y=0;y<=H+d;y+=d){scrollTo({top:y,behavior:'instant'});step(3);see('down');n++}step(60);see('end');for(let y=H;y>-d;y-=d){scrollTo({top:Math.max(0,y),behavior:'instant'});step(3);see('up');n++}L.r.render=R;return {f,n}`);
const found = new Map(Object.entries(r.f)),
  n = r.n;
if (out) {
  const H = await B.ev('return document.documentElement.scrollHeight-innerHeight');
  let p = 0;
  for (let y = 0; y <= H + 1; y += H / 23) {
    await B.ev(
      `const R=L.r.render;L.r.render=()=>{};for(let i=0;i<=20;i++){scrollTo({top:${y}-${
        H / 23
      }*(1-i/20),behavior:'instant'});for(let k=0;k<3;k++)L.frame(0,1/30)}L.r.render=R;L.frame(0,1/60)`
    );
    await B.shot(`${out}/s${w}-${String(p++).padStart(2, '0')}.jpg`);
  }
}
console.log(`${w}x${h}: ${n} places looked at`);
for (const [t, f] of found)
  console.log(`  ${t}: ${f[0]} times, up to ${f[1]} points, between ${f[2]} and ${f[3]}`);
if (!found.size) console.log('  nothing runs through words');
if (B.errors.length) console.log(B.errors);
process.exitCode = [...found.values()].some((f) => f[0] > 2) ? 1 : 0;
await B.close();
process.exit();
