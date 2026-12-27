// LeashVault.sol written again in JavaScript, rule for rule, for the demo. chain/test/model.test.js runs both side by side.
import { digest, ETH, MAX_LENGTH, RECOVERY_DELAY, OFFER_LENGTH, DAY } from './abi.js';
import { ZeroHash as Z32 } from 'ethers';
export class Refused extends Error {
  constructor(name) {
    super(name);
    this.reason = name;
  }
}
const no = (name) => {
    throw new Refused(name);
  },
  same = (a, b) => a.toLowerCase() === b.toLowerCase();
const copy = (x) =>
  Array.isArray(x)
    ? x.map(copy)
    : x && typeof x === 'object'
    ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, copy(v)]))
    : x;

export class Model {
  /** verify(keyHash, digest, sig) -> bool */
  constructor({ owner, keyHash, address, chainId, usdg, maxEth, maxUsdg, verify, now }) {
    Object.assign(this, { address, chainId, usdg, maxEth, maxUsdg, verify, now });
    this.s = {
      owner,
      keyHash,
      pendingOwner: ETH,
      offerEnds: 0,
      nonce: 0n,
      frozen: false,
      guard: ETH,
      recovery: ETH,
      recoveryKey: Z32,
      recoveryReadyAt: 0,
      leashes: [],
      wasAgent: {},
      eth: 0n,
      usdg: 0n,
    };
    this.log = [];
  }
  held(asset) {
    return asset === ETH ? this.s.eth : this.s.usdg;
  }
  move(asset, d) {
    this.s[asset === ETH ? 'eth' : 'usdg'] += d;
  }
  emit(name, args = {}) {
    this.log.push({ name, args, time: this.now() });
  }
  /** Like a transaction: if anything is refused, nothing has happened. */
  tx(fn, from, ...a) {
    const keep = copy(this.s),
      n = this.log.length;
    try {
      return this[fn](from, ...a);
    } catch (e) {
      this.s = keep;
      this.log.length = n;
      throw e;
    }
  }
  onlyOwner(from) {
    if (!same(from, this.s.owner)) no('NotOwner');
  }
  signed(action, args, deadline, sig) {
    if (this.now() > deadline) no('Late');
    const n = this.s.nonce++;
    if (
      !this.verify(
        this.s.keyHash,
        digest(action, args, { chainId: this.chainId, vault: this.address, nonce: n, deadline }),
        sig
      )
    )
      no('BadSignature');
  }
  live(id) {
    const l = this.s.leashes[Number(id) - 1];
    if (!l) no('NoSuchLeash');
    if (l.revoked) no('IsRevoked');
    return l;
  }
  today() {
    return Math.floor(this.now() / DAY);
  }
  spentToday(l) {
    return l.day === this.today() ? l.spentToday : 0n;
  }

  deposit(from, asset, amount) {
    this.move(asset, amount);
    if (this.held(asset) > (asset === ETH ? this.maxEth : this.maxUsdg)) no('OverDepositLimit');
    this.emit('Deposited', { from, asset, amount });
  }
  check(id, agent, to, amount) {
    const l = this.s.leashes[Number(id) - 1];
    if (!l) return 'NoSuchLeash';
    if (!same(agent, l.agent)) return 'NotAgent';
    if (this.s.frozen) return 'IsFrozen';
    if (l.revoked) return 'IsRevoked';
    if (this.now() >= l.expires) return 'Ended';
    if (!l.recipients.some((r) => same(r, to))) return 'NotAllowed';
    if (amount === 0n) return 'ZeroAmount';
    if (amount > l.perPayment) return 'OverPayment';
    if (this.spentToday(l) + amount > l.perDay) return 'OverDaily';
    if (l.spent + amount > l.total) return 'OverTotal';
    if (amount > this.held(l.asset)) return 'NotEnough';
    return null;
  }
  pay(from, id, to, amount, memo = Z32) {
    const why = this.check(id, from, to, amount);
    if (why) no(why);
    const l = this.s.leashes[Number(id) - 1];
    l.spentToday = this.spentToday(l) + amount;
    l.spent += amount;
    l.day = this.today();
    this.move(l.asset, -amount);
    this.emit('Paid', { id: Number(id), to, asset: l.asset, amount, memo });
  }
  freeze(from) {
    if (!same(from, this.s.owner) && !same(from, this.s.guard)) no('NotOwner');
    this.s.frozen = true;
    this.emit('Frozen');
  }
  freezeWithKey(from, dl, sig) {
    if (this.s.frozen) no('IsFrozen');
    this.signed('FREEZE', [], dl, sig);
    this.s.frozen = true;
    this.emit('Frozen');
  }
  unfreeze(from, dl, sig) {
    this.onlyOwner(from);
    this.signed('UNFREEZE', [], dl, sig);
    this.s.frozen = false;
    this.emit('Unfrozen');
  }
  shorten(from, id, perPayment, perDay, total, expires) {
    this.onlyOwner(from);
    const l = this.live(id);
    if (perPayment > l.perPayment || perDay > l.perDay || total > l.total || expires > l.expires)
      no('NotShorter');
    Object.assign(l, { perPayment, perDay, total, expires });
    this.emit('LeashShortened', { id: Number(id), perPayment, perDay, total, expires });
  }
  removeRecipient(from, id, r) {
    this.onlyOwner(from);
    const l = this.live(id),
      i = l.recipients.findIndex((x) => same(x, r));
    if (i < 0) no('BadRecipients');
    l.recipients[i] = l.recipients.at(-1);
    l.recipients.pop();
    this.emit('RecipientRemoved', { id: Number(id), recipient: r });
  }
  revoke(from, id) {
    this.onlyOwner(from);
    this.live(id).revoked = true;
    this.emit('LeashRevoked', { id: Number(id) });
  }
  terms(id, t, list) {
    if (t.perPayment === 0n || t.perPayment > t.perDay || t.perDay > t.total) no('BadTerms');
    if (t.expires <= this.now() || t.expires > this.now() + MAX_LENGTH) no('BadTerms');
    if (!list.length || list.length > 8) no('BadRecipients');
    list.forEach((r, i) => {
      if (
        r === ETH ||
        [this.address, t.agent, this.usdg].some((x) => same(x, r)) ||
        list.slice(0, i).some((x) => same(x, r))
      )
        no('BadRecipients');
    });
    Object.assign(this.s.leashes[Number(id) - 1], {
      perPayment: t.perPayment,
      perDay: t.perDay,
      total: t.total,
      expires: t.expires,
      recipients: [...list],
    });
    this.emit('LeashSet', { id: Number(id), agent: t.agent, terms: { ...t }, recipients: [...list] });
  }
  newLeash(from, t, list, dl, sig) {
    this.onlyOwner(from);
    this.signed('NEW_LEASH', [t, list], dl, sig);
    if (t.agent === ETH || [this.address, this.s.owner, this.s.recovery].some((x) => same(x, t.agent)))
      no('BadAddress');
    if (t.asset !== ETH && !same(t.asset, this.usdg)) no('BadAsset');
    this.s.leashes.push({
      agent: t.agent,
      asset: t.asset,
      spent: 0n,
      spentToday: 0n,
      day: 0,
      revoked: false,
    });
    this.s.wasAgent[t.agent.toLowerCase()] = true;
    this.terms(this.s.leashes.length, t, list);
    return this.s.leashes.length;
  }
  changeLeash(from, id, t, list, dl, sig) {
    this.onlyOwner(from);
    this.signed('CHANGE_LEASH', [id, t, list], dl, sig);
    const l = this.live(id);
    if (!same(t.agent, l.agent)) no('BadAddress');
    if (!same(t.asset, l.asset)) no('BadAsset');
    this.terms(id, t, list);
  }
  withdraw(from, asset, to, amount, dl, sig) {
    this.onlyOwner(from);
    this.signed('WITHDRAW', [asset, to, amount], dl, sig);
    if (to === ETH || same(to, this.address) || same(to, asset)) no('BadAddress');
    this.emit('Withdrawn', { asset, to, amount });
    if (amount > this.held(asset)) no('TransferFailed');
    this.move(asset, -amount);
  }
  changeKey(from, hash, dl, sig, newSig) {
    this.onlyOwner(from);
    if (
      !this.verify(
        hash,
        digest('ACCEPT_KEY', [hash], {
          chainId: this.chainId,
          vault: this.address,
          nonce: this.s.nonce,
          deadline: dl,
        }),
        newSig
      )
    )
      no('BadSignature');
    this.signed('NEW_KEY', [hash], dl, sig);
    this.stop();
    this.drop();
    this.emit('KeyChanged', { oldKeyHash: this.s.keyHash, newKeyHash: hash });
    this.s.keyHash = hash;
  }
  barred(a) {
    return !!this.s.wasAgent[a.toLowerCase()];
  }
  proposeOwner(from, w, dl, sig) {
    this.onlyOwner(from);
    this.signed('NEW_OWNER', [w], dl, sig);
    if (same(w, this.address) || this.barred(w) || (w !== ETH && same(w, this.s.recovery))) no('BadAddress');
    this.s.pendingOwner = w;
    this.s.offerEnds = w === ETH ? 0 : this.now() + OFFER_LENGTH;
    this.emit('OwnerProposed', { newOwner: w });
  }
  setGuard(from, g, dl, sig) {
    this.onlyOwner(from);
    this.signed('SET_GUARD', [g], dl, sig);
    this.s.guard = g;
    this.emit('GuardSet', { guard: g });
  }
  acceptOwner(from) {
    if (!same(from, this.s.pendingOwner)) no('NotPendingOwner');
    if (this.now() >= this.s.offerEnds) no('Late');
    if (this.barred(from)) no('BadAddress');
    this.s.nonce++;
    this.stop();
    this.s.frozen = true;
    this.emit('Frozen');
    this.setOwner(from);
  }
  setRecovery(from, r, dl, sig) {
    this.onlyOwner(from);
    this.signed('SET_RECOVERY', [r], dl, sig);
    if (same(r, this.s.owner) || same(r, this.address) || this.barred(r)) no('BadAddress');
    this.stop();
    this.drop();
    this.s.recovery = r;
    this.emit('RecoverySet', { recovery: r });
  }
  startRecovery(from, hash, dl, sig) {
    if (!same(from, this.s.recovery)) no('NotRecovery');
    if (this.now() > dl) no('Late');
    if (
      !this.verify(
        hash,
        digest('RECOVER_KEY', [from, hash], {
          chainId: this.chainId,
          vault: this.address,
          nonce: this.s.nonce,
          deadline: dl,
        }),
        sig
      )
    )
      no('BadSignature');
    this.s.recoveryKey = hash;
    this.s.recoveryReadyAt = this.now() + RECOVERY_DELAY;
    this.emit('RecoveryStarted', { recovery: from, newKeyHash: hash, readyAt: this.s.recoveryReadyAt });
  }
  cancelRecovery(from) {
    this.onlyOwner(from);
    if (!this.s.recoveryReadyAt) no('NotRunning');
    this.stop();
  }
  cancelRecoveryWithKey(from, dl, sig) {
    if (!this.s.recoveryReadyAt) no('NotRunning');
    this.signed('CANCEL_RECOVERY', [], dl, sig);
    this.stop();
  }
  finishRecovery(from) {
    if (!same(from, this.s.recovery)) no('NotRecovery');
    if (!this.s.recoveryReadyAt) no('NotRunning');
    if (this.now() < this.s.recoveryReadyAt) no('TooEarly');
    this.emit('KeyChanged', { oldKeyHash: this.s.keyHash, newKeyHash: this.s.recoveryKey });
    this.s.keyHash = this.s.recoveryKey;
    this.s.nonce++;
    Object.assign(this.s, { recovery: ETH, recoveryKey: Z32, recoveryReadyAt: 0 });
    this.emit('RecoverySet', { recovery: ETH });
    this.s.frozen = true;
    this.emit('Frozen');
    this.setOwner(from);
  }
  stop() {
    if (this.s.recoveryReadyAt) {
      this.s.recoveryKey = Z32;
      this.s.recoveryReadyAt = 0;
      this.emit('RecoveryCancelled');
    }
  }
  drop() {
    if (this.s.pendingOwner !== ETH) {
      this.s.pendingOwner = ETH;
      this.s.offerEnds = 0;
      this.emit('OwnerProposed', { newOwner: ETH });
    }
  }
  setOwner(o) {
    this.emit('OwnerChanged', { oldOwner: this.s.owner, newOwner: o });
    this.s.owner = o;
    this.s.pendingOwner = ETH;
    this.s.offerEnds = 0;
    if (this.s.guard !== ETH) {
      this.s.guard = ETH;
      this.emit('GuardSet', { guard: ETH });
    }
  }
}
