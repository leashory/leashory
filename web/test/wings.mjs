// Draws only the falcon and counts its pixels behind the words of the first screen and the top bar. node test/wings.mjs [width height ...]
import { browser, wait } from './cdp.mjs';
const sizes = process.argv.slice(2).map(Number);
if (!sizes.length)
  sizes.push(320, 568, 360, 640, 375, 667, 375, 812, 412, 915, 768, 1024, 1024, 768, 1440, 860, 1920, 1080);
let bad = 0;
for (let i = 0; i < sizes.length; i += 2) {
  const [w, h] = sizes.slice(i, i + 2),
    B = await browser({ width: w, height: h, mobile: w < 700, reduced: false });
  await B.send('Page.navigate', { url: 'http://localhost:5996/' });
  await B.until('window.L&&document.fonts.status==="loaded"', 'scene', 20000);
  await wait(1500);
  const r =
    await B.ev(`window.requestAnimationFrame=()=>0;await new Promise(r=>setTimeout(r,100));const R=L.r.render,step=(n)=>{for(let i=0;i<n;i++)L.frame(0,1/30)},gl=L.r.domElement,c=document.createElement('canvas'),W=c.width=innerWidth>>1,H=c.height=innerHeight>>1,x=c.getContext('2d',{willReadFrequently:true}),out={};let top=1e9,left=1e9,right=0,low=0;
const boxes=()=>[...document.querySelectorAll('.top b,.top a,.rail .mark,.hero h1,.hero p,.act a,.side>*')].flatMap(e=>{const g=document.createRange();g.selectNodeContents(e);if(e.matches('h1'))g.setEnd(e.lastChild,e.lastChild.length-1)/* above the full stop there is only sky */;return[...(e.matches('a,.card,.coin')?e:g).getClientRects()].map(b=>[(e.textContent.trim()||'logo').slice(0,18),b.left/2,b.top/2,b.right/2,b.bottom/2])});
const look=()=>{const off=L.sc.children.filter(o=>o.visible&&!o.isLight&&o!==L.G);off.forEach(o=>o.visible=false);R.call(L.r,L.sc,L.cam);x.clearRect(0,0,W,H);x.drawImage(gl,0,0,W,H);off.forEach(o=>o.visible=true);const d=x.getImageData(0,0,W,H).data,B=boxes();for(let y=0;y<H;y++)for(let i=0;i<W;i++)if(d[(y*W+i)*4+3]>90){top=Math.min(top,y);low=Math.max(low,y);left=Math.min(left,i);right=Math.max(right,i);for(const b of B)if(i>=b[1]&&i<=b[3]&&y>=b[2]&&y<=b[4])out[b[0]]=(out[b[0]]||0)+1}};
const len=v=>{const r=document.querySelector('.card input');r.value=100*v;r.dispatchEvent(new Event('input',{bubbles:true}))};L.r.render=()=>{};step(60);for(const v of [.62,0,1]){len(v);step(90);for(let k=0;k<70;k++){step(3);look()}}return{out,box:[left*2,top*2,right*2,low*2]}`);
  const hit = Object.entries(r.out).filter(([, n]) => n > 210 * 5);
  /* the tip of a feather in passing is fine */ if (hit.length) bad = 1;
  console.log(
    `${w}x${h} falcon ${r.box.join(',')}`,
    hit.length ? hit.map(([k, n]) => `OVER "${k}" ${n}`).join('; ') : 'clear'
  );
  await B.close();
}
process.exit(bad);
