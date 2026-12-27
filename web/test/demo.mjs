// Clicks through the whole demo in a real browser. node test/demo.mjs [width height]
import { browser, wait } from './cdp.mjs';
const [w = 1280, h = 860] = process.argv.slice(2).map(Number),
  B = await browser({ width: w, height: h, mobile: w < 700 }),
  { click, fill, has, ev, until } = B;
let n = 0;
const ok = (t) => {
    n++;
    console.log('ok', t);
  },
  eq = async (x, v, t) => {
    let g;
    for (let i = 0; i < 40; i++) {
      g = await ev(`return String(${x})`);
      if (g === String(v)) break;
      await wait(50);
    }
    if (String(g) !== String(v)) throw new Error(`${t}: got ${g}, want ${v}`);
    ok(t);
  },
  S = 'A.E.s',
  two = async () => {
    await click('Sign with the key');
    await click('Confirm with the wallet');
    await until('!document.querySelector("dialog[open]")');
  },
  back = () => click('All leashes');
try {
  await B.open('http://localhost:5996/app?demo');
  await eq(`${S}.leashes.length`, 2, 'a ready vault with two leashes');
  await click('Set a leash');
  await click('Next');
  await has('not a valid address');
  await click('Fill in a sample agent');
  await click('Next');
  await fill('Each payment', '0.01');
  await fill('Each day', '0.005');
  await fill('In total', '0.02');
  await click('Next');
  await has('One payment can’t be more');
  await fill('Each payment', '0,002');
  await click('Next');
  await has('Use a dot');
  await fill('Each payment', '0.002');
  await click('Next');
  await click('Next');
  await has('Add at least one place');
  await click('Add Data shop');
  await click('Next');
  await click('7 days');
  await click('Next');
  await has('Two keys are needed');
  await click('Set the leash');
  await eq(
    `[...document.querySelectorAll('dialog .btn')].map(b=>b.disabled)`,
    'false,true',
    'the wallet can only confirm after the key signed'
  );
  await two();
  await eq(`${S}.leashes.length`, 3, 'a new leash through both keys');
  await click('Pay as the agent');
  await has('Paid');
  await click('Pay too much');
  await has('Refused: OverPayment');
  await fill('Pay to', 'A stranger');
  await click('Pay as the agent');
  await has('Refused: NotAllowed');
  await fill('Pay to', 'Data shop');
  await fill('Amount', '0.002');
  await click('Pay as the agent');
  await until(`${S}.leashes[2].spent==3n*10n**15n`);
  await click('Pay as the agent');
  await until(`${S}.leashes[2].spent==5n*10n**15n`);
  await click('Pay as the agent');
  await has('Refused: OverDaily');
  await has('Done for today');
  ok('good payments pass, bad ones are refused with a reason');
  await click('Next day');
  await click('Pay as the agent');
  await has('Paid');
  ok('the next UTC day opens a new allowance');
  await click('Change this leash');
  await fill('Each payment', '0.001');
  await click('Next');
  await click('Next');
  await click('Next');
  await has('One key is enough');
  await click('Change the leash');
  await click('Confirm');
  await eq(`${S}.leashes[2].perPayment`, 10n ** 15n, 'tightening with one key');
  await click('Change this leash');
  await fill('Each day', '0.006');
  await click('Next');
  await click('Next');
  await click('Next');
  await has('Two keys are needed');
  await click('Change the leash');
  await two();
  await eq(`${S}.leashes[2].perDay`, 6n * 10n ** 15n, 'loosening with two keys');
  await click('Freeze');
  await until(`${S}.frozen`);
  await click('Pay as the agent');
  await has('Refused: IsFrozen');
  await click('Let them pay again');
  await two();
  await eq(`${S}.frozen`, false, 'freeze with one key, let go with two');
  await click('Remove Data shop');
  await click('Confirm');
  await has('Nobody.');
  await has('Data shop was removed');
  await click('End it for good');
  await click('Confirm');
  await eq(`${S}.leashes[2].revoked`, true, 'remove a place, end a leash');
  await back();
  await click('Money');
  await fill('Amount', '1');
  await click('Add to the vault');
  await has('deposit limit');
  await fill('Amount', '0.');
  await ev('A.render()');
  for (const c of '01') await B.send('Input.dispatchKeyEvent', { type: 'keyDown', text: c, key: c });
  if ((await ev(`return document.activeElement.value`)) !== '0.01')
    throw new Error('a redraw moved the caret');
  ok('a redraw while typing leaves the caret alone');
  await fill('Amount', '0.01');
  const b0 = BigInt(await ev(`return String(${S}.eth)`));
  await click('Add to the vault');
  await until(`${S}.eth==${b0 + 10n ** 16n}n`);
  await click('Use the owner wallet');
  await fill('Amount', '0.02', 1);
  await click('Take out');
  await two();
  await eq(`${S}.eth`, b0 - 10n ** 16n, 'add and take out money');
  await click('Keys');
  const k0 = await ev(`return ${S}.keyHash`);
  await click('Replace the key');
  await click('Make the key');
  await click('Switch to the new key');
  await two();
  await until(`${S}.keyHash!=='${k0}'`);
  ok('the key was replaced');
  await fill('Act as', 'backup wallet');
  await has('Lost the wallet or the key?');
  await click('Make the key');
  await click('Start the recovery');
  await two();
  await has('You are taking this vault over');
  await fill('Act as', 'owner wallet');
  await has('Someone is taking this vault over');
  await click('Stop the recovery');
  await until(`!${S}.recoveryReadyAt`);
  ok('the owner stops a recovery with one key');
  await fill('Act as', 'backup wallet');
  await click('Make the key');
  await click('Start the recovery');
  await two();
  await eq(
    `[...document.querySelectorAll('#notes .btn')].map(b=>b.textContent+b.disabled)`,
    'Finish the recoverytrue',
    'it can not finish early'
  );
  await click('Skip 14 days');
  await click('Finish the recovery');
  await until(`${S}.frozen&&A.E.me===${S}.owner`);
  ok('after 14 days the backup wallet owns the vault, frozen');
  await click('Use another wallet');
  await click('Offer the vault');
  await two();
  await fill('Act as', 'another wallet');
  await click('Accept the vault');
  await until(`A.E.me===${S}.owner`);
  ok('a new owner accepted');
  await click('History');
  await has('Recovery started');
  await has('Money taken out');
  ok('history lists it');
  const len = await ev('return A.E.log.length');
  await B.open('http://localhost:5996/app?demo');
  await eq('A.E.log.length', len, 'a reload keeps the demo');
  await click('Open one yourself');
  await click('Make the key');
  await click('Register the key');
  await click('Open the vault');
  await has('Your vault is open');
  await fill('Amount', '0.05');
  await click('Add to the vault');
  await click('Leashes');
  await has('Set the first leash');
  ok('opened a vault from nothing');
  await click('Start over');
  await eq(`${S}.leashes.length`, 2, 'start over');
  if (B.errors.length) throw new Error('console: ' + B.errors.join('\n'));
  console.log(`${n} checks passed at ${w}x${h}`);
} catch (e) {
  if (process.env.CI) console.log('::error::' + String(e.message).slice(0, 900).replace(/\n/g, '%0A'));
  console.log('FAILED', e.message, B.errors.slice(0, 5));
  process.exitCode = 1;
}
await B.close();
