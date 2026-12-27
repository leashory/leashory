const { expect } = require('chai');
const { ethers } = require('hardhat');
const crypto = require('crypto');
const { ml_dsa44 } = require('@noble/post-quantum/ml-dsa.js');
const ref = require('../lib/mldsa_ref.js');
const hex = (u) => '0x' + Buffer.from(u).toString('hex');

describe('MLDSA44 verifier', function () {
  let h;
  before(async () => {
    h = await (await ethers.getContractFactory('MLDSAHarness')).deploy();
  });
  const mk = (seedByte) => {
    const k = ml_dsa44.keygen(crypto.createHash('sha256').update(String(seedByte)).digest());
    const msg = crypto
      .createHash('sha256')
      .update('msg' + seedByte)
      .digest();
    return { k, msg, sig: ml_dsa44.sign(msg, k.secretKey) };
  };

  it('matches the JS reference stage by stage and accepts a valid signature', async () => {
    const { k, msg, sig } = mk(1);
    const dbg = {};
    expect(ref.verify(k.publicKey, msg, sig, dbg)).to.equal(true);
    const [ok, blob] = await h.verifyDbg(hex(k.publicKey), hex(msg), hex(sig));
    const b = Buffer.from(blob.slice(2), 'hex');
    expect(b.length).to.equal(864);
    expect(b.subarray(0, 64).toString('hex'), 'mu').to.equal(Buffer.from(dbg.mu).toString('hex'));
    expect(b.subarray(64, 832).toString('hex'), 'w1').to.equal(Buffer.from(dbg.packed).toString('hex'));
    expect(b.subarray(832, 864).toString('hex'), "c-tilde'").to.equal(Buffer.from(dbg.ct2).toString('hex'));
    expect(ok).to.equal(true);
  });

  it('gas for one verification', async () => {
    const { k, msg, sig } = mk(2);
    const g = await h.verify.estimateGas(hex(k.publicKey), hex(msg), hex(sig));
    console.log('      verify gas (unregistered key):', g.toString());
  });

  it('rejects tampered signature, message and key; accepts several random vectors', async () => {
    for (let i = 3; i < 6; i++) {
      const { k, msg, sig } = mk(i);
      expect(await h.verify(hex(k.publicKey), hex(msg), hex(sig))).to.equal(true);
      const s2 = Uint8Array.from(sig);
      s2[500] ^= 1;
      expect(await h.verify(hex(k.publicKey), hex(msg), hex(s2))).to.equal(false);
      const m2 = Uint8Array.from(msg);
      m2[31] ^= 1;
      expect(await h.verify(hex(k.publicKey), hex(m2), hex(sig))).to.equal(false);
      const p2 = Uint8Array.from(k.publicKey);
      p2[40] ^= 1;
      expect(await h.verify(hex(p2), hex(msg), hex(sig))).to.equal(false);
    }
  });
  it('refuses to verify against accounts that hold no key data', async () => {
    const h = await (await ethers.getContractFactory('MLDSAHarness')).deploy();
    await expect(h.verifyReg(ethers.ZeroHash, '0x' + '00'.repeat(2420))).to.be.reverted;
  });
});
