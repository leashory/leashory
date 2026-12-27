// Every page: no errors, nothing wider than the screen, every link and anchor leads somewhere, the search works. node test/site.mjs [folder for pictures] [base]
import fs from 'node:fs';
import path from 'node:path';
import { browser, wait } from './cdp.mjs';
const dir = process.argv[2],
  base = process.argv[3] || 'http://localhost:5996',
  bad = [],
  seen = new Map(),
  todo = ['/', '/app?demo', '/404.html'],
  B = await browser({ width: 1440, height: 900 }),
  go = async (u) => {
    await B.send('Page.navigate', { url: base + u });
    await B.until(`location.pathname===${JSON.stringify(u.split('?')[0])}&&document.readyState==="complete"`);
    await wait(120);
  },
  wants = [];
while (todo.length) {
  const u = todo.shift(),
    p = u.split('?')[0];
  if (seen.has(p)) continue;
  await go(u);
  const r = await B.ev(
    `return {ids:[...document.querySelectorAll('[id]')].map(e=>e.id),links:[...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href')),h1:document.querySelectorAll('h1').length,title:document.title,desc:!!document.querySelector('meta[name=description]')?.content,left:document.body.innerText.includes('{{')||document.body.innerText.includes('undefined')}`
  );
  seen.set(p, r);
  if (r.h1 !== 1 && p !== '/app') bad.push(`${p}: ${r.h1} h1`);
  if (r.left) bad.push(p + ': unfilled text');
  if (!r.desc && p !== '/404.html' && p !== '/app') bad.push(p + ': no description');
  for (const l of r.links) {
    if (/^(https?:|blob:)/.test(l)) continue;
    const x = new URL(l, base + p);
    wants.push([p, x.pathname, x.hash.slice(1)]);
    if (/\.\w+$/.test(x.pathname)) {
      if (!seen.has(x.pathname)) {
        const s = (await fetch(base + x.pathname)).status;
        seen.set(x.pathname, { ids: [] });
        if (s !== 200) bad.push(`${p}: ${l} gives ${s}`);
      }
    } else if (!seen.has(x.pathname)) {
      if ((await fetch(base + x.pathname)).status !== 200) {
        bad.push(`${p}: ${l} is missing`);
        seen.set(x.pathname, { ids: [] });
      } else todo.push(x.pathname + x.search);
    }
  }
}
for (const [p, to, h] of wants)
  if (h && !['top', 'far'].includes(h) && !seen.get(to).ids.includes(h)) bad.push(`${p}: no #${h} on ${to}`);
const pages = [...seen.keys()].filter((p) => p.startsWith('/docs') || p === '/proof');
for (const w of [1440, 390, 320]) {
  await B.size(w, w > 700 ? 900 : 844, w < 700);
  for (const p of pages) {
    await go(p);
    const o = await B.ev(
      `const d=document.documentElement;return d.scrollWidth>innerWidth?d.scrollWidth+' '+[...document.querySelectorAll('main *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1&&!e.closest('.wide,pre,.title')).slice(0,3).map(e=>e.tagName+'.'+e.className).join():''`
    );
    if (o) bad.push(`${p} at ${w}: ${o}`);
    if (dir && w !== 320) {
      const h = await B.ev('return document.documentElement.scrollHeight');
      const s = await B.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 70,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: w, height: Math.min(h, 7000), scale: w > 700 ? 0.6 : 0.8 },
      });
      fs.writeFileSync(
        path.join(dir, `p-${w}-${p.slice(1).replace(/\W/g, '-')}.jpg`),
        Buffer.from(s.data, 'base64')
      );
    }
  }
}
await B.size(1440, 900);
await go('/docs');
for (const [q, want] of [
  ['midnight', 'Leashes'],
  ['guard', 'Watch and guard'],
  ['OverDaily', 'Refusals'],
  ['zzzz', 'Nothing found'],
]) {
  await B.ev(
    `const q=document.querySelector('#q');q.focus();q.value=${JSON.stringify(
      q
    )};q.dispatchEvent(new Event('input'))`
  );
  await B.until(
    `document.querySelector('#found').innerText.includes(${JSON.stringify(want)})`,
    'search ' + q,
    4000
  ).catch((e) => bad.push(e.message.slice(0, 60)));
}
await go('/docs/costs');
await B.until(
  `document.querySelector('thead th:last-child').textContent.includes('right now')`,
  'live fee',
  9000
).catch(() => bad.push('no live fee'));
bad.push(...B.errors);
if (bad.length && process.env.CI) console.log('::error::' + [...new Set(bad)].join('%0A').slice(0, 900));
console.log(
  bad.length ? 'PROBLEMS\n' + [...new Set(bad)].join('\n').slice(0, 3000) : 'all fine',
  `${seen.size} addresses, ${wants.length} links, ${pages.length} pages at three widths`
);
process.exitCode = bad.length ? 1 : 0;
await B.close();
process.exit();
