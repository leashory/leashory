// Independent review B: hand-built signatures and differential fuzzing against @noble/post-quantum.
// Trick: with t1 = 0 anyone can build a valid signature for any z and any hint, so every encoding rule can be tested with a
// c-tilde that IS consistent. A malformed input is then rejected only if the rule itself is enforced.
const { expect } = require('chai');
const { ethers } = require('hardhat');
const crypto = require('crypto');
const { shake256 } = require('@noble/hashes/sha3');
const { ml_dsa44 } = require('@noble/post-quantum/ml-dsa.js');
const R = require('../lib/mldsa_ref.js');
const Q = 8380417,
  G2 = 95232,
  B = 131072 - 78;
const hex = (u) => '0x' + Buffer.from(u).toString('hex');
const mul = (a, b) => (a * b) % Q,
  mod = (a) => ((a % Q) + Q) % Q;
const inv = (a) => {
  let r = 1,
    x = a,
    e = Q - 2;
  while (e) {
    if (e & 1) r = mul(r, x);
    x = mul(x, x);
    e = Math.floor(e / 2);
  }
  return r;
};
let seed = 0;
const rnd = (n) =>
  crypto
    .createHash('sha256')
    .update('rb' + seed++)
    .digest()
    .readUInt32LE(0) % n;
const rbytes = (n) => Uint8Array.from({ length: n }, () => rnd(256));
const MSG = Uint8Array.from(crypto.createHash('sha256').update('digest').digest());

function weakKey(tag) {
  const pk = new Uint8Array(1312);
  pk.set(crypto.createHash('sha256').update(tag).digest(), 0);
  return {
    pk,
    A: R.expandA(pk.slice(0, 32)),
    tr: shake256(pk, { dkLen: 64 }),
    hash: ethers.keccak256(hex(pk)),
  };
}
const zero = () => Array.from({ length: 4 }, () => new Array(256).fill(0));
function packZ(sig, z) {
  for (let j = 0; j < 4; j++)
    for (let g = 0; g < 64; g++) {
      let v = 0n;
      for (let k = 3; k >= 0; k--) v = (v << 18n) | BigInt(131072 - z[j][g * 4 + k]);
      for (let b = 0; b < 9; b++) {
        sig[32 + j * 576 + g * 9 + b] = Number(v & 255n);
        v >>= 8n;
      }
    }
}
// what a decoder WITHOUT the validity rules would see
function naiveHints(y) {
  const h = zero();
  let idx = 0;
  for (let i = 0; i < 4; i++) {
    const lim = y[80 + i];
    for (; idx < lim; idx++) h[i][idx < 84 ? y[idx] : 0] = 1;
  }
  return h;
}
const honestY = (h) => {
  const y = new Uint8Array(84);
  let n = 0;
  h.forEach((p, i) => {
    p.forEach((b, k) => {
      if (b) y[n++] = k;
    });
    y[80 + i] = n;
  });
  return y;
};
function forge(k, z, y, h = naiveHints(y)) {
  const sig = new Uint8Array(2420);
  packZ(sig, z);
  sig.set(y, 2336);
  const zh = z.map((p) => R.ntt(p.map(mod))),
    packed = new Uint8Array(768);
  for (let r = 0; r < 4; r++) {
    const acc = new Array(256).fill(0);
    for (let j = 0; j < 4; j++)
      for (let n = 0; n < 256; n++) acc[n] = (acc[n] + mul(k.A[r][j][n], zh[j][n])) % Q;
    const w = R.invNtt(acc).map((x, n) => R.useHint(h[r][n], x));
    for (let n = 0; n < 256; n += 4) {
      const v = w[n] | (w[n + 1] << 6) | (w[n + 2] << 12) | (w[n + 3] << 18),
        o = r * 192 + (n / 4) * 3;
      packed[o] = v;
      packed[o + 1] = v >> 8;
      packed[o + 2] = v >> 16;
    }
  }
  const mu = shake256(R.concat(k.tr, Uint8Array.of(0, 0), MSG), { dkLen: 64 });
  sig.set(shake256(R.concat(mu, packed), { dkLen: 32 }), 0);
  return sig;
}

describe('second review: forged signatures', function () {
  let keys,
    k,
    count = {};
  const chain = (hash, sig, m = MSG) => keys.verify(hash, hex(m), hex(sig));
  const noble = (pk, sig, m = MSG) => {
    try {
      return ml_dsa44.verify(sig, m, pk);
    } catch {
      return false;
    }
  };
  async function same(key, sig, want, label, m = MSG) {
    const n = noble(key.pk, sig, m),
      c = await chain(key.hash, sig, m);
    if (want !== undefined) expect(n, 'noble: ' + label).to.equal(want);
    expect(c, 'chain: ' + label).to.equal(n);
    count[n] = (count[n] || 0) + 1;
    return n;
  }
  before(async () => {
    keys = await (await ethers.getContractFactory('LeashKeys')).deploy();
    k = weakKey('weak1');
    await keys.register(hex(k.pk));
  });
  beforeEach(() => {
    count = {};
  });
  afterEach(() => console.log('      accepted/rejected:', count.true || 0, count.false || 0));

  it('z norm bound at the exact edge', async () => {
    const no = new Uint8Array(84);
    for (const v of [0, 1, -1, B - 1, -(B - 1), B - 2])
      for (const [j, n] of [
        [0, 0],
        [1, 1],
        [2, 254],
        [3, 255],
        [3, 3],
      ]) {
        const z = zero();
        z[j][n] = v;
        await same(k, forge(k, z, no), true, `z=${v}@${j},${n}`);
      }
    for (const v of [B, -B, B + 1, -B - 1, 131072, -131071])
      for (const [j, n] of [
        [0, 0],
        [1, 1],
        [2, 254],
        [3, 255],
        [3, 3],
      ]) {
        const z = zero();
        z[j][n] = v;
        await same(k, forge(k, z, no), false, `z=${v}@${j},${n}`);
      }
    for (const v of [B - 1, 1 - B])
      await same(
        k,
        forge(
          k,
          zero().map((p) => p.map(() => v)),
          no
        ),
        true,
        'all z at the edge'
      );
    await same(
      k,
      forge(
        k,
        zero().map((p) => p.map(() => (rnd(2) ? B - 1 : 1 - B))),
        no
      ),
      true,
      'random signs at the edge'
    );
  });

  it('hint encoding rules', async () => {
    const z = zero().map((p) => p.map(() => rnd(2 * B - 1) - B + 1));
    const Y = (lists, lims, pad = {}) => {
      const y = new Uint8Array(84);
      lists.flat().forEach((v, i) => {
        y[i] = v;
      });
      let n = 0;
      (lims || lists.map((l) => (n += l.length))).forEach((v, i) => {
        y[80 + i] = v;
      });
      for (const i in pad) y[i] = pad[i];
      return y;
    };
    const seq = (n, s = 0, d = 1) => Array.from({ length: n }, (_, i) => s + i * d);
    const ok = {
      '80 in row 0': Y([seq(80, 176), [], [], []]),
      '80 in row 3': Y([[], [], [], seq(80, 0, 3)]),
      '20 each': Y([seq(20, 0), seq(20, 236), seq(20, 5, 2), seq(20, 0)]),
      none: Y([[], [], [], []]),
      'pos 0 and 255': Y([[0, 255], [0], [255], [0]]),
      'same position in the next row': Y([[7], [7], [7], [7]]),
      'lower position in the next row': Y([[200], [100], [50], [0]]),
    };
    const bad = {
      repeated: Y([[5, 5], [], [], []]),
      'repeated 0': Y([[0, 0], [], [], []]),
      'repeated last row': Y([[1], [2], [3], [9, 9]]),
      decreasing: Y([[9, 5], [], [], []]),
      'decreasing 1': Y([[], [1, 0], [], []]),
      'repeated 255': Y([[], [], [255, 255], []]),
      '80 with last repeated': Y([[], [], [], [...seq(79), 78]]),
      'count falls': Y([[1, 2], [], [], []], [2, 1, 2, 2]),
      'count falls at end': Y([[1, 2], [], [], []], [2, 2, 2, 0]),
      'count 81': Y([[], [], [], seq(80)], [0, 0, 0, 81]),
      'count 255': Y([[], [], [], seq(80)], [0, 0, 0, 255]),
      'count 81 early': Y([seq(80), [], [], []], [81, 81, 81, 81]),
      'count 128': Y([[], [], [], []], [128, 0, 0, 0]),
    };
    for (const n in ok) await same(k, forge(k, z, ok[n]), true, n);
    for (const n in bad) await same(k, forge(k, z, bad[n]), false, n);
    for (const i of [0, 1, 31, 32, 63, 64, 78, 79])
      for (const v of [1, 128, 255])
        await same(k, forge(k, z, Y([[], [], [], []], null, { [i]: v })), false, `padding ${i}=${v}`);
    for (const v of [1, 200])
      await same(k, forge(k, z, Y([[], [], [], seq(79)], null, { 79: v })), false, 'padding after 79 hints');
  });

  it('random hint sections with a matching c-tilde', async () => {
    const z = zero();
    for (let i = 0; i < 150; i++) {
      const y = new Uint8Array(84),
        counts = [0, 1, 2, 3].map(() => rnd(21)).map((x) => x);
      let n = 0;
      counts.forEach((c, r) => {
        const s = new Set();
        while (s.size < c) s.add(rnd(256));
        [...s]
          .sort((a, b) => a - b)
          .forEach((v) => {
            y[n++] = v;
          });
        y[80 + r] = n;
      });
      const m = i % 3;
      if (m === 1) y[rnd(84)] = rnd(256);
      if (m === 2) {
        const p = rnd(83);
        [y[p], y[p + 1]] = [y[p + 1], y[p]];
      }
      z[rnd(4)][rnd(256)] = rnd(2 * B - 1) - B + 1;
      await same(k, forge(k, z, y), m === 0 ? true : undefined, 'random ' + i);
    }
  });

  const targets = [];
  for (let i = 0; i < 44; i++)
    for (const c of [0, G2]) for (const d of [-1, 0, 1]) targets.push(mod(2 * G2 * i + c + d));
  targets.push(Q - 2, Q - 1 - G2, Q - G2, Q - G2 - 2, (Q - 1) / 2, (Q + 1) / 2, 4190208, 4190209);
  const at = [...new Set(targets)];
  for (let part = 0; part < 3; part++)
    it(`decompose edges incl. the q-1 corner, part ${part + 1}/3`, async () => {
      const Atime = k.A.map((row) => row.map((p) => R.invNtt(p)));
      let found = 0;
      for (const t of at.filter((_, i) => i % 3 === part)) {
        let hit;
        const s = rnd(256);
        for (let o = 0; o < 4096 && !hit; o++) {
          const r = o & 3,
            j = (o >> 2) & 3,
            n = ((o >> 4) + s) & 255,
            a = Atime[r][j][n];
          if (!a) continue;
          let c = mul(t, inv(a));
          if (c > Q / 2) c -= Q;
          if (Math.abs(c) < B) hit = [r, j, n, c];
        }
        expect(hit, 'no z for w=' + t).to.be.ok;
        found++;
        const [r, j, n, c] = hit,
          z = zero();
        z[j][0] = c;
        const h = zero();
        h[r][n] = 1;
        await same(k, forge(k, z, honestY(h)), true, `w=${t} hint=1`);
        await same(k, forge(k, z, honestY(zero())), true, `w=${t} hint=0`);
      }
      console.log('      exact w values hit:', found);
    });

  for (let part = 0; part < 3; part++)
    it(`honest keys: valid and mutated signatures, part ${part + 1}/3`, async () => {
      for (let i = 0; i < 4; i++) {
        const kp = ml_dsa44.keygen(crypto.createHash('sha256').update(`h${part}-${i}`).digest()),
          key = { pk: kp.publicKey, hash: ethers.keccak256(hex(kp.publicKey)) };
        await keys.register(hex(key.pk));
        for (let s = 0; s < 6; s++) {
          const m = rbytes(32),
            sig = ml_dsa44.sign(m, kp.secretKey);
          await same(key, sig, true, 'honest', m);
          const muts = [
            (x) => {
              x[rnd(32)] ^= 1 << rnd(8);
            },
            (x) => {
              x[32 + rnd(2304)] ^= 1 << rnd(8);
            },
            (x) => {
              x[2336 + rnd(80)] ^= 1 << rnd(8);
            },
            (x) => {
              x[2416 + rnd(4)] = rnd(256);
            },
            (x) => {
              x.set(rbytes(32), 32 + rnd(2300));
            },
            (x) => {
              x.fill(0, 2336);
            },
            (x) => {
              const p = 2336 + rnd(79);
              [x[p], x[p + 1]] = [x[p + 1], x[p]];
            },
            (x) => {
              const n = x[2419];
              if (n < 80) x[2336 + n] = 1;
            },
          ];
          for (const f of muts) {
            const x = Uint8Array.from(sig);
            f(x);
            await same(key, x, undefined, 'mutant', m);
          }
          const m2 = Uint8Array.from(m);
          m2[rnd(32)] ^= 1 << rnd(8);
          await same(key, sig, false, 'other digest', m2);
          expect(await chain(k.hash, sig, m)).to.equal(false);
        }
      }
    });
});
