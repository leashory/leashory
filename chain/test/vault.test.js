const { expect } = require('chai');
const { ethers } = require('hardhat');
const { time, takeSnapshot } = require('@nomicfoundation/hardhat-network-helpers');
const crypto = require('crypto');
const { ml_dsa44 } = require('@noble/post-quantum/ml-dsa.js');

const hex = (b) => '0x' + Buffer.from(b).toString('hex'),
  bin = (h) => Uint8Array.from(Buffer.from(h.slice(2), 'hex'));
const key = (s) => {
  const k = ml_dsa44.keygen(
    crypto
      .createHash('sha256')
      .update('k' + s)
      .digest()
  );
  return {
    pk: k.publicKey,
    hash: ethers.keccak256(hex(k.publicKey)),
    sign: (d) => hex(ml_dsa44.sign(bin(d), k.secretKey)),
  };
};
const A = key('a'),
  B = key('b'),
  C = key('c'),
  ETH = ethers.ZeroAddress,
  DAY = 86400,
  Z32 = ethers.ZeroHash;
const e = ethers.parseEther,
  u = (n) => BigInt(Math.round(n * 1e6)),
  coder = ethers.AbiCoder.defaultAbiCoder();
const TERMS =
  'tuple(address agent,address asset,uint128 perPayment,uint128 perDay,uint128 total,uint64 expires)';
const ARGS = {
  NEW_LEASH: [TERMS, 'address[]'],
  CHANGE_LEASH: ['uint256', TERMS, 'address[]'],
  WITHDRAW: ['address', 'address', 'uint256'],
  NEW_KEY: ['bytes32'],
  ACCEPT_KEY: ['bytes32'],
  NEW_OWNER: ['address'],
  SET_RECOVERY: ['address'],
  SET_GUARD: ['address'],
  RECOVER_KEY: ['address', 'bytes32'],
  UNFREEZE: [],
  FREEZE: [],
  CANCEL_RECOVERY: [],
};
const no = (p, c, n) => expect(p).to.be.revertedWithCustomError(c, n);

describe('Leashory vault', () => {
  let keys, usdg, factory, vault, owner, agent, shop, shop2, thief, backup, any, snap, exp;
  const enc = (a, v) => (ARGS[a].length ? coder.encode(ARGS[a], v) : '0x');
  // signed by hand from the written format, so the contract's own digest() is tested too
  const sig = async (a, v = [], { k = A, n, dl = 2n ** 63n, at = vault } = {}) =>
    k.sign(
      ethers.keccak256(
        coder.encode(
          ['bytes32', 'uint256', 'address', 'uint256', 'uint64', 'bytes32'],
          [
            await at[a](),
            31337n,
            await at.getAddress(),
            n ?? (await at.nonce()),
            dl,
            ethers.keccak256(enc(a, v)),
          ]
        )
      )
    );
  const DL = 2n ** 63n;
  const terms = (o = {}) => ({
    agent: agent.address,
    asset: ETH,
    perPayment: e('0.01'),
    perDay: e('0.02'),
    total: e('0.05'),
    expires: exp,
    ...o,
  });
  const setLeash = async (o = {}, to = [shop.address], opt) => {
    const t = terms(o);
    await vault.newLeash(t, to, DL, await sig('NEW_LEASH', [t, to], opt));
    return vault.leashCount();
  };
  const change = async (id, o, to, opt) => {
    const t = terms(o);
    return vault.changeLeash(id, t, to, DL, await sig('CHANGE_LEASH', [id, t, to], opt));
  };
  const pay = (id, to, amt, who = agent) => vault.connect(who).pay(id, to.address ?? to, amt, Z32);

  before(async () => {
    [owner, agent, shop, shop2, thief, backup, any] = await ethers.getSigners();
    keys = await (await ethers.getContractFactory('LeashKeys')).deploy();
    usdg = await (await ethers.getContractFactory('MockUSDG')).deploy();
    factory = await (await ethers.getContractFactory('LeashFactory')).deploy(keys, usdg, e('0.1'), u(500));
    for (const k of [A, B, C]) await keys.register(hex(k.pk));
    const open = async (w, k) => {
      const s = k.sign(await factory.openDigest(w.address, k.hash));
      await factory.connect(w).open(k.hash, s);
      return ethers.getContractAt('LeashVault', (await factory.vaultsOf(w.address)).at(-1));
    };
    vault = await open(owner, A);
    vault.open2 = open;
    await owner.sendTransaction({ to: vault, value: e('0.1') });
    await usdg.mint(owner, u(5000));
    await usdg.approve(vault, u(5000));
    await vault.depositUsdg(u(500));
    exp = (await time.latest()) + 30 * DAY;
    snap = await takeSnapshot();
  });
  beforeEach(() => snap.restore());

  describe('open and deposit', () => {
    it('opens only with a working key, for the caller only', async () => {
      const s = A.sign(await factory.openDigest(owner.address, A.hash));
      await no(factory.connect(thief).open(A.hash, s), factory, 'BadSignature');
      await no(factory.open(B.hash, s), factory, 'BadSignature');
      await expect(factory.open(ethers.id('not registered'), s)).to.be.reverted;
      expect(await factory.isVault(vault)).to.eq(true);
      expect([await vault.owner(), await vault.keyHash(), await vault.frozen()]).to.deep.eq([
        owner.address,
        A.hash,
        false,
      ]);
    });
    it('rejects a factory without real contracts behind it', async () => {
      const F = await ethers.getContractFactory('LeashFactory');
      await no(F.deploy(thief.address, usdg, 1, 1), factory, 'BadSetup');
      await no(F.deploy(keys, thief.address, 1, 1), factory, 'BadSetup');
      await no(factory.connect(thief).ownerChanged(thief.address), factory, 'NotVault');
    });
    it('keeps the deposit limits: 0.1 ETH and 500 USDG', async () => {
      await no(any.sendTransaction({ to: vault, value: 1 }), vault, 'OverDepositLimit');
      await no(vault.depositUsdg(1), vault, 'OverDepositLimit');
    });
    it("forced ETH can't lock anything", async () => {
      await (await ethers.getContractFactory('Pusher')).deploy(vault, { value: e('1') });
      const id = await setLeash();
      await pay(id, shop, e('0.01'));
      const v = [ETH, any.address, e('1.09')];
      await vault.withdraw(...v, DL, await sig('WITHDRAW', v));
      expect(await ethers.provider.getBalance(vault)).to.eq(0);
    });
  });

  describe('a rogue agent', () => {
    let id;
    beforeEach(async () => {
      id = await setLeash();
    });
    it('pays inside the leash, ETH and USDG', async () => {
      await expect(vault.connect(agent).pay(id, shop.address, e('0.01'), ethers.id('inv')))
        .to.emit(vault, 'Paid')
        .withArgs(id, shop.address, ETH, e('0.01'), ethers.id('inv'));
      await expect(pay(id, shop, e('0.01'))).to.changeEtherBalances([vault, shop], [-e('0.01'), e('0.01')]);
      const j = await setLeash({
        asset: await usdg.getAddress(),
        perPayment: u(10),
        perDay: u(20),
        total: u(30),
      });
      await expect(pay(j, shop, u(10))).to.changeTokenBalances(usdg, [vault, shop], [-u(10), u(10)]);
    });
    it("can't break the limit per payment, per day or in total", async () => {
      await no(pay(id, shop, e('0.01') + 1n), vault, 'OverPayment');
      await no(pay(id, shop, 0), vault, 'ZeroAmount');
      await no(pay(id, shop, 2n ** 128n + 1n), vault, 'OverPayment'); // no cut-off to 1 wei
      await no(pay(id, shop, 2n ** 256n - 1n), vault, 'OverPayment');
      await pay(id, shop, e('0.01'));
      await pay(id, shop, e('0.01'));
      await no(pay(id, shop, 1), vault, 'OverDaily');
      await time.increase(DAY);
      await pay(id, shop, e('0.01'));
      await pay(id, shop, e('0.01'));
      await time.increase(DAY);
      await pay(id, shop, e('0.01'));
      await no(pay(id, shop, 1), vault, 'OverTotal');
      await time.increase(5 * DAY);
      await no(pay(id, shop, 1), vault, 'OverTotal');
    });
    it('the day is the UTC day: exact at the border', async () => {
      const mid = (Math.floor((await time.latest()) / DAY) + 1) * DAY;
      await time.setNextBlockTimestamp(mid - 2);
      await pay(id, shop, e('0.01'));
      await time.setNextBlockTimestamp(mid - 1);
      await pay(id, shop, e('0.01'));
      await time.setNextBlockTimestamp(mid);
      await pay(id, shop, e('0.01'));
      expect(await vault.leftToday(id)).to.eq(e('0.01'));
    });
    it("can't pay itself, a stranger, or after the end", async () => {
      for (const w of [agent, thief, shop2, owner]) await no(pay(id, w, 1), vault, 'NotAllowed');
      await no(pay(id, await vault.getAddress(), 1), vault, 'NotAllowed');
      await no(pay(id, ETH, 1), vault, 'NotAllowed');
      await time.setNextBlockTimestamp(exp - 1);
      await pay(id, shop, 1);
      await time.setNextBlockTimestamp(exp);
      await no(pay(id, shop, 1), vault, 'Ended');
    });
    it("can't use another agent's leash or one that does not exist", async () => {
      const j = await setLeash({ agent: thief.address });
      await no(pay(j, shop, 1), vault, 'NotAgent');
      await no(pay(id, shop, 1, thief), vault, 'NotAgent');
      await no(pay(id, shop, 1, owner), vault, 'NotAgent');
      await no(pay(99, shop, 1), vault, 'NoSuchLeash');
      await no(pay(0, shop, 1), vault, 'NoSuchLeash');
    });
    it("can't touch anything else", async () => {
      const v = vault.connect(agent),
        t = terms(),
        s = await sig('NEW_LEASH', [t, [shop.address]]);
      for (const p of [
        v.newLeash(t, [shop.address], DL, s),
        v.changeLeash(id, t, [shop.address], DL, s),
        v.withdraw(ETH, agent.address, 1, DL, s),
        v.unfreeze(DL, s),
        v.freeze(),
        v.shorten(id, 0, 0, 0, 0),
        v.revoke(id),
        v.removeRecipient(id, shop.address),
        v.changeKey(B.hash, DL, s, s),
        v.proposeOwner(agent.address, DL, s),
        v.setRecovery(agent.address, DL, s),
        v.setGuard(agent.address, DL, s),
        v.cancelRecovery(),
      ])
        await no(p, vault, 'NotOwner');
      await no(v.acceptOwner(), vault, 'NotPendingOwner');
      await no(v.startRecovery(B.hash, DL, s), vault, 'NotRecovery');
      await no(v.finishRecovery(), vault, 'NotRecovery');
    });
    it('re-entering with a partner shop stays inside the limits', async () => {
      const g = await (await ethers.getContractFactory('GreedyAgent')).deploy(),
        s = await (await ethers.getContractFactory('GreedyShop')).deploy(g);
      const j = await setLeash({ agent: await g.getAddress() }, [await s.getAddress()]);
      await g.arm(vault, j, s, e('0.01'), 5);
      await g.go();
      expect(await ethers.provider.getBalance(s)).to.eq(e('0.02'));
      expect((await vault.leash(j)).spent).to.eq(e('0.02'));
    });
    it('a recipient that refuses costs no allowance; a huge answer does no harm', async () => {
      const r = await (await ethers.getContractFactory('Refuser')).deploy(),
        b = await (await ethers.getContractFactory('Bomb')).deploy();
      const j = await setLeash({}, [await r.getAddress(), await b.getAddress()]);
      await expect(vault.connect(agent).pay(j, r, 1, Z32)).to.be.reverted;
      expect((await vault.leash(j)).spent).to.eq(0);
      await vault.connect(agent).pay(j, b, 1, Z32);
      expect(await ethers.provider.getBalance(b)).to.eq(1);
    });
    it('paused USDG or an empty vault: clear refusal, no allowance lost', async () => {
      const j = await setLeash({
        asset: await usdg.getAddress(),
        perPayment: u(10),
        perDay: u(20),
        total: u(30),
      });
      await usdg.pause(true);
      await expect(pay(j, shop, 1)).to.be.reverted;
      expect((await vault.leash(j)).spent).to.eq(0);
      await usdg.pause(false);
      const v = [await usdg.getAddress(), any.address, u(500)];
      await vault.withdraw(...v, DL, await sig('WITHDRAW', v));
      await no(pay(j, shop, 1), vault, 'NotEnough');
    });
    it('check() says the same as pay()', async () => {
      const sel = (n) => vault.interface.getError(n).selector,
        c = (to, a, w = agent) => vault.check(id, w.address, to.address, a);
      expect(await c(shop, 1)).to.eq('0x00000000');
      expect(await c(shop2, 1)).to.eq(sel('NotAllowed'));
      expect(await c(shop, e('0.02'))).to.eq(sel('OverPayment'));
      expect(await c(shop, 1, thief)).to.eq(sel('NotAgent'));
      await pay(id, shop, e('0.01'));
      expect(await c(shop, e('0.01'))).to.eq('0x00000000');
      await pay(id, shop, e('0.01'));
      expect(await c(shop, 1)).to.eq(sel('OverDaily'));
      await vault.freeze();
      expect(await c(shop, 1)).to.eq(sel('IsFrozen'));
      expect(await vault.leftToday(id)).to.eq(0);
    });
  });

  describe('one key: only less power', () => {
    let id;
    beforeEach(async () => {
      id = await setLeash({}, [shop.address, shop2.address]);
    });
    it('shorten lowers, never raises', async () => {
      const l = [e('0.01'), e('0.02'), e('0.05'), BigInt(exp)];
      for (let i = 0; i < 4; i++) {
        const w = [...l];
        w[i] += 1n;
        await no(vault.shorten(id, ...w), vault, 'NotShorter');
      }
      await vault.shorten(id, e('0.005'), e('0.01'), e('0.01'), exp - DAY);
      await no(pay(id, shop, e('0.006')), vault, 'OverPayment');
      await no(vault.shorten(id, e('0.006'), 0, 0, 0), vault, 'NotShorter');
      await pay(id, shop, e('0.005'));
      await vault.shorten(id, e('0.005'), e('0.001'), e('0.001'), exp - DAY);
      await no(pay(id, shop, 1), vault, 'OverDaily');
      expect(await vault.leftToday(id)).to.eq(0);
    });
    it('removes a recipient, revokes for good', async () => {
      await vault.removeRecipient(id, shop.address);
      await no(pay(id, shop, 1), vault, 'NotAllowed');
      await pay(id, shop2, 1);
      await no(vault.removeRecipient(id, shop.address), vault, 'BadRecipients');
      await vault.revoke(id);
      await no(pay(id, shop2, 1), vault, 'IsRevoked');
      await no(change(id, {}, [shop.address]), vault, 'IsRevoked');
      await no(vault.revoke(id), vault, 'IsRevoked');
      await no(vault.revoke(9), vault, 'NoSuchLeash');
    });
    it('either key alone freezes; only both unfreeze', async () => {
      await vault.freeze();
      await no(pay(id, shop, 1), vault, 'IsFrozen');
      const s = await sig('UNFREEZE');
      await no(vault.connect(thief).unfreeze(DL, s), vault, 'NotOwner');
      await no(vault.unfreeze(DL, await sig('UNFREEZE', [], { k: B })), vault, 'BadSignature');
      await vault.unfreeze(DL, s);
      await pay(id, shop, 1);
      const f = await sig('FREEZE');
      await vault.connect(any).freezeWithKey(DL, f);
      await no(pay(id, shop, 1), vault, 'IsFrozen');
      await vault.unfreeze(DL, await sig('UNFREEZE'));
      await no(vault.connect(any).freezeWithKey(DL, f), vault, 'BadSignature'); // no replay
    });
    it('stolen wallet key alone moves nothing and gives nothing', async () => {
      const bad = await sig('WITHDRAW', [ETH, thief.address, 1], { k: B }),
        t = terms({ agent: thief.address });
      for (const p of [
        vault.withdraw(ETH, thief.address, 1, DL, bad),
        vault.newLeash(t, [shop.address], DL, bad),
        vault.changeLeash(id, terms(), [thief.address], DL, bad),
        vault.proposeOwner(thief.address, DL, bad),
        vault.setRecovery(thief.address, DL, bad),
        vault.changeKey(B.hash, DL, bad, await sig('ACCEPT_KEY', [B.hash], { k: B })),
      ])
        await no(p, vault, 'BadSignature');
      expect(await vault.nonce()).to.eq(1); // failed calls use no nonce
    });
  });

  describe('signatures', () => {
    it('are bound to action, arguments, nonce, vault and time', async () => {
      const v = [ETH, any.address, e('0.01')],
        s = await sig('WITHDRAW', v),
        W = (a, d = DL, x = s) => vault.withdraw(...a, d, x);
      await no(W([ETH, thief.address, e('0.01')]), vault, 'BadSignature');
      await no(W([ETH, any.address, e('0.02')]), vault, 'BadSignature');
      await no(W(v, DL - 1n), vault, 'BadSignature');
      await W(v);
      await no(W(v), vault, 'BadSignature');
      await no(vault.unfreeze(DL, await sig('FREEZE')), vault, 'BadSignature');
      await no(vault.freezeWithKey(DL, await sig('CANCEL_RECOVERY')), vault, 'BadSignature');
      const now = BigInt(await time.latest());
      await no(W(v, now, await sig('WITHDRAW', v, { dl: now })), vault, 'Late');
      const two = await vault.open2(owner, A);
      await owner.sendTransaction({ to: two, value: e('0.05') });
      const s2 = await sig('WITHDRAW', v, { at: two });
      await no(W(v, DL, s2), vault, 'BadSignature');
      await two.withdraw(...v, DL, s2);
      await no(W(v, DL, '0x'), vault, 'BadSignature');
      await no(W(v, DL, s2 + '00'), vault, 'BadSignature');
    });
    it('digest() matches the written format', async () => {
      const v = [ETH, any.address, 5n],
        d = await vault.digest(await vault.WITHDRAW(), enc('WITHDRAW', v), 7, 9);
      expect(d).to.eq(
        ethers.keccak256(
          coder.encode(
            ['bytes32', 'uint256', 'address', 'uint256', 'uint64', 'bytes32'],
            [
              await vault.WITHDRAW(),
              31337n,
              await vault.getAddress(),
              7,
              9,
              ethers.keccak256(enc('WITHDRAW', v)),
            ]
          )
        )
      );
    });
  });

  describe('setting a leash', () => {
    it('refuses bad terms', async () => {
      const R = [shop.address],
        bad = async (o, to, n) => no(setLeash(o, to), vault, n),
        now = await time.latest();
      await bad({ perPayment: 0 }, R, 'BadTerms');
      await bad({ perPayment: e('0.03') }, R, 'BadTerms');
      await bad({ total: e('0.01') }, R, 'BadTerms');
      await bad({ expires: now }, R, 'BadTerms');
      await bad({ expires: now + 370 * DAY }, R, 'BadTerms');
      await bad({ asset: thief.address }, R, 'BadAsset');
      await bad({ agent: ETH }, R, 'BadAddress');
      await bad({ agent: owner.address }, R, 'BadAddress');
      await bad({}, [], 'BadRecipients');
      await bad(
        {},
        Array.from({ length: 9 }, () => ethers.Wallet.createRandom().address),
        'BadRecipients'
      );
      for (const x of [ETH, agent.address, await vault.getAddress(), await usdg.getAddress()])
        await bad({}, [x], 'BadRecipients');
      await bad({}, [shop.address, shop.address], 'BadRecipients');
      await setLeash(
        {},
        Array.from({ length: 8 }, () => ethers.Wallet.createRandom().address)
      );
    });
    it('lengthening needs both keys and keeps what was spent', async () => {
      const id = await setLeash();
      await pay(id, shop, e('0.01'));
      await pay(id, shop, e('0.01'));
      await no(change(id, { perDay: e('0.03') }, [shop.address], { k: B }), vault, 'BadSignature');
      await change(id, { perDay: e('0.03') }, [shop2.address]);
      await no(pay(id, shop, 1), vault, 'NotAllowed');
      await pay(id, shop2, e('0.01'));
      await no(pay(id, shop2, 1), vault, 'OverDaily');
      expect((await vault.leash(id)).spent).to.eq(e('0.03'));
      await no(change(id, { agent: thief.address }, [shop.address]), vault, 'BadAddress');
      await no(change(id, { asset: await usdg.getAddress() }, [shop.address]), vault, 'BadAsset');
      await no(change(9, {}, [shop.address]), vault, 'NoSuchLeash');
    });
  });

  describe('withdraw', () => {
    it('works while frozen, any token, refuses senseless targets and lying tokens', async () => {
      await vault.freeze();
      const a = await usdg.getAddress(),
        f = await (await ethers.getContractFactory('FalseToken')).deploy();
      const w = async (...v) => vault.withdraw(...v, DL, await sig('WITHDRAW', v));
      await expect(w(a, any.address, u(500))).to.changeTokenBalance(usdg, any, u(500));
      await no(w(ETH, ETH, 1), vault, 'BadAddress');
      await no(w(ETH, await vault.getAddress(), 1), vault, 'BadAddress');
      await no(w(a, a, 1), vault, 'BadAddress');
      await expect(w(await f.getAddress(), any.address, 1)).to.be.reverted;
      await expect(w(thief.address, any.address, 1)).to.be.reverted;
      await expect(w(ETH, any.address, e('5'))).to.be.reverted;
    });
  });

  describe('the guard', () => {
    const set = async (a, opt) => vault.setGuard(a, DL, await sig('SET_GUARD', [a], opt));
    it('is set with both keys, freezes, and can do nothing else', async () => {
      await no(set(any.address, { k: B }), vault, 'BadSignature');
      await no(vault.connect(any).freeze(), vault, 'NotOwner');
      const id = await setLeash();
      await expect(set(any.address)).to.emit(vault, 'GuardSet').withArgs(any.address);
      expect(await vault.guard()).to.eq(any.address);
      const g = vault.connect(any),
        s = await sig('UNFREEZE'),
        t = terms();
      await no(vault.connect(thief).freeze(), vault, 'NotOwner');
      for (const p of [
        g.unfreeze(DL, s),
        g.withdraw(ETH, any.address, 1, DL, s),
        g.newLeash(t, [shop.address], DL, s),
        g.changeLeash(id, t, [shop.address], DL, s),
        g.changeKey(B.hash, DL, s, s),
        g.setGuard(any.address, DL, s),
        g.setRecovery(any.address, DL, s),
        g.proposeOwner(any.address, DL, s),
        g.shorten(id, 0, 0, 0, 0),
        g.revoke(id),
        g.removeRecipient(id, shop.address),
        g.cancelRecovery(),
      ])
        await no(p, vault, 'NotOwner');
      await no(pay(id, shop, 1, any), vault, 'NotAgent');
      const n = await vault.nonce();
      await g.freeze();
      await no(pay(id, shop, 1), vault, 'IsFrozen');
      await g.freeze();
      expect(await vault.nonce()).to.eq(n); // a guard can't use up the owner's signatures
      await vault.unfreeze(DL, s);
      await pay(id, shop, 1);
      await set(ETH);
      await no(g.freeze(), vault, 'NotOwner');
    });
    it('does not follow the vault to a new owner', async () => {
      await set(any.address);
      await vault.proposeOwner(thief.address, DL, await sig('NEW_OWNER', [thief.address]));
      await expect(vault.connect(thief).acceptOwner()).to.emit(vault, 'GuardSet').withArgs(ETH);
      expect(await vault.guard()).to.eq(ETH);
      await no(vault.connect(any).freeze(), vault, 'NotOwner');
    });
  });

  describe('changing keys', () => {
    it('new ML-DSA key: both old keys and the new one', async () => {
      const mk = async (o = {}) =>
        vault.changeKey(
          B.hash,
          DL,
          await sig('NEW_KEY', [B.hash], { k: o.old ?? A }),
          await sig('ACCEPT_KEY', [B.hash], { k: o.nw ?? B })
        );
      await no(mk({ old: B }), vault, 'BadSignature');
      await no(mk({ nw: C }), vault, 'BadSignature');
      await mk();
      expect(await vault.keyHash()).to.eq(B.hash);
      await no(setLeash({}, [shop.address]), vault, 'BadSignature');
      await setLeash({}, [shop.address], { k: B });
    });
    it('new wallet: offered with both keys, accepted by the new one', async () => {
      await vault.proposeOwner(any.address, DL, await sig('NEW_OWNER', [any.address]));
      await no(vault.connect(thief).acceptOwner(), vault, 'NotPendingOwner');
      await vault.connect(any).acceptOwner();
      expect(await vault.owner()).to.eq(any.address);
      await no(vault.freeze(), vault, 'NotOwner');
      expect(await factory.vaultsOf(any.address)).to.deep.eq([await vault.getAddress()]);
      await no(vault.connect(any).acceptOwner(), vault, 'NotPendingOwner');
      await vault.connect(any).freeze();
    });
    it('a moved vault comes back frozen, and old signatures stop working', async () => {
      await setLeash();
      await vault.proposeOwner(any.address, DL, await sig('NEW_OWNER', [any.address]));
      const old = await sig('UNFREEZE');
      await expect(vault.connect(any).acceptOwner()).to.emit(vault, 'Frozen');
      await no(pay(1, shop, 1), vault, 'IsFrozen');
      await no(vault.connect(any).unfreeze(DL, old), vault, 'BadSignature');
      await vault.connect(any).unfreeze(DL, await sig('UNFREEZE'));
      await pay(1, shop, 1);
    });
    it('an offer runs out after 7 days, to the second', async () => {
      const go = async () => vault.proposeOwner(any.address, DL, await sig('NEW_OWNER', [any.address]));
      await go();
      let end = Number(await vault.offerEnds());
      expect(end).to.eq((await time.latest()) + 7 * DAY);
      await time.setNextBlockTimestamp(end);
      await no(vault.connect(any).acceptOwner(), vault, 'Late');
      await go();
      end = Number(await vault.offerEnds());
      await time.setNextBlockTimestamp(end - 1);
      await vault.connect(any).acceptOwner();
      expect(await vault.offerEnds()).to.eq(0);
    });
    it('a new key or a new backup ends an offer', async () => {
      await vault.proposeOwner(any.address, DL, await sig('NEW_OWNER', [any.address]));
      await expect(vault.setRecovery(backup.address, DL, await sig('SET_RECOVERY', [backup.address])))
        .to.emit(vault, 'OwnerProposed')
        .withArgs(ETH);
      await no(vault.connect(any).acceptOwner(), vault, 'NotPendingOwner');
      expect(await vault.offerEnds()).to.eq(0);
      await vault.proposeOwner(any.address, DL, await sig('NEW_OWNER', [any.address]));
      await vault.changeKey(
        B.hash,
        DL,
        await sig('NEW_KEY', [B.hash]),
        await sig('ACCEPT_KEY', [B.hash], { k: B })
      );
      await no(vault.connect(any).acceptOwner(), vault, 'NotPendingOwner');
    });
    it("a stolen ML-DSA key can't keep blocking the owner", async () => {
      await vault.connect(thief).freezeWithKey(DL, await sig('FREEZE'));
      await no(vault.connect(thief).freezeWithKey(DL, await sig('FREEZE')), vault, 'IsFrozen');
      const s = [await sig('NEW_KEY', [B.hash]), await sig('ACCEPT_KEY', [B.hash], { k: B })];
      await no(vault.connect(thief).freezeWithKey(DL, await sig('FREEZE')), vault, 'IsFrozen');
      await vault.changeKey(B.hash, DL, ...s);
      expect(await vault.keyHash()).to.eq(B.hash);
    });
    it('an offer can be taken back', async () => {
      await vault.proposeOwner(any.address, DL, await sig('NEW_OWNER', [any.address]));
      await vault.proposeOwner(ETH, DL, await sig('NEW_OWNER', [ETH]));
      await no(vault.connect(any).acceptOwner(), vault, 'NotPendingOwner');
    });
  });

  describe('recovery', () => {
    const set = async () =>
      vault.setRecovery(backup.address, DL, await sig('SET_RECOVERY', [backup.address]));
    const start = async (k = B, n) =>
      vault
        .connect(backup)
        .startRecovery(k.hash, DL, await sig('RECOVER_KEY', [backup.address, k.hash], { k, n }));
    it('takes over after 14 days, not a second earlier, and comes back frozen', async () => {
      const id = await setLeash();
      await no(start(), vault, 'NotRecovery');
      await set();
      await no(vault.connect(backup).finishRecovery(), vault, 'NotRunning');
      await start();
      const at = Number(await vault.recoveryReadyAt());
      await time.setNextBlockTimestamp(at - 1);
      await no(vault.connect(backup).finishRecovery(), vault, 'TooEarly');
      await time.setNextBlockTimestamp(at);
      await vault.connect(backup).finishRecovery();
      expect([
        await vault.owner(),
        await vault.keyHash(),
        await vault.frozen(),
        await vault.recovery(),
      ]).to.deep.eq([backup.address, B.hash, true, ETH]);
      await no(pay(id, shop, 1), vault, 'IsFrozen');
      await no(vault.freeze(), vault, 'NotOwner');
      const v = [ETH, any.address, e('0.1')];
      await vault.connect(backup).withdraw(...v, DL, await sig('WITHDRAW', v, { k: B }));
    });
    it('either key cancels it; the new key must work', async () => {
      await set();
      await no(
        vault
          .connect(backup)
          .startRecovery(B.hash, DL, await sig('RECOVER_KEY', [backup.address, B.hash], { k: C })),
        vault,
        'BadSignature'
      );
      await start();
      await vault.cancelRecovery();
      await no(vault.cancelRecovery(), vault, 'NotRunning');
      await start();
      await vault.connect(any).cancelRecoveryWithKey(DL, await sig('CANCEL_RECOVERY'));
      await time.increase(20 * DAY);
      await no(vault.connect(backup).finishRecovery(), vault, 'NotRunning');
    });
    it('a key change, a new owner or a new backup stops it', async () => {
      await set();
      await start();
      await vault.changeKey(
        C.hash,
        DL,
        await sig('NEW_KEY', [C.hash]),
        await sig('ACCEPT_KEY', [C.hash], { k: C })
      );
      expect(await vault.recoveryReadyAt()).to.eq(0);
      await start();
      await vault.proposeOwner(any.address, DL, await sig('NEW_OWNER', [any.address], { k: C }));
      await vault.connect(any).acceptOwner();
      expect(await vault.recoveryReadyAt()).to.eq(0);
      await start();
      await vault.connect(any).setRecovery(ETH, DL, await sig('SET_RECOVERY', [ETH], { k: C }));
      await no(vault.connect(backup).finishRecovery(), vault, 'NotRecovery');
    });
    it("a new backup can't finish what the old one started", async () => {
      await set();
      await start();
      await vault.setRecovery(any.address, DL, await sig('SET_RECOVERY', [any.address]));
      expect(await vault.recoveryReadyAt()).to.eq(0);
      await time.increase(20 * DAY);
      await no(vault.connect(any).finishRecovery(), vault, 'NotRunning');
    });
    it('keeps roles apart', async () => {
      await no(
        vault.setRecovery(owner.address, DL, await sig('SET_RECOVERY', [owner.address])),
        vault,
        'BadAddress'
      );
      await set();
      await no(setLeash({ agent: backup.address }), vault, 'BadAddress');
      await no(
        vault.proposeOwner(backup.address, DL, await sig('NEW_OWNER', [backup.address])),
        vault,
        'BadAddress'
      );
    });
    it('an agent key can never become owner or backup', async () => {
      await vault.proposeOwner(thief.address, DL, await sig('NEW_OWNER', [thief.address]));
      await setLeash({ agent: thief.address });
      await setLeash();
      await no(vault.connect(thief).acceptOwner(), vault, 'BadAddress');
      await no(
        vault.proposeOwner(agent.address, DL, await sig('NEW_OWNER', [agent.address])),
        vault,
        'BadAddress'
      );
      await no(
        vault.setRecovery(agent.address, DL, await sig('SET_RECOVERY', [agent.address])),
        vault,
        'BadAddress'
      );
      await vault.proposeOwner(any.address, DL, await sig('NEW_OWNER', [any.address]));
      await vault.setRecovery(any.address, DL, await sig('SET_RECOVERY', [any.address]));
      await no(vault.connect(any).acceptOwner(), vault, 'NotPendingOwner');
    });
  });

  it('random run: 400 steps against a simple model', async () => {
    let seed = 7;
    const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
    const id = await setLeash({ perPayment: 1000, perDay: 2500, total: 40000, expires: exp }, [
      shop.address,
      shop2.address,
    ]);
    const m = {
      pp: 1000n,
      pd: 2500n,
      tot: 40000n,
      spent: 0n,
      today: 0n,
      day: 0,
      frozen: false,
      to: new Set([shop.address, shop2.address]),
    };
    let ok = 0,
      refused = 0,
      got = 0n;
    for (let i = 0; i < 400; i++) {
      const r = rnd(20);
      if (r < 15) {
        const to = [shop, shop2, thief][rnd(8) === 0 ? 2 : rnd(2)].address,
          a = BigInt(rnd(1100)),
          t = (await time.latest()) + 1 + rnd(9000),
          day = Math.floor(t / DAY);
        await time.setNextBlockTimestamp(t);
        const today = m.day === day ? m.today : 0n,
          can =
            !m.frozen &&
            t < exp &&
            m.to.has(to) &&
            a > 0n &&
            a <= m.pp &&
            today + a <= m.pd &&
            m.spent + a <= m.tot;
        let did = true;
        try {
          await vault.connect(agent).pay(id, to, a, Z32);
        } catch {
          did = false;
          await ethers.provider.send('evm_mine', []);
        }
        expect(did, `step ${i}`).to.eq(can);
        if (did) {
          ok++;
          m.spent += a;
          m.today = today + a;
          m.day = day;
          got += a;
        } else refused++;
      } else if (r < 17) {
        if (m.frozen) {
          await vault.unfreeze(DL, await sig('UNFREEZE'));
        } else await vault.freeze();
        m.frozen = !m.frozen;
      } else if (r === 17 && m.pp > 700n) {
        m.pp -= 20n;
        m.pd -= 10n;
        await vault.shorten(id, m.pp, m.pd, m.tot, exp);
      } else if (r === 18) {
        m.to = new Set([shop.address, shop2.address]);
        m.pp = 1000n;
        m.pd = 2500n;
        await change(id, { perPayment: 1000, perDay: 2500, total: 40000 }, [...m.to]);
      } else if (r === 19 && m.to.has(shop2.address)) {
        await vault.removeRecipient(id, shop2.address);
        m.to.delete(shop2.address);
      }
    }
    expect((await vault.leash(id)).spent).to.eq(got);
    expect(await ethers.provider.getBalance(vault)).to.eq(e('0.1') - got);
    expect(ok).to.be.gt(40);
    expect(refused).to.be.gt(40);
    console.log(`      ${ok} paid, ${refused} refused, all as the model said`);
  });

  it('gas', async () => {
    const g = async (p) => Number((await (await p).wait()).gasUsed).toLocaleString('en');
    const t = terms(),
      to = [shop.address],
      o = {};
    const K = await (await ethers.getContractFactory('LeashKeys')).deploy();
    o['register the key'] = await g(K.register(hex(A.pk)));
    o['open a vault'] = await g(
      factory.open(A.hash, A.sign(await factory.openDigest(owner.address, A.hash)))
    );
    o['set a leash'] = await g(vault.newLeash(t, to, DL, await sig('NEW_LEASH', [t, to])));
    o['first payment'] = await g(pay(1, shop, 1));
    o['next payment'] = await g(pay(1, shop, 1));
    o['freeze'] = await g(vault.freeze());
    const v = [ETH, any.address, 1n];
    o['withdraw'] = await g(vault.withdraw(...v, DL, await sig('WITHDRAW', v)));
    for (const [k, x] of Object.entries(o)) console.log(`      ${k.padEnd(16)} ${x}`);
  });
});
