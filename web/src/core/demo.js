// The demo: the same rules as the contract, a real ML-DSA-44 key, and no chain. Everything stays in this browser.
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import { keccak256, getAddress, hexlify, getBytes, toUtf8Bytes } from 'ethers';
import { Model } from './model.js';
import { digest, ETH, REASONS, DAY } from './abi.js';
const LS = 'leashory.demo.v1',
  at = (n) => getAddress(keccak256(toUtf8Bytes('leashory demo ' + n)).slice(0, 42)),
  E18 = 10n ** 18n;
export const WHO = { owner: at('owner'), backup: at('backup'), spare: at('new wallet'), guard: at('guard') },
  USDG = at('usdg'),
  VAULT = at('vault');
export const CAST = {
  scout: at('scout'),
  clerk: at('clerk'),
  data: at('data shop'),
  compute: at('compute'),
  host: at('hosting'),
  stranger: at('stranger'),
};
const NAMES = {
  [CAST.scout]: 'Scout',
  [CAST.clerk]: 'Clerk',
  [CAST.data]: 'Data shop',
  [CAST.compute]: 'Compute',
  [CAST.host]: 'Hosting',
  [CAST.stranger]: 'A stranger',
  [WHO.owner]: 'Owner wallet',
  [WHO.backup]: 'Backup wallet',
  [WHO.spare]: 'New wallet',
  [WHO.guard]: 'Guard',
};
const pack = (v) => JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? { $: x.toString() } : x)),
  unpack = (t) => JSON.parse(t, (k, x) => (x && typeof x === 'object' && '$' in x ? BigInt(x.$) : x));

export class Demo {
  constructor(store) {
    this.mode = 'demo';
    this.chain = { name: 'Demo', id: 4663 };
    this.usdg = USDG;
    this.store = store;
    this.keys = {};
    this.skew = 0;
    this.me = WHO.owner;
    this.m = null;
    this.names = { ...NAMES };
    this.step = {};
  }
  now() {
    return Math.floor(Date.now() / 1000) + this.skew;
  }
  get s() {
    return this.m && this.m.s;
  }
  get log() {
    return this.m ? this.m.log : [];
  }
  get address() {
    return VAULT;
  }
  get maxEth() {
    return E18 / 10n;
  }
  get maxUsdg() {
    return 500n * 10n ** 6n;
  }
  async load() {
    try {
      const v = unpack(this.store.getItem(LS));
      if (v && v.keys) {
        Object.assign(this, { skew: v.skew, me: v.me, step: v.step || {}, names: { ...NAMES, ...v.names } });
        for (const k of v.keys) this.addKey(getBytes(k));
        if (v.s) {
          this.model(v.s.owner, v.s.keyHash);
          this.m.s = { guard: ETH, offerEnds: 0, ...v.s };
          this.m.log = v.log;
        }
        return this;
      }
    } catch {
      /* damaged: begin again */
    }
    this.fill();
    return this;
  }
  save() {
    try {
      this.store.setItem(
        LS,
        pack({
          skew: this.skew,
          me: this.me,
          step: this.step,
          names: this.names,
          keys: Object.values(this.keys).map((k) => hexlify(k.seed)),
          s: this.s,
          log: this.log,
        })
      );
    } catch {
      /* private window: the demo still works */
    }
  }
  addKey(seed = crypto.getRandomValues(new Uint8Array(32))) {
    const p = ml_dsa44.keygen(seed),
      hash = keccak256(p.publicKey);
    this.keys[hash] = { seed, hash, ...p };
    return hash;
  }
  model(owner, keyHash) {
    this.m = new Model({
      owner,
      keyHash,
      address: VAULT,
      chainId: 4663,
      usdg: USDG,
      maxEth: this.maxEth,
      maxUsdg: this.maxUsdg,
      now: () => this.now(),
      verify: (h, d, sig) => {
        const k = this.keys[h];
        try {
          return !!k && ml_dsa44.verify(getBytes(sig), getBytes(d), k.publicKey);
        } catch {
          return false;
        }
      },
    });
  }
  empty() {
    this.keys = {};
    this.skew = 0;
    this.me = WHO.owner;
    this.m = null;
    this.step = {};
    this.names = { ...NAMES };
    this.save();
  }
  /** A vault that has been in use for a few days, made by really doing every step. */
  fill() {
    this.empty();
    const k = this.addKey(),
      real = Math.floor(Date.now() / 1000),
      day0 = Math.floor(real / DAY) * DAY,
      go = (t) => {
        this.skew = t - real;
      },
      W = WHO.owner,
      e = (n) => (BigInt(Math.round(n * 1e6)) * E18) / 1000000n,
      u = (n) => BigInt(Math.round(n * 1e6));
    const run = (p) => this.now() && this.m.tx(p.fn, p.from || W, ...this.args(p, this.signAll(p)));
    go(day0 - 5 * DAY + 33000);
    this.model(W, k);
    this.m.tx('deposit', W, ETH, e(0.08));
    go(day0 - 5 * DAY + 33400);
    this.m.tx('deposit', W, USDG, u(320));
    const T = (agent, asset, a, b, c, d) => ({
        agent,
        asset,
        perPayment: a,
        perDay: b,
        total: c,
        expires: day0 + d * DAY,
      }),
      leash = (t, list) => run({ fn: 'newLeash', args: [t, list], sign: [['NEW_LEASH', [t, list]]] }),
      pay = (who, id, to, n) => this.m.tx('pay', who, id, to, n);
    go(day0 - 5 * DAY + 34500);
    leash(T(CAST.scout, ETH, e(0.004), e(0.012), e(0.06), 25), [CAST.data, CAST.compute]);
    go(day0 - 4 * DAY + 41000);
    leash(T(CAST.clerk, USDG, u(25), u(60), u(400), 60), [CAST.host, CAST.data]);
    run({ fn: 'setRecovery', args: [WHO.backup], sign: [['SET_RECOVERY', [WHO.backup]]] });
    go(day0 - 3 * DAY + 52000);
    pay(CAST.scout, 1, CAST.data, e(0.004));
    go(day0 - 2 * DAY + 20000);
    pay(CAST.clerk, 2, CAST.host, u(22));
    go(day0 - DAY + 61000);
    pay(CAST.scout, 1, CAST.compute, e(0.0035));
    const f = real - day0;
    go(day0 + Math.floor(f * 0.35));
    pay(CAST.scout, 1, CAST.data, e(0.003));
    go(day0 + Math.floor(f * 0.7));
    pay(CAST.clerk, 2, CAST.host, u(18.5));
    this.skew = 0;
    this.save();
  }
  async open(keyHash) {
    this.model(WHO.owner, keyHash);
    this.me = WHO.owner;
    this.step = {};
    this.save();
  }
  refresh() {
    return Promise.resolve();
  }
  // plan: { fn, args, sign: [[action, args, keyHash?]] }
  signAll(p) {
    const deadline = this.now() + 3600;
    return {
      deadline,
      sigs: (p.sign || []).map(([a, args, key]) => {
        const k = this.keys[key || this.s.keyHash],
          d = digest(a, args, { chainId: 4663, vault: VAULT, nonce: this.s.nonce, deadline });
        return hexlify(ml_dsa44.sign(getBytes(d), k.secretKey));
      }),
    };
  }
  args(p, signed) {
    return p.sign?.length ? [...p.args, signed.deadline, ...signed.sigs] : p.args;
  }
  async sign(p) {
    return this.signAll(p);
  }
  async send(p, signed) {
    try {
      this.m.tx(p.fn, p.from || this.me, ...this.args(p, signed));
    } catch (e) {
      throw e.reason ? Object.assign(new Error(REASONS[e.reason] || e.reason), { reason: e.reason }) : e;
    }
    this.save();
    return { tx: null };
  }
  async check(id, agent, to, n) {
    return this.m.check(id, agent, to, n);
  }
  async fullLog() {
    return this.log;
  }
  async identity(n) {
    if (n !== 7n) throw new Error('The demo knows one agent: number 7.');
    return { owner: at('maker'), wallet: at('agent seven'), name: 'Runner' };
  }
  hasKey(h) {
    return !!this.keys[h || this.s?.keyHash];
  }
  skip(sec) {
    this.skew += sec;
    this.save();
  }
}
