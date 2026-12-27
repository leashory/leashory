// The live vault: reads over JSON-RPC, a wallet found by EIP-6963, and the ML-DSA key kept encrypted in this browser.
/* global __CFG__, __DEV__, __PRACTICE__ */
import { getAddress, toQuantity } from 'ethers';
import {
  vaultI,
  factoryI,
  keysI,
  tokenI,
  IDENTITY,
  identityI,
  digest,
  openDigest,
  REASONS,
  ETH,
} from './abi.js';
import * as keys from './keys.js';
import { same, cardName } from './util.js';
const local = __PRACTICE__ || (__DEV__ && new URLSearchParams(location.search).get('net') === 'local');
export const NET = local ? __CFG__.local : __CFG__.mainnet;
let seq = 1,
  good = 0;
const LS = 'leashory.wallet',
  NAMES = 'leashory.names.v1';
const times = async (blocks) => {
  const T = {};
  for (let i = 0; i < blocks.length; i += 50) {
    const part = blocks.slice(i, i + 50),
      t = await rpc(part.map((n) => ['eth_getBlockByNumber', [n, false]]));
    part.forEach((n, k) => {
      T[n] = parseInt(t[k].timestamp, 16);
    });
  }
  return T;
};
const SPAN = 9_000_000;
// What was read of a vault's log stays in this browser, so the next visit only asks for what is new. The last minute is left out, in case the chain still changes it.
const logKey = (a) => `leashory.log.${NET.id}.${a.toLowerCase()}`;
const kept = (a) => {
  try {
    const o = JSON.parse(localStorage.getItem(logKey(a)));
    return o &&
      Number.isSafeInteger(o.head) &&
      Array.isArray(o.raw) &&
      o.raw.every((l) => Array.isArray(l.topics) && typeof l.data === 'string')
      ? o
      : null;
  } catch {
    return null;
  }
};
const keep = (a, head, raw) => {
  try {
    if (raw.length <= 2000)
      localStorage.setItem(
        logKey(a),
        JSON.stringify({ head, raw: raw.filter((l) => parseInt(l.blockNumber, 16) <= head) })
      );
  } catch {
    /* storage is full or off */
  }
};
export async function rpc(calls) {
  const single = typeof calls[0] === 'string',
    list = single ? [calls] : calls;
  if (list.length > 20) return [...(await rpc(list.slice(0, 20))), ...(await rpc(list.slice(20)))];
  if (!list.length) return [];
  const base = seq;
  seq += list.length;
  const body = JSON.stringify(
    list.map(([method, params = []], i) => ({ jsonrpc: '2.0', id: base + i, method, params }))
  );
  let last;
  for (let k = 0; k < NET.rpc.length; k++) {
    const n = (good + k) % NET.rpc.length;
    try {
      const r = await fetch(NET.rpc[n], {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) throw new Error('RPC ' + r.status);
      const j = await r.json();
      if (!Array.isArray(j)) throw new Error('RPC answer');
      const out = list.map((_, i) => {
        const x = j.find((y) => y.id === base + i);
        if (!x) throw new Error('RPC answer incomplete');
        if (x.error)
          throw Object.assign(new Error(x.error.message || 'RPC error'), {
            rpc: true,
            data: x.error.data?.data || x.error.data,
          });
        return x.result;
      });
      good = n;
      return single ? out[0] : out;
    } catch (e) {
      last = e;
      if (e.rpc) throw e;
    }
  }
  throw new Error(`Could not reach ${NET.name}. Check your connection and try again.`, { cause: last });
}
const read = async (...c) => {
  const r = await rpc(
    c.map(([i, to, fn, a = []]) => ['eth_call', [{ to, data: i.encodeFunctionData(fn, a) }, 'latest']])
  );
  return c.map(([i, , fn], k) => i.decodeFunctionResult(fn, r[k])[0]);
};
function reasonOf(e) {
  const d = [e?.data, e?.error?.data, e?.data?.data, e?.info?.error?.data, e?.cause?.data].find(
    (x) => typeof x === 'string' && /^0x[0-9a-f]{8}/i.test(x)
  );
  try {
    return d ? vaultI.parseError(d)?.name : null;
  } catch {
    return null;
  }
}
export function explain(e) {
  const r = reasonOf(e);
  if (r && REASONS[r]) return Object.assign(new Error(REASONS[r]), { reason: r });
  if (e?.code === 4001 || e?.code === 'ACTION_REJECTED')
    return new Error('You declined in your wallet. Nothing was sent.');
  if (e?.code === 4100)
    return new Error(
      'Your wallet does not let this site use that account. Disconnect here, connect again and pick the account. Nothing was sent.'
    );
  if (e?.code === -32002)
    return new Error('Your wallet already has a request waiting. Open the wallet and answer it first.');
  const m = String(e?.data?.message || e?.message || e);
  return new Error(
    /insufficient funds|doesn't have enough funds/i.test(m)
      ? 'The wallet does not hold enough ETH for this amount and the network fee.'
      : m.slice(0, 180),
    { cause: e }
  );
}

const found = new Map();
addEventListener('eip6963:announceProvider', (e) => {
  const d = e.detail;
  if (d?.info?.uuid && d.provider)
    found.set(d.info.uuid, {
      name: String(d.info.name).slice(0, 40),
      id: String(d.info.rdns),
      provider: d.provider,
    });
});
export const wallets = () => {
  dispatchEvent(new Event('eip6963:requestProvider'));
  const l = [...found.values()];
  if (!l.length && window.ethereum)
    l.push({ name: 'Browser wallet', id: 'injected', provider: window.ethereum });
  return l;
};

export class Chain {
  constructor() {
    this.mode = 'chain';
    this.chain = NET;
    this.C = NET.contracts;
    this.me = null;
    this.s = null;
    this.log = [];
    this.address = null;
    this.vaults = [];
    this.off = 0;
    this.onchange = () => {};
    try {
      this.names = JSON.parse(localStorage.getItem(NAMES)) || {};
    } catch {
      this.names = {};
    }
  }
  now() {
    return Math.floor(Date.now() / 1000) + this.off;
  }
  save() {
    try {
      localStorage.setItem(NAMES, JSON.stringify(this.names));
    } catch {
      /* full or blocked */
    }
  }
  async load() {
    if (!this.C) return this;
    this.usdg = this.C.usdg;
    const id = localStorage.getItem(LS);
    if (id) {
      wallets();
      await new Promise((r) => setTimeout(r, 200));
      const w = wallets().find((x) => x.id === id);
      if (w) await this.connect(w, true).catch(() => {});
    }
    const v = new URLSearchParams(location.search).get('vault');
    if (v) await this.pick(v).catch(() => {});
    return this;
  }
  async connect(w, quiet) {
    const a = await w.provider
      .request({ method: quiet ? 'eth_accounts' : 'eth_requestAccounts' })
      .catch((e) => {
        throw explain(e);
      });
    if (!a?.length) return false;
    this.w = w.provider;
    this.me = getAddress(a[0]);
    localStorage.setItem(LS, w.id);
    if (w.provider.on && !w.hooked) {
      w.hooked = true;
      w.provider.on('accountsChanged', async (x) => {
        if (this.w !== w.provider) return;
        if (x.length) {
          this.me = getAddress(x[0]);
          await this.find().catch(() => {});
        } else this.disconnect();
        this.onchange();
      });
    }
    await this.find();
    return true;
  }
  disconnect() {
    this.w = this.me = null;
    localStorage.removeItem(LS);
    this.s = null;
    this.address = null;
    this.vaults = [];
    this.log = [];
    this.logOf = null;
  }
  /** Vaults of this wallet, plus one opened by its address (for a backup address or a new owner). */
  async find() {
    [this.vaults] = (await read([factoryI, this.C.factory, 'vaultsOf', [this.me]])).map((x) => [...x]);
    if (!this.address || !(this.byHand || this.vaults.includes(this.address))) {
      this.address = this.vaults.at(-1) || null;
      this.log = [];
      this.logOf = null;
    }
    await this.refresh();
  }
  async pick(v) {
    v = getAddress(v);
    if (!(await read([factoryI, this.C.factory, 'isVault', [v]]))[0])
      throw new Error('That address is not a Leashory vault.');
    this.byHand = true;
    this.address = v;
    this.log = [];
    this.logOf = null;
    await this.refresh();
  }
  async refresh() {
    const b = await rpc(['eth_getBlockByNumber', ['latest', false]]),
      d = parseInt(b.timestamp, 16) - Math.floor(Date.now() / 1000);
    this.off = Math.abs(d) > 120 ? d : 0;
    if (!this.address) {
      this.s = null;
      return;
    }
    const v = this.address,
      F = [
        'owner',
        'pendingOwner',
        'keyHash',
        'nonce',
        'frozen',
        'guard',
        'recovery',
        'recoveryKey',
        'recoveryReadyAt',
        'offerEnds',
        'leashCount',
        'maxEth',
        'maxUsdg',
      ],
      r = await read(...F.map((f) => [vaultI, v, f]), [tokenI, this.C.usdg, 'balanceOf', [v]]),
      s = Object.fromEntries(F.map((f, i) => [f, r[i]]));
    s.usdg = r.at(-1);
    s.recoveryReadyAt = Number(s.recoveryReadyAt);
    s.offerEnds = Number(s.offerEnds);
    s.eth = BigInt(await rpc(['eth_getBalance', [v, 'latest']]));
    this.maxEth = s.maxEth;
    this.maxUsdg = s.maxUsdg;
    const ids = Array.from({ length: Number(s.leashCount) }, (_, i) => i + 1),
      L = await read(
        ...ids.flatMap((i) => [
          [vaultI, v, 'leash', [i]],
          [vaultI, v, 'recipientsOf', [i]],
        ])
      );
    s.leashes = ids.map((_, i) => {
      const l = L[i * 2];
      return {
        agent: l.agent,
        asset: l.asset,
        perPayment: l.perPayment,
        perDay: l.perDay,
        total: l.total,
        spent: l.spent,
        spentToday: l.spentToday,
        day: Number(l.day),
        expires: Number(l.expires),
        revoked: l.revoked,
        recipients: [...L[i * 2 + 1]],
      };
    });
    if (v === this.address) this.s = s;
    await this.history(parseInt(b.number, 16)).catch(() => {
      this.logFailed = true;
    });
  }
  async history(head) {
    if (this.logHead && this.logOf === this.address) {
      if (head <= this.logHead) return;
    } else {
      this.log = [];
      this.logOf = this.address;
      const o = kept(this.address);
      this.logHead = o ? o.head : (this.openedAt || this.C.block) - 1;
      this.openedAt = 0;
      this.raw = o ? o.raw : [];
      if (o) await this.lines(o.raw, true);
    }
    const parts = [];
    for (let from = this.logHead + 1; from <= head; from += SPAN)
      parts.push([
        'eth_getLogs',
        [
          {
            address: this.address,
            fromBlock: toQuantity(from),
            toBlock: toQuantity(Math.min(head, from + SPAN - 1)),
          },
        ],
      ]); /* the chain searches at most 10 million blocks at a time, about 11 days */
    const got = (await rpc(parts)).flat();
    await this.lines(got);
    this.logHead = head;
    this.logFailed = false;
    this.raw = [
      ...this.raw,
      ...got.map(({ blockNumber, transactionHash, topics, data }) => ({
        blockNumber,
        transactionHash,
        topics,
        data,
      })),
    ];
    keep(this.address, head - 600, this.raw);
  }
  async lines(got, old) {
    const T = await times([...new Set(got.map((l) => l.blockNumber))].slice(-500)).catch((e) => {
      if (old) return {};
      throw e;
    });
    for (const l of got) {
      const p = vaultI.parseLog(l);
      if (!p) continue;
      const a = p.args.toObject();
      for (const k of ['id', 'readyAt', 'expires']) if (k in a) a[k] = Number(a[k]);
      this.log.push({
        name: p.name,
        args: a,
        time: T[l.blockNumber] || 0,
        block: l.blockNumber,
        tx: l.transactionHash,
      });
    }
  }
  /** The time of every line. Of a very long history only the newest are asked for at first. */
  async fullLog() {
    const T = await times([...new Set(this.log.filter((x) => !x.time).map((x) => x.block))]);
    for (const x of this.log) x.time ||= T[x.block] || 0;
    return this.log;
  }
  async onChain() {
    const want = toQuantity(NET.id),
      is = async () => parseInt(await this.w.request({ method: 'eth_chainId' }), 16) === NET.id;
    if (await is()) return;
    try {
      await this.w.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: want }] });
    } catch (e) {
      if (e.code === 4001) throw e;
      await this.w.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: want,
            chainName: NET.name,
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: NET.walletRpc || [NET.publicRpc],
            blockExplorerUrls: NET.explorer ? [NET.explorer] : undefined,
          },
        ],
      });
    }
    if (!(await is())) throw new Error(`Switch your wallet to ${NET.name} and try again.`);
  }
  /** The wallet may have been locked, or its permission taken back, since we connected. Ask again before sending. */
  async allowed(from) {
    const has = (a) => a?.some((x) => same(x, from));
    if (has(await this.w.request({ method: 'eth_accounts' }))) return;
    const a = await this.w.request({ method: 'eth_requestAccounts' });
    if (has(a)) return;
    if (!a?.length) throw Object.assign(new Error(), { code: 4100 });
    this.me = getAddress(a[0]);
    await this.find().catch(() => {});
    this.onchange();
    throw new Error(
      'Your wallet is on another account now. Check the address at the top, then try again. Nothing was sent.'
    );
  }
  /** Try it on our own connection first, so a refusal shows up before the wallet asks for anything. */
  async tx(t, say = () => {}) {
    const from = this.me;
    if (!from) throw new Error('Connect a wallet first.');
    try {
      await this.allowed(from);
      await this.onChain();
      say('Checking it first. This can take a few seconds.');
      const tx = { from, to: t.to, data: t.data || '0x', ...(t.value ? { value: toQuantity(t.value) } : {}) };
      const gas = BigInt(await rpc(['eth_estimateGas', [tx]])),
        [bal, price] = (
          await rpc([
            ['eth_getBalance', [from, 'latest']],
            ['eth_gasPrice', []],
          ])
        ).map(BigInt);
      if (bal < (t.value || 0n) + gas * price)
        throw new Error(
          'This wallet does not hold enough ETH' +
            (t.value ? ' for this amount and' : ' for') +
            ' the network fee.' +
            (NET.id === 46639999
              ? ' Press "Get test money" at the top first.'
              : ' Add some ETH and try again.')
        );
      if (this.me !== from) throw new Error('The connected account changed. Nothing was sent.');
      say('Confirm in your wallet.');
      const go = () =>
        this.w.request({
          method: 'eth_sendTransaction',
          params: [{ ...tx, chainId: toQuantity(NET.id), gas: toQuantity((gas * 125n) / 100n) }],
        });
      const hash = await go().catch(async (e) => {
        if (e?.code !== 4100) throw e;
        await this.w.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] });
        await this.allowed(from);
        return go();
      });
      say('Waiting for the chain.');
      for (let i = 0; i < 80; i++) {
        const r = await rpc(['eth_getTransactionReceipt', [hash]]).catch(() => null);
        if (r) {
          if (r.status !== '0x1')
            throw new Error('The transaction was included, but it failed. Nothing changed.');
          return { tx: hash, blockNumber: r.blockNumber };
        }
        await new Promise((r2) => setTimeout(r2, i < 8 ? 500 : 2000));
      }
    } catch (e) {
      throw e.reason || (e.message && !e.rpc && !e.code) ? e : explain(e);
    }
    throw new Error('Still waiting. Look the transaction up in your wallet before you try again.');
  }
  key(h) {
    return keys.list().find((k) => k.hash === (h || this.s?.keyHash));
  }
  hasKey(h) {
    return !!this.key(h);
  }
  /** pass: { keyHash: password }. All signatures share one deadline and one nonce. */
  async sign(p, pass) {
    const [nonce] = await read([vaultI, this.address, 'nonce']),
      deadline = this.now() + 3600,
      sigs = [];
    for (const [a, args, h = this.s.keyHash] of p.sign) {
      const k = this.key(h);
      if (!k) throw new Error('This browser does not hold that key. Load its backup file first.');
      sigs.push(
        (
          await keys.sign(k, pass[h] || '', [
            digest(a, args, { chainId: NET.id, vault: this.address, nonce, deadline }),
          ])
        )[0]
      );
    }
    return { deadline, sigs };
  }
  async send(p, signed, say) {
    let r;
    if (p.fn === 'deposit') {
      const [asset, n] = p.args;
      if (asset === ETH) r = await this.tx({ to: this.address, value: n }, say);
      else {
        const [ok] = await read([tokenI, this.C.usdg, 'allowance', [this.me, this.address]]);
        if (ok < n) {
          say('First, allow this exact amount.');
          await this.tx(
            { to: this.C.usdg, data: tokenI.encodeFunctionData('approve', [this.address, n]) },
            say
          );
        }
        r = await this.tx({ to: this.address, data: vaultI.encodeFunctionData('depositUsdg', [n]) }, say);
      }
    } else
      r = await this.tx(
        {
          to: this.address,
          data: vaultI.encodeFunctionData(
            p.fn,
            p.sign?.length ? [...p.args, signed.deadline, ...signed.sigs] : p.args
          ),
        },
        say
      );
    if (['acceptOwner', 'finishRecovery'].includes(p.fn)) this.byHand = true;
    await this.refresh();
    return r;
  }
  async check(id, agent, to, n) {
    const [r] = await read([vaultI, this.address, 'check', [id, agent, to, n]]);
    return r === '0x00000000' ? null : vaultI.getError(r)?.name || r;
  }
  /** An agent in the ERC-8004 list: its wallet, who registered it, and its name if that is on the chain. */
  async identity(n) {
    const C = (fn) => read([identityI, IDENTITY, fn, [n]]).then(([x]) => x),
      [owner, wallet, uri] = await Promise.all([
        C('ownerOf'),
        C('getAgentWallet'),
        C('tokenURI').catch(() => ''),
      ]).catch((e) => {
        throw e.rpc || e.code ? new Error(`There is no agent number ${n} on ${NET.name}.`) : e;
      });
    if (same(wallet, ETH))
      throw new Error(`Agent ${n} has no wallet in its entry. Ask its maker for the address.`);
    return { owner, wallet, name: cardName(uri) };
  }
  async registered(h) {
    return (await read([keysI, this.C.keys, 'isRegistered', [h]]))[0];
  }
  async register(k, say) {
    if (await this.registered(k.hash)) return;
    let one = false;
    try {
      one =
        BigInt(
          await rpc([
            'eth_estimateGas',
            [{ from: this.me, to: this.C.keys, data: keysI.encodeFunctionData('register', [k.pk]) }],
          ])
        ) < 28000000n;
    } catch {
      /* in parts */
    }
    if (one) return this.tx({ to: this.C.keys, data: keysI.encodeFunctionData('register', [k.pk]) }, say);
    for (let i = 0; i < 5; i++) {
      const [has] = await read([keysI, this.C.keys, 'partStore', [k.hash, i]]);
      if (same(has, ETH))
        await this.tx({ to: this.C.keys, data: keysI.encodeFunctionData('registerPart', [k.pk, i]) }, (t) =>
          say(`Part ${i + 1} of 5. ${t}`)
        );
    }
  }
  async open(h, password, say) {
    const [sig] = await keys.sign(this.key(h), password, [openDigest(NET.id, this.C.factory, this.me, h)]);
    const r = await this.tx({ to: this.C.factory, data: factoryI.encodeFunctionData('open', [h, sig]) }, say);
    this.openedAt = parseInt(r?.blockNumber, 16) || 0;
    /* a new vault has no older history */ this.address = null;
    this.byHand = false;
    await this.find();
  }
}
