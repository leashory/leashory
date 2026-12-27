// The Watch tab, the guard, the ERC-8004 lookup and the spreadsheet, in the demo. node test/watch.mjs [width height]
import { browser, wait } from './cdp.mjs';
import os from 'node:os';
const OUT = process.argv[4] || os.tmpdir();
const [w = 1280, h = 860] = process.argv.slice(2).map(Number),
  B = await browser({ width: w, height: h, mobile: w < 700 }),
  { click, fill, has, ev, until } = B;
let n = 0;
const ok = (t) => {
    n++;
    console.log('ok', t);
  },
  S = 'A.E.s',
  two = async () => {
    await click('Sign with the key');
    await click('Confirm with the wallet');
    await until('!document.querySelector("dialog[open]")');
  },
  tab = (t) =>
    ev(`[...document.querySelectorAll('#tabs button')].find(b=>b.textContent.startsWith('${t}')).click()`);
try {
  await B.open('http://localhost:5996/app?demo');
  await until(`A.E.s&&document.querySelectorAll('#tabs button').length===5`);
  await tab('Watch');
  await has('Guard');
  await B.shot(`${OUT}/watch-${w}.jpg`);
  await click('Set the guard');
  await has('not a valid address');
  await click('Use the sample guard');
  await click('Set the guard');
  await two();
  await until(`${S}.guard!=='0x0000000000000000000000000000000000000000'`);
  await has('The guard was set to Guard');
  ok('set a guard with both keys, and it shows up as a signal');
  await fill('Act as', 'guard');
  await has('You are the guard of this vault');
  await click('Freeze');
  await until(`${S}.frozen`);
  if (!(await ev(`return document.querySelector('#freeze').hidden`)))
    throw new Error('a guard must not be offered to let go');
  ok('the guard freezes and can not let go');
  await fill('Act as', 'owner wallet');
  await click('Let them pay again');
  await two();
  await until(`!${S}.frozen`);
  await ev(`A.E.skip(86400);A.render()`);
  await tab('Leashes');
  await ev(`document.querySelector('.leash').click()`);
  await fill('Amount', '0.0001');
  for (let i = 1; i <= 5; i++) {
    await click('Pay as the agent');
    await until(`A.E.log.filter(x=>x.name==='Paid').length===${5 + i}`);
  }
  await until(`${S}.frozen`);
  await click('Pay as the agent');
  await has('Refused: IsFrozen');
  ok('five quick payments: the guard freezes the vault');
  await tab('Watch');
  await has('is paying fast');
  await has('5 payments within 10 minutes');
  await B.shot(`${OUT}/watch2-${w}.jpg`);
  await click('Let them pay again');
  await two();
  await until(`!${S}.frozen`);
  await wait(300);
  if (await ev(`return ${S}.frozen`)) throw new Error('froze again');
  ok('the owner lets go, and it stays that way');
  await click('Remove it');
  await two();
  await until(`${S}.guard==='0x0000000000000000000000000000000000000000'`);
  ok('the guard is removed');
  await tab('Leashes');
  await ev(`document.querySelector('.back')?.click()`);
  await click('Set a leash');
  await click('Find it by its ERC-8004 number');
  await fill('Agent number', 'x');
  await click('Look it up');
  await has('Enter the number');
  await fill('Agent number', '8');
  await click('Look it up');
  await has('knows one agent');
  await fill('Agent number', '7');
  await click('Look it up');
  await has('Anyone can register any name');
  await B.shot(`${OUT}/agent-${w}.jpg`);
  await click('Next');
  await has('How long is the cord?');
  await until(`A.S.draft.agent.length===42`);
  ok('an agent found by its number');
  await click('Back');
  await click('Cancel');
  await tab('History');
  await ev(
    `window.__b=null;const o=URL.createObjectURL;URL.createObjectURL=(b)=>{b.text().then(t=>window.__b=t);return o(b)}`
  );
  await click('Save as a spreadsheet');
  await until('window.__b');
  const csv = await ev('return window.__b'),
    rows = csv.trim().split('\r\n');
  if (
    rows.length !== 1 + (await ev('return A.E.log.length')) ||
    !/^\ufeff?"Time \(UTC\)","What"/.test(csv) ||
    !rows.some((r) => r.includes('"Paid","1"') && r.includes('"-0.0001","ETH"'))
  )
    throw new Error(csv.slice(0, 600));
  ok('the history as a spreadsheet');
  const wide = await ev('return document.documentElement.scrollWidth-innerWidth');
  if (wide > 0) throw new Error('scrolls sideways by ' + wide);
  console.log(`${n} checks passed at ${w}x${h}`, JSON.stringify(B.errors || []));
} catch (e) {
  if (process.env.CI) console.log('::error::' + String(e.message).slice(0, 900).replace(/\n/g, '%0A'));
  console.log('FAILED', e.message);
  process.exitCode = 1;
}
await B.close?.();
process.exit();
