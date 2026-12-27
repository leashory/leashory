// Written by the reviewer who had not written the contract, then adjusted after the fixes. "known" = accepted and described to users.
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
      .update('r' + s)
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
  ETH = ethers.ZeroAddress,
  DAY = 86400,
  Z32 = ethers.ZeroHash,
  DL = 2n ** 63n;
const e = ethers.parseEther,
  u = (n) => BigInt(n) * 1000000n,
  coder = ethers.AbiCoder.defaultAbiCoder();
const T = 'tuple(address agent,address asset,uint128 perPayment,uint128 perDay,uint128 total,uint64 expires)';
const ARGS = {
  NEW_LEASH: [T, 'address[]'],
  CHANGE_LEASH: ['uint256', T, 'address[]'],
  WITHDRAW: ['address', 'address', 'uint256'],
  NEW_KEY: ['bytes32'],
  ACCEPT_KEY: ['bytes32'],
  NEW_OWNER: ['address'],
  SET_RECOVERY: ['address'],
  RECOVER_KEY: ['address', 'bytes32'],
  UNFREEZE: [],
  FREEZE: [],
  CANCEL_RECOVERY: [],
};
const no = (p, c, n) => expect(p).to.be.revertedWithCustomError(c, n);

describe('second review: the vault', () => {
  let keys, usdg, factory, vault, owner, agent, shop, thief, backup, any, snap, exp;
  const sig = async (a, v = [], { k = A, n, at = vault } = {}) =>
    k.sign(
      await at.digest(
        await at[a](),
        ARGS[a].length ? coder.encode(ARGS[a], v) : '0x',
        n ?? (await at.nonce()),
        DL
      )
    );
  const lease = async (o = {}, to = [shop.address], at = vault, by = owner, k = A) => {
    const t = {
      agent: agent.address,
      asset: ETH,
      perPayment: e('0.01'),
      perDay: e('0.02'),
      total: e('0.05'),
      expires: exp,
      ...o,
    };
    await at.connect(by).newLeash(t, to, DL, await sig('NEW_LEASH', [t, to], { at, k }));
    return at.leashCount();
  };
  const open = async (w, k) => {
    await factory.connect(w).open(k.hash, k.sign(await factory.openDigest(w.address, k.hash)));
    return ethers.getContractAt('LeashVault', (await factory.vaultsOf(w.address)).at(-1));
  };
  const propose = async (to) => vault.proposeOwner(to, DL, await sig('NEW_OWNER', [to]));
  const setRec = async () =>
    vault.setRecovery(backup.address, DL, await sig('SET_RECOVERY', [backup.address]));
  const start = async () =>
    vault
      .connect(backup)
      .startRecovery(B.hash, DL, await sig('RECOVER_KEY', [backup.address, B.hash], { k: B }));
  before(async () => {
    [owner, agent, shop, thief, backup, any] = await ethers.getSigners();
    keys = await (await ethers.getContractFactory('LeashKeys')).deploy();
    usdg = await (await ethers.getContractFactory('MockUSDG')).deploy();
    factory = await (await ethers.getContractFactory('LeashFactory')).deploy(keys, usdg, e('0.1'), u(500));
    for (const k of [A, B]) await keys.register(hex(k.pk));
    vault = await open(owner, A);
    await owner.sendTransaction({ to: vault, value: e('0.05') });
    await usdg.mint(owner, u(5000));
    await usdg.approve(vault, u(5000));
    await vault.depositUsdg(u(100));
    exp = (await time.latest()) + 60 * DAY;
    snap = await takeSnapshot();
  });
  beforeEach(() => snap.restore());

  it("a stolen quantum-safe key gets one freeze and can't void the owner's signatures after that", async () => {
    await vault.connect(thief).freezeWithKey(DL, await sig('FREEZE'));
    const nk = await sig('NEW_KEY', [B.hash]),
      ak = await sig('ACCEPT_KEY', [B.hash], { k: B });
    await no(vault.connect(thief).freezeWithKey(DL, await sig('FREEZE')), vault, 'IsFrozen');
    await vault.changeKey(B.hash, DL, nk, ak);
    expect(await vault.keyHash()).to.eq(B.hash);
  });
  it('known: one stolen wallet key vetoes recovery forever, even against the ML-DSA key plus the recovery address', async () => {
    await setRec();
    for (let i = 0; i < 3; i++) {
      await start();
      await time.increase(13 * DAY);
      await vault.cancelRecovery();
    }
    await vault.freeze();
    await no(vault.connect(backup).finishRecovery(), vault, 'NotRunning');
    await no(
      vault
        .connect(backup)
        .withdraw(ETH, backup.address, 1, DL, await sig('WITHDRAW', [ETH, backup.address, 1])),
      vault,
      'NotOwner'
    );
  });
  it('an owner offer ends with a new key, a new backup or after 7 days', async () => {
    await propose(thief.address);
    await vault.changeKey(
      B.hash,
      DL,
      await sig('NEW_KEY', [B.hash]),
      await sig('ACCEPT_KEY', [B.hash], { k: B })
    );
    await no(vault.connect(thief).acceptOwner(), vault, 'NotPendingOwner');
    await vault.proposeOwner(thief.address, DL, await sig('NEW_OWNER', [thief.address], { k: B }));
    await vault.setRecovery(backup.address, DL, await sig('SET_RECOVERY', [backup.address], { k: B }));
    await no(vault.connect(thief).acceptOwner(), vault, 'NotPendingOwner');
    await vault.proposeOwner(thief.address, DL, await sig('NEW_OWNER', [thief.address], { k: B }));
    await start();
    await time.increase(14 * DAY);
    await no(vault.connect(thief).acceptOwner(), vault, 'Late');
    await vault.connect(backup).finishRecovery();
  });
  it("a vault given away as a trap can't pay out: it comes back frozen", async () => {
    const v = await open(thief, B);
    await lease(
      { asset: await usdg.getAddress(), perPayment: u(500), perDay: u(500), total: u(500) },
      [shop.address],
      v,
      thief,
      B
    );
    await v
      .connect(thief)
      .setRecovery(backup.address, DL, await sig('SET_RECOVERY', [backup.address], { at: v, k: B }));
    await v
      .connect(thief)
      .proposeOwner(owner.address, DL, await sig('NEW_OWNER', [owner.address], { at: v, k: B }));
    await v.connect(owner).acceptOwner();
    expect(await factory.isVault(v)).to.eq(true);
    await usdg.connect(owner).approve(v, u(500));
    await v.connect(owner).depositUsdg(u(400));
    await no(v.connect(agent).pay(1, shop.address, u(300), Z32), v, 'IsFrozen');
    expect(await usdg.balanceOf(shop)).to.eq(0);
    await no(
      v
        .connect(owner)
        .withdraw(
          await usdg.getAddress(),
          owner.address,
          u(100),
          DL,
          await sig('WITHDRAW', [await usdg.getAddress(), owner.address, u(100)], { at: v })
        ),
      v,
      'BadSignature'
    );
    expect(await v.recovery()).to.eq(backup.address);
  });
  it('known: an unused signature works until its deadline, but not for a new owner', async () => {
    await vault.freeze();
    const s = await sig('UNFREEZE'); // signed but never landed
    await vault.freeze();
    await vault.unfreeze(DL, s);
    expect(await vault.frozen()).to.eq(false);
    await propose(any.address);
    await vault.freeze();
    const s2 = await sig('UNFREEZE');
    await vault.connect(any).acceptOwner();
    await no(vault.connect(any).unfreeze(DL, s2), vault, 'BadSignature');
  });
  it('known: check() says yes while USDG is paused or the recipient refuses', async () => {
    const r = await (await ethers.getContractFactory('Refuser')).deploy(),
      a = await lease({ asset: await usdg.getAddress(), perPayment: 10, perDay: 10, total: 10 }),
      b = await lease({}, [await r.getAddress()]);
    await usdg.pause(true);
    expect(await vault.check(a, agent, shop, 1)).to.eq('0x00000000');
    await expect(vault.connect(agent).pay(a, shop, 1, Z32)).to.be.reverted;
    expect(await vault.check(b, agent, r, 1)).to.eq('0x00000000');
    await expect(vault.connect(agent).pay(b, r, 1, Z32)).to.be.reverted;
  });
  it('known: a one-wei deposit makes a deposit up to the exact limit fail', async () => {
    await any.sendTransaction({ to: vault, value: 1 });
    await no(
      owner.sendTransaction({ to: vault, value: e('0.05'), gasLimit: 200000 }),
      vault,
      'OverDepositLimit'
    );
  });
  it('known: old leashes come back to life when a recovered owner unfreezes', async () => {
    const id = await lease();
    await setRec();
    await start();
    await time.increase(14 * DAY);
    await vault.connect(backup).finishRecovery();
    await no(vault.connect(agent).pay(id, shop, 1, Z32), vault, 'IsFrozen');
    await vault.connect(backup).unfreeze(DL, await sig('UNFREEZE', [], { k: B }));
    await vault.connect(agent).pay(id, shop, 1, Z32);
  });

  it('every registration path stores the same bytes (dirty memory has no effect)', async () => {
    const f = await ethers.getContractFactory('LeashKeys'),
      one = await f.deploy(),
      mix = await f.deploy(),
      pk = hex(A.pk);
    for (let i = 4; i >= 0; i--) await one.registerPart(pk, i);
    await mix.registerPart(pk, 2);
    await mix.connect(thief).registerPart(pk, 0);
    await mix.register(pk);
    for (let i = 0; i < 5; i++) {
      const c = await ethers.provider.getCode(await keys.partStore(A.hash, i));
      for (const k of [one, mix])
        expect(await ethers.provider.getCode(await k.partStore(A.hash, i))).to.eq(c);
    }
    await expect(keys.registerPart(pk + '00', 0)).to.be.reverted;
    // non-canonical calldata: the bytes offset points past extra words
    const h = pk.slice(2),
      data =
        keys.interface.getFunction('register').selector +
        coder.encode(['uint256', 'uint256'], [64, 7]).slice(2) +
        coder.encode(['uint256'], [1312]).slice(2) +
        h;
    const odd = await f.deploy();
    await any.sendTransaction({ to: odd, data });
    for (let i = 0; i < 5; i++)
      expect(await ethers.provider.getCode(await odd.partStore(A.hash, i))).to.eq(
        await ethers.provider.getCode(await keys.partStore(A.hash, i))
      );
  });
  it("the same key in two vaults and the factory digest can't be mixed; a front-runner can't use owner calls", async () => {
    const v2 = await open(owner, A),
      s = await sig('FREEZE');
    await no(v2.connect(thief).freezeWithKey(DL, s), v2, 'BadSignature');
    const os = A.sign(await factory.openDigest(owner.address, A.hash));
    await no(vault.freezeWithKey(DL, os), vault, 'BadSignature');
    const w = [ETH, any.address, 1n];
    await no(vault.connect(thief).withdraw(...w, DL, await sig('WITHDRAW', w)), vault, 'NotOwner');
  });
  it("changeLeash can't reset today's or lifetime spending; lowering below spent only blocks", async () => {
    const id = await lease();
    await vault.connect(agent).pay(id, shop, e('0.01'), Z32);
    await vault.connect(agent).pay(id, shop, e('0.01'), Z32);
    const ch = async (o) => {
      const t = {
        agent: agent.address,
        asset: ETH,
        perPayment: e('0.01'),
        perDay: e('0.02'),
        total: e('0.02'),
        expires: exp,
        ...o,
      };
      await vault.changeLeash(id, t, [shop.address], DL, await sig('CHANGE_LEASH', [id, t, [shop.address]]));
    };
    await ch({});
    await no(vault.connect(agent).pay(id, shop, 1, Z32), vault, 'OverDaily');
    await time.increase(DAY);
    await no(vault.connect(agent).pay(id, shop, 1, Z32), vault, 'OverTotal');
    await ch({ perPayment: 1, perDay: 1, total: 1 });
    await no(vault.connect(agent).pay(id, shop, 1, Z32), vault, 'OverTotal');
    expect(await vault.leftToday(id)).to.eq(0);
  });
  it('dirty high bits in Terms calldata are refused', async () => {
    const t = { agent: agent.address, asset: ETH, perPayment: 1, perDay: 1, total: 1, expires: exp },
      to = [shop.address];
    let d = vault.interface.encodeFunctionData('newLeash', [t, to, DL, await sig('NEW_LEASH', [t, to])]);
    const at = 10 + 64 * 2;
    d = d.slice(0, at) + '1' + d.slice(at + 1);
    await expect(owner.sendTransaction({ to: vault, data: d, gasLimit: 100000000 })).to.be.reverted;
  });
  it('restarting recovery restarts the clock; a cancel signature survives a restart', async () => {
    await setRec();
    await start();
    await time.increase(13 * DAY);
    const c = await sig('CANCEL_RECOVERY');
    await start();
    await time.increase(2 * DAY);
    await no(vault.connect(backup).finishRecovery(), vault, 'TooEarly');
    await vault.connect(any).cancelRecoveryWithKey(DL, c);
    expect(await vault.recoveryReadyAt()).to.eq(0);
  });
  it('every contract fits the size limit of the chain', async () => {
    for (const n of ['LeashVault', 'LeashFactory', 'LeashKeys']) {
      const a = await require('hardhat').artifacts.readArtifact(n);
      expect((a.deployedBytecode.length - 2) / 2).to.be.lt(24576);
      console.log(
        '      ',
        n,
        'runtime',
        (a.deployedBytecode.length - 2) / 2,
        'init',
        (a.bytecode.length - 2) / 2
      );
    }
    const k = await (await ethers.getContractFactory('LeashKeys')).deploy();
    for (const i of [0, 4])
      console.log('       part', i, (await (await k.registerPart(hex(B.pk), i)).wait()).gasUsed);
    console.log(
      '       changeKey',
      (
        await (
          await vault.changeKey(
            B.hash,
            DL,
            await sig('NEW_KEY', [B.hash]),
            await sig('ACCEPT_KEY', [B.hash], { k: B })
          )
        ).wait()
      ).gasUsed
    );
  });
});
