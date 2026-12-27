// The command line on the copy of Robinhood Chain, with real USDG. Needs chain/scripts/rehearse.js --stay. node test/fork.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JsonRpcProvider, Wallet, Contract, getBytes, hexlify, keccak256, parseEther } from 'ethers';
import assert from 'node:assert/strict';
import { digest } from '../../web/src/core/abi.js';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../chain'),
  { ml_dsa44 } = await import(
    pathToFileURL(createRequire(path.join(dir, 'x.js')).resolve('@noble/post-quantum/ml-dsa.js')).href
  ),
  rd = (f) => JSON.parse(fs.readFileSync(path.join(dir, f))),
  url = 'http://127.0.0.1:8559',
  P = new JsonRpcProvider(url, 4663, { staticNetwork: true, cacheTimeout: -1 }),
  d = rd('deployments/fork.json'),
  me = new Wallet(fs.readFileSync(path.join(dir, 'deployments/fork.key'), 'utf8'), P),
  k = ml_dsa44.keygen(getBytes(rd('.flow-keys.fork.json').seed)),
  vault = rd('deployments/fork-flow.json').vault,
  V = new Contract(vault, rd('artifacts/contracts/LeashVault.sol/LeashVault.json').abi, me),
  U = new Contract(
    d.usdg,
    ['function approve(address,uint256)', 'function balanceOf(address) view returns(uint256)'],
    me
  ),
  go = async (t) => (await t).wait(),
  shop = '0x00000000000000000000000000000000000ca5e1';
await P.send('hardhat_setBalance', [me.address, '0xde0b6b3a7640000']);
await go(U.approve(vault, 50000000n));
await go(V.depositUsdg(50000000n));
const kf = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'leash-fork-')), 'agent.key'),
  env = {
    ...process.env,
    LEASHORY_KEY_FILE: kf,
    LEASHORY_VAULT: vault,
    LEASHORY_FACTORY: d.factory,
    LEASHORY_CHAIN_ID: '4663',
    LEASHORY_RPC: url,
    LEASHORY_FROM_BLOCK: String(d.block),
  },
  run = (...a) => {
    const r = spawnSync(process.execPath, [path.join(dir, '../agent/src/cli.js'), ...a], {
      env,
      encoding: 'utf8',
    });
    return { c: r.status, o: r.stdout + r.stderr };
  };
run('new-key');
const agent = run('address').o.trim(),
  now = (await P.getBlock('latest')).timestamp,
  t = [
    {
      agent,
      asset: d.usdg,
      perPayment: 20000000n,
      perDay: 30000000n,
      total: 40000000n,
      expires: now + 864000,
    },
    [shop],
  ],
  deadline = now + 3600;
await go(me.sendTransaction({ to: agent, value: parseEther('0.02') }));
await go(
  V.newLeash(
    ...t,
    deadline,
    hexlify(
      ml_dsa44.sign(
        getBytes(digest('NEW_LEASH', t, { chainId: 4663, vault, nonce: await V.nonce(), deadline })),
        k.secretKey
      )
    )
  )
);
const l = run('limits');
assert.equal(JSON.parse(l.o).leftToday, '30', l.o);
const p = run('pay', shop, '12.5', 'BILL-1');
assert.equal(p.c, 0, p.o);
assert.equal(await U.balanceOf(shop), 12500000n);
assert.equal(run('pay', shop, '12.5', 'BILL-1').c, 0);
assert.equal(await U.balanceOf(shop), 12500000n);
const a = run('pay', shop, '25'),
  b = run('pay', me.address, '1'),
  c = run('pay', shop, '18');
assert.deepEqual([a.c, b.c, c.c], [2, 2, 2]);
assert.ok(a.o.includes('OverPayment') && b.o.includes('NotAllowed') && c.o.includes('OverDaily'));
assert.equal(JSON.parse(run('history').o).length, 1);
console.log('agent on the copy of Robinhood Chain: paid 12.5 real-contract USDG once, three refusals');
fs.rmSync(path.dirname(kf), { recursive: true });
process.exit();
