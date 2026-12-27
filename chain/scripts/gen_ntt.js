// Generates Yul for forward / inverse NTT with lazy modular reduction and 4x unrolling.
// Forward values stay unreduced (<= 2^8 * Q); mulmod reduces its operands. Inverse uses a bias K = 512*Q so subtraction never underflows.
const Q = 8380417,
  K = Q * 512;
const fwdBf = (lo, hi) =>
  `{ let a := mload(${lo}) let t := mulmod(z, mload(${hi}), ${Q}) mstore(${hi}, sub(add(a, ${Q}), t)) mstore(${lo}, add(a, t)) }`;
const invBf = (lo, hi) =>
  `{ let t := mload(${lo}) let u := mload(${hi}) mstore(${lo}, add(t, u)) mstore(${hi}, mulmod(z, sub(add(t, ${K}), u), ${Q})) }`;
function unrolled(bf) {
  return [0, 32, 64, 96]
    .map((o) => bf(`add(j, ${o})`, `add(h, ${o})`))
    .join('\n                            ');
}
function ntt() {
  return `            function ntt(p, zt) {
                let mi := 0
                let pend := add(p, 8192)
                for { let len := 128 } gt(len, 2) { len := shr(1, len) } {
                    let lb := shl(5, len)
                    let step := shl(1, lb)
                    for { let s := p } lt(s, pend) { s := add(s, step) } {
                        mi := add(mi, 1)
                        let z := mload(add(zt, shl(5, mi)))
                        let end := add(s, lb)
                        for { let j := s } lt(j, end) { j := add(j, 128) } {
                            let h := add(j, lb)
                            ${unrolled(fwdBf)}
                        }
                    }
                }
                for { let s := p } lt(s, pend) { s := add(s, 128) } {
                    mi := add(mi, 1)
                    let z := mload(add(zt, shl(5, mi)))
                    ${fwdBf('s', 'add(s, 64)')}
                    ${fwdBf('add(s, 32)', 'add(s, 96)')}
                }
                for { let s := p } lt(s, pend) { s := add(s, 64) } {
                    mi := add(mi, 1)
                    let z := mload(add(zt, shl(5, mi)))
                    ${fwdBf('s', 'add(s, 32)')}
                }
            }`;
}
function invNtt() {
  return `            function invNtt(p, zt) {
                let mi := 256
                let pend := add(p, 8192)
                for { let s := p } lt(s, pend) { s := add(s, 64) } {
                    mi := sub(mi, 1)
                    let z := sub(${Q}, mload(add(zt, shl(5, mi))))
                    ${invBf('s', 'add(s, 32)')}
                }
                for { let s := p } lt(s, pend) { s := add(s, 128) } {
                    mi := sub(mi, 1)
                    let z := sub(${Q}, mload(add(zt, shl(5, mi))))
                    ${invBf('s', 'add(s, 64)')}
                    ${invBf('add(s, 32)', 'add(s, 96)')}
                }
                for { let len := 4 } lt(len, 256) { len := shl(1, len) } {
                    let lb := shl(5, len)
                    let step := shl(1, lb)
                    for { let s := p } lt(s, pend) { s := add(s, step) } {
                        mi := sub(mi, 1)
                        let z := sub(${Q}, mload(add(zt, shl(5, mi))))
                        let end := add(s, lb)
                        for { let j := s } lt(j, end) { j := add(j, 128) } {
                            let h := add(j, lb)
                            ${unrolled(invBf)}
                        }
                    }
                }
                for { let i := p } lt(i, pend) { i := add(i, 32) } { mstore(i, mulmod(mload(i), 8347681, ${Q})) }
            }`;
}
module.exports = { ntt, invNtt };
