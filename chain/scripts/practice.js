// node scripts/practice.js    Try the app with your own wallet, such as MetaMask, on a chain that runs only on this computer.
// Starts the chain, deploys the contracts, builds the site for it and serves it on http://localhost:5998/app . Stop it with Ctrl+C: everything on the chain is then gone.
const { spawn, spawnSync } = require('child_process'),
  fs = require('fs'),
  path = require('path'),
  { ethers } = require('ethers');
const dir = path.join(__dirname, '..'),
  root = path.join(dir, '..'),
  URL = 'http://127.0.0.1:8560',
  CLI = path.join(dir, 'node_modules/hardhat/internal/cli/cli.js'),
  art = (n, f = n) => {
    const a = JSON.parse(fs.readFileSync(path.join(dir, `artifacts/contracts/${f}.sol/${n}.json`)));
    return [a.abi, a.bytecode];
  };
let node, web;
const end = (c) => {
  node?.kill();
  web?.kill();
  process.exit(c);
};
process.on('SIGINT', () => end(0));
process.on('SIGTERM', () => end(0));
(async () => {
  if (
    await fetch(URL, { method: 'POST', body: '{}' }).then(
      () => true,
      () => false
    )
  )
    throw new Error('Port 8560 is in use. Is the practice chain already running?');
  if (
    spawnSync(process.execPath, [CLI, '--config', 'hardhat.practice.config.js', 'compile'], {
      cwd: dir,
      stdio: ['ignore', 'ignore', 'inherit'],
    }).status
  )
    throw new Error('The contracts did not compile.');
  node = spawn(process.execPath, [CLI, '--config', 'hardhat.practice.config.js', 'node', '--port', '8560'], {
    cwd: dir,
    stdio: 'ignore',
  });
  node.on('exit', (c) => {
    console.error('The chain stopped.');
    end(c || 1);
  });
  const P = new ethers.JsonRpcProvider(URL, 46639999, { staticNetwork: true });
  for (let i = 0; ; i++) {
    try {
      await P.send('eth_chainId', []);
      break;
    } catch (e) {
      if (i > 120) throw e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  const S = await P.getSigner(0),
    dep = async (f, ...a) => {
      const c = await new ethers.ContractFactory(...f, S).deploy(...a);
      await c.waitForDeployment();
      return c.getAddress();
    },
    block = await P.getBlockNumber();
  const usdg = await dep(art('MockUSDG', 'test/Mocks')),
    keys = await dep(art('LeashKeys')),
    factory = await dep(art('LeashFactory'), keys, usdg, ethers.parseEther('0.1'), 500_000_000n);
  fs.mkdirSync(path.join(dir, 'deployments'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'deployments/practice.json'),
    JSON.stringify({ keys, factory, usdg, block }, null, 1)
  );
  if (
    spawnSync(process.execPath, ['build.js', '--practice'], { cwd: path.join(root, 'web'), stdio: 'inherit' })
      .status
  )
    throw new Error('The site did not build.');
  web = spawn(process.execPath, ['serve.js', '--practice'], { cwd: root, stdio: 'ignore' });
  web.on('exit', () => {
    console.error('The site stopped. Is port 5998 in use?');
    end(1);
  });
  console.log(
    '\nReady: http://localhost:5998/app\nOpen it in the browser that has your wallet. Use a new account without real money in it. Ctrl+C stops everything.'
  );
})().catch((e) => {
  console.error(e.message);
  end(1);
});
