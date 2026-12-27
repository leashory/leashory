            function pack3(src, dst) {
                for { let n := 0 } lt(n, 256) { n := add(n, 1) } { mstore(add(dst, mul(n, 3)), shl(232, mod(mload(add(src, shl(5, n))), @Q@))) }
            }
            function expandPart(mm, part) {
                initRC(add(mm, @RC@))
                initZT(add(mm, @ZT@))
                switch lt(part, 4)
                case 1 {
                    for { let i := 0 } lt(i, 4) { i := add(i, 1) } {
                        mstore(add(mm, add(@RL@, shl(5, i))), bswap64(shr(192, calldataload(add(PK(mm), shl(3, i))))))
                    }
                    for { let j := 0 } lt(j, 4) { j := add(j, 1) } {
                        rej(mm, j, part)
                        pack3(add(mm, @AP@), add(mm, add(@AHD@, add(32, mul(j, 768)))))
                    }
                }
                default {
                    calldatacopy(add(mm, @PKM@), PK(mm), 1312)
                    sh(mm, add(mm, @PKM@), 1312, add(mm, add(@THD@, 32)), 64)
                    for { let r := 0 } lt(r, 4) { r := add(r, 1) } {
                        decodeT1(add(PK(mm), add(32, mul(r, 320))), add(mm, @T@))
                        fwd(mm, add(mm, @T@))
                        pack3(add(mm, @T@), add(mm, add(@THD@, add(96, mul(r, 768)))))
                    }
                }
            }
            function verifyReg(mm) -> okAll {
                okAll := 1
                initRC(add(mm, @RC@))
                initZT(add(mm, @ZT@))
                zero(add(mm, @HINT@), 32)
                for { let j := 0 } lt(j, 4) { j := add(j, 1) } {
                    if iszero(decodeZ(add(SG(mm), add(32, mul(j, 576))), ZH(mm, j))) { okAll := 0 }
                }
                if iszero(decodeHints(add(SG(mm), 2336), add(mm, @HINT@))) { okAll := 0 }
                if iszero(okAll) { leave }
                // mu = SHAKE256(tr || 0x00 0x00 || msg)
                computeMu(mm, add(mm, add(@THD@, 32)))
                mstore(add(mm, @CTM@), calldataload(SG(mm)))
                sampleInBall(add(mm, @CTM@), add(mm, @CH@), add(mm, @ST@), add(mm, @B@), add(mm, @RC@), add(mm, @BUF@))
                fwd(mm, add(mm, @CH@))
                for { let j := 0 } lt(j, 4) { j := add(j, 1) } { fwd(mm, ZH(mm, j)) }
                for { let r := 0 } lt(r, 4) { r := add(r, 1) } {
                    {
                        let a0 := add(mm, add(@AHD@, add(32, mul(shl(2, r), 768))))
                        let tp := add(mm, add(@THD@, add(96, mul(r, 768))))
                        let zh0 := add(mm, @ZH@)
                        let chp := add(mm, @CH@)
                        let accp := add(mm, @ACC@)
                        for { let n := 0 } lt(n, 256) { n := add(n, 1) } {
                            let n3 := mul(n, 3)
                            let nb := shl(5, n)
                            let s := mul(and(shr(232, mload(add(a0, n3))), 0xFFFFFF), mload(add(zh0, nb)))
                            s := add(s, mul(and(shr(232, mload(add(a0, add(n3, 768)))), 0xFFFFFF), mload(add(zh0, add(nb, 8192)))))
                            s := add(s, mul(and(shr(232, mload(add(a0, add(n3, 1536)))), 0xFFFFFF), mload(add(zh0, add(nb, 16384)))))
                            s := add(s, mul(and(shr(232, mload(add(a0, add(n3, 2304)))), 0xFFFFFF), mload(add(zh0, add(nb, 24576)))))
                            let tt := mul(mload(add(chp, nb)), and(shr(232, mload(add(tp, n3))), 0xFFFFFF))
                            mstore(add(accp, nb), mod(sub(add(s, @K2@), tt), @Q@))
                        }
                    }
                    inv(mm, add(mm, @ACC@))
                    packW1(mm, r)
                }
                mstore(add(mm, @HASHIN@), mload(add(mm, @MU@)))
                mstore(add(mm, add(@HASHIN@, 32)), mload(add(mm, add(@MU@, 32))))
                for { let i := 0 } lt(i, 768) { i := add(i, 32) } { mstore(add(mm, add(@HASHIN@, add(64, i))), mload(add(mm, add(@W1@, i)))) }
                sh(mm, add(mm, @HASHIN@), 832, add(mm, @CT2@), 32)
                okAll := eq(mload(add(mm, @CT2@)), mload(add(mm, @CTM@)))
            }
