// Watches a vault and says what deserves a look. With the key of the vault's guard it can also freeze. That key can do nothing else.
import { Interface, Transaction, Wallet, ZeroAddress, getAddress, toQuantity } from 'ethers';
import { LeashError, Rpc, NETWORKS, text } from './index.js';
import { signals, FREEZABLE } from './rules.js';
const TERMS =
  'tuple(address agent,address asset,uint128 perPayment,uint128 perDay,uint128 total,uint64 expires)';
const V = new Interface([
  ...['owner', 'pendingOwner', 'recovery', 'guard', 'usdg'].map(
    (n) => `function ${n}() view returns (address)`
  ),
  ...['offerEnds', 'recoveryReadyAt', 'leashCount'].map((n) => `function ${n}() view returns (uint256)`),
  'function frozen() view returns (bool)',
  'function freeze()',
  'function recipientsOf(uint256) view returns (address[])',
  'function leash(uint256) view returns (tuple(address agent,address asset,uint128 perPayment,uint128 perDay,uint128 total,uint128 spent,uint128 spentToday,uint64 day,uint64 expires,bool revoked))',
  'event Deposited(address indexed from,address indexed asset,uint256 amount)',
  'event Withdrawn(address indexed asset,address indexed to,uint256 amount)',
  `event LeashSet(uint256 indexed id,address indexed agent,${TERMS} terms,address[] recipients)`,
  'event LeashRevoked(uint256 indexed id)',
  'event Paid(uint256 indexed id,address indexed to,address indexed asset,uint256 amount,bytes32 memo)',
  'event Frozen()',
  'event Unfrozen()',
  'event KeyChanged(bytes32 indexed oldKeyHash,bytes32 indexed newKeyHash)',
  'event OwnerProposed(address indexed newOwner)',
  'event OwnerChanged(address indexed oldOwner,address indexed newOwner)',
  'event GuardSet(address indexed guard)',
  'event RecoverySet(address indexed recovery)',
  'event RecoveryStarted(address indexed recovery,bytes32 indexed newKeyHash,uint64 readyAt)',
  'event RecoveryCancelled()',
]);
const F = new Interface(['function isVault(address) view returns (bool)']),
  T = new Interface(['function balanceOf(address) view returns (uint256)']),
  utc = (t) => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
  bad = (m) => {
    throw new LeashError('Setup', m);
  },
  same = (a, b) => a.toLowerCase() === b.toLowerCase();
const coin = (v, asset) => (asset === ZeroAddress ? text(v, 18) + ' ETH' : text(v, 6) + ' USDG');
const DID = {
  out: (a) => `Money was taken out: ${coin(a.amount, a.asset)} to ${a.to}.`,
  set: (a) => `Leash ${a.id} was set for ${a.agent}.`,
  key: () => 'The quantum-safe key was replaced.',
  backup: (a) =>
    a.recovery === ZeroAddress
      ? 'The backup address was removed.'
      : `The backup address was set to ${a.recovery}.`,
  guard: (a) => (a.guard === ZeroAddress ? 'The guard was removed.' : `The guard was set to ${a.guard}.`),
  owner: (a) => `The vault has a new owner: ${a.newOwner}.`,
  go: () => 'The agents were allowed to pay again.',
};
const SAY = {
  recovery: (x) =>
    `The backup address ${x.by} is taking this vault over. It can finish on ${utc(
      x.readyAt
    )}. If this is not you, stop it with either key.`,
  offer: (x) =>
    `The vault is offered to ${x.to} until ${utc(x.ends)}. If this is not you, take the offer back.`,
  burst: (x) => `Leash ${x.id} made ${x.count} payments within ${x.minutes} minutes.`,
  day: (x) => `Leash ${x.id} has used ${x.percent}% of today's limit.`,
  total: (x) => `Leash ${x.id} has used ${x.percent}% of its total.`,
  newplace: (x) => `Leash ${x.id} paid ${x.to} for the first time: ${coin(x.amount, x.asset)}.`,
  ends: (x) => `Leash ${x.id} ends on ${utc(x.at)}.`,
  low: (x) => `The vault holds ${coin(x.held, x.asset)}, less than leash ${x.id} may still pay today.`,
  did: (x) => `${DID[x.what](x.args)} Fine if that was you.`,
  nobackup: () => 'No backup address is set. If a key and its backup file are lost, the money stays locked.',
};
export const sentence = (x) => SAY[x.code](x),
  frozeText = (f) =>
    f.tx ? `The vault was frozen. ${f.why}` : `The vault could NOT be frozen: ${f.failed} ${f.why}`;

/** What is told about a signal: plain values only, so it can be sent anywhere. */
export const message = (x) => ({
  kind: x.trouble ? 'trouble' : 'signal',
  level: x.level,
  code: x.code,
  text: x.text,
  tx: x.tx,
});

export class Watch {
  #wallet = null;
  #from;
  #log = [];
  #had = new Set();
  #last = 0;
  #seen = new Set();
  static async open(o = {}) {
    const w = new Watch(),
      net = o.network || NETWORKS.mainnet;
    if (!net.factory) bad(`Leashory is not on ${net.name} yet.`);
    if (!/^0x[0-9a-fA-F]{40}$/.test(o.vault || '')) bad('The address of the vault is missing or wrong.');
    w.net = net;
    w.rpc = new Rpc(net.rpc);
    w.vault = getAddress(o.vault.toLowerCase());
    w.rules = o.rules || {};
    w.freezeOn = o.freezeOn || [];
    w.#from = net.block || 0;
    const odd = w.freezeOn.find((x) => !FREEZABLE.includes(x));
    if (odd) bad(`"${odd}" can't trigger a freeze. Choose from: ${FREEZABLE.join(', ')}.`);
    if (Number(await w.rpc.call('eth_chainId')) !== net.chainId)
      bad(`The RPC is not ${net.name} (chain ${net.chainId}).`);
    if (!(await w.rpc.read(F, net.factory, 'isVault', [w.vault])))
      bad('That address is not a Leashory vault.');
    if (o.key) {
      try {
        w.#wallet = new Wallet(o.key);
      } catch {
        bad('The guard key is not a valid private key.');
      }
      w.guard = w.#wallet.address;
      const g = await w.rpc.read(V, w.vault, 'guard');
      if (!same(g, w.guard))
        bad(
          `This key is ${w.guard}, but the guard of the vault is ${
            g === ZeroAddress ? 'not set' : g
          }. The owner sets it in the vault app, under Watch.`
        );
    } else if (w.freezeOn.length)
      bad('To freeze, the watcher needs the guard key. Make one with: leashory guard-key');
    return w;
  }
  async #read() {
    const b = await this.rpc.call('eth_getBlockByNumber', ['latest', false]),
      at = b.number,
      now = Number(b.timestamp),
      late = Math.floor(Date.now() / 1000) - now;
    if (late > 600) throw new LeashError('Network', `The node is ${Math.round(late / 60)} minutes behind.`);
    const R = (fn, a = []) => this.rpc.read(V, this.vault, fn, a, at),
      n = Number(await R('leashCount')),
      s = {},
      names = ['owner', 'pendingOwner', 'recovery', 'guard', 'frozen', 'usdg'];
    (await Promise.all(names.map((f) => R(f)))).forEach((v, i) => {
      s[names[i]] = v;
    });
    [s.offerEnds, s.recoveryReadyAt] = (await Promise.all([R('offerEnds'), R('recoveryReadyAt')])).map(
      Number
    );
    s.eth = BigInt(await this.rpc.call('eth_getBalance', [this.vault, at]));
    s.usdg = await this.rpc.read(T, s.usdg, 'balanceOf', [this.vault], at);
    s.leashes = [];
    for (let i = 1; i <= n; i++) {
      const [l, recipients] = await Promise.all([R('leash', [i]), R('recipientsOf', [i])]);
      s.leashes.push({ ...l.toObject(), recipients: [...recipients] });
    }
    const head = Number(at),
      got = [];
    for (let from = Math.max(this.net.block || 0, this.#from - 200), step = head - from + 1; from <= head; ) {
      const to = Math.min(head, from + step - 1);
      let g;
      try {
        g = await this.rpc.call('eth_getLogs', [
          { address: this.vault, fromBlock: toQuantity(from), toBlock: toQuantity(to) },
        ]);
      } catch (e) {
        if (!e.rpc || step <= 1000) throw e;
        step = Math.ceil(step / 4);
        continue;
      }
      got.push(...g);
      from = to + 1;
    }
    // the last 200 blocks are read again each time: a node that is a little behind may have left something out
    const id = (g) => g.transactionHash + Number(g.logIndex),
      add = got.filter((g) => !this.#had.has(id(g))),
      blocks = [...new Set(add.map((g) => g.blockNumber))].sort((a, c) => Number(c) - Number(a)),
      T0 = {};
    for (let i = 0; i < blocks.length; i += 20) {
      const part = blocks.slice(i, i + 20),
        t = await Promise.all(part.map((k) => this.rpc.call('eth_getBlockByNumber', [k, false])));
      part.forEach((k, n2) => {
        T0[k] = Number(t[n2].timestamp);
      });
      if (T0[part.at(-1)] < now - 2 * 86400) break;
    } // older ones play no part in any rule
    for (const g of add) {
      this.#had.add(id(g));
      const p = V.parseLog(g);
      if (p)
        this.#log.push({
          name: p.name,
          args: p.args.toObject(),
          time: T0[g.blockNumber] || 0,
          tx: g.transactionHash,
          b: Number(g.blockNumber),
          i: Number(g.logIndex),
        });
    }
    this.#log.sort((a, c) => a.b - c.b || a.i - c.i);
    if (head >= this.#from) this.#from = head + 1;
    return { s, now };
  }
  /** Looks once. `fresh` holds what was not reported before. If a chosen signal is among them, it freezes and says so. */
  async look() {
    const { s, now } = await this.#read(),
      all = signals({ s, log: this.#log, now, rules: this.rules }).map((x) => ({ ...x, text: sentence(x) })),
      warn = (code, t) => all.push({ code, level: 'act', key: code, fresh: false, trouble: true, text: t });
    const is = !!this.#wallet && same(s.guard, this.guard);
    if (this.#wallet && !is)
      warn(
        'notguard',
        `This watcher can't freeze any more: the guard of the vault is ${
          s.guard === ZeroAddress ? 'not set' : s.guard
        }.`
      );
    else if (this.#wallet && this.freezeOn.length) {
      const [held, price] = (
        await Promise.all([
          this.rpc.call('eth_getBalance', [this.guard, 'latest']),
          this.rpc.call('eth_gasPrice'),
        ])
      ).map(BigInt);
      if (held < price * 200000n)
        warn('nogas', `The guard ${this.guard} has too little ETH to freeze the vault. Send it a little.`);
    }
    for (const k of this.#seen)
      if (['notguard', 'nogas'].includes(k) && !all.some((x) => x.key === k)) this.#seen.delete(k);
    const fresh = all.filter((x) => !this.#seen.has(x.key));
    fresh.forEach((x) => this.#seen.add(x.key));
    // a burst or a new place counts if it is new since the last look, and for a first look if it is less than two hours old
    const from = this.#last ? Math.min(this.#last, now - 600) : now - 7200,
      why =
        is &&
        !s.frozen &&
        all.find((x) => this.freezeOn.includes(x.code) && x.fresh && (x.at === undefined || x.at >= from)),
      froze = why
        ? await this.freeze().then(
            (x) => ({ ...x, why: why.text }),
            (e) => ({ failed: e.message, why: why.text })
          )
        : null;
    if (!froze?.failed) this.#last = now;
    return { time: now, frozen: s.frozen || !!froze?.tx, signals: all, fresh, froze };
  }
  /** Freezes the vault with the guard key and waits until the chain has it. */
  async freeze(wait = 60000) {
    if (!this.#wallet) bad('The watcher has no guard key.');
    const from = this.guard,
      data = V.encodeFunctionData('freeze'),
      [gas, price, b, nonce] = await Promise.all([
        this.rpc.call('eth_estimateGas', [{ from, to: this.vault, data }]),
        this.rpc.call('eth_gasPrice'),
        this.rpc.call('eth_getBlockByNumber', ['latest', false]),
        this.rpc.call('eth_getTransactionCount', [from, 'latest']),
      ]),
      base = BigInt(b.baseFeePerGas || price),
      tip = BigInt(price) > base ? BigInt(price) - base : 0n;
    const raw = await this.#wallet.signTransaction({
        type: 2,
        chainId: this.net.chainId,
        nonce: Number(nonce),
        to: this.vault,
        data,
        value: 0n,
        gasLimit: (BigInt(gas) * 13n) / 10n,
        maxFeePerGas: base * 3n + tip,
        maxPriorityFeePerGas: tip,
      }),
      tx = Transaction.from(raw).hash;
    await this.rpc.call('eth_sendRawTransaction', [raw]).catch((e) => {
      if (!/already known|already imported/i.test(e.message)) throw e;
    });
    for (const end = Date.now() + wait; ; ) {
      const r = await this.rpc.call('eth_getTransactionReceipt', [tx]).catch(() => null);
      if (r) {
        if (r.status !== '0x1') throw new LeashError('Failed', 'The freeze did not go through.', { tx });
        return { tx };
      }
      if (Date.now() > end)
        throw new LeashError('Pending', 'The freeze was sent, but it is not on the chain yet.', { tx });
      await new Promise((r2) => setTimeout(r2, 700));
    }
  }
  /** Looks again and again. `tell` gets { kind: 'signal' | 'froze' | 'trouble' | 'back', ... }. A watcher that can't see says so. */
  async run({ every = 15, tell, stop = { now: false } }) {
    let blind = 0,
      failed = '';
    while (!stop.now) {
      try {
        const r = await this.look();
        if (blind >= 3) await tell({ kind: 'back', text: 'The watcher can see the vault again.' });
        blind = 0;
        for (const x of r.fresh) await tell(message(x));
        if (r.froze?.failed !== failed && r.froze)
          await tell({
            kind: r.froze.tx ? 'froze' : 'trouble',
            level: 'act',
            text: frozeText(r.froze),
            tx: r.froze.tx,
          });
        failed = r.froze?.failed || '';
      } catch (e) {
        if (++blind === 3)
          await tell({
            kind: 'trouble',
            level: 'act',
            text: `The watcher can't do its work right now: ${e.message}`,
          });
      }
      await new Promise((r) => setTimeout(r, every * 1000));
    }
  }
}
/** Sends one message to a web address, in a shape that Slack, Discord and your own server understand. */
export async function post(url, m) {
  const body = JSON.stringify({ text: m.text, content: m.text, ...m });
  for (let i = 0; ; i++)
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return;
    } catch (e) {
      if (i >= (m.level === 'act' ? 3 : 1)) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 3 ** i));
    }
}
