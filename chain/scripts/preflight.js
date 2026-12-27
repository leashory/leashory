// npx hardhat run scripts/preflight.js --network mainnet   Read-only: chain, gas price, USDG, your balance and what the deployment would cost.
const { ethers, network } = require('hardhat'),
  USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
  REST = 32_000_000n; // the flow: a key, a vault and five two-key actions
(async () => {
  const p = ethers.provider,
    id = Number((await p.getNetwork()).chainId),
    price = (await p.getBlock('latest')).baseFeePerGas,
    [me] = await ethers.getSigners(),
    from = me?.address || '0x000000000000000000000000000000000000dEaD';
  if (id !== 4663) throw new Error('this RPC is not Robinhood Chain');
  console.log(
    network.name,
    id,
    '| block',
    await p.getBlockNumber(),
    '| gas price',
    ethers.formatUnits(price, 'gwei'),
    'gwei'
  );
  let sum = 0n;
  for (const [c, a] of [
    ['LeashKeys', []],
    ['LeashFactory', [USDG, USDG, 1, 1]],
  ]) {
    const t = await (await ethers.getContractFactory(c, me)).getDeployTransaction(...a),
      g = await p.estimateGas({ from, data: t.data }),
      n = (t.data.length - 2) / 2;
    sum += g;
    console.log(' ', c.padEnd(13), 'gas', g.toString(), '| creation code', n, 'bytes');
  }
  const need = ((sum + REST) * price * 13n) / 10n + ethers.parseEther('0.0005');
  console.log(
    'deploy',
    ethers.formatEther(sum * price),
    'ETH | deploy and full trial with 30% margin',
    ethers.formatEther(need),
    'ETH'
  );
  if (!me) return console.log('No PRIVATE_KEY in chain/.env yet.');
  const b = await p.getBalance(me.address),
    code = await p.getCode(me.address);
  if (code !== '0x') console.log('WARNING: this wallet has code on it (a delegation). Use a fresh wallet.');
  console.log(
    'deployer',
    me.address,
    'balance',
    ethers.formatEther(b),
    'ETH ->',
    b >= need ? 'OK' : 'TOP UP'
  );
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
