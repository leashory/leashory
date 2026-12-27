// Pictures of every screen at several sizes, and a check for anything wider than the page. node test/look.mjs <folder>
import { browser, wait } from './cdp.mjs';
const out = process.argv[2],
  B = await browser({ reduced: true });
for (const [w, h] of [
  [1440, 900],
  [1366, 650],
  [1024, 768],
  [390, 844],
  [320, 640],
]) {
  await B.size(w, h, w < 700);
  await B.open('http://localhost:5996/app?demo');
  await B.click('Start over');
  await wait(1200);
  const V = [
    ['list', ''],
    ['detail', `document.querySelector('.leash').click()`],
    ['limits', `[...document.querySelectorAll('.btn')].find(b=>b.textContent==='Change this leash').click()`],
    ['sheet', `A.E.m.s.frozen=true;A.render();document.querySelector('#freeze').click()`],
    [
      'money',
      `document.querySelector('dialog').close();document.querySelectorAll('#tabs button')[1].click()`,
    ],
    ['keys', `document.querySelectorAll('#tabs button')[2].click()`],
    ['history', `document.querySelectorAll('#tabs button')[3].click()`],
  ];
  for (const [n, x] of V) {
    await B.ev(x);
    await wait(250);
    const o = await B.ev(
      `const W=document.documentElement.clientWidth,p=document.querySelector('#panel');return {x:document.documentElement.scrollWidth-W,p:p.scrollWidth-p.clientWidth,small:[...document.querySelectorAll('button,select,input')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.height<30}).map(e=>e.textContent||e.type).slice(0,4),wide:[...document.querySelectorAll('main *,dialog *,header *')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&(r.right>W+1||r.left<-1)&&!e.closest('svg')}).map(e=>e.tagName+'.'+e.className).slice(0,4)}`
    );
    if (o.x > 0 || o.p > 0 || o.wide.length || o.small.length) console.log(w, n, JSON.stringify(o));
    await B.shot(`${out}/${w}-${n}.jpg`);
  }
}
console.log('errors', B.errors);
await B.close();
