// node scripts/mainnet-sim.js    Read-only, no key. Runs our compiled code inside Robinhood Chain's own EVM (eth_call with a code override).
const { ethers } = require('ethers'),
  { ml_dsa44 } = require('@noble/post-quantum/ml-dsa.js'),
  crypto = require('crypto'),
  RPC = 'https://rpc.mainnet.chain.robinhood.com',
  hex = (u) => '0x' + Buffer.from(u).toString('hex'),
  at = '0x00000000000000000000000000000000a57e5402',
  from = '0x000000000000000000000000000000000000dEaD',
  A = require('../artifacts/contracts/LeashKeys.sol/LeashKeys.json'),
  I = new ethers.Interface(A.abi);
const rpc = async (method, params) => {
  const j = await (
    await fetch(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
  ).json();
  if (j.error) throw new Error(JSON.stringify(j.error).slice(0, 300));
  return j.result;
};
(async () => {
  const k = ml_dsa44.keygen(crypto.randomBytes(32)),
    kh = ethers.keccak256(hex(k.publicKey)),
    d = crypto.randomBytes(32),
    s = ml_dsa44.sign(d, k.secretKey),
    bad = s.slice();
  bad[100] ^= 1;
  let pass = 0;
  const reg = I.encodeFunctionData('register', [hex(k.publicKey)]);
  // the stored parts are worked out here in the local EVM first, then placed on the real chain for one call
  const hre = require('hardhat'),
    L = await (await hre.ethers.getContractFactory('LeashKeys')).deploy();
  await (await L.register(hex(k.publicKey))).wait();
  const over = { [at]: { code: A.deployedBytecode, stateDiff: {} } },
    base = BigInt(
      ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(['bytes32', 'uint256'], [kh, 0]))
    );
  for (let i = 0; i < 5; i++) {
    const p = await L.partStore(kh, i);
    over[at].stateDiff[ethers.toBeHex(base + BigInt(i), 32)] = ethers.zeroPadValue(p, 32);
    over[p] = { code: await hre.ethers.provider.getCode(p) };
  }
  for (const [what, sig, want] of [
    ['valid signature', s, true],
    ['one flipped bit', bad, false],
  ]) {
    const r = I.decodeFunctionResult(
      'verify',
      await rpc('eth_call', [
        { from, to: at, data: I.encodeFunctionData('verify', [kh, hex(d), hex(sig)]) },
        'latest',
        over,
      ])
    )[0];
    console.log(what, '->', r);
    if (r === want) pass++;
  }
  const g = BigInt(
    await rpc('eth_estimateGas', [
      { from, to: at, data: reg },
      'latest',
      { [at]: { code: A.deployedBytecode } },
    ])
  );
  console.log('registering a key, estimated by the real chain:', g.toString(), 'gas');
  if (g < 32_000_000n) pass++;
  console.log(pass + ' of 3 as expected');
  process.exit(pass === 3 ? 0 : 1);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
