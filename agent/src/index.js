// Leashory for agents: look up the limits, test a payment, make it, and read back what was paid.
// The agent key stays in this process. Only signed transactions go to the RPC.
import {
  Interface,
  Transaction,
  Wallet,
  ZeroAddress,
  ZeroHash,
  getAddress,
  hexlify,
  toUtf8Bytes,
  toUtf8String,
  toBeHex,
  isHexString,
} from 'ethers';
import { NETWORKS } from './networks.js';
export { NETWORKS };

export const REASONS = {
  NoSuchLeash: 'There is no such leash.',
  NotAgent: 'This key is not the agent of that leash.',
  IsFrozen: 'The owner froze the vault. No agent can pay.',
  IsRevoked: 'The owner ended this leash for good.',
  Ended: 'This leash has passed its end date.',
  NotAllowed: 'That recipient is not on the list the owner allowed.',
  ZeroAmount: 'The amount is zero.',
  OverPayment: 'That is more than one payment may be.',
  OverDaily: 'That is more than this leash has left today.',
  OverTotal: 'That is more than this leash has left in total.',
  NotEnough: 'The vault does not hold enough.',
  TransferFailed: 'The recipient or the token did not accept the transfer.',
};
const vaultI = new Interface([
  ...Object.keys(REASONS).map((n) => `error ${n}()`),
  'function pay(uint256 id,address to,uint256 amount,bytes32 memo)',
  'function check(uint256 id,address agent,address to,uint256 amount) view returns (bytes4)',
  'function leashCount() view returns (uint256)',
  'function frozen() view returns (bool)',
  'function usdg() view returns (address)',
  'function leftToday(uint256) view returns (uint256)',
  'function recipientsOf(uint256) view returns (address[])',
  'function leash(uint256) view returns (tuple(address agent,address asset,uint128 perPayment,uint128 perDay,uint128 total,uint128 spent,uint128 spentToday,uint64 day,uint64 expires,bool revoked))',
  'event Paid(uint256 indexed id,address indexed to,address indexed asset,uint256 amount,bytes32 memo)',
]);
const factoryI = new Interface(['function isVault(address) view returns (bool)']),
  tokenI = new Interface(['function balanceOf(address) view returns (uint256)']);

/** `code` is a contract reason from REASONS, or: BadInput, Setup, NoGas, FeeTooHigh, Busy, Pending, Network, Failed. */
export class LeashError extends Error {
  constructor(code, message, more = {}) {
    super(message);
    this.name = 'LeashError';
    this.code = code;
    Object.assign(this, more);
  }
}
const fail = (code, message, more) => {
  throw new LeashError(code, message, more);
};
const refusal = (code, more) => new LeashError(code, REASONS[code], { refused: true, ...more });

export const units = (text, dec, sym = '') => {
  if (typeof text !== 'string')
    fail('BadInput', 'Give the amount as text, for example "0.002". Numbers can lose digits.');
  const m = text.trim().match(/^(\d{1,20})(?:\.(\d+))?$/);
  if (!m) fail('BadInput', 'The amount must be plain digits with a dot for decimals, for example "0.002".');
  if ((m[2] || '').length > dec) fail('BadInput', `${sym || 'This asset'} has at most ${dec} decimals.`);
  return BigInt(m[1] + (m[2] || '').padEnd(dec, '0'));
};
export const text = (v, dec) => {
  const s = v.toString().padStart(dec + 1, '0'),
    f = s.slice(-dec).replace(/0+$/, '');
  return s.slice(0, -dec) + (f ? '.' + f : '');
};
const addr = (a, what) => {
  try {
    if (!/^0x[0-9a-fA-F]{40}$/.test(a)) throw 0;
    return getAddress(a);
  } catch {
    return fail('BadInput', `The ${what} is not a valid address.`);
  }
};
/** A reference is written into the public Paid event, so it has to fit 32 bytes and is never secret. */
const memoOf = (ref) => {
  if (ref === undefined || ref === null) return ZeroHash;
  if (typeof ref !== 'string' || !/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(ref) || ref.length > 32)
    fail('BadInput', 'The reference must be 1 to 32 plain characters.');
  return hexlify(toUtf8Bytes(ref)).padEnd(66, '0');
};
const refOf = (memo) => {
  const h = memo.replace(/(00)+$/, '');
  if (h.length <= 2 || h.length % 2) return null;
  try {
    const t = toUtf8String(h);
    return /^[\x20-\x7e]+$/.test(t) ? t : null;
  } catch {
    return null;
  }
};
const iso = (t) => new Date(Number(t) * 1000).toISOString(),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Rpc {
  constructor(urls) {
    this.urls = urls;
    this.good = 0;
    this.id = 1;
  }
  /** A definite answer from a node (also an error) ends it. Only a node that can't be reached is skipped. */
  async call(method, params = []) {
    let last;
    for (let k = 0; k < this.urls.length; k++) {
      const n = (this.good + k) % this.urls.length;
      let j;
      try {
        const ask = () =>
            fetch(this.urls[n], {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ jsonrpc: '2.0', id: this.id++, method, params }),
              signal: AbortSignal.timeout(20000),
            }),
          r = await ask().catch((e) => {
            if (e.cause?.code === 'ECONNRESET' && method !== 'eth_sendRawTransaction') return ask();
            throw e;
          });
        /* a node may have closed an idle connection */ if (!r.ok && r.status !== 400)
          throw new Error('HTTP ' + r.status);
        j = await r.json();
        if (!j || !('result' in j || 'error' in j)) throw new Error('no answer');
      } catch (e) {
        last = e;
        continue;
      }
      if (j.error)
        throw Object.assign(new Error(j.error.message || 'RPC error'), {
          rpc: true,
          data: typeof j.error.data === 'string' ? j.error.data : j.error.data?.data,
        });
      this.good = n;
      return j.result;
    }
    fail('Network', 'The chain could not be reached. Try again later.', { cause: last });
  }
  async read(i, to, fn, args = [], block = 'latest') {
    return i.decodeFunctionResult(
      fn,
      await this.call('eth_call', [{ to, data: i.encodeFunctionData(fn, args) }, block])
    )[0];
  }
}

export class Leash {
  #wallet;
  #queue = Promise.resolve();
  /** Checks the network and the vault before anything else, then finds the leash that belongs to this key. */
  static async open(o = {}) {
    const base =
      o.network === undefined || typeof o.network === 'string' ? NETWORKS[o.network || 'mainnet'] : o.network;
    if (!base) fail('Setup', `Unknown network "${o.network}".`);
    const net = { ...base, ...(o.rpc ? { rpc: [].concat(o.rpc) } : {}) };
    if (!net.factory) fail('Setup', `Leashory is not on ${net.name} yet.`);
    if (!o.vault) fail('Setup', 'The address of the vault is missing.');
    const l = new Leash();
    l.net = net;
    l.rpc = new Rpc(net.rpc);
    l.vault = addr(o.vault, 'vault address');
    l.maxFee = units(o.maxFee ?? '0.001', 18, 'ETH');
    if (o.key) {
      try {
        l.#wallet = new Wallet(o.key);
      } catch {
        fail('Setup', 'The agent key is not a valid private key.');
      }
      l.agent = l.#wallet.address;
    } else if (o.agent) l.agent = addr(o.agent, 'agent address');
    else fail('Setup', 'The agent key is missing.');
    if (Number(await l.rpc.call('eth_chainId')) !== net.chainId)
      fail('Setup', `The RPC is not ${net.name} (chain ${net.chainId}).`);
    if (!(await l.rpc.read(factoryI, net.factory, 'isVault', [l.vault])))
      fail('Setup', 'That address is not a Leashory vault.');
    l.usdg = await l.rpc.read(vaultI, l.vault, 'usdg');
    const n = Number(await l.rpc.read(vaultI, l.vault, 'leashCount')),
      want = o.leash === undefined || o.leash === '' ? null : Number(o.leash);
    if (want !== null && (!Number.isInteger(want) || want < 1 || want > n)) throw refusal('NoSuchLeash');
    const mine = [];
    for (const id of want ? [want] : Array.from({ length: n }, (_, i) => i + 1)) {
      const x = await l.rpc.read(vaultI, l.vault, 'leash', [id]);
      if (x.agent === l.agent) mine.push({ id, open: !x.revoked, asset: x.asset });
    }
    if (!mine.length) throw refusal('NotAgent', { agent: l.agent });
    const live = mine.filter((x) => x.open),
      pick = live.length ? live : mine.slice(-1);
    if (pick.length > 1)
      fail(
        'Setup',
        `This key has ${pick.length} leashes in that vault (${pick
          .map((x) => x.id)
          .join(', ')}). Say which one to use.`
      );
    l.id = pick[0].id;
    l.eth = pick[0].asset === ZeroAddress;
    l.asset = l.eth ? 'ETH' : 'USDG';
    l.dec = l.eth ? 18 : 6;
    l.token = pick[0].asset;
    return l;
  }
  #amount(a) {
    return units(a, this.dec, this.asset);
  }

  /** Everything the agent may do right now. Amounts are text in the asset of the leash. */
  async limits() {
    const b = await this.rpc.call('eth_getBlockByNumber', ['latest', false]),
      at = b.number,
      now = Number(b.timestamp),
      R = (fn, a = [this.id]) => this.rpc.read(vaultI, this.vault, fn, a, at);
    const [l, list, left, frozen, held, gas] = await Promise.all([
      R('leash'),
      R('recipientsOf'),
      R('leftToday'),
      R('frozen', []),
      this.eth
        ? this.rpc.call('eth_getBalance', [this.vault, at]).then(BigInt)
        : this.rpc.read(tokenI, this.usdg, 'balanceOf', [this.vault], at),
      this.rpc.call('eth_getBalance', [this.agent, at]).then(BigInt),
    ]);
    const t = (v) => text(v, this.dec),
      totalLeft = l.total > l.spent ? l.total - l.spent : 0n,
      max = [left, l.perPayment, held].reduce((a, c) => (c < a ? c : a));
    const why = frozen
      ? 'IsFrozen'
      : l.revoked
      ? 'IsRevoked'
      : now >= Number(l.expires)
      ? 'Ended'
      : !list.length
      ? 'NotAllowed'
      : !totalLeft
      ? 'OverTotal'
      : !left
      ? 'OverDaily'
      : !held
      ? 'NotEnough'
      : null;
    return {
      vault: this.vault,
      leash: this.id,
      agent: this.agent,
      asset: this.asset,
      canPay: !why,
      reason: why,
      why:
        why &&
        (why === 'NotAllowed'
          ? 'The owner removed every recipient.'
          : why === 'OverDaily'
          ? 'Today’s limit is used up.'
          : why === 'OverTotal'
          ? 'The total is used up.'
          : REASONS[why]),
      mostInOnePayment: why ? '0' : t(max),
      perPayment: t(l.perPayment),
      leftToday: t(left),
      perDay: t(l.perDay),
      leftInTotal: t(totalLeft),
      total: t(l.total),
      vaultHolds: t(held),
      recipients: [...list],
      ends: iso(l.expires),
      dayRestarts: iso((Math.floor(now / 86400) + 1) * 86400),
      agentGas: text(gas, 18),
    };
  }

  /** Asks the contract whether this payment would pass now. Sends nothing. */
  async check({ to, amount }) {
    const r = addr(to, 'recipient'),
      n = this.#amount(amount),
      sel = await this.rpc.read(vaultI, this.vault, 'check', [this.id, this.agent, r, n]);
    if (sel === '0x00000000') return { ok: true, reason: null, why: null };
    const reason = vaultI.getError(sel)?.name || 'Failed';
    return { ok: false, reason, why: REASONS[reason] || 'The contract refused it.' };
  }

  /**
   * Pays, and waits until the chain has it. A refusal throws a LeashError with `refused: true` and the contract's reason.
   * With `ref`, the same reference is never paid twice from this leash. Code "Pending" means it was sent but not seen yet: ask status(tx), don't pay again.
   */
  pay(p) {
    const run = this.#queue.then(() => this.#pay(p));
    this.#queue = run.catch(() => {});
    return run;
  }
  async #pay({ to, amount, ref, wait = 60000 }) {
    if (!this.#wallet) fail('Setup', 'Without the agent key this can only read.');
    const r = addr(to, 'recipient'),
      n = this.#amount(amount),
      memo = memoOf(ref);
    const [seen, waiting] = (
      await Promise.all(
        ['latest', 'pending'].map((b) => this.rpc.call('eth_getTransactionCount', [this.agent, b]))
      )
    ).map(Number);
    if (waiting > seen)
      fail(
        'Busy',
        'An earlier transaction of this agent is still waiting. Let it finish first, so nothing is paid twice.'
      );
    if (memo !== ZeroHash) {
      const old = (await this.#paid()).find((x) => x.memo === memo);
      if (old) {
        if (old.to !== r || old.amount !== n)
          fail(
            'BadInput',
            `The reference "${ref}" was already used for another payment: ${text(old.amount, this.dec)} ${
              this.asset
            } to ${old.to}.`,
            { tx: old.tx }
          );
        return { ...this.#receipt(old.tx, r, n, ref), alreadyPaid: true };
      }
    }
    const c = await this.check({ to: r, amount });
    if (!c.ok) throw refusal(c.reason);
    const data = vaultI.encodeFunctionData('pay', [this.id, r, n, memo]);
    let gas;
    try {
      gas =
        (BigInt(await this.rpc.call('eth_estimateGas', [{ from: this.agent, to: this.vault, data }])) * 13n) /
        10n;
    } catch (e) {
      throw this.#say(e);
    }
    const [price, block, have] = await Promise.all([
        this.rpc.call('eth_gasPrice').then(BigInt),
        this.rpc.call('eth_getBlockByNumber', ['latest', false]),
        this.rpc.call('eth_getBalance', [this.agent, 'latest']).then(BigInt),
      ]),
      baseFee = BigInt(block.baseFeePerGas || price),
      tip = price > baseFee ? price - baseFee : 0n,
      maxFeePerGas = baseFee * 2n + tip;
    if (gas * maxFeePerGas > this.maxFee)
      fail(
        'FeeTooHigh',
        `The network fee could reach ${text(gas * maxFeePerGas, 18)} ETH, more than the ${text(
          this.maxFee,
          18
        )} ETH this agent accepts.`
      );
    if (have < gas * maxFeePerGas)
      fail(
        'NoGas',
        `The agent needs about ${text(gas * maxFeePerGas, 18)} ETH for the network fee and holds ${text(
          have,
          18
        )} ETH. Send a little ETH to ${this.agent}.`
      );
    const raw = await this.#wallet.signTransaction({
        type: 2,
        chainId: this.net.chainId,
        nonce: seen,
        to: this.vault,
        data,
        value: 0n,
        gasLimit: gas,
        maxFeePerGas,
        maxPriorityFeePerGas: tip,
      }),
      tx = Transaction.from(raw).hash;
    try {
      await this.rpc.call('eth_sendRawTransaction', [raw]);
    } catch (e) {
      if (e.rpc && !/already known|already imported/i.test(e.message)) {
        const s = await this.status(tx).catch(() => null);
        if (!s || s.state === 'unknown') throw this.#say(e);
      }
    } // not reached: it may still have arrived, so the receipt decides
    for (const end = Date.now() + wait; ; ) {
      const s = await this.status(tx).catch(() => null);
      if (s?.state === 'paid') return this.#receipt(tx, r, n, ref);
      if (s?.state === 'failed') {
        const again = await this.check({ to: r, amount }).catch(() => null);
        throw again && !again.ok
          ? refusal(again.reason, { tx })
          : new LeashError(
              'Failed',
              'The transaction was included but the payment did not go through. No money left the vault.',
              { tx }
            );
      }
      if (Date.now() > end)
        fail('Pending', `Sent, but not on the chain yet. Do not pay again. Ask for the status of ${tx}.`, {
          tx,
        });
      await sleep(700);
    }
  }
  #receipt(tx, to, n, ref) {
    return {
      paid: true,
      tx,
      to,
      amount: text(n, this.dec),
      asset: this.asset,
      ref: ref ?? null,
      link: this.net.explorer ? `${this.net.explorer}/tx/${tx}` : null,
    };
  }
  #say(e) {
    if (!e.rpc) return e;
    try {
      const n = vaultI.parseError(e.data)?.name;
      if (REASONS[n]) return refusal(n);
    } catch {
      /* not one of ours */
    }
    return new LeashError(
      /insufficient funds|doesn't have enough funds/i.test(e.message) ? 'NoGas' : 'Failed',
      /insufficient funds|doesn't have enough funds/i.test(e.message)
        ? `The agent holds too little ETH for the network fee. Send a little to ${this.agent}.`
        : `The chain did not take the transaction: ${e.message.slice(0, 160)}`
    );
  }

  /** "paid", "failed", "waiting" (known, not included yet) or "unknown" (no node has seen it). Only for payments of this leash. */
  async status(tx) {
    if (!isHexString(tx, 32)) fail('BadInput', 'That is not a transaction hash.');
    const r = await this.rpc.call('eth_getTransactionReceipt', [tx]);
    if (!r)
      return { tx, state: (await this.rpc.call('eth_getTransactionByHash', [tx])) ? 'waiting' : 'unknown' };
    if (r.status !== '0x1') return { tx, state: 'failed' };
    const hit = r.logs
      .filter((g) => g.address.toLowerCase() === this.vault.toLowerCase())
      .map((g) => vaultI.parseLog(g))
      .find((g) => g?.name === 'Paid' && Number(g.args.id) === this.id);
    if (!hit) fail('BadInput', 'That transaction is not a payment of this leash.');
    return {
      tx,
      state: 'paid',
      to: hit.args.to,
      amount: text(hit.args.amount, this.dec),
      asset: this.asset,
      ref: refOf(hit.args.memo),
    };
  }
  async #paid() {
    const head = Number(await this.rpc.call('eth_blockNumber')),
      topics = vaultI.encodeFilterTopics('Paid', [this.id]),
      out = [];
    let from = this.net.block || 0,
      step = head - from + 1;
    while (from <= head) {
      const to = Math.min(head, from + step - 1);
      let got;
      try {
        got = await this.rpc.call('eth_getLogs', [
          {
            address: this.vault,
            topics,
            fromBlock: toBeHex(from).replace(/^0x0+(?=.)/, '0x'),
            toBlock: toBeHex(to).replace(/^0x0+(?=.)/, '0x'),
          },
        ]);
      } catch (e) {
        if (!e.rpc || step <= 1000)
          fail('Network', 'The list of earlier payments could not be read, so nothing was sent.', {
            cause: e,
          });
        step = Math.ceil(step / 4);
        continue;
      }
      for (const g of got) {
        const a = vaultI.parseLog(g).args;
        out.push({ to: a.to, amount: a.amount, memo: a.memo, tx: g.transactionHash, block: g.blockNumber });
      }
      from = to + 1;
    }
    return out;
  }
  /** Payments of this leash, newest first. Refused payments leave nothing on the chain, so they are not here. */
  async history({ limit = 20 } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      fail('BadInput', 'The limit must be from 1 to 100.');
    const l = (await this.#paid()).slice(-limit).reverse(),
      at = {};
    await Promise.all(
      [...new Set(l.map((x) => x.block))].map(async (b) => {
        at[b] = (await this.rpc.call('eth_getBlockByNumber', [b, false])).timestamp;
      })
    );
    return l.map((x) => ({
      time: iso(at[x.block]),
      to: x.to,
      amount: text(x.amount, this.dec),
      asset: this.asset,
      ref: refOf(x.memo),
      tx: x.tx,
    }));
  }
}
