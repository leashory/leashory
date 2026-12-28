// The whole example on a test chain on this computer: the real contracts, made-up money. node examples/daily-report/try.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Wallet, parseEther } from 'ethers';
import { Leash } from '../../src/index.js';
import { chain } from '../../test/chain.mjs';
import { service } from './service.mjs';
import { buyer } from './agent.mjs';

console.log('Starting a test chain with the Leashory contracts.');
const C = await chain(8559),
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leash-report-')),
  servers = [];
const network = { ...C.network(), factory: C.factory },
  key = Wallet.createRandom(),
  shop = C.acc[3],
  thief = C.acc[5];
const serve = async (o = {}) => {
  const s = await service({ network, payTo: shop, price: '0.5', secret: 's'.repeat(32), ...o });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  servers.push(s);
  return `http://127.0.0.1:${s.address().port}/report`;
};
const noon = async () => {
  const t = (Math.floor((await C.now()) / 86400) + 1) * 86400 + 43200;
  await C.rpc('evm_setNextBlockTimestamp', [t]);
  await C.rpc('evm_mine');
};
let bad = 0;
const expect = (what, is, want) => {
  if (is !== want) {
    bad = 1;
    console.log(`  WRONG: ${what} is ${is}, not ${want}`);
  }
};
try {
  await noon();
  await C.go(C.owner.sendTransaction({ to: key.address, value: parseEther('0.02') }));
  await C.signed('newLeash', 'NEW_LEASH', [
    {
      agent: key.address,
      asset: await C.usdg.getAddress(),
      perPayment: 1000000n,
      perDay: 1500000n,
      total: 10000000n,
      expires: (await C.now()) + 7 * 86400,
    },
    [shop],
  ]);
  console.log(
    'The owner sets a leash with both keys: 1 USDG at most in one payment, 1.5 USDG a day, one shop.\n'
  );
  const leash = await Leash.open({ network, vault: C.vault, key: key.privateKey }),
    honest = await serve();
  const go = async (what, url, want) => {
    const { buy } = buyer({ leash, url, file: path.join(dir, 'order.json') });
    let code = 'bought';
    try {
      const b = await buy();
      console.log(`${what}\n  Paid ${b.price} ${b.asset}. Got: block ${b.report.block}, ${b.report.time}`);
    } catch (e) {
      if (!e.refused) throw e;
      code = e.code;
      console.log(`${what}\n  Refused: ${e.code}. ${e.message}`);
    }
    expect('the answer', code, want);
  };
  for (const n of ['first', 'second', 'third']) await go(`The agent buys its ${n} report.`, honest, 'bought');
  await go('It wants a fourth one on the same day.', honest, 'OverDaily');
  await noon();
  await go('The next day it goes on.', honest, 'bought');
  await go('The service now asks for 5 USDG.', await serve({ price: '5' }), 'OverPayment');
  await go(
    'Somebody swaps the address of the service for their own.',
    await serve({ payTo: thief }),
    'NotAllowed'
  );
  await C.go(C.V.freeze());
  await go('The owner freezes the vault, with one key.', honest, 'IsFrozen');
  const got = async (a) => Number(await C.usdg.balanceOf(a)) / 1e6;
  console.log(`\nThe shop has ${await got(shop)} USDG for four reports. The thief has ${await got(thief)}.`);
  expect('the money of the shop', await got(shop), 2);
  expect('the money of the thief', await got(thief), 0);
} catch (e) {
  console.log('FAILED', e);
  bad = 1;
}
for (const s of servers) {
  s.close();
  s.closeAllConnections();
}
C.P.destroy();
C.stop();
fs.rmSync(dir, { recursive: true, force: true });
process.exit(bad);
