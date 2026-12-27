            // ---------- helpers ----------
            function bswap64(x) -> r {
                x := or(shr(8, and(x, 0xFF00FF00FF00FF00)), shl(8, and(x, 0x00FF00FF00FF00FF)))
                x := or(shr(16, and(x, 0xFFFF0000FFFF0000)), shl(16, and(x, 0x0000FFFF0000FFFF)))
                r := or(shr(32, x), and(shl(32, x), 0xFFFFFFFF00000000))
            }
            function initRC(rc) {
                mstore(rc, 0x0000000000000001) mstore(add(rc, 32), 0x0000000000008082) mstore(add(rc, 64), 0x800000000000808A) mstore(add(rc, 96), 0x8000000080008000)
                mstore(add(rc, 128), 0x000000000000808B) mstore(add(rc, 160), 0x0000000080000001) mstore(add(rc, 192), 0x8000000080008081) mstore(add(rc, 224), 0x8000000000008009)
                mstore(add(rc, 256), 0x000000000000008A) mstore(add(rc, 288), 0x0000000000000088) mstore(add(rc, 320), 0x0000000080008009) mstore(add(rc, 352), 0x000000008000000A)
                mstore(add(rc, 384), 0x000000008000808B) mstore(add(rc, 416), 0x800000000000008B) mstore(add(rc, 448), 0x8000000000008089) mstore(add(rc, 480), 0x8000000000008003)
                mstore(add(rc, 512), 0x8000000000008002) mstore(add(rc, 544), 0x8000000000000080) mstore(add(rc, 576), 0x000000000000800A) mstore(add(rc, 608), 0x800000008000000A)
                mstore(add(rc, 640), 0x8000000080008081) mstore(add(rc, 672), 0x8000000000008080) mstore(add(rc, 704), 0x0000000080000001) mstore(add(rc, 736), 0x8000000080008008)
            }
            function initZT(zt) {
@ZETAS@
            }
            function keccakF() {
                for { let rd := 0 } lt(rd, 768) { rd := add(rd, 32) } {
                    @KECCAK_ROUND@
                }
            }
            function zero(p, words) {
                for { let i := 0 } lt(i, words) { i := add(i, 1) } { mstore(add(p, shl(5, i)), 0) }
            }
            // SHAKE256: absorb `len` bytes at `inp` (memory), squeeze `olen` (<=136) bytes to `out` (needs 136 bytes slack)
            function shake256(inp, len, out, olen, st, b, rc, buf) {
                zero(st, 25)
                let p := inp
                let rem := len
                for {} gt(rem, 135) {} {
                    for { let i := 0 } lt(i, 17) { i := add(i, 1) } {
                        let l := add(st, shl(5, i))
                        mstore(l, xor(mload(l), bswap64(shr(192, mload(add(p, shl(3, i)))))))
                    }
                    keccakF()
                    p := add(p, 136)
                    rem := sub(rem, 136)
                }
                zero(buf, 5)
                for { let i := 0 } lt(i, rem) { i := add(i, 1) } { mstore8(add(buf, i), byte(0, mload(add(p, i)))) }
                mstore8(add(buf, rem), xor(byte(0, mload(add(buf, rem))), 0x1f))
                mstore8(add(buf, 135), xor(byte(0, mload(add(buf, 135))), 0x80))
                for { let i := 0 } lt(i, 17) { i := add(i, 1) } {
                    let l := add(st, shl(5, i))
                    mstore(l, xor(mload(l), bswap64(shr(192, mload(add(buf, shl(3, i)))))))
                }
                keccakF()
                for { let i := 0 } lt(i, 17) { i := add(i, 1) } { mstore(add(out, shl(3, i)), shl(192, bswap64(mload(add(st, shl(5, i)))))) }
            }
@NTT_FN@
@INVNTT_FN@
            // Algorithm 30 RejNTTPoly. rl = 4 words: rho as bswapped 64-bit lanes.
            function rejPoly(ap, rl, s, r, st, b, rc, buf) {
                zero(st, 25)
                for { let i := 0 } lt(i, 4) { i := add(i, 1) } { mstore(add(st, shl(5, i)), mload(add(rl, shl(5, i)))) }
                mstore(add(st, 128), or(or(s, shl(8, r)), 0x1F0000))
                mstore(add(st, 640), 0x8000000000000000)
                let cnt := 0
                for {} lt(cnt, 256) {} {
                    keccakF()
                    for { let i := 0 } lt(i, 21) { i := add(i, 1) } { mstore(add(buf, shl(3, i)), shl(192, bswap64(mload(add(st, shl(5, i)))))) }
                    for { let off := 0 } lt(off, 168) { off := add(off, 3) } {
                        let w := shr(232, mload(add(buf, off)))
                        let z := or(or(shr(16, w), shl(8, and(shr(8, w), 0xff))), shl(16, and(and(w, 0xff), 0x7f)))
                        if lt(z, @Q@) {
                            mstore(add(ap, shl(5, cnt)), z)
                            cnt := add(cnt, 1)
                            if eq(cnt, 256) { break }
                        }
                    }
                }
            }
            // Algorithm 29 SampleInBall on a 32-byte seed at ct. Writes 256 words to cp (values 0, 1 or Q-1).
            function sampleInBall(ct, cp, st, b, rc, buf) {
                zero(cp, 256)
                zero(st, 25)
                for { let i := 0 } lt(i, 4) { i := add(i, 1) } { mstore(add(st, shl(5, i)), bswap64(shr(192, mload(add(ct, shl(3, i)))))) }
                mstore(add(st, 128), 0x1f)
                mstore(add(st, 512), 0x8000000000000000)
                keccakF()
                for { let i := 0 } lt(i, 17) { i := add(i, 1) } { mstore(add(buf, shl(3, i)), shl(192, bswap64(mload(add(st, shl(5, i)))))) }
                let signs := mload(st)
                let pos := 8
                for { let i := 217 } lt(i, 256) { i := add(i, 1) } {
                    let j := 0
                    for {} 1 {} {
                        if eq(pos, 136) {
                            keccakF()
                            for { let k := 0 } lt(k, 17) { k := add(k, 1) } { mstore(add(buf, shl(3, k)), shl(192, bswap64(mload(add(st, shl(5, k)))))) }
                            pos := 0
                        }
                        j := byte(0, mload(add(buf, pos)))
                        pos := add(pos, 1)
                        if iszero(gt(j, i)) { break }
                    }
                    mstore(add(cp, shl(5, i)), mload(add(cp, shl(5, j))))
                    mstore(add(cp, shl(5, j)), sub(1, mul(2, and(signs, 1))))
                    signs := shr(1, signs)
                }
                // map -1 (as 2^256-1) to Q-1
                for { let i := 0 } lt(i, 256) { i := add(i, 1) } {
                    let l := add(cp, shl(5, i))
                    if gt(mload(l), 1) { mstore(l, sub(@Q@, 1)) }
                }
            }
            // z: 64 groups of 9 bytes -> 256 coefficients of 18 bits, reject |z| >= gamma1 - beta
            function decodeZ(src, dst) -> good {
                good := 1
                for { let g := 0 } lt(g, 64) { g := add(g, 1) } {
                    let x := calldataload(add(src, mul(g, 9)))
                    let o := add(dst, shl(7, g))
                    good := and(good, putZ(o, or(or(byte(0, x), shl(8, byte(1, x))), shl(16, and(byte(2, x), 3)))))
                    good := and(good, putZ(add(o, 32), or(or(shr(2, byte(2, x)), shl(6, byte(3, x))), shl(14, and(byte(4, x), 15)))))
                    good := and(good, putZ(add(o, 64), or(or(shr(4, byte(4, x)), shl(4, byte(5, x))), shl(12, and(byte(6, x), 63)))))
                    good := and(good, putZ(add(o, 96), or(or(shr(6, byte(6, x)), shl(2, byte(7, x))), shl(10, byte(8, x)))))
                }
            }
            // stores 131072 - v mod Q; |131072 - v| < 130994  <=>  78 < v < 262066
            function putZ(o, v) -> good {
                good := and(gt(v, 78), lt(v, 262066))
                mstore(o, addmod(131072, sub(@Q@, v), @Q@))
            }
            // t1 row: 64 groups of 5 bytes (10-bit coeffs), times 2^13 (< Q)
            function decodeT1(src, dst) {
                for { let g := 0 } lt(g, 64) { g := add(g, 1) } {
                    let x := shr(216, calldataload(add(src, mul(g, 5))))
                    let b0 := shr(32, x)
                    let b1 := and(shr(24, x), 0xff)
                    let b2 := and(shr(16, x), 0xff)
                    let b3 := and(shr(8, x), 0xff)
                    let b4 := and(x, 0xff)
                    let o := add(dst, shl(7, g))
                    mstore(o, shl(13, or(b0, shl(8, and(b1, 3)))))
                    mstore(add(o, 32), shl(13, or(shr(2, b1), shl(6, and(b2, 15)))))
                    mstore(add(o, 64), shl(13, or(shr(4, b2), shl(4, and(b3, 63)))))
                    mstore(add(o, 96), shl(13, or(shr(6, b3), shl(2, b4))))
                }
            }
            // Algorithm 21 HintBitUnpack. y = sig + 2336 (84 bytes). hint = 4*256 bytes (pre-zeroed).
            function decodeHints(y, hint) -> good {
                good := 1
                let idx := 0
                for { let i := 0 } lt(i, 4) { i := add(i, 1) } {
                    let lim := byte(0, calldataload(add(y, add(80, i))))
                    if or(lt(lim, idx), gt(lim, 80)) { good := 0 break }
                    let first := idx
                    let prev := 0
                    for {} lt(idx, lim) { idx := add(idx, 1) } {
                        let pos := byte(0, calldataload(add(y, idx)))
                        if and(gt(idx, first), iszero(lt(prev, pos))) { good := 0 break }
                        mstore8(add(hint, add(shl(8, i), pos)), 1)
                        prev := pos
                    }
                    if iszero(good) { break }
                }
                if good {
                    for { let i := idx } lt(i, 80) { i := add(i, 1) } {
                        if byte(0, calldataload(add(y, i))) { good := 0 break }
                    }
                }
            }
            // Algorithm 40 UseHint with gamma2 = (Q-1)/88 (m = 44), via the reference Decompose shortcut
            function useHint(h, r) -> r1 {
                r1 := shr(24, add(mul(shr(7, add(r, 127)), 11275), 8388608))
                if gt(r1, 43) { r1 := 0 }
                if h {
                    let r0 := sub(r, mul(r1, 190464))
                    if sgt(r0, 4190208) { r0 := sub(r0, @Q@) }
                    switch sgt(r0, 0)
                    case 1 { r1 := add(r1, 1) if eq(r1, 44) { r1 := 0 } }
                    default { switch r1 case 0 { r1 := 43 } default { r1 := sub(r1, 1) } }
                }
            }
            // w1 row r: 4 coefficients of 6 bits -> 3 bytes (192 bytes per polynomial)
            function packW1(mm, r) {
                let hp := add(mm, add(@HINT@, shl(8, r)))
                let ap := add(mm, @ACC@)
                let o := add(mm, add(@W1@, mul(r, 192)))
                for { let n := 0 } lt(n, 256) { n := add(n, 4) } {
                    let v := 0
                    for { let k := 0 } lt(k, 4) { k := add(k, 1) } {
                        let i := add(n, k)
                        v := or(v, shl(mul(6, k), useHint(byte(0, mload(add(hp, i))), mload(add(ap, shl(5, i))))))
                    }
                    mstore8(o, v)
                    mstore8(add(o, 1), shr(8, v))
                    mstore8(add(o, 2), shr(16, v))
                    o := add(o, 3)
                }
            }

            // ---------- wrappers: only `mm` (memory base) is passed around, to keep the stack shallow ----------
            function sh(mm, inp, len, out, olen) { shake256(inp, len, out, olen, add(mm, @ST@), add(mm, @B@), add(mm, @RC@), add(mm, @BUF@)) }
            function rej(mm, s, r) { rejPoly(add(mm, @AP@), add(mm, @RL@), s, r, add(mm, @ST@), add(mm, @B@), add(mm, @RC@), add(mm, @BUF@)) }
            function fwd(mm, p) { ntt(p, add(mm, @ZT@)) }
            function inv(mm, p) { invNtt(p, add(mm, @ZT@)) }
            function ZH(mm, j) -> r { r := add(mm, add(@ZH@, mul(j, 8192))) }
            function PK(mm) -> r { r := mload(add(mm, @ARGS@)) }
            function SG(mm) -> r { r := mload(add(mm, add(@ARGS@, 32))) }
            function MSG(mm) -> r { r := mload(add(mm, add(@ARGS@, 64))) }
            // mu: from an external 64-byte mu (slot 5), or SHAKE256(tr || M') with M' from calldata (slots 3,4), or the digest form M' = 0x00 0x00 || msg
            function computeMu(mm, trp) {
                switch mload(add(mm, add(@ARGS@, 160)))
                case 0 {
                    let ml := mload(add(mm, add(@ARGS@, 96)))
                    switch ml
                    case 0 {
                        mstore(add(mm, @MP@), mload(trp))
                        mstore(add(mm, add(@MP@, 32)), mload(add(trp, 32)))
                        mstore8(add(mm, add(@MP@, 64)), 0)
                        mstore8(add(mm, add(@MP@, 65)), 0)
                        mstore(add(mm, add(@MP@, 66)), MSG(mm))
                        sh(mm, add(mm, @MP@), 98, add(mm, @MU@), 64)
                    }
                    default {
                        mstore(add(mm, @MPV@), mload(trp))
                        mstore(add(mm, add(@MPV@, 32)), mload(add(trp, 32)))
                        calldatacopy(add(mm, add(@MPV@, 64)), mload(add(mm, add(@ARGS@, 128))), ml)
                        sh(mm, add(mm, @MPV@), add(64, ml), add(mm, @MU@), 64)
                    }
                }
                default {
                    let mo := mload(add(mm, add(@ARGS@, 160)))
                    mstore(add(mm, @MU@), calldataload(mo))
                    mstore(add(mm, add(@MU@, 32)), calldataload(add(mo, 32)))
                }
            }
