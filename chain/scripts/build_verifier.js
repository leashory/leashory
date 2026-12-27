// node scripts/build_verifier.js : src/MLDSA44.tpl.sol -> contracts/MLDSA44.sol (memory layout, zetas, unrolled Keccak round)
const fs = require('fs'),
  path = require('path');
const { gen } = require('./gen_keccak');
const nttGen = require('./gen_ntt');
const BASE = 4096;
const K2 = (BigInt(8380417) << 32n).toString();
const Q = 8380417;
const mulmod = (a, b) => Number((BigInt(a) * BigInt(b)) % BigInt(Q));
const brv8 = (x) => {
  let r = 0;
  for (let i = 0; i < 8; i++) if (x & (1 << i)) r |= 1 << (7 - i);
  return r;
};
const pw = (b, e) => {
  let r = 1;
  for (let i = 0; i < e; i++) r = mulmod(r, b);
  return r;
};
const zetas = Array.from({ length: 256 }, (_, k) => pw(1753, brv8(k)));
const layout = [
  ['ARGS', 256],
  ['ST', 832],
  ['B', 1024],
  ['RC', 768],
  ['ZT', 8192],
  ['BUF', 512],
  ['MU', 192],
  ['TR', 192],
  ['HINT', 1536],
  ['W1', 1024],
  ['HASHIN', 1024],
  ['CT2', 192],
  ['MP', 160],
  ['CTM', 128],
  ['RL', 128],
  ['PKM', 2048],
  ['ZH', 40960],
  ['CH', 8192],
  ['ACC', 8192],
  ['T', 8192],
  ['AP', 8192],
  ['AHD', 23104],
  ['THD', 4800],
  ['DBG', 1024],
  ['MPV', 16512],
];
const off = {};
let o = 0;
for (const [n, sz] of layout) {
  off[n] = o;
  o += sz;
}
off.END = o;
off.BASE = BASE;
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
let s = rd('MLDSA44.tpl.sol');
const helpers = rd('helpers.yul'),
  extra = rd('extra.yul');
s = s.split('@YUL_HELPERS@').join(helpers);
s = s
  .replace('            expandPart(base, which)', extra + '            expandPart(base, which)')
  .replace('            res := verifyReg(base)', extra + '            res := verifyReg(base)');
s = s
  .split('@ZETAS@')
  .join(
    zetas.map((z, i) => `                mstore(add(zt, ${32 * i}), ${z})`).join(String.fromCharCode(10))
  );
s = s.split('@NTT_FN@').join(nttGen.ntt());
s = s.split('@INVNTT_FN@').join(nttGen.invNtt());
s = s.split('@KECCAK_ROUND@').join(gen(BASE + off.ST, BASE + off.B, BASE + off.RC));
s = s.replace(/@K2@/g, K2);
s = s.replace(/@Q@/g, String(Q));
for (const [n, v] of Object.entries(off)) s = s.replace(new RegExp('@' + n + '@', 'g'), String(v));
if (/@[A-Z0-9_]+@/.test(s)) throw new Error('unreplaced token: ' + s.match(/@[A-Z0-9_]+@/)[0]);
fs.writeFileSync(path.join(__dirname, '..', 'contracts', 'MLDSA44.sol'), s);
console.log('built contracts/MLDSA44.sol, memory arena bytes:', o);
