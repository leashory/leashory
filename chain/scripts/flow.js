// npx hardhat run scripts/flow.js --network mainnet     YOU run this after deploy.js. It tries the whole vault for real with 0.0003 ETH and, if the
// wallet holds at least 1 USDG, 1 USDG. Everything comes back to your wallet at the end, except network fees. Safe to run again: finished steps are skipped.
// The refusals are sent on purpose, so they are on the chain for everyone to see. Keys for this trial are kept in .flow-keys.json: never share it.
const { ethers, network } = require('hardhat'),
  fs = require('fs'),
  path = require('path'),
  crypto = require('crypto'),
  { ml_dsa44 } = require('@noble/post-quantum/ml-dsa.js');
const e = ethers.parseEther,
  coder = ethers.AbiCoder.defaultAbiCoder(),
  hex = (b) => '0x' + Buffer.from(b).toString('hex'),
  T = 'tuple(address agent,address asset,uint128 perPayment,uint128 perDay,uint128 total,uint64 expires)',
  ARGS = { NEW_LEASH: [T, 'address[]'], WITHDRAW: ['address', 'address', 'uint256'], UNFREEZE: [] },
  ETH = ethers.ZeroAddress;
(async () => {
  const at = (f) => path.join(__dirname, '..', f),
    name = network.name,
    rd = (f) => (fs.existsSync(at(f)) ? JSON.parse(fs.readFileSync(at(f), 'utf8')) : null),
    d = rd(`deployments/${name}.json`),
    kf = name === 'mainnet' ? '.flow-keys.json' : '.flow-keys.fork.json',
    lf = `deployments/${name}-flow.json`;
  if (!d?.factory) throw new Error('run deploy.js first');
  const P = ethers.provider,
    pk = name === 'mainnet' ? process.env.PRIVATE_KEY : process.env.FORK_KEY;
  if (!pk) throw new Error('no PRIVATE_KEY in chain/.env');
  const me = new ethers.Wallet(pk, P),
    K = rd(kf) || { seed: hex(crypto.randomBytes(32)), agent: ethers.Wallet.createRandom().privateKey };
  fs.writeFileSync(at(kf), JSON.stringify(K), { mode: 0o600 });
  const log = rd(lf) || { date: new Date().toISOString().slice(0, 10), steps: [] },
    save = () => fs.writeFileSync(at(lf), JSON.stringify(log, null, 1) + '\n'),
    kp = ml_dsa44.keygen(ethers.getBytes(K.seed)),
    kh = ethers.keccak256(hex(kp.publicKey)),
    sign = (h) => hex(ml_dsa44.sign(ethers.getBytes(h), kp.secretKey)),
    agent = new ethers.Wallet(K.agent, P),
    keys = await ethers.getContractAt('LeashKeys', d.keys),
    F = await ethers.getContractAt('LeashFactory', d.factory),
    usdg = new ethers.Contract(
      d.usdg,
      [
        'function balanceOf(address) view returns(uint256)',
        'function approve(address,uint256) returns(bool)',
      ],
      me
    );
  let V = log.vault && (await ethers.getContractAt('LeashVault', log.vault));
  const step = async (id, what, f, refused) => {
    if (log.steps.some((x) => x.id === id)) return console.log('done before:', what);
    const { who = me, to, data = '0x', value = 0n, gas } = await f(),
      gasLimit = gas || ((await P.estimateGas({ from: who.address, to, data, value })) * 12n) / 10n,
      fee = (await P.getBlock('latest')).baseFeePerGas;
    const raw = await who.signTransaction(
        await who.populateTransaction({
          to,
          data,
          value,
          gasLimit,
          maxFeePerGas: fee * 3n,
          maxPriorityFeePerGas: 0n,
          type: 2,
        })
      ),
      hash = ethers.keccak256(raw);
    await P.send('eth_sendRawTransaction', [raw]).catch((x) => {
      if (!refused) throw x;
    });
    let r = null;
    for (let i = 0; i < 120 && !r; i++) {
      r = await P.getTransactionReceipt(hash);
      if (!r) await new Promise((o) => setTimeout(o, 500));
    }
    if (!r) throw new Error(`${what}: ${hash} is not on the chain yet. Run this again in a minute.`);
    if ((r.status === 0) !== !!refused)
      throw new Error(`${what}: expected ${refused ? 'a refusal' : 'success'}, see ${hash}`);
    if (refused) {
      const why = await P.call({ from: who.address, to, data, blockTag: r.blockNumber }).then(
        () => 'none',
        (x) =>
          V.interface.getError(
            (JSON.stringify({ data: x.data, info: x.info, error: x.error }) + x.message).match(
              /"data":"(0x[0-9a-f]{8})"/i
            )?.[1] || '0x00000000'
          )?.name
      );
      if (why !== refused) throw new Error(`${what}: refused with ${why}, expected ${refused}`);
    }
    log.steps.push({ id, what, tx: hash, gas: Number(r.gasUsed), ...(refused ? { refused } : {}) });
    save();
    console.log((refused ? 'refused: ' + refused : 'ok').padEnd(22), what, '| gas', r.gasUsed.toString());
    return r;
  };
  const both = async (fn, action, args) => {
    const deadline = (await P.getBlock('latest')).timestamp + 3600,
      dg = await V.digest(
        await V[action](),
        ARGS[action].length ? coder.encode(ARGS[action], args) : '0x',
        await V.nonce(),
        deadline
      );
    return { to: log.vault, data: V.interface.encodeFunctionData(fn, [...args, deadline, sign(dg)]) };
  };
  const one = (fn, ...a) => ({ to: log.vault, data: V.interface.encodeFunctionData(fn, a) }),
    pay = (id, to, amt, memo, refused) => () => ({
      who: agent,
      ...one('pay', id, to, amt, ethers.encodeBytes32String(memo)),
      ...(refused ? { gas: 200000n } : {}),
    }),
    day = async () => (await P.getBlock('latest')).timestamp + 7 * 86400;
  await step('register', 'Register a quantum-safe key', () => ({
    to: d.keys,
    data: keys.interface.encodeFunctionData('register', [hex(kp.publicKey)]),
  }));
  await step('open', 'Open a vault', async () => ({
    to: d.factory,
    data: F.interface.encodeFunctionData('open', [kh, sign(await F.openDigest(me.address, kh))]),
  }));
  if (!V) {
    log.vault = (await F.vaultsOf(me.address)).at(-1);
    save();
    V = await ethers.getContractAt('LeashVault', log.vault);
  }
  await step('deposit', 'Add 0.0003 ETH', () => ({ to: log.vault, value: e('0.0003') }));
  await step('fund', 'Give the agent a little ETH for fees', async () => ({
    to: agent.address,
    value: 3_000_000n * (await P.getBlock('latest')).baseFeePerGas * 3n,
  }));
  await step('leash', 'Set a leash with both keys', async () =>
    both('newLeash', 'NEW_LEASH', [
      {
        agent: agent.address,
        asset: ETH,
        perPayment: e('0.0001'),
        perDay: e('0.00015'),
        total: e('0.0002'),
        expires: await day(),
      },
      [me.address],
    ])
  );
  await step('pay', 'The agent pays 0.0001 ETH', pay(1, me.address, e('0.0001'), 'trial-1'));
  await step(
    'over',
    'The agent tries 0.0002 ETH at once',
    pay(1, me.address, e('0.0002'), 'trial-2', 1),
    'OverPayment'
  );
  await step(
    'daily',
    'The agent tries more than is left today',
    pay(1, me.address, e('0.0001'), 'trial-3', 1),
    'OverDaily'
  );
  await step(
    'stranger',
    'The agent tries an address that is not listed',
    pay(1, '0x000000000000000000000000000000000000dEaD', 1n, 'trial-4', 1),
    'NotAllowed'
  );
  await step('freeze', 'Freeze with the wallet alone', () => one('freeze'));
  await step(
    'frozen',
    'The agent tries to pay while frozen',
    pay(1, me.address, 1n, 'trial-5', 1),
    'IsFrozen'
  );
  await step(
    'alone',
    'The wallet alone tries to take money out',
    async () => ({
      ...one('withdraw', ETH, me.address, 1n, await day(), '0x' + '00'.repeat(2420)),
      gas: 6_000_000n,
    }),
    'BadSignature'
  );
  await step('unfreeze', 'Let the agent pay again with both keys', () => both('unfreeze', 'UNFREEZE', []));
  if (
    log.steps.some((x) => x.id === 'u-approve') ||
    (!log.steps.some((x) => x.id === 'withdraw') && (await usdg.balanceOf(me.address)) >= 1_000_000n)
  ) {
    await step('u-approve', 'Allow the vault to take 1 USDG', () => ({
      to: d.usdg,
      data: usdg.interface.encodeFunctionData('approve', [log.vault, 1_000_000n]),
    }));
    await step('u-deposit', 'Add 1 USDG', () => one('depositUsdg', 1_000_000n));
    await step('u-leash', 'Set a USDG leash with both keys', async () =>
      both('newLeash', 'NEW_LEASH', [
        {
          agent: agent.address,
          asset: d.usdg,
          perPayment: 500_000n,
          perDay: 500_000n,
          total: 500_000n,
          expires: await day(),
        },
        [me.address],
      ])
    );
    await step('u-pay', 'The agent pays 0.5 USDG', pay(2, me.address, 500_000n, 'trial-6'));
    await step(
      'u-over',
      'The agent tries another 0.5 USDG',
      pay(2, me.address, 500_000n, 'trial-7', 1),
      'OverDaily'
    );
    await step('u-withdraw', 'Take the USDG out with both keys', async () =>
      both('withdraw', 'WITHDRAW', [d.usdg, me.address, await usdg.balanceOf(log.vault)])
    );
    await step('u-revoke', 'End the USDG leash', () => one('revoke', 2));
  } else console.log('no USDG in the wallet: the USDG part is left out');
  await step('withdraw', 'Take the ETH out with both keys', async () =>
    both('withdraw', 'WITHDRAW', [ETH, me.address, await P.getBalance(log.vault)])
  );
  await step('revoke', 'End the leash', () => one('revoke', 1));
  log.done = (await P.getBalance(log.vault)) === 0n && (await usdg.balanceOf(log.vault)) === 0n;
  save();
  console.log(
    log.done ? 'all done, the vault is empty again' : 'CHECK: money left in the vault',
    log.vault,
    '| total gas',
    log.steps.reduce((a, x) => a + x.gas, 0)
  );
  if (!log.done) process.exit(1);
})().catch((x) => {
  console.error(x.message.slice(0, 600));
  process.exit(1);
});
