// Generates the Yul body of one unrolled Keccak-f[1600] round (state in memory, 25 lanes, one lane per 32-byte word).
// Output is spliced into contracts/MLDSA44.sol by scripts/build_verifier.js.
const R = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14],
]; // R[x][y]
const M = '0xffffffffffffffff';
function rol(expr, r) {
  return r === 0 ? expr : `or(and(shl(${r}, ${expr}), ${M}), shr(${64 - r}, ${expr}))`;
}

function gen(ST, B, RC) {
  const L = [];
  // theta: column parities
  const col = (x) =>
    [0, 1, 2, 3, 4].map((y) => `mload(${ST + 32 * (x + 5 * y)})`).reduce((a, b) => `xor(${a}, ${b})`);
  L.push(
    `{ let c0 := ${col(0)} let c1 := ${col(1)} let c2 := ${col(2)} let c3 := ${col(3)} let c4 := ${col(4)}`
  );
  L.push(`mstore(${B + 800}, xor(c4, ${rol('c1', 1)}))`);
  L.push(`mstore(${B + 832}, xor(c0, ${rol('c2', 1)}))`);
  L.push(`mstore(${B + 864}, xor(c1, ${rol('c3', 1)}))`);
  L.push(`mstore(${B + 896}, xor(c2, ${rol('c4', 1)}))`);
  L.push(`mstore(${B + 928}, xor(c3, ${rol('c0', 1)})) }`);
  // rho + pi (with theta's D applied)
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 5; x++) {
      const nidx = y + 5 * ((2 * x + 3 * y) % 5);
      L.push(
        `{ let v := xor(mload(${ST + 32 * (x + 5 * y)}), mload(${B + 800 + 32 * x})) mstore(${
          B + 32 * nidx
        }, ${rol('v', R[x][y])}) }`
      );
    }
  // chi
  for (let y = 0; y < 5; y++) {
    L.push(
      `{ let a0 := mload(${B + 160 * y}) let a1 := mload(${B + 160 * y + 32}) let a2 := mload(${
        B + 160 * y + 64
      }) let a3 := mload(${B + 160 * y + 96}) let a4 := mload(${B + 160 * y + 128})`
    );
    const a = ['a0', 'a1', 'a2', 'a3', 'a4'];
    for (let x = 0; x < 5; x++)
      L.push(
        `mstore(${ST + 160 * y + 32 * x}, xor(${a[x]}, and(not(${a[(x + 1) % 5]}), ${a[(x + 2) % 5]})))`
      );
    L.push('}');
  }
  // iota
  L.push(`mstore(${ST}, xor(mload(${ST}), mload(add(${RC}, rd))))`);
  return L.join('\n        ');
}
module.exports = { gen };
if (require.main === module) console.log(gen());
