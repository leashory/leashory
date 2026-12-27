// npx hardhat run scripts/deploy.js --network mainnet     YOU run this. It spends gas from PRIVATE_KEY in chain/.env.
// Safe to run again: a contract that is already recorded in deployments/<network>.json is skipped.
const { ethers, network } = require('hardhat'),
  fs = require('fs'),
  path = require('path'),
  USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
  MAX_ETH = ethers.parseEther('0.1'),
  MAX_USDG = 500_000_000n;
(async () => {
  const name = network.name;
  if (!['mainnet', 'fork'].includes(name)) throw new Error('use --network mainnet');
  if (Number((await ethers.provider.getNetwork()).chainId) !== 4663)
    throw new Error('this RPC is not Robinhood Chain');
  const [me] = await ethers.getSigners();
  if (!me) throw new Error('no PRIVATE_KEY in chain/.env');
  const u = new ethers.Contract(
    USDG,
    ['function symbol() view returns(string)', 'function decimals() view returns(uint8)'],
    ethers.provider
  );
  if ((await u.symbol()) !== 'USDG' || Number(await u.decimals()) !== 6)
    throw new Error('the USDG address is wrong');
  const file = path.join(__dirname, '../deployments', name + '.json'),
    d = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { usdg: USDG, txs: {} },
    save = () => fs.writeFileSync(file, JSON.stringify(d, null, 2) + '\n');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  console.log(
    name,
    '| deployer',
    me.address,
    '| balance',
    ethers.formatEther(await ethers.provider.getBalance(me.address)),
    'ETH'
  );
  for (const [k, c, args] of [
    ['keys', 'LeashKeys', () => []],
    ['factory', 'LeashFactory', () => [d.keys, USDG, MAX_ETH, MAX_USDG]],
  ]) {
    // the transaction is written down before we wait for it, so a lost connection never leads to a second deployment
    if (d.txs[k] && !d[k]) {
      console.log('looking for the earlier', c);
      const r = await ethers.provider.waitForTransaction(d.txs[k], 1, 60000).catch(() => null);
      if (r?.status === 1) {
        d[k] = r.contractAddress;
        d.block = Math.min(d.block || Infinity, r.blockNumber);
        save();
      } else if (!r)
        throw new Error(`${d.txs[k]} is still open. Look it up in the explorer before you run this again.`);
    }
    if (d[k]) {
      if ((await ethers.provider.getCode(d[k])) === '0x')
        throw new Error(`${file} names a ${k} that is not on this chain`);
      console.log('already there', c, d[k]);
      continue;
    }
    const x = await (
        await ethers.getContractFactory(c)
      ).deploy(...args(), {
        maxFeePerGas: (await ethers.provider.getBlock('latest')).baseFeePerGas * 3n,
        maxPriorityFeePerGas: 0n,
      }),
      t = x.deploymentTransaction();
    d.txs[k] = t.hash;
    save();
    const r = await t.wait();
    d[k] = r.contractAddress;
    d.block = Math.min(d.block || Infinity, r.blockNumber);
    d.date ||= new Date().toISOString().slice(0, 10);
    save();
    console.log(c.padEnd(13), d[k], 'gas', r.gasUsed.toString());
  }
  const same = async (n, a) => {
    const art = await require('hardhat').artifacts.readArtifact(n),
      code = await ethers.provider.getCode(a),
      w = JSON.parse(fs.readFileSync(path.join(__dirname, `../artifacts/contracts/${n}.sol/${n}.dbg.json`))),
      im = Object.values(
        JSON.parse(fs.readFileSync(path.join(__dirname, `../artifacts/contracts/${n}.sol`, w.buildInfo)))
          .output.contracts[`contracts/${n}.sol`][n].evm.deployedBytecode.immutableReferences || {}
      ).flat(),
      blank = (h) => {
        const b = Buffer.from(h.slice(2), 'hex');
        for (const { start, length } of im) b.fill(0, start, start + length);
        return b.toString('hex');
      };
    return blank(code) === blank(art.deployedBytecode);
  };
  const f = await ethers.getContractAt('LeashFactory', d.factory);
  for (const [what, ok] of [
    ['the key store runs our code', await same('LeashKeys', d.keys)],
    ['the factory runs our code', await same('LeashFactory', d.factory)],
    ['the factory uses the key store', (await f.keys()) === d.keys],
    ['USDG', (await f.usdg()) === USDG],
    ['the ETH limit is 0.1', (await f.maxEth()) === MAX_ETH],
    ['the USDG limit is 500', (await f.maxUsdg()) === MAX_USDG],
  ]) {
    console.log(ok ? 'ok' : 'WRONG', what);
    if (!ok) process.exitCode = 1;
  }
  if (name === 'mainnet' && !process.exitCode) {
    const p = path.join(__dirname, '../../agent/src/networks.js');
    fs.writeFileSync(
      p,
      fs
        .readFileSync(p, 'utf8')
        .replace(/factory: [^,]+, block: [^ }]+/, `factory: '${d.factory}', block: ${d.block}`)
    );
    console.log('agent package updated');
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
