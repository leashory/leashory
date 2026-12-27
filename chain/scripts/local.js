// Only for the test chain on this computer: npx hardhat run scripts/local.js --network localhost
const { ethers, network } = require('hardhat'),
  fs = require('fs'),
  path = require('path');
(async () => {
  if (network.name !== 'localhost' || Number((await ethers.provider.getNetwork()).chainId) !== 31337)
    throw new Error('local test chain only');
  const W = await ethers.getSigners(),
    dep = async (n, ...a) => {
      const c = await (await ethers.getContractFactory(n)).deploy(...a);
      await c.waitForDeployment();
      return c;
    };
  const block = await ethers.provider.getBlockNumber(),
    usdg = await dep('MockUSDG'),
    keys = await dep('LeashKeys'),
    factory = await dep('LeashFactory', keys, usdg, ethers.parseEther('0.1'), 500_000_000n);
  for (const w of W.slice(0, 4)) await (await usdg.mint(w, 1_000_000_000n)).wait();
  const out = path.join(__dirname, '../deployments/local.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(
    out,
    JSON.stringify(
      {
        keys: await keys.getAddress(),
        factory: await factory.getAddress(),
        usdg: await usdg.getAddress(),
        block,
      },
      null,
      1
    )
  );
  console.log('local contracts ready');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
