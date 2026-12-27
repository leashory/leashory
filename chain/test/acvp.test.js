// NIST ACVP ML-DSA sigVer vectors (usnistgov/ACVP-Server, ML-DSA-sigVer-FIPS204), parameter set ML-DSA-44.
// The data file is downloaded input: it is only ever parsed as JSON here.
const { expect } = require('chai');
const { ethers } = require('hardhat');
const fs = require('fs');
const path = require('path');
const { sha224, sha256, sha384, sha512, sha512_224, sha512_256 } = require('@noble/hashes/sha2');
const { sha3_224, sha3_256, sha3_384, sha3_512, shake128, shake256 } = require('@noble/hashes/sha3');

const hx = (s) => '0x' + (s || '');
const bytes = (s) => Buffer.from(s || '', 'hex');
const PH = {
  'SHA2-224': [4, (m) => sha224(m)],
  'SHA2-256': [1, (m) => sha256(m)],
  'SHA2-384': [2, (m) => sha384(m)],
  'SHA2-512': [3, (m) => sha512(m)],
  'SHA2-512/224': [5, (m) => sha512_224(m)],
  'SHA2-512/256': [6, (m) => sha512_256(m)],
  'SHA3-224': [7, (m) => sha3_224(m)],
  'SHA3-256': [8, (m) => sha3_256(m)],
  'SHA3-384': [9, (m) => sha3_384(m)],
  'SHA3-512': [10, (m) => sha3_512(m)],
  'SHAKE-128': [11, (m) => shake128(m, { dkLen: 32 })],
  'SHAKE-256': [12, (m) => shake256(m, { dkLen: 64 })],
};
const oid = (n) => Buffer.from([0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, n]);

describe('NIST ACVP ML-DSA-44 sigVer vectors vs the on-chain verifier', function () {
  let h, groups;
  before(async () => {
    h = await (await ethers.getContractFactory('MLDSAHarness')).deploy();
    const d = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'acvp_data', 'internalProjection.json'), 'utf8')
    );
    groups = d.testGroups.filter((g) => g.parameterSet === 'ML-DSA-44');
  });

  // M' per FIPS 204 for each interface
  function mprime(g, t) {
    const ctx = bytes(t.context);
    if (g.signatureInterface === 'internal') return bytes(t.message);
    if (g.preHash === 'pure') return Buffer.concat([Buffer.from([0, ctx.length]), ctx, bytes(t.message)]);
    const [n, f] = PH[t.hashAlg];
    if (!n) throw new Error('hash ' + t.hashAlg);
    return Buffer.concat([Buffer.from([1, ctx.length]), ctx, oid(n), Buffer.from(f(bytes(t.message)))]);
  }

  it('unregistered path: every ML-DSA-44 vector gives the expected result', async function () {
    let n = 0,
      pass = 0,
      fail = 0;
    const bad = [];
    for (const g of groups)
      for (const t of g.tests) {
        let got;
        if (g.signatureInterface === 'internal' && g.externalMu)
          got = await h.verifyMu(hx(t.pk), hx(t.mu), hx(t.signature));
        else got = await h.verifyMprime(hx(t.pk), hx(mprime(g, t).toString('hex')), hx(t.signature));
        n++;
        if (t.testPassed) pass++;
        else fail++;
        if (got !== t.testPassed)
          bad.push(
            `tg${g.tgId}/tc${t.tcId} (${g.signatureInterface}${g.externalMu ? '+mu' : ''}${
              g.preHash && g.preHash !== 'none' ? '/' + g.preHash : ''
            }) expected ${t.testPassed} (${t.reason}) got ${got}`
          );
      }
    console.log(`      ${n} vectors (${pass} valid, ${fail} invalid), mismatches: ${bad.length}`);
    expect(bad, bad.join('\n')).to.deep.equal([]);
  });

  it('registered path: the same vectors (key registered on-chain first)', async function () {
    let n = 0;
    const bad = [];
    let current = null;
    for (const g of groups)
      for (const t of g.tests) {
        if (t.pk.length !== 1312 * 2) continue; // malformed-length pk can't be registered; covered by the unregistered path
        const key = ethers.keccak256(hx(t.pk));
        if (key !== current) {
          await (await h.register(hx(t.pk))).wait();
          current = key;
        }
        let got;
        if (g.signatureInterface === 'internal' && g.externalMu)
          got = await h.verifyRegMu(hx(t.mu), hx(t.signature));
        else got = await h.verifyRegMprime(hx(mprime(g, t).toString('hex')), hx(t.signature));
        n++;
        if (got !== t.testPassed)
          bad.push(`tg${g.tgId}/tc${t.tcId} expected ${t.testPassed} (${t.reason}) got ${got}`);
      }
    console.log(`      ${n} vectors on the registered path, mismatches: ${bad.length}`);
    expect(bad, bad.join('\n')).to.deep.equal([]);
  });
});
