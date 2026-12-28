// The example in examples/daily-report: tricks against the service, crashes of the agent, and both programs from the command line. node test/example.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { AbiCoder, Interface, Wallet, encodeBytes32String, parseEther, zeroPadValue, toBeHex } from 'ethers';
import { chain } from './chain.mjs';
import { Leash } from '../src/index.js';
import { service } from '../examples/daily-report/service.mjs';
import { buyer } from '../examples/daily-report/agent.mjs';
const C = await chain(8558),
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leash-example-')),
  ex = path.join(path.dirname(fileURLToPath(import.meta.url)), '../examples/daily-report'),
  t0 = Date.now(),
  up = [];
let n = 0,
  child;
const ok = async (name, f) => {
  await f();
  n++;
  console.log('ok', name, ((Date.now() - t0) / 1000).toFixed(1) + 's');
};
const network = { ...C.network(), factory: C.factory },
  usdg = await C.usdg.getAddress(),
  [shop, other] = [C.acc[3], C.acc[4]],
  key = Wallet.createRandom(),
  secret = 'a secret that is long enough, 32+',
  file = path.join(dir, 'order.json');
const serve = async (o = {}) => {
    const s = await service({ network, payTo: shop, price: '0.5', secret, ...o });
    await new Promise((r) => s.listen(0, '127.0.0.1', r));
    up.push(s);
    return `http://127.0.0.1:${s.address().port}/report`;
  },
  get = async (u, o) => {
    const r = await fetch(u, {
      headers: o ? { 'x-leash-order': typeof o === 'string' ? o : JSON.stringify(o) } : {},
    });
    return { s: r.status, b: await r.json() };
  },
  balance = async () => Number(await C.usdg.balanceOf(shop)) / 1e6;
try {
  // noon, so that the test never runs over midnight
  await C.rpc('evm_setNextBlockTimestamp', [(Math.floor((await C.now()) / 86400) + 1) * 86400 + 43200]);
  await C.rpc('evm_mine');
  await C.go(C.owner.sendTransaction({ to: key.address, value: parseEther('0.05') }));
  const T = (asset, a, b, c) => ({
      agent: key.address,
      asset,
      perPayment: a,
      perDay: b,
      total: c,
      expires: 0,
    }),
    lease = async (t, list) =>
      C.signed('newLeash', 'NEW_LEASH', [{ ...t, expires: (await C.now()) + 9 * 86400 }, list]);
  await lease(T(usdg, 1000000n, 5000000n, 50000000n), [shop, other]);
  await lease(T(C.ETH, parseEther('0.001'), parseEther('0.002'), parseEther('0.01')), [shop]);
  const leash = await Leash.open({ network, vault: C.vault, key: key.privateKey, leash: 1 }),
    url = await serve(),
    agent = (o = {}) => buyer({ leash, url, file, ...o }),
    offer = async (u = url) => (await get(u)).b;
  let last;
  await ok('buys: one payment, one report, no open order left', async () => {
    const b = await agent().buy();
    assert.equal(await balance(), 0.5);
    assert.equal(b.report.chain, 'the test chain');
    assert.ok(b.report.block > 0 && /^0\.\d+$/.test(b.report.feeForOnePaymentEth) && !fs.existsSync(file));
    last = b;
  });
  await ok('service: no report without a payment, or for a changed offer', async () => {
    const o = await offer();
    assert.equal((await get(url)).s, 402);
    assert.equal((await get(url, { ...o, tx: last.tx })).s, 402);
    for (const c of [
      { price: '0.000001' },
      { payBefore: o.payBefore + 9999 },
      { order: 'R-1' },
      { claim: 'x' },
      { claim: undefined },
    ])
      assert.equal((await get(url, { ...o, ...c, tx: last.tx })).s, 403);
    for (const h of ['junk', 'null', '[]', '{}']) assert.ok((await get(url, h)).s >= 400);
    assert.equal((await get(url, { ...o, tx: '0x12' })).s, 400);
    assert.equal((await get(url, { ...o, tx: '0x' + '12'.repeat(32) })).s, 402);
    assert.equal((await fetch(url, { method: 'POST' })).status, 404);
  });
  await ok('service: too little, or to somebody else, is not a payment', async () => {
    const a = await offer(),
      p = await leash.pay({ to: shop, amount: '0.4', ref: a.order });
    assert.equal((await get(url, { ...a, tx: p.tx })).s, 402);
    const b = await offer(),
      q = await leash.pay({ to: other, amount: '0.5', ref: b.order });
    assert.equal((await get(url, { ...b, tx: q.tx })).s, 402);
  });
  await ok('service: a contract that only says "Paid" is not believed', async () => {
    const o = await offer(),
      f = await (
        await C.owner.sendTransaction({
          data: '0x6019600c60003960196000f3' + '6040600060003760a03560803560603560403560406000a400',
        })
      ).wait(),
      w = (x) => zeroPadValue(x, 32),
      sig = new Interface([
        'event Paid(uint256 indexed id,address indexed to,address indexed asset,uint256 amount,bytes32 memo)',
      ]).getEvent('Paid').topicHash,
      data = AbiCoder.defaultAbiCoder().encode(
        ['uint256', 'bytes32', 'bytes32', 'bytes32', 'bytes32', 'bytes32'],
        [500000n, encodeBytes32String(o.order), sig, w(toBeHex(1)), w(shop), w(usdg)]
      ),
      r = await (await C.owner.sendTransaction({ to: f.contractAddress, data })).wait();
    assert.equal(r.logs[0].topics[0], sig);
    assert.equal((await get(url, { ...o, tx: r.hash })).s, 402);
  });
  await ok('service: the same report again after a restart, and too late is too late', async () => {
    const o = await offer(),
      p = await leash.pay({ to: shop, amount: '0.5', ref: o.order }),
      a = await get(url, { ...o, tx: p.tx }),
      b = await get(await serve(), { ...o, tx: p.tx });
    assert.equal(a.s, 200);
    assert.deepEqual(a.b, b.b);
    assert.equal(
      (await get(await serve({ secret: 'another secret, also long enough' }), { ...o, tx: p.tx })).s,
      403
    );
    const l = await offer();
    await C.rpc('evm_increaseTime', [700]);
    await C.rpc('evm_mine');
    const q = await leash.pay({ to: shop, amount: '0.5', ref: l.order });
    assert.ok((await get(url, { ...l, tx: q.tx })).b.error.includes('too late'));
  });
  await ok(
    'agent: stopped between paying and writing it down, it collects and does not pay twice',
    async () => {
      const o = await offer();
      await leash.pay({ to: shop, amount: '0.5', ref: o.order });
      fs.writeFileSync(file, JSON.stringify(o));
      const b = await balance(),
        r = await agent().buy();
      assert.equal(await balance(), b);
      assert.ok(r.report.block);
      assert.ok(!fs.existsSync(file));
    }
  );
  await ok('agent: an order that was never paid is given up, a broken file is not', async () => {
    fs.writeFileSync(file, JSON.stringify(await offer()));
    const b = await balance();
    await agent().buy();
    assert.equal(await balance(), b + 0.5);
    fs.writeFileSync(file, '{');
    await assert.rejects(agent().buy(), /before you delete it/);
    assert.equal(await balance(), b + 0.5);
    fs.rmSync(file);
  });
  await ok('agent: its own judgement can say no, and another asset is turned down', async () => {
    const b = await balance();
    await assert.rejects(agent({ decide: (o, l) => Number(o.price) < Number(l.leftToday) / 100 }).buy(), {
      code: 'Declined',
    });
    await assert.rejects(
      agent({ url: await serve({ asset: 'ETH', price: '0.0005' }) }).buy(),
      /This leash pays USDG/
    );
    await assert.rejects(agent({ url: 'http://127.0.0.1:9/report' }).buy(), { code: 'Service' });
    assert.equal(await balance(), b);
  });
  await ok('agent: today is used up', async () => {
    let e;
    for (let i = 0; i < 12 && !e; i++)
      await agent()
        .buy()
        .catch((x) => {
          e = x;
        });
    assert.equal(e.code, 'OverDaily');
    assert.ok(e.refused && Date.parse(e.limits.dayRestarts) > 0);
  });
  await ok('the same with ETH', async () => {
    const l = await Leash.open({ network, vault: C.vault, key: key.privateKey, leash: 2 }),
      b = await C.P.getBalance(shop),
      r = await agent({ leash: l, url: await serve({ asset: 'ETH', price: '0.0005' }) }).buy();
    assert.equal(r.asset, 'ETH');
    assert.equal((await C.P.getBalance(shop)) - b, parseEther('0.0005'));
  });
  await ok('settings that make no sense are turned down', async () => {
    for (const o of [{ price: '0' }, { asset: 'BTC' }, { secret: 'short' }, { payTo: 'shop' }])
      await assert.rejects(service({ network, payTo: shop, price: '0.5', secret, ...o }));
    const r = spawnSync(process.execPath, [path.join(ex, 'service.mjs')], {
      env: { ...process.env, SERVICE_SECRET: '', PAY_TO: '' },
      encoding: 'utf8',
    });
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes('PAY_TO'));
  });
  await ok('the agent as a program: buys once, never shows the key, says when the day restarts', async () => {
    const kf = path.join(dir, 'agent.key');
    fs.writeFileSync(kf, key.privateKey);
    await C.rpc('evm_increaseTime', [86400]);
    await C.rpc('evm_mine');
    const env = {
        ...process.env,
        SERVICE_URL: url,
        ORDER_FILE: file,
        LEASHORY_KEY_FILE: kf,
        LEASHORY_VAULT: C.vault,
        LEASHORY_LEASH: '1',
        LEASHORY_FACTORY: C.factory,
        LEASHORY_CHAIN_ID: '31337',
        LEASHORY_RPC: C.url,
        LEASHORY_FROM_BLOCK: String(C.block),
      },
      run = (e = {}) =>
        new Promise((r) => {
          child = spawn(process.execPath, [path.join(ex, 'agent.mjs'), 'once'], { env: { ...env, ...e } });
          let o = '';
          for (const s of [child.stdout, child.stderr])
            s.on('data', (d) => {
              o += d;
            });
          child.on('close', (c) => r({ c, o }));
        });
    const a = await run();
    assert.equal(a.c, 0, a.o);
    assert.ok(a.o.includes('Paid 0.5 USDG') && !a.o.includes(key.privateKey.slice(2)));
    assert.equal((await run({ SERVICE_URL: '' })).c, 1);
    while (Number((await leash.limits()).leftToday) >= 0.5)
      await leash.pay({ to: shop, amount: '1' }).catch(() => leash.pay({ to: shop, amount: '0.5' }));
    const b = await run();
    assert.equal(b.c, 2, b.o);
    assert.ok(b.o.includes('used up'));
    await C.go(C.V.freeze());
    const f = await run();
    assert.ok(f.c === 2 && f.o.includes('IsFrozen'), f.o);
  });
  console.log(n + ' checks passed');
} catch (e) {
  console.log('FAILED', e);
  process.exitCode = 1;
}
for (const s of up) {
  s.close();
  s.closeAllConnections();
}
C.P.destroy();
C.stop();
fs.rmSync(dir, { recursive: true, force: true });
process.exit();
