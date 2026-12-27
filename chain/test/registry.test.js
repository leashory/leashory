// Independent review B: key registry, gas starvation, raw calldata, vault gas and signature scope.
const { expect } = require('chai');
const { ethers } = require('hardhat');
const crypto = require('crypto');
const { shake256 } = require('@noble/hashes/sha3');
const { ml_dsa44 } = require('@noble/post-quantum/ml-dsa.js');
const R = require('../lib/mldsa_ref.js');
const hex = (u) => '0x' + Buffer.from(u).toString('hex');
const h32 = (s) => crypto.createHash('sha256').update(s).digest();
const pack3 = (p) => p.flatMap((x) => [x >> 16, (x >> 8) & 255, x & 255]);
function expected(pk) {
  const { rho, t1 } = R.pkDecode(pk),
    A = R.expandA(rho),
    out = A.map((row) => hex(Uint8Array.from([0, ...row.flatMap(pack3)])));
  out.push(
    hex(
      Uint8Array.from([
        0,
        ...shake256(pk, { dkLen: 64 }),
        ...t1.flatMap((p) => pack3(R.ntt(p.map((x) => (x * 8192) % R.Q)))),
      ])
    )
  );
  return out;
}
describe('second review: the key store', function () {
  let keys, a, b, c;
  before(async () => {
    [a, b, c] = await ethers.getSigners();
  });
  beforeEach(async () => {
    keys = await (await ethers.getContractFactory('LeashKeys')).deploy();
  });
  const stores = async (hash) => Promise.all([0, 1, 2, 3, 4].map((i) => keys.partStore(hash, i)));
  async function checkStores(pk, wantAll = true) {
    const s = await stores(ethers.keccak256(hex(pk))),
      e = expected(pk);
    for (let i = 0; i < 5; i++) {
      if (s[i] === ethers.ZeroAddress) {
        expect(wantAll).to.equal(false);
        continue;
      }
      expect(await ethers.provider.getCode(s[i]), 'part ' + i).to.equal(e[i]);
    }
    return s.filter((x) => x !== ethers.ZeroAddress).length;
  }

  it('stored data equals an independent expansion, for honest and hostile keys', async () => {
    const list = [new Uint8Array(1312), new Uint8Array(1312).fill(255)];
    for (let i = 0; i < 6; i++) {
      const p = Uint8Array.from(Buffer.concat(Array.from({ length: 41 }, (_, j) => h32(`pk${i}-${j}`))));
      if (i & 1) p.fill(255, 32);
      list.push(p);
    }
    list.push(ml_dsa44.keygen(h32('x')).publicKey);
    for (const pk of list) {
      await keys.register(hex(pk));
      await checkStores(pk);
    }
  });

  it('strangers registering parts in any order can neither block nor corrupt a key', async () => {
    const kp = ml_dsa44.keygen(h32('v')),
      pk = hex(kp.publicKey),
      hash = ethers.keccak256(pk),
      m = h32('m'),
      sig = hex(ml_dsa44.sign(m, kp.secretKey));
    expect(await keys.verify(hash, m, sig)).to.equal(false);
    for (const [who, p] of [
      [b, 4],
      [c, 2],
      [b, 2],
      [c, 0],
      [b, 3],
    ]) {
      await keys.connect(who).registerPart(pk, p);
      expect(await keys.isRegistered(hash)).to.equal(false);
      expect(await keys.verify(hash, m, sig)).to.equal(false);
    }
    const before = await stores(hash);
    await expect(keys.registerPart(pk, 5)).to.be.reverted;
    await keys.connect(a).register(pk);
    await checkStores(kp.publicKey);
    const after = await stores(hash);
    for (const i of [0, 2, 3, 4]) expect(after[i]).to.equal(before[i]);
    expect(await keys.verify(hash, m, sig)).to.equal(true);
    await keys.register(pk);
    expect(await stores(hash)).to.deep.equal(after);
    for (const bad of ['0x', pk + '00', pk.slice(0, -2)]) {
      await expect(keys.register(bad)).to.be.reverted;
      await expect(keys.registerPart(bad, 0)).to.be.reverted;
    }
  });

  it('registration starved of gas stores all correct data or nothing', async () => {
    const kp = ml_dsa44.keygen(h32('g')),
      pk = hex(kp.publicKey),
      hash = ethers.keccak256(pk);
    const rc = await (await keys.register(pk)).wait();
    const full = Number(rc.gasUsed);
    console.log(
      '      register gas:',
      full,
      'calldata bytes:',
      (keys.interface.encodeFunctionData('register', [pk]).length - 2) / 2
    );
    keys = await (await ethers.getContractFactory('LeashKeys')).deploy();
    const parts = [];
    for (let i = 0; i < 5; i++) parts.push(Number(await keys.registerPart.estimateGas(pk, i)));
    console.log('      part gas:', parts.join(' '));
    let fails = 0;
    const id = await ethers.provider.send('evm_snapshot', []);
    let snap = id;
    for (let i = 1; i <= 6; i++) {
      const gas = Math.floor(full * (i / 6)) - (i === 6 ? 2000 : 0);
      try {
        await (await keys.register(pk, { gasLimit: gas })).wait();
      } catch {
        fails++;
        expect(await stores(hash)).to.deep.equal(Array(5).fill(ethers.ZeroAddress));
        continue;
      }
      await checkStores(kp.publicKey);
      await ethers.provider.send('evm_revert', [snap]);
      snap = await ethers.provider.send('evm_snapshot', []);
    }
    for (let d = 0; d < 8; d++) {
      const gas = parts[0] - 5000 - d * 90000;
      try {
        await (await keys.registerPart(pk, 0, { gasLimit: gas })).wait();
        await checkStores(kp.publicKey, false);
        await ethers.provider.send('evm_revert', [snap]);
        snap = await ethers.provider.send('evm_snapshot', []);
      } catch {
        fails++;
        expect(await stores(hash)).to.deep.equal(Array(5).fill(ethers.ZeroAddress));
      }
    }
    console.log('      starved runs reverted:', fails);
  });

  it('verify starved of gas reverts, never returns true for a bad signature', async () => {
    const kp = ml_dsa44.keygen(h32('s')),
      pk = hex(kp.publicKey),
      hash = ethers.keccak256(pk),
      m = h32('m'),
      sig = ml_dsa44.sign(m, kp.secretKey);
    await keys.register(pk);
    const bad = Uint8Array.from(sig);
    bad[0] ^= 1;
    const g = Number(await keys.verify.estimateGas(hash, m, hex(sig)));
    console.log('      verify gas incl. calldata:', g);
    let rev = 0,
      t = 0,
      f = 0;
    for (let i = 1; i <= 40; i++)
      for (const s of [sig, bad]) {
        try {
          const r = await keys.verify(hash, m, hex(s), { gasLimit: 60000 + Math.floor((g * i) / 38) });
          if (s === bad) expect(r).to.equal(false);
          r ? t++ : f++;
          if (s === sig) expect(r).to.equal(true);
        } catch (e) {
          if (e.name === 'AssertionError') throw e;
          rev++;
        }
      }
    console.log('      reverted/true/false:', rev, t, f);
    expect(t).to.be.gt(0);
    expect(rev).to.be.gt(0);
  });

  it('raw calldata tricks: lengths, short data, wild offsets', async () => {
    const kp = ml_dsa44.keygen(h32('c')),
      pk = hex(kp.publicKey),
      hash = ethers.keccak256(pk),
      m = h32('m'),
      sig = ml_dsa44.sign(m, kp.secretKey);
    await keys.register(pk);
    for (const s of [
      new Uint8Array(0),
      sig.slice(0, 2419),
      R.concat(sig, Uint8Array.of(0)),
      R.concat(sig, sig),
    ])
      expect(await keys.verify(hash, m, hex(s))).to.equal(false);
    const to = await keys.getAddress(),
      good = keys.interface.encodeFunctionData('verify', [hash, m, hex(sig)]),
      call = (data) => ethers.provider.call({ to, data });
    expect(BigInt(await call(good))).to.equal(1n);
    const cut = 2 + 8 + 64 * 4 + 4840; // drop the ABI padding, then real bytes
    expect(BigInt(await call(good.slice(0, cut)))).to.equal(1n);
    await expect(call(good.slice(0, cut - 2))).to.be.rejected;
    const word = (i, v) =>
      good.slice(0, 10 + 64 * i) + BigInt(v).toString(16).padStart(64, '0') + good.slice(10 + 64 * (i + 1));
    for (const v of [2n ** 256n - 1n, 2n ** 64n, 2n ** 255n + 96n, 5000n]) {
      await expect(call(word(2, v))).to.be.rejected;
      await expect(call(word(3, v < 5001n ? 2500n : v))).to.be.rejected;
    }
  });

  it('gas of each signed call, and signatures do not carry to another vault, action or nonce', async () => {
    const K = (s) => {
      const k = ml_dsa44.keygen(h32(s));
      return {
        pk: hex(k.publicKey),
        hash: ethers.keccak256(hex(k.publicKey)),
        sign: (d) => hex(ml_dsa44.sign(ethers.getBytes(d), k.secretKey)),
      };
    };
    const A = K('A'),
      B = K('B'),
      usdg = await (await ethers.getContractFactory('MockUSDG')).deploy();
    const f = await (
      await ethers.getContractFactory('LeashFactory')
    ).deploy(keys, usdg, 10n ** 17n, 500000000n);
    await keys.register(A.pk);
    await keys.register(B.pk);
    const os = A.sign(await f.openDigest(a.address, A.hash));
    const g = {};
    const run = async (n, p) => {
      g[n] = Number((await (await p).wait()).gasUsed);
    };
    await run('open', f.open(A.hash, os));
    await run('open again, same signature', f.open(A.hash, os));
    const [v, w] = await Promise.all(
      (await f.vaultsOf(a.address)).map((x) => ethers.getContractAt('LeashVault', x))
    );
    const DL = 2n ** 63n,
      fz = A.sign(await v.digest(await v.FREEZE(), '0x', 0, DL));
    await expect(w.freezeWithKey(DL, fz)).to.be.revertedWithCustomError(w, 'BadSignature');
    await expect(v.unfreeze(DL, fz)).to.be.revertedWithCustomError(v, 'BadSignature');
    await expect(v.freezeWithKey(DL - 1n, fz)).to.be.revertedWithCustomError(v, 'BadSignature');
    await expect(v.freezeWithKey(DL, fz, { gasLimit: 2_000_000 })).to.be.reverted;
    expect(await v.frozen()).to.equal(false);
    await run('freezeWithKey', v.freezeWithKey(DL, fz));
    await expect(v.freezeWithKey(DL, fz)).to.be.revertedWithCustomError(v, 'IsFrozen');
    await run('unfreeze', v.unfreeze(DL, A.sign(await v.digest(await v.UNFREEZE(), '0x', 1, DL))));
    await expect(v.freezeWithKey(DL, fz)).to.be.revertedWithCustomError(v, 'BadSignature'); // the used signature is worthless
    const args = ethers.AbiCoder.defaultAbiCoder().encode(['bytes32'], [B.hash]),
      s1 = A.sign(await v.digest(await v.NEW_KEY(), args, 2, DL)),
      s2 = B.sign(await v.digest(await v.ACCEPT_KEY(), args, 2, DL));
    await expect(v.changeKey(B.hash, DL, s1, s1)).to.be.revertedWithCustomError(v, 'BadSignature');
    await expect(v.changeKey(B.hash, DL, s2, s2)).to.be.revertedWithCustomError(v, 'BadSignature');
    await run('changeKey', v.changeKey(B.hash, DL, s1, s2));
    console.log('      gas:', JSON.stringify(g));
  });
});
