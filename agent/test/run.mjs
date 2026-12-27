import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { Wallet, parseEther } from 'ethers';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { chain } from './chain.mjs';
import { Leash, units, text } from '../src/index.js';
const C = await chain(),
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leash-agent-')),
  cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/cli.js'),
  t0 = Date.now();
let n = 0;
const ok = async (name, f) => {
    await f();
    n++;
    console.log('ok', name, ((Date.now() - t0) / 1000).toFixed(1) + 's');
  },
  no = async (p, code) => {
    const e = await p.then(
      () => {
        throw new Error('should fail with ' + code);
      },
      (x) => x
    );
    assert.equal(e.code, code, e.stack);
    return e;
  };
const agent = new Wallet('0x' + '11'.repeat(32)),
  shop = C.acc[3],
  shop2 = C.acc[4],
  stranger = C.acc[5],
  E = (x) => parseEther(x);
let mode = '',
  sent = 0,
  urlP;
// a node that misbehaves on purpose
const proxy = http.createServer(async (q, r) => {
  let b = '';
  for await (const c of q) b += c;
  const { method } = JSON.parse(b);
  if (method === 'eth_sendRawTransaction') {
    sent++;
    if (mode === 'never sent') {
      r.writeHead(502);
      return r.end();
    }
  }
  if (mode === 'no logs' && method === 'eth_getLogs') {
    r.writeHead(502);
    return r.end();
  }
  if (mode === 'dear' && method === 'eth_gasPrice')
    return r.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0xe8d4a51000000' }));
  const a = await (
    await fetch(C.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: b })
  ).text();
  if (method === 'eth_sendRawTransaction' && mode === 'answer lost') return q.socket.destroy();
  r.end(a);
});
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
urlP = `http://127.0.0.1:${proxy.address().port}`;
const net = (u) => ({ ...C.network(u), factory: C.factory }),
  open = (o = {}) => Leash.open({ network: net(), vault: C.vault, key: agent.privateKey, ...o });
try {
  await no(Leash.open({ vault: C.vault, key: agent.privateKey }), 'Setup');
  const exp = (await C.now()) + 10 * 86400,
    T = (asset, a, b, c, who = agent.address) => ({
      agent: who,
      asset,
      perPayment: a,
      perDay: b,
      total: c,
      expires: exp,
    });
  await no(open(), 'NotAgent');
  const t1 = T(C.ETH, E('0.002'), E('0.005'), E('0.012'));
  await C.signed('newLeash', 'NEW_LEASH', [t1, [shop, shop2]]);
  let L = await open();
  await ok('finds its own leash and reads the limits', async () => {
    const l = await L.limits();
    assert.deepEqual(
      [
        l.leash,
        l.asset,
        l.canPay,
        l.mostInOnePayment,
        l.leftToday,
        l.leftInTotal,
        l.vaultHolds,
        l.recipients,
      ],
      [
        1,
        'ETH',
        true,
        '0.002',
        '0.005',
        '0.012',
        '0.05',
        [shop, shop2].map((x) => l.recipients.find((y) => y.toLowerCase() === x)),
      ]
    );
  });
  await ok('amounts are exact', async () => {
    assert.equal(units('0.1', 18), 10n ** 17n);
    assert.equal(text(1n, 18), '0.' + '0'.repeat(17) + '1');
    assert.equal(text(0n, 6), '0');
    for (const x of [0.002, '1e-3', '-1', '1,5', '', ' ', '0x10', '.5', '1.', '0.' + '0'.repeat(18) + '1'])
      await no(L.check({ to: shop, amount: x }), 'BadInput');
  });
  await ok('no ETH for the fee: a clear answer', async () => {
    await no(L.pay({ to: shop, amount: '0.001' }), 'NoGas');
  });
  await C.go(C.owner.sendTransaction({ to: agent.address, value: E('0.05') }));
  await ok('pays, and the shop has it', async () => {
    const b = await C.P.getBalance(shop),
      r = await L.pay({ to: shop, amount: '0.001', ref: 'INV-1' });
    assert.equal(r.paid, true);
    assert.equal((await C.P.getBalance(shop)) - b, E('0.001'));
    assert.deepEqual(await L.status(r.tx), {
      tx: r.tx,
      state: 'paid',
      to: r.to,
      amount: '0.001',
      asset: 'ETH',
      ref: 'INV-1',
    });
  });
  await ok('the same reference is paid once', async () => {
    const r = await L.pay({ to: shop, amount: '0.001', ref: 'INV-1' });
    assert.equal(r.alreadyPaid, true);
    await no(L.pay({ to: shop, amount: '0.002', ref: 'INV-1' }), 'BadInput');
    const two = await Promise.all([1, 2, 3].map(() => L.pay({ to: shop2, amount: '0.001', ref: 'INV-2' })));
    assert.equal(two.filter((x) => !x.alreadyPaid).length, 1);
    assert.equal((await C.V.leash(1)).spent, E('0.002'));
  });
  await ok('check and pay give the same reasons as the contract', async () => {
    for (const [to, a, why] of [
      [stranger, '0.001', 'NotAllowed'],
      [shop, '0', 'ZeroAmount'],
      [shop, '0.0021', 'OverPayment'],
    ]) {
      assert.equal((await L.check({ to, amount: a })).reason, why);
      const e = await no(L.pay({ to, amount: a }), why);
      assert.equal(e.refused, true);
    }
    await L.pay({ to: shop, amount: '0.002' });
    await no(L.pay({ to: shop, amount: '0.0011' }), 'OverDaily');
  });
  await ok('frozen, and let go again', async () => {
    await C.go(C.V.freeze());
    assert.equal((await L.limits()).reason, 'IsFrozen');
    await no(L.pay({ to: shop, amount: '0.001' }), 'IsFrozen');
    await C.signed('unfreeze', 'UNFREEZE', []);
  });
  await C.rpc('evm_increaseTime', [86400]);
  await C.rpc('evm_mine');
  L = await open({ rpc: undefined, network: net(urlP) });
  await ok('the answer is lost after sending: still one payment', async () => {
    mode = 'answer lost';
    sent = 0;
    const s = (await C.V.leash(1)).spent,
      r = await L.pay({ to: shop, amount: '0.001', ref: 'INV-3' });
    mode = '';
    assert.equal(r.paid, true);
    assert.equal(sent, 1);
    assert.equal((await C.V.leash(1)).spent - s, E('0.001'));
  });
  await ok('never arrived: says Pending with the hash, and unknown afterwards', async () => {
    mode = 'never sent';
    const e = await no(L.pay({ to: shop, amount: '0.001', ref: 'INV-4', wait: 800 }), 'Pending');
    mode = '';
    assert.equal((await L.status(e.tx)).state, 'unknown');
    assert.equal((await L.pay({ to: shop, amount: '0.001', ref: 'INV-4' })).paid, true);
  });
  await ok('slow chain: no second payment while one is waiting', async () => {
    await C.rpc('evm_setAutomine', [false]);
    const e = await no(L.pay({ to: shop, amount: '0.001', ref: 'INV-5', wait: 500 }), 'Pending');
    assert.equal((await L.status(e.tx)).state, 'waiting');
    await no(L.pay({ to: shop, amount: '0.001', ref: 'INV-6' }), 'Busy');
    await C.rpc('evm_mine');
    await C.rpc('evm_setAutomine', [true]);
    assert.equal((await L.status(e.tx)).state, 'paid');
  });
  await ok('frozen while the payment is on its way: refused with the reason', async () => {
    await C.rpc('evm_setAutomine', [false]);
    const p = no(L.pay({ to: shop, amount: '0.001', ref: 'INV-7' }), 'IsFrozen');
    await new Promise((r) => setTimeout(r, 700));
    await C.V.freeze({
      maxPriorityFeePerGas: 9n * 10n ** 9n,
      maxFeePerGas: 30n * 10n ** 9n,
      gasLimit: 100000,
    });
    await C.rpc('evm_mine');
    await C.rpc('evm_setAutomine', [true]);
    const e = await p;
    assert.equal((await L.status(e.tx)).state, 'failed');
    await C.signed('unfreeze', 'UNFREEZE', []);
  });
  await ok('no list of earlier payments: nothing is sent', async () => {
    mode = 'no logs';
    sent = 0;
    await no(L.pay({ to: shop, amount: '0.001', ref: 'INV-8' }), 'Network');
    mode = '';
    assert.equal(sent, 0);
  });
  await ok('a node that asks for a huge fee is turned down', async () => {
    mode = 'dear';
    sent = 0;
    await no(L.pay({ to: shop, amount: '0.001', ref: 'INV-8' }), 'FeeTooHigh');
    mode = '';
    assert.equal(sent, 0);
  });
  await ok('a dead node is skipped', async () => {
    const d = await open({ network: net(['http://127.0.0.1:9', C.url]) });
    assert.equal((await d.limits()).leash, 1);
    await no(open({ network: net('http://127.0.0.1:9') }), 'Network');
    await no(open({ network: { ...net(), chainId: 4663 } }), 'Setup');
    await no(open({ vault: C.factory }), 'Setup');
  });
  await ok('history, newest first', async () => {
    const h = await L.history();
    assert.deepEqual(
      h.map((x) => x.ref),
      ['INV-5', 'INV-4', 'INV-3', null, 'INV-2', 'INV-1']
    );
    assert.equal((await L.history({ limit: 2 })).length, 2);
  });
  const t2 = T(await C.usdg.getAddress(), 25000000n, 60000000n, 90000000n);
  await C.signed('newLeash', 'NEW_LEASH', [t2, [shop]]);
  await ok('two leashes: asks which one, then pays USDG', async () => {
    await no(open(), 'Setup');
    const u = await open({ leash: 2 });
    await no(u.check({ to: shop, amount: '1.0000001' }), 'BadInput');
    await u.pay({ to: shop, amount: '18.5', ref: 'hosting' });
    assert.equal(await C.usdg.balanceOf(shop), 18500000n);
    assert.equal((await u.limits()).leftToday, '41.5');
    assert.equal((await u.history()).length, 1);
    await no(u.status((await L.history())[0].tx), 'BadInput');
  });
  await ok('without the key it reads but can not pay', async () => {
    const r = await Leash.open({ network: net(), vault: C.vault, agent: agent.address, leash: 1 });
    assert.equal((await r.limits()).leash, 1);
    await no(r.pay({ to: shop, amount: '0.001' }), 'Setup');
    assert.ok(
      !(await import('node:util')).inspect(L, { depth: 9, showHidden: true }).includes('11'.repeat(32))
    );
  });
  // command line
  const kf = path.join(dir, 'k', 'agent.key'),
    env = {
      ...process.env,
      LEASHORY_KEY_FILE: kf,
      LEASHORY_VAULT: C.vault,
      LEASHORY_LEASH: '2',
      LEASHORY_FACTORY: C.factory,
      LEASHORY_CHAIN_ID: '31337',
      LEASHORY_RPC: C.url,
      LEASHORY_FROM_BLOCK: String(C.block),
    },
    run = (a, e = env) => {
      const r = spawnSync(process.execPath, [cli, ...a], { env: e, encoding: 'utf8' });
      return { c: r.status, o: r.stdout + r.stderr };
    };
  await ok('command line: key made once and never shown', async () => {
    assert.equal(run(['limits']).c, 1);
    const a = run(['new-key']),
      k = fs.readFileSync(kf, 'utf8').trim();
    assert.equal(a.c, 0);
    assert.ok(a.o.includes(new Wallet(k).address) && !a.o.includes(k.slice(2)));
    assert.equal(run(['new-key']).c, 1);
    assert.equal(fs.readFileSync(kf, 'utf8').trim(), k);
    assert.equal(run(['limits']).c, 2);
    fs.writeFileSync(kf, 'junk');
    const j = run(['limits']);
    assert.ok(j.c === 1 && !j.o.includes('junk'));
    fs.writeFileSync(kf, agent.privateKey);
  });
  await ok('command line: check, pay, status', async () => {
    assert.equal(run(['check', shop, '10']).c, 0);
    const r = run(['check', stranger, '10']);
    assert.ok(r.c === 2 && r.o.includes('NotAllowed'));
    const p = JSON.parse(run(['pay', shop, '2', 'cli-1']).o);
    assert.ok(p.paid);
    assert.ok(run(['status', p.tx]).o.includes('"paid"'));
    const { LEASHORY_FACTORY, ...m } = env;
    assert.ok(run(['limits'], m).o.includes('not on Robinhood Chain yet'));
  });
  // MCP with the official client
  const m = new Client({ name: 'test', version: '1' }),
    tr = new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp'], env, stderr: 'pipe' });
  await m.connect(tr);
  const T1 = async (name, a = {}) => {
    const r = await m.callTool({ name, arguments: a });
    return { e: r.isError, s: r.structuredContent, t: r.content[0].text };
  };
  await ok('MCP: five tools, and none that shows the key or loosens', async () => {
    const { tools } = await m.listTools();
    assert.deepEqual(
      tools.map((x) => x.name),
      ['leash_limits', 'leash_check', 'leash_pay', 'leash_payment_status', 'leash_history']
    );
  });
  await ok('MCP: limits, check, pay, refusal, status, history', async () => {
    assert.equal((await T1('leash_limits')).s.asset, 'USDG');
    assert.equal((await T1('leash_check', { to: shop, amount: '26' })).s.reason, 'OverPayment');
    const p = await T1('leash_pay', { to: shop, amount: '3', ref: 'mcp-1' });
    assert.ok(p.s.paid === true && !p.e);
    assert.equal((await T1('leash_pay', { to: shop, amount: '3', ref: 'mcp-1' })).s.alreadyPaid, true);
    const r = await T1('leash_pay', { to: stranger, amount: '3', ref: 'mcp-2' });
    assert.ok(r.e && r.s.refused === 'NotAllowed' && r.s.paid === false);
    assert.equal((await T1('leash_payment_status', { tx: p.s.tx })).s.state, 'paid');
    assert.equal((await T1('leash_history', { limit: 1 })).s.payments[0].ref, 'mcp-1');
  });
  await ok('MCP: wrong input is turned down', async () => {
    for (const a of [
      { to: shop, amount: 3, ref: 'x' },
      { to: shop, amount: '3' },
      { to: shop, amount: '3', ref: 'x', leash: 1 },
      { to: 'shop', amount: '3', ref: 'x' },
      { to: shop, amount: '3', ref: 'x'.repeat(33) },
      { to: shop, amount: '3', ref: '' },
    ]) {
      const r = await T1('leash_pay', a);
      assert.ok(r.e && r.s.error === 'BadInput', JSON.stringify(a));
    }
    await assert.rejects(m.callTool({ name: 'nope', arguments: {} }));
    assert.equal((await C.V.leash(2)).spent, 23500000n);
  });
  await m.close();
  await ok('MCP: broken lines do not stop it', async () => {
    const r = spawnSync(process.execPath, [cli, 'mcp'], {
      env,
      encoding: 'utf8',
      input:
        'junk\n[]\nnull\n{"jsonrpc":"2.0","id":1,"method":"what"}\n{"jsonrpc":"2.0","method":"notifications/x"}\n{"jsonrpc":"2.0","id":2,"method":"ping"}\n',
    });
    const l = r.stdout.trim().split('\n').map(JSON.parse);
    assert.deepEqual(
      l.map((x) => x.error?.code ?? 'ok'),
      [-32700, -32600, -32600, -32601, 'ok']
    );
  });
  await C.go(C.V.revoke(2));
  await ok('an ended leash says so', async () => {
    const u = await open({ leash: 2 });
    assert.equal((await u.limits()).reason, 'IsRevoked');
    await no(u.pay({ to: shop, amount: '1' }), 'IsRevoked');
    await C.rpc('evm_increaseTime', [11 * 86400]);
    await C.rpc('evm_mine');
    assert.equal((await (await open()).limits()).reason, 'Ended');
  });
  console.log(n + ' checks passed');
} catch (e) {
  console.log('FAILED', e);
  process.exitCode = 1;
}
proxy.close();
proxy.closeAllConnections();
C.P.destroy();
C.stop();
fs.rmSync(dir, { recursive: true, force: true });
process.exit();
