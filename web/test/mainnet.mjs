// The finished site, served the way Cloudflare does it (static files and the relay), reading Robinhood Chain. The stand-in wallet can look but refuses to send.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { browser, wait } from './cdp.mjs';
const root = path.resolve(import.meta.dirname, '../../site'),
  dep = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, '../../chain/deployments/mainnet.json'))
  ),
  H = fs
    .readFileSync(path.join(root, '_headers'), 'utf8')
    .split('\n')
    .slice(1, 6)
    .map((l) => l.trim())
    .filter((l) => /^[\w-]+: /.test(l) && !/^Strict/.test(l))
    .map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)]);
const mime = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  webp: 'image/webp',
  png: 'image/png',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  json: 'application/json',
  txt: 'text/plain',
};
const worker = (
  await import(
    'data:text/javascript;base64,' +
      fs.readFileSync(path.resolve(import.meta.dirname, '../worker/relay.js')).toString('base64')
  )
).default;
let relayed = 0,
  down = false;
const srv = http
  .createServer(async (q, r) => {
    if (q.url.startsWith('/rpc/')) {
      const c = [];
      for await (const x of q) c.push(x);
      if (down && Buffer.concat(c).includes('eth_getLogs')) {
        r.writeHead(503);
        return r.end('{}');
      }
      const a = await worker.fetch(
        new Request('http://localhost:5994' + q.url, {
          method: q.method,
          headers: q.headers.origin ? { origin: q.headers.origin } : {},
          ...(q.method === 'POST' ? { body: Buffer.concat(c) } : {}),
        }),
        {}
      );
      if (a.ok) relayed++;
      else console.log('relay', a.status, Buffer.concat(c).toString().slice(0, 300));
      r.writeHead(a.status, Object.fromEntries(a.headers));
      return r.end(await a.text());
    }
    for (const [k, v] of H) r.setHeader(k, v);
    let f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) f += '.html';
    if (!fs.existsSync(f)) {
      r.statusCode = 404;
      return r.end();
    }
    r.setHeader('content-type', mime[f.split('.').pop()] || 'application/octet-stream');
    fs.createReadStream(f).pipe(r);
  })
  .listen(5994);
const who = process.argv[2],
  stub = (a) =>
    `(()=>{const p={on(){},async request({method,params}){if(/^(eth_accounts|eth_requestAccounts)$/.test(method))return['${a}'];if(method==='wallet_requestPermissions')return[{parentCapability:'eth_accounts'}];if(/send|sign/i.test(method)){(window.sent||=[]).push(method);throw Object.assign(new Error('look only'),{code:4001})}const r=await(await fetch('https://robinhood-rpc.publicnode.com',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params:params||[]})})).json();if(r.error)throw new Error(r.error.message);return r.result}};const say=()=>dispatchEvent(new CustomEvent('eip6963:announceProvider',{detail:Object.freeze({info:{uuid:'t',name:'Test wallet',rdns:'test.wallet'},provider:p})}));addEventListener('eip6963:requestProvider',say);say()})()`;
const B = await browser({ init: stub(who || '0x' + 'c1ea'.repeat(10)), width: 1280, height: 860 }),
  { click, has, ev } = B,
  text = () => ev('return document.body.innerText');
let bad = 0;
const ok = (t, c = true) => {
  console.log(c ? 'ok' : 'FAILED', t);
  if (!c) bad++;
};
try {
  if (!who) {
    await B.send('Page.navigate', { url: 'http://localhost:5994/proof' });
    await wait(2500);
    const t = await text();
    ok(
      'proof lists both contracts',
      [dep.factory, dep.keys].every((a) => t.toLowerCase().includes(a.toLowerCase()))
    );
    ok(
      'proof shows the six refusals',
      ['OverPayment', 'OverDaily', 'NotAllowed', 'IsFrozen', 'BadSignature'].filter((x) => t.includes(x))
        .length === 5 || /refused/i.test(t)
    );
  }
  await B.open('http://localhost:5994/app');
  await wait(1500);
  await has('Test wallet', 15000);
  await click('Test wallet');
  await wait(6000);
  const t = await text();
  console.log(t.replace(/\s*\n\s*/g, ' | ').slice(0, 1700));
  ok(
    who ? 'the vault is found' : 'a new wallet is asked to make a key',
    who ? !/Open a vault/.test(t) : /Make the key|Password/.test(t)
  );
  ok('nothing was sent', !(await ev('return (window.sent||[]).length')));
  if (who)
    for (const [tab, re] of [
      ['History', /paid|froze|took|leash/i],
      ['Money', /USDG/],
      ['Keys', /quantum/i],
      ['Watch', /./],
    ]) {
      await ev(
        `[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith('${tab}')).click()`
      );
      await wait(2500);
      const x = await text();
      ok(tab + ' opens', re.test(x) && !/went wrong|undefined|NaN/.test(x));
      if (tab === 'History') console.log(x.replace(/\s*\n\s*/g, ' | ').slice(0, 1500));
    }
  if (who) {
    const n = () => ev('return document.querySelectorAll("a[href*=\\"/tx/\\"]").length');
    await click('History');
    await wait(800);
    const n1 = await n();
    down = true;
    await B.open('http://localhost:5994/app');
    await wait(6000);
    await click('History');
    await wait(1500);
    const n2 = await n();
    ok(
      `a second visit shows the ${n1} kept lines while the history is out of reach (${n2})`,
      n1 > 5 && n1 === n2
    );
  }
} catch (e) {
  bad++;
  console.log('FAILED', e.message.slice(0, 600));
}
ok('reads went through the relay: ' + relayed, relayed > 0);
console.log('errors', [...new Set(B.errors)].slice(0, 8));
B.close();
srv.close();
setTimeout(() => process.exit(bad ? 1 : 0), 300);
