// node scripts/rehearse.js [--stay]    A full dress rehearsal on a copy of Robinhood Chain on this computer. Nothing is sent to the real chain.
// --stay keeps the copy running on port 8559 afterwards, for trying the app and the agent on it. Stop it with Ctrl+C.
const { spawn } = require('child_process'),
  fs = require('fs'),
  path = require('path'),
  { ethers } = require('ethers'),
  dir = path.join(__dirname, '..'),
  REAL = 'https://rpc.mainnet.chain.robinhood.com',
  FORK = 'http://127.0.0.1:8559',
  USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
  hh = path.join(dir, 'node_modules/hardhat/internal/cli/bootstrap.js');
const rpc = async (u, method, params = []) => {
  const j = await (
    await fetch(u, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
  ).json();
  if (j.error) throw new Error(method + ': ' + j.error.message);
  return j.result;
};
(async () => {
  for (const f of ['deployments/fork.json', 'deployments/fork-flow.json', '.flow-keys.fork.json'])
    fs.rmSync(path.join(dir, f), { force: true });
  const me = ethers.Wallet.createRandom(),
    block = Number(await rpc(REAL, 'eth_blockNumber')) - 20,
    env = { ...process.env, FORK_KEY: me.privateKey, FORK_BLOCK: String(block) };
  const node = spawn(process.execPath, [hh, 'node', '--config', 'hardhat.fork.config.js', '--port', '8559'], {
      cwd: dir,
      env: { ...env, FORK_NODE: '1' },
      stdio: 'ignore',
    }),
    end = (c) => {
      node.kill();
      process.exit(c);
    };
  process.on('SIGINT', () => end(0));
  process.on('SIGTERM', () => end(0));
  for (let i = 0; ; i++) {
    try {
      await rpc(FORK, 'eth_chainId');
      break;
    } catch (e) {
      if (i > 200) throw e;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  console.log('copy of Robinhood Chain at block', block);
  const run = (s, more = {}) =>
    new Promise((ok, no) => {
      console.log('\n---', s);
      const p = spawn(
        process.execPath,
        [
          hh,
          'run',
          '--no-compile',
          '--config',
          'hardhat.fork.config.js',
          '--network',
          'fork',
          'scripts/' + s,
        ],
        { cwd: dir, env: { ...env, ...more }, stdio: 'inherit' }
      );
      p.on('close', (c) => (c ? no(new Error(s + ' failed')) : ok()));
    });
  try {
    await rpc(FORK, 'hardhat_setBalance', [me.address, ethers.toQuantity(ethers.parseEther('0.01'))]);
    // real USDG from an address that holds a lot of it on this copy
    const i = new ethers.Interface([
        'event Transfer(address indexed,address indexed,uint256)',
        'function balanceOf(address) view returns(uint256)',
        'function transfer(address,uint256)',
      ]),
      logs = await rpc(REAL, 'eth_getLogs', [
        {
          address: USDG,
          fromBlock: ethers.toQuantity(block - 2000),
          toBlock: ethers.toQuantity(block),
          topics: [i.getEvent('Transfer').topicHash],
        },
      ]);
    let rich,
      most = 0n;
    for (const a of [...new Set(logs.map((l) => '0x' + l.topics[2].slice(26)))].slice(0, 25)) {
      const b = BigInt(
        await rpc(FORK, 'eth_call', [{ to: USDG, data: i.encodeFunctionData('balanceOf', [a]) }, 'latest'])
      );
      if (b > most) [rich, most] = [a, b];
    }
    if (most < 2_000_000_000n) throw new Error('no USDG holder found, run again');
    await rpc(FORK, 'hardhat_setBalance', [rich, '0xde0b6b3a7640000']);
    await rpc(FORK, 'hardhat_impersonateAccount', [rich]);
    await rpc(FORK, 'eth_sendTransaction', [
      { from: rich, to: USDG, data: i.encodeFunctionData('transfer', [me.address, 1_000_000_000n]) },
    ]);
    await rpc(FORK, 'hardhat_stopImpersonatingAccount', [rich]);
    await run('preflight.js');
    await run('deploy.js');
    await run('deploy.js');
    await run('flow.js');
    await run('flow.js');
    console.log('\nrehearsal passed');
  } catch (e) {
    console.log('\nREHEARSAL FAILED:', e.message);
    if (!process.argv.includes('--stay')) end(1);
    process.exitCode = 1;
  }
  if (!process.argv.includes('--stay')) end(0);
  fs.writeFileSync(path.join(dir, 'deployments/fork.key'), me.privateKey);
  console.log('staying on', FORK);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
