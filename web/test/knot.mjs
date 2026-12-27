// Close pictures of the knot: far, short cord, landing, sitting. node test/knot.mjs <folder> <name>
import { browser } from './cdp.mjs';
const [out, name] = process.argv.slice(2),
  B = await browser({ reduced: false, width: 1440, height: 900 });
await B.open('http://localhost:5996/app?demo');
await B.until('window.L&&document.querySelector(".sky.ready")', 'scene', 20000);
await B.ev(`L.stop();document.querySelector('#out').hidden=true;await new Promise(r=>setTimeout(r,200))`);
for (const [n, reach, perch, sec] of [
  ['far', 1, 0, 8],
  ['near', 0.02, 0, 7],
  ['land', 0.5, 1, 2.6],
  ['sit', 0.5, 1, 4],
]) {
  await B.ev(
    `L.S.reach=${reach};L.S.perch=!!${perch};const R=L.r.render;L.r.render=()=>{};for(let i=0;i<${sec}*30;i++)L.frame(0,1/30);L.r.render=R;const c=L.cam,k=L.k,W=innerWidth*0+document.querySelector('#sky').clientWidth,H=document.querySelector('#sky').clientHeight,x=(k.A0.x/k.hw+1)/2*W,y=(1-k.A0.y/k.hh)/2*H,s=.17;c.setViewOffset(W,H,x-W*s*.5,y-H*s*.55,W*s,H*s);c.updateProjectionMatrix();L.frame(0,1/60);c.clearViewOffset()`
  );
  await B.shot(`${out}/k-${name}-${n}.jpg`);
}
console.log(B.errors);
await B.close();
