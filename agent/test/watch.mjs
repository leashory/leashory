// The watcher on its own test chain: what it reports, when it freezes, and when it must not. node test/watch.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { Wallet, parseEther as E } from 'ethers';
import { chain } from './chain.mjs';
import { Leash } from '../src/index.js';
import { Watch } from '../src/watch.js';
const C = await chain(8557),
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leash-watch-')),
  cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/cli.js'),
  t0 = Date.now();
let n = 0;
const ok = async (name, f) => {
    await f();
    n++;
    console.log('ok', name, ((Date.now() - t0) / 1000).toFixed(1) + 's');
  },
  no = async (p, part) => {
    const e = await p.then(
      () => {
        throw new Error('should fail');
      },
      (x) => x
    );
    assert.ok(e.message.includes(part), e.stack);
  };
const agent = new Wallet('0x' + '22'.repeat(32)),
  guard = new Wallet('0x' + '33'.repeat(32)),
  [shop, shop2, spare] = [3, 4, 6].map((i) => C.acc[i]),
  net = { ...C.network(), factory: C.factory },
  open = (o = {}) => Watch.open({ network: net, vault: C.vault, ...o }),
  codes = (r) => r.fresh.map((x) => x.code),
  has = (r, c) => codes(r).includes(c);
let hook;
try {
  const exp = (await C.now()) + 10 * 86400,
    t = {
      agent: agent.address,
      asset: C.ETH,
      perPayment: E('0.002'),
      perDay: E('0.01'),
      total: E('0.03'),
      expires: exp,
    };
  await C.signed('newLeash', 'NEW_LEASH', [t, [shop, shop2]]);
  for (const a of [agent, guard]) await C.go(C.owner.sendTransaction({ to: a.address, value: E('0.05') }));
  const L = await Leash.open({ network: net, vault: C.vault, key: agent.privateKey }),
    pay = (k, to = shop) => L.pay({ to, amount: '0.001', ref: 'w-' + k });
  await ok('refuses a key that is not the guard, and freezing without one', async () => {
    await no(open({ key: guard.privateKey }), 'guard of the vault is not set');
    await no(open({ freezeOn: ['burst'] }), 'guard-key');
    await no(open({ freezeOn: ['recovery'], key: guard.privateKey }), 'trigger a freeze');
  });
  await C.signed('setGuard', 'SET_GUARD', [guard.address]);
  const W = await open({ key: guard.privateKey, freezeOn: ['burst'], rules: { burst: 3 } });
  await ok('reports each thing once', async () => {
    const r = await W.look();
    assert.deepEqual(
      codes(r).filter((x) => x !== 'did'),
      ['nobackup']
    );
    assert.ok(r.fresh.some((x) => x.text.includes('The guard was set')));
    assert.equal((await W.look()).fresh.length, 0);
  });
  await ok('first payment to a place', async () => {
    await pay(1);
    let r = await W.look();
    assert.ok(has(r, 'newplace') && r.fresh[0].text.includes('0.001 ETH'));
    await pay(2);
    r = await W.look();
    assert.equal(r.fresh.length, 0);
    assert.equal(r.froze, null);
  });
  await ok('a burst: it freezes, and the agent is refused', async () => {
    await pay(3);
    const r = await W.look();
    assert.ok(has(r, 'burst') && r.froze.tx && r.frozen);
    assert.equal(await C.V.frozen(), true);
    const e = await pay(4).catch((x) => x);
    assert.equal(e.code, 'IsFrozen');
    assert.equal((await W.look()).froze, null);
  });
  await ok('after the owner lets go it does not freeze again for the same payments', async () => {
    await C.signed('unfreeze', 'UNFREEZE', []);
    assert.equal((await W.look()).froze, null);
    assert.equal(
      (await (await open({ key: guard.privateKey, freezeOn: ['burst'], rules: { burst: 3 } })).look()).froze,
      null
    );
    assert.equal(await C.V.frozen(), false);
  });
  await ok('share of the day', async () => {
    const D = await open({ key: guard.privateKey, freezeOn: ['day'], rules: { day: 40 } });
    await pay(5);
    const r = await D.look();
    assert.ok(r.froze?.tx && r.froze.why.includes('40%'));
    await C.signed('unfreeze', 'UNFREEZE', []);
    assert.equal((await D.look()).froze, null);
  });
  await ok('without a key it only tells', async () => {
    const T = await open({ rules: { day: 40, burst: 2 } });
    await pay(6, shop2);
    const r = await T.look();
    assert.ok(has(r, 'day') && r.froze === null);
    assert.equal(await C.V.frozen(), false);
  });
  await ok('a freeze that fails is said, and nothing else is lost', async () => {
    const D = await open({ key: guard.privateKey, freezeOn: ['newplace'] }),
      real = D.rpc.call.bind(D.rpc);
    D.rpc.call = (m, p) =>
      m === 'eth_sendRawTransaction' ? Promise.reject(new Error('node says no')) : real(m, p);
    const r = await D.look();
    assert.ok(r.froze.failed.includes('node says no') && has(r, 'newplace') && !r.frozen);
    D.rpc.call = real;
    assert.ok((await D.look()).froze.tx);
    await C.signed('unfreeze', 'UNFREEZE', []);
  });
  await ok('a guard without ETH, and one that was removed, are told', async () => {
    const D = await open({ key: guard.privateKey, freezeOn: ['burst'] }),
      real = D.rpc.call.bind(D.rpc);
    D.rpc.call = (m, p) => (m === 'eth_getBalance' && p[0] === D.guard ? Promise.resolve('0x1') : real(m, p));
    assert.ok(has(await D.look(), 'nogas'));
    assert.ok(!has(await D.look(), 'nogas'));
    D.rpc.call = real;
    assert.ok(!(await D.look()).signals.some((x) => x.code === 'nogas'));
    await C.signed('setGuard', 'SET_GUARD', [spare]);
    const r = await D.look();
    assert.ok(has(r, 'notguard') && r.froze === null);
    await C.signed('setGuard', 'SET_GUARD', [guard.address]);
    assert.ok(!(await D.look()).signals.some((x) => x.trouble));
  });
  await ok('a node that is far behind is not a quiet vault', async () => {
    const D = await open(),
      real = D.rpc.call.bind(D.rpc);
    D.rpc.call = async (m, p) => {
      const r = await real(m, p);
      return m === 'eth_getBlockByNumber' && p[0] === 'latest'
        ? { ...r, timestamp: '0x' + (Math.floor(Date.now() / 1000) - 3600).toString(16) }
        : r;
    };
    await no(D.look(), 'behind');
  });
  await ok('what a node left out is found later, in the right order', async () => {
    const D = await open(),
      real = D.rpc.call.bind(D.rpc);
    D.rpc.call = async (m, p) => {
      const r = await real(m, p);
      return m === 'eth_getLogs' ? r.slice(0, -1) : r;
    };
    const a = await D.look();
    D.rpc.call = real;
    const b = await D.look();
    assert.equal(b.fresh.length, 1);
    assert.equal(a.signals.length + 1, b.signals.length);
    assert.equal((await D.look()).fresh.length, 0);
  });
  await ok('an offer and a new backup', async () => {
    await C.signed('proposeOwner', 'NEW_OWNER', [spare]);
    const r = await W.look();
    assert.ok(r.fresh.some((x) => x.code === 'offer' && x.level === 'act'));
    await C.signed('setRecovery', 'SET_RECOVERY', [spare]);
    const q = await W.look();
    assert.ok(
      !q.signals.some((x) => ['offer', 'nobackup'].includes(x.code)) &&
        q.fresh.some((x) => x.text.includes('backup address was set'))
    );
  });
  // the command line
  const kf = path.join(dir, 'guard.key'),
    env = {
      ...process.env,
      LEASHORY_GUARD_KEY_FILE: kf,
      LEASHORY_VAULT: C.vault,
      LEASHORY_FACTORY: C.factory,
      LEASHORY_CHAIN_ID: '31337',
      LEASHORY_RPC: C.url,
      LEASHORY_FROM_BLOCK: String(C.block),
    },
    run = (a, e = {}) => {
      const r = spawnSync(process.execPath, [cli, ...a], { env: { ...env, ...e }, encoding: 'utf8' });
      return { c: r.status, o: r.stdout + r.stderr };
    };
  await ok('command line: once, wrong settings, the key is never shown', async () => {
    const g = run(['guard-key']),
      k = fs.readFileSync(kf, 'utf8').trim();
    assert.ok(g.o.includes(new Wallet(k).address) && !g.o.includes(k.slice(2)));
    const r = run(['watch', 'once']);
    assert.equal(r.c, 0, r.o);
    assert.ok(r.o.includes('NOTE'));
    assert.ok(run(['watch', 'once'], { LEASHORY_FREEZE_ON: 'burst' }).o.includes('guard of the vault is'));
    for (const e of [
      { LEASHORY_EVERY: 'x' },
      { LEASHORY_WEBHOOK: 'http://example.com' },
      { LEASHORY_FREEZE_ON: 'all' },
    ])
      assert.equal(run(['watch', 'once'], e).c, 1);
  });
  await ok('command line: keeps watching, freezes, and calls the webhook', async () => {
    const got = [];
    hook = http.createServer(async (q, r) => {
      let b = '';
      for await (const c of q) b += c;
      got.push(JSON.parse(b));
      r.end();
    });
    await new Promise((r) => hook.listen(0, '127.0.0.1', r));
    fs.writeFileSync(kf, guard.privateKey);
    await C.rpc('evm_increaseTime', [86400]);
    await C.rpc('evm_mine');
    const p = spawn(process.execPath, [cli, 'watch'], {
      env: {
        ...env,
        LEASHORY_FREEZE_ON: 'burst',
        LEASHORY_BURST: '2',
        LEASHORY_EVERY: '2',
        LEASHORY_WEBHOOK: `http://127.0.0.1:${hook.address().port}/`,
      },
    });
    let o = '';
    p.stdout.on('data', (d) => {
      o += d;
    });
    p.stderr.on('data', (d) => {
      o += d;
    });
    for (let i = 0; i < 40 && !o.includes('Watching'); i++) await new Promise((r) => setTimeout(r, 200));
    await pay(7);
    await pay(8);
    for (let i = 0; i < 60 && !got.some((x) => x.kind === 'froze'); i++)
      await new Promise((r) => setTimeout(r, 200));
    p.kill();
    assert.ok(
      got.some((x) => x.kind === 'froze' && x.text.includes('2 payments') && x.content === x.text),
      o
    );
    assert.ok(o.includes('It freezes on: burst') && !o.includes('33'.repeat(20)));
    assert.equal(await C.V.frozen(), true);
  });
  await ok(
    'command line: once also reaches the webhook, amounts and all, and ends with 3 after a freeze',
    async () => {
      await C.signed('unfreeze', 'UNFREEZE', []);
      await C.signed('withdraw', 'WITHDRAW', [C.ETH, shop, E('0.001')]);
      await pay(9);
      const got = [];
      hook.removeAllListeners('request');
      hook.on('request', async (q, r) => {
        let b = '';
        for await (const c of q) b += c;
        got.push(JSON.parse(b));
        r.end();
      });
      const p = spawn(process.execPath, [cli, 'watch', 'once'], {
        env: {
          ...env,
          LEASHORY_FREEZE_ON: 'day',
          LEASHORY_DAY_PERCENT: '10',
          LEASHORY_WEBHOOK: `http://127.0.0.1:${hook.address().port}/`,
        },
      });
      let o = '';
      p.stdout.on('data', (d) => {
        o += d;
      });
      p.stderr.on('data', (d) => {
        o += d;
      });
      const c = await new Promise((r) => p.on('close', r));
      assert.equal(c, 3, o);
      assert.ok(
        got.some((x) => x.kind === 'signal' && x.text.includes('Money was taken out: 0.001 ETH')) &&
          got.some((x) => x.kind === 'froze'),
        o
      );
      assert.ok(!o.includes('could not be sent'));
    }
  );
  await ok('a watcher that can not see says so, and says when it is back', async () => {
    const B = await open(),
      real = B.rpc.call.bind(B.rpc),
      said = [],
      stop = { now: false };
    B.rpc.call = () => Promise.reject(new Error('gone'));
    setTimeout(() => {
      B.rpc.call = real;
    }, 450);
    const r = B.run({
      every: 0.1,
      stop,
      tell: (m) => {
        said.push(m.kind);
        if (m.kind === 'back') stop.now = true;
      },
    });
    await Promise.race([
      r,
      new Promise((_, x) => setTimeout(() => x(new Error('no answer: ' + said)), 15000)),
    ]);
    assert.deepEqual(said.slice(0, 2), ['trouble', 'back']);
  });
  console.log(n + ' checks passed');
} catch (e) {
  console.log('FAILED', e);
  process.exitCode = 1;
}
hook?.close();
C.P.destroy();
C.stop();
fs.rmSync(dir, { recursive: true, force: true });
process.exit();
