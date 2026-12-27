// The practice chain only (chain/scripts/practice.js): a list of steps that ticks itself, and buttons for what a wallet can't do. Not part of the real site.
import { ETH, DAY, REASONS, vaultI } from './core/abi.js';
import { Interface, toQuantity, toBeHex } from 'ethers';
const mint = new Interface(['function mint(address,uint256)']),
  AGENT = '0x' + 'a9e7'.repeat(10),
  SHOP = '0x' + '5409'.repeat(10);
const rpc = async (method, params = []) => {
  const j = await (
    await fetch('/rpc/local', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
  ).json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
};
const wait = async (hash) => {
  for (let i = 0; i < 40; i++) {
    const r = await rpc('eth_getTransactionReceipt', [hash]);
    if (r) return r;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error('Not mined.');
};
export function practice({ E, h, lnk, toast, render }) {
  const s = E.s,
    has = (n, f = () => true) => E.log.some((x) => x.name === n && f(x.args)),
    run = (f, t) => async () => {
      try {
        await f();
        await E.refresh();
        toast(t);
        render();
      } catch (e) {
        const r = REASONS[/custom error '(\w+)/.exec(e.message)?.[1]];
        toast(r ? `Refused. ${r}` : e.message);
      }
    };
  const steps = [
      ['Connect the wallet', !!E.me],
      ['Open a vault', !!s],
      ['Add ETH', has('Deposited', (a) => a.asset === ETH)],
      ['Add USDG', has('Deposited', (a) => a.asset !== ETH)],
      ['Set a leash', has('LeashSet')],
      ['Pay as the agent', has('Paid')],
      ['Freeze', has('Frozen')],
      ['Let them pay again', has('Unfrozen')],
      ['Make the leash tighter', has('LeashShortened')],
      ['Take money out', has('Withdrawn')],
    ],
    n = steps.filter((x) => x[1]).length;
  const money = run(async () => {
    await rpc('hardhat_setBalance', [E.me, toQuantity(2n * 10n ** 18n)]);
    const [from] = await rpc('eth_accounts');
    await wait(
      await rpc('eth_sendTransaction', [
        { from, to: E.C.usdg, data: mint.encodeFunctionData('mint', [E.me, 1000000000n]) },
      ])
    );
  }, 'You have 2 test ETH and 1,000 test USDG more.');
  const pay = run(async () => {
    const i = s.leashes.findIndex((l) => !l.revoked),
      l = s.leashes[i];
    if (!l) throw new Error('Set a leash first.');
    await rpc('hardhat_setBalance', [l.agent, toQuantity(10n ** 18n)]);
    await rpc('hardhat_impersonateAccount', [l.agent]);
    await wait(
      await rpc('eth_sendTransaction', [
        {
          from: l.agent,
          to: E.address,
          data: vaultI.encodeFunctionData('pay', [i + 1, l.recipients[0], l.perPayment, toBeHex(0, 32)]),
        },
      ])
    );
  }, 'The agent paid.');
  const skip = run(async () => {
      await rpc('evm_increaseTime', [14 * DAY]);
      await rpc('evm_mine');
    }, '14 days later.'),
    copy = (t, a) =>
      lnk(t, () =>
        navigator.clipboard.writeText(a).then(
          () => toast(`Copied ${a.slice(0, 6)}…`),
          () => toast(a)
        )
      );
  return h(
    '.demo.prac',
    h('span', h('b', 'Practice chain.'), ' Nothing here has any value.'),
    h('span.sp'),
    h('b', `${n} of ${steps.length}`),
    h(
      'ol',
      steps.map(([t, y]) => h('li' + (y ? '.y' : ''), t, y && h('span.vh', ', done')))
    ),
    E.me && lnk('Get test money', money),
    copy('Copy a sample agent', AGENT),
    copy('Copy a sample shop', SHOP),
    s?.leashes.length > 0 && lnk('Pay as the agent', pay),
    s?.recoveryReadyAt > 0 && lnk('Skip 14 days', skip)
  );
}
