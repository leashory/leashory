// A test chain on this computer with a real vault: contracts from ../chain, both keys, two leashes.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  JsonRpcProvider,
  Contract,
  ContractFactory,
  Wallet,
  getBytes,
  hexlify,
  keccak256,
  parseEther,
} from 'ethers';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../chain'),
  { ml_dsa44 } = await import(
    pathToFileURL(createRequire(path.join(dir, 'x.js')).resolve('@noble/post-quantum/ml-dsa.js')).href
  ),
  art = (p) => JSON.parse(fs.readFileSync(path.join(dir, 'artifacts/contracts', p + '.json')));
export async function chain(port = 8556) {
  const url = `http://127.0.0.1:${port}`,
    node = spawn(
      process.execPath,
      [path.join(dir, 'node_modules/hardhat/internal/cli/bootstrap.js'), 'node', '--port', String(port)],
      { cwd: dir, stdio: 'ignore' }
    ),
    rpc = async (m, p = []) => {
      const f = () =>
          fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: m, params: p }),
          }),
        j = await (await f().catch(f)).json();
      if (j.error) throw new Error(j.error.message);
      return j.result;
    };
  for (let i = 0; ; i++) {
    try {
      await rpc('eth_chainId');
      break;
    } catch (e) {
      if (i > 150) throw e;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  const P = new JsonRpcProvider(url, 31337, { staticNetwork: true, cacheTimeout: -1 }),
    acc = await rpc('eth_accounts'),
    owner = await P.getSigner(acc[0]),
    go = async (t) => (await t).wait(),
    dep = async (n, ...a) => {
      const A = art(n),
        c = await new ContractFactory(A.abi, A.bytecode, owner).deploy(...a);
      await c.waitForDeployment();
      return c;
    };
  const block = await P.getBlockNumber(),
    usdg = await dep('test/Mocks.sol/MockUSDG'),
    keys = await dep('LeashKeys.sol/LeashKeys'),
    F = await dep('LeashFactory.sol/LeashFactory', keys, usdg, parseEther('0.1'), 500000000n),
    k = ml_dsa44.keygen(new Uint8Array(32).fill(7)),
    h = keccak256(k.publicKey),
    sign = (d) => hexlify(ml_dsa44.sign(getBytes(d), k.secretKey));
  await go(keys.register(hexlify(k.publicKey)));
  await go(F.open(h, sign(await F.openDigest(acc[0], h))));
  const vault = (await F.vaultsOf(acc[0]))[0],
    V = new Contract(vault, art('LeashVault.sol/LeashVault').abi, owner),
    { digest, ETH } = await import('../../web/src/core/abi.js');
  const signed = async (fn, action, args) => {
      const deadline = (await P.getBlock('latest')).timestamp + 3600;
      return go(
        V[fn](
          ...args,
          deadline,
          sign(digest(action, args, { chainId: 31337, vault, nonce: await V.nonce(), deadline }))
        )
      );
    },
    now = async () => (await P.getBlock('latest')).timestamp;
  await go(owner.sendTransaction({ to: vault, value: parseEther('0.05') }));
  await go(usdg.mint(acc[0], 10n ** 9n));
  await go(usdg.approve(vault, 10n ** 9n));
  await go(V.depositUsdg(200000000n));
  return {
    url,
    rpc,
    P,
    acc,
    owner,
    usdg,
    V,
    vault,
    factory: await F.getAddress(),
    block,
    go,
    signed,
    now,
    ETH,
    network: (r = url) => ({
      chainId: 31337,
      name: 'the test chain',
      rpc: [].concat(r),
      explorer: null,
      factory: null,
      block,
    }),
    stop: () => node.kill(),
  };
}
