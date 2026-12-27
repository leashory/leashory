// Plain-JS reference of FIPS 204 ML-DSA-44 verification (Algorithm 8 / 3), used to cross-check the Solidity verifier.
// Not constant-time, not for signing. Intermediate values are exposed so contract tests can compare stage by stage.
const { shake128, shake256 } = require('@noble/hashes/sha3');

const Q = 8380417,
  N = 256,
  K = 4,
  L = 4,
  D = 13,
  TAU = 39,
  GAMMA1 = 1 << 17,
  GAMMA2 = (Q - 1) / 88,
  OMEGA = 80;
const BETA = TAU * 2,
  CT = 32,
  INV256 = 8347681;
const mod = (a) => {
  a %= Q;
  return a < 0 ? a + Q : a;
};
const mul = (a, b) => Number((BigInt(a) * BigInt(b)) % BigInt(Q));

function powmod(b, e) {
  let r = 1,
    x = b % Q;
  while (e > 0) {
    if (e & 1) r = mul(r, x);
    x = mul(x, x);
    e >>= 1;
  }
  return r;
}
const brv8 = (x) => {
  let r = 0;
  for (let i = 0; i < 8; i++) if (x & (1 << i)) r |= 1 << (7 - i);
  return r;
};
const ZETAS = Array.from({ length: 256 }, (_, k) => powmod(1753, brv8(k)));

function ntt(a) {
  const w = a.slice();
  let m = 0;
  for (let len = 128; len >= 1; len >>= 1)
    for (let start = 0; start < 256; start += 2 * len) {
      const z = ZETAS[++m];
      for (let j = start; j < start + len; j++) {
        const t = mul(z, w[j + len]);
        w[j + len] = mod(w[j] - t);
        w[j] = mod(w[j] + t);
      }
    }
  return w;
}
function invNtt(a) {
  const w = a.slice();
  let m = 256;
  for (let len = 1; len < 256; len <<= 1)
    for (let start = 0; start < 256; start += 2 * len) {
      const z = mod(-ZETAS[--m]);
      for (let j = start; j < start + len; j++) {
        const t = w[j];
        w[j] = mod(t + w[j + len]);
        w[j + len] = mul(z, mod(t - w[j + len]));
      }
    }
  return w.map((x) => mul(x, INV256));
}

function concat(...xs) {
  const n = xs.reduce((s, x) => s + x.length, 0),
    o = new Uint8Array(n);
  let p = 0;
  for (const x of xs) {
    o.set(x, p);
    p += x.length;
  }
  return o;
}

function rejNttPoly(seed34) {
  // SHAKE128 stream, 3 bytes -> 23-bit candidate
  const xof = shake128.create({}).update(seed34);
  const out = [];
  let buf = new Uint8Array(0),
    pos = 0;
  const need = () => {
    if (pos + 3 > buf.length) {
      buf = concat(buf.slice(pos), xof.xofInto(new Uint8Array(168)));
      pos = 0;
    }
  };
  while (out.length < N) {
    need();
    const z = buf[pos] + 256 * buf[pos + 1] + 65536 * (buf[pos + 2] & 0x7f);
    pos += 3;
    if (z < Q) out.push(z);
  }
  return out;
}
function expandA(rho) {
  const A = [];
  for (let r = 0; r < K; r++) {
    A.push([]);
    for (let s = 0; s < L; s++) A[r].push(rejNttPoly(concat(rho, Uint8Array.of(s, r))));
  }
  return A;
}

function sampleInBall(ct) {
  const xof = shake256.create({}).update(ct);
  let buf = xof.xofInto(new Uint8Array(136)),
    pos = 8;
  let signs = 0n;
  for (let i = 7; i >= 0; i--) signs = (signs << 8n) | BigInt(buf[i]);
  const c = new Array(N).fill(0);
  for (let i = N - TAU; i < N; i++) {
    let j;
    do {
      if (pos >= buf.length) {
        buf = xof.xofInto(new Uint8Array(136));
        pos = 0;
      }
      j = buf[pos++];
    } while (j > i);
    c[i] = c[j];
    c[j] = 1 - 2 * Number(signs & 1n);
    signs >>= 1n;
  }
  return c;
}

function pkDecode(pk) {
  const rho = pk.slice(0, 32),
    t1 = [];
  for (let i = 0; i < K; i++) {
    const p = [];
    const b = pk.slice(32 + i * 320, 32 + (i + 1) * 320);
    for (let j = 0; j < 64; j++) {
      const x = b.slice(j * 5, j * 5 + 5);
      p.push(
        x[0] | ((x[1] & 3) << 8),
        (x[1] >> 2) | ((x[2] & 15) << 6),
        (x[2] >> 4) | ((x[3] & 63) << 4),
        (x[3] >> 6) | (x[4] << 2)
      );
    }
    t1.push(p);
  }
  return { rho, t1 };
}
function sigDecode(sig) {
  const ct = sig.slice(0, CT),
    z = [];
  let o = CT;
  for (let i = 0; i < L; i++) {
    const p = [];
    const b = sig.slice(o, o + 576);
    o += 576;
    for (let j = 0; j < 64; j++) {
      let v = 0n;
      for (let k = 8; k >= 0; k--) v = (v << 8n) | BigInt(b[j * 9 + k]);
      for (let k = 0; k < 4; k++) p.push(GAMMA1 - Number((v >> BigInt(18 * k)) & 0x3ffffn));
    }
    z.push(p);
  }
  const y = sig.slice(o, o + OMEGA + K),
    h = Array.from({ length: K }, () => new Array(N).fill(0));
  let idx = 0;
  for (let i = 0; i < K; i++) {
    if (y[OMEGA + i] < idx || y[OMEGA + i] > OMEGA) return null;
    const first = idx;
    while (idx < y[OMEGA + i]) {
      if (idx > first && y[idx - 1] >= y[idx]) return null;
      h[i][y[idx]] = 1;
      idx++;
    }
  }
  for (let i = idx; i < OMEGA; i++) if (y[i] !== 0) return null;
  return { ct, z, h };
}
function useHint(h, r) {
  const rp = mod(r);
  let r0 = rp % (2 * GAMMA2);
  if (r0 > GAMMA2) r0 -= 2 * GAMMA2;
  let r1;
  if (rp - r0 === Q - 1) {
    r1 = 0;
    r0 -= 1;
  } else r1 = (rp - r0) / (2 * GAMMA2);
  if (h === 1) return r0 > 0 ? (r1 + 1) % 44 : (r1 + 43) % 44;
  return r1;
}

// verify(pk, msg32, sig) with the empty context: M' = 0x00 || 0x00 || msg
function verify(pk, msg, sig, dbg) {
  if (pk.length !== 1312 || sig.length !== 2420) return false;
  const { rho, t1 } = pkDecode(pk),
    s = sigDecode(sig);
  if (!s) return false;
  for (const p of s.z) for (const x of p) if (Math.abs(x) >= GAMMA1 - BETA) return false;
  const A = expandA(rho);
  const tr = shake256(pk, { dkLen: 64 }),
    mu = shake256(concat(tr, Uint8Array.of(0, 0), msg), { dkLen: 64 });
  const c = sampleInBall(s.ct),
    cHat = ntt(c.map(mod));
  const zHat = s.z.map((p) => ntt(p.map(mod))),
    t1Hat = t1.map((p) => ntt(p.map((x) => mod(x * (1 << D)))));
  const w1 = [];
  for (let r = 0; r < K; r++) {
    const acc = new Array(N).fill(0);
    for (let j = 0; j < L; j++)
      for (let n = 0; n < N; n++) acc[n] = mod(acc[n] + mul(A[r][j][n], zHat[j][n]));
    for (let n = 0; n < N; n++) acc[n] = mod(acc[n] - mul(cHat[n], t1Hat[r][n]));
    const w = invNtt(acc);
    w1.push(w.map((x, n) => useHint(s.h[r][n], x)));
  }
  const packed = new Uint8Array(K * 192);
  for (let r = 0; r < K; r++)
    for (let n = 0; n < N; n += 4) {
      const v = w1[r][n] | (w1[r][n + 1] << 6) | (w1[r][n + 2] << 12) | (w1[r][n + 3] << 18),
        o = r * 192 + (n / 4) * 3;
      packed[o] = v & 255;
      packed[o + 1] = (v >> 8) & 255;
      packed[o + 2] = v >> 16;
    }
  const ct2 = shake256(concat(mu, packed), { dkLen: CT });
  if (dbg) Object.assign(dbg, { rho, A, tr, mu, c, zHat, t1Hat, w1, packed, ct2 });
  for (let i = 0; i < CT; i++) if (ct2[i] !== s.ct[i]) return false;
  return true;
}
module.exports = {
  Q,
  N,
  K,
  L,
  ZETAS,
  ntt,
  invNtt,
  mul,
  mod,
  expandA,
  rejNttPoly,
  sampleInBall,
  pkDecode,
  sigDecode,
  useHint,
  verify,
  concat,
};
