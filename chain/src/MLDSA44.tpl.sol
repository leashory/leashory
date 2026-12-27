// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MLDSA44 — FIPS 204 ML-DSA-44 signature verification in Yul (no external calls, no precompiles).
/// @notice GENERATED from src/MLDSA44.tpl.sol by scripts/build_verifier.js. Do not edit contracts/MLDSA44.sol by hand.
/// @dev    Empty context: M' = 0x00 || 0x00 || msg (msg is a 32-byte digest chosen by the caller).
///         Unaudited. Stage-by-stage cross-checked against a JS reference and noble-post-quantum in test/.
library MLDSA44 {
    uint256 internal constant PK_LEN = 1312;
    uint256 internal constant SIG_LEN = 2420;

    /// @return ok true iff `sig` is a valid ML-DSA-44 signature of `msg` under `pk`.
    /// @return dbg debug blob: mu(64) || packed w1(768) || recomputed c-tilde(32). Only for tests.
    function verifyDbg(bytes calldata pk, bytes32 msg, bytes calldata sig) internal view returns (bool ok, bytes memory dbg) {
        if (pk.length != PK_LEN || sig.length != SIG_LEN) return (false, "");
        uint256 pkOff;
        uint256 sgOff;
        assembly {
            pkOff := pk.offset
            sgOff := sig.offset
        }
        uint256 m = 4096;
        require(_freePtr() <= 4096, "mem");
        assembly {
            mstore(add(m, @ARGS@), pkOff)
            mstore(add(m, add(@ARGS@, 32)), sgOff)
            mstore(add(m, add(@ARGS@, 64)), msg)
            mstore(add(m, add(@ARGS@, 96)), 0)
            mstore(add(m, add(@ARGS@, 160)), 0)
        }
        uint256 res = _run(m);
        ok = res & 1 == 1;
        assembly {
            dbg := add(m, @DBG@)
            mstore(dbg, 864)
            mstore(add(dbg, 32), mload(add(m, @MU@)))
            mstore(add(dbg, 64), mload(add(m, add(@MU@, 32))))
            for { let i := 0 } lt(i, 768) { i := add(i, 32) } { mstore(add(dbg, add(96, i)), mload(add(m, add(@W1@, i)))) }
            mstore(add(dbg, 864), mload(add(m, @CT2@)))
            mstore(0x40, add(dbg, 896))
        }
    }

    function verify(bytes calldata pk, bytes32 msg, bytes calldata sig) internal view returns (bool ok) {
        if (pk.length != PK_LEN || sig.length != SIG_LEN) return false;
        uint256 pkOff;
        uint256 sgOff;
        assembly {
            pkOff := pk.offset
            sgOff := sig.offset
        }
        uint256 m = 4096;
        require(_freePtr() <= 4096, "mem");
        assembly {
            mstore(add(m, @ARGS@), pkOff)
            mstore(add(m, add(@ARGS@, 32)), sgOff)
            mstore(add(m, add(@ARGS@, 64)), msg)
            mstore(add(m, add(@ARGS@, 96)), 0)
            mstore(add(m, add(@ARGS@, 160)), 0)
        }
        ok = _run(m) & 1 == 1;
    }

    uint256 internal constant ROW_BYTES = 3072; // one row of A-hat: 4 polys * 256 coeffs * 3 bytes (NTT domain)
    uint256 internal constant T_BYTES = 3136; // tr (64) + 4 polys * 768 (NTT domain, t1 * 2^13)
    uint256 internal constant PARTS = 5; // parts 0..3 = rows of A-hat, part 4 = tr || t1-hat

    /// @notice One-time expansion of a public key, in 5 independent parts so each fits a small transaction.
    ///         Parts 0..3 are the rows of the NTT-domain matrix A-hat (3,072 bytes each); part 4 is tr || t1-hat (3,136 bytes).
    /// @dev Store each part as contract code (see DataStore) and verify with verifyExpanded.
    function expandPart(bytes calldata pk, uint256 part) internal view returns (bytes memory out) {
        require(pk.length == PK_LEN, "pk length");
        require(part < PARTS, "part");
        uint256 base;
        assembly {
            base := 4096
            if gt(mload(0x40), 4096) { revert(0, 0) }
            mstore(add(base, @ARGS@), pk.offset)
        }
        _expandPart(base, part);
        assembly {
            switch lt(part, 4)
            case 1 {
                out := add(base, @AHD@)
                mstore(out, 3072)
            }
            default {
                out := add(base, @THD@)
                mstore(out, 3136)
            }
            mstore(0x40, add(out, add(32, mload(out))))
        }
    }

    /// @notice Verify using data stores written from expandPart (code of each store = 0x00 || blob).
    function verifyExpanded(address[4] memory aStores, address tStore, bytes32 digest, bytes calldata sig) internal view returns (bool ok) {
        if (sig.length != SIG_LEN) return false;
        uint256 base;
        assembly {
            base := 4096
            if gt(mload(0x40), 4096) { revert(0, 0) }
            mstore(add(base, add(@ARGS@, 32)), sig.offset)
            mstore(add(base, add(@ARGS@, 64)), digest)
            mstore(add(base, add(@ARGS@, 96)), 0)
            mstore(add(base, add(@ARGS@, 160)), 0)
        }
        _load(base, aStores, tStore);
        ok = _runReg(base) & 1 == 1;
    }

    function _load(uint256 base, address[4] memory aStores, address tStore) private view {
        assembly {
            for { let r := 0 } lt(r, 4) { r := add(r, 1) } {
                let a := mload(add(aStores, shl(5, r)))
                if iszero(eq(extcodesize(a), 3073)) { revert(0, 0) } // an empty account would read as an all-zero matrix
                extcodecopy(a, add(base, add(@AHD@, add(32, mul(r, 3072)))), 1, 3072)
            }
            if iszero(eq(extcodesize(tStore), 3137)) { revert(0, 0) }
            extcodecopy(tStore, add(base, add(@THD@, 32)), 1, 3136)
        }
    }

    /// @notice Verify over an arbitrary M' (internal interface of FIPS 204; used for NIST ACVP vectors). mu = SHAKE256(tr || M', 64).
    function verifyMprime(bytes calldata pk, bytes calldata mprime, bytes calldata sig) internal view returns (bool ok) {
        if (pk.length != PK_LEN || sig.length != SIG_LEN || mprime.length == 0 || mprime.length > 16384) return false;
        uint256 base = 4096;
        require(_freePtr() <= 4096, "mem");
        assembly {
            mstore(add(base, @ARGS@), pk.offset)
            mstore(add(base, add(@ARGS@, 32)), sig.offset)
            mstore(add(base, add(@ARGS@, 96)), mprime.length)
            mstore(add(base, add(@ARGS@, 128)), mprime.offset)
            mstore(add(base, add(@ARGS@, 160)), 0)
        }
        ok = _run(base) & 1 == 1;
    }

    /// @notice Verify with a precomputed 64-byte mu (externalMu interface of FIPS 204; used for NIST ACVP vectors).
    function verifyMu(bytes calldata pk, bytes calldata mu, bytes calldata sig) internal view returns (bool ok) {
        if (pk.length != PK_LEN || sig.length != SIG_LEN || mu.length != 64) return false;
        uint256 base = 4096;
        require(_freePtr() <= 4096, "mem");
        assembly {
            mstore(add(base, @ARGS@), pk.offset)
            mstore(add(base, add(@ARGS@, 32)), sig.offset)
            mstore(add(base, add(@ARGS@, 96)), 0)
            mstore(add(base, add(@ARGS@, 160)), mu.offset)
        }
        ok = _run(base) & 1 == 1;
    }

    /// @notice Same as verifyMu on the registered-key path.
    function verifyExpandedMu(address[4] memory aStores, address tStore, bytes calldata mu, bytes calldata sig) internal view returns (bool ok) {
        if (sig.length != SIG_LEN || mu.length != 64) return false;
        uint256 base = 4096;
        require(_freePtr() <= 4096, "mem");
        assembly {
            mstore(add(base, add(@ARGS@, 32)), sig.offset)
            mstore(add(base, add(@ARGS@, 96)), 0)
            mstore(add(base, add(@ARGS@, 160)), mu.offset)
        }
        _load(base, aStores, tStore);
        ok = _runReg(base) & 1 == 1;
    }

    /// @notice Same as verifyMprime on the registered-key path.
    function verifyExpandedMprime(address[4] memory aStores, address tStore, bytes calldata mprime, bytes calldata sig) internal view returns (bool ok) {
        if (sig.length != SIG_LEN || mprime.length == 0 || mprime.length > 16384) return false;
        uint256 base = 4096;
        require(_freePtr() <= 4096, "mem");
        assembly {
            mstore(add(base, add(@ARGS@, 32)), sig.offset)
            mstore(add(base, add(@ARGS@, 96)), mprime.length)
            mstore(add(base, add(@ARGS@, 128)), mprime.offset)
            mstore(add(base, add(@ARGS@, 160)), 0)
        }
        _load(base, aStores, tStore);
        ok = _runReg(base) & 1 == 1;
    }

    function _expandPart(uint256 base, uint256 which) private view {
        assembly {
            @YUL_HELPERS@
            expandPart(base, which)
        }
    }

    function _runReg(uint256 base) private view returns (uint256 res) {
        assembly {
            @YUL_HELPERS@
            res := verifyReg(base)
        }
    }

    function _freePtr() private pure returns (uint256 p) {
        assembly {
            p := mload(0x40)
        }
    }

    function _run(uint256 base) private view returns (uint256 res) {
        assembly {
            @YUL_HELPERS@
            function mainRun(mm) -> okAll {
                okAll := 1
                initRC(add(mm, @RC@))
                initZT(add(mm, @ZT@))
                zero(add(mm, @HINT@), 32)
                for { let j := 0 } lt(j, 4) { j := add(j, 1) } {
                    if iszero(decodeZ(add(SG(mm), add(32, mul(j, 576))), ZH(mm, j))) { okAll := 0 }
                }
                if iszero(decodeHints(add(SG(mm), 2336), add(mm, @HINT@))) { okAll := 0 }
                if iszero(okAll) { leave }
                // tr, mu
                calldatacopy(add(mm, @PKM@), PK(mm), 1312)
                sh(mm, add(mm, @PKM@), 1312, add(mm, @TR@), 64)
                computeMu(mm, add(mm, @TR@))
                // c-tilde, challenge polynomial
                mstore(add(mm, @CTM@), calldataload(SG(mm)))
                sampleInBall(add(mm, @CTM@), add(mm, @CH@), add(mm, @ST@), add(mm, @B@), add(mm, @RC@), add(mm, @BUF@))
                fwd(mm, add(mm, @CH@))
                for { let j := 0 } lt(j, 4) { j := add(j, 1) } { fwd(mm, ZH(mm, j)) }
                // rho lanes for ExpandA
                for { let i := 0 } lt(i, 4) { i := add(i, 1) } {
                    mstore(add(mm, add(@RL@, shl(5, i))), bswap64(shr(192, calldataload(add(PK(mm), shl(3, i))))))
                }
                for { let r := 0 } lt(r, 4) { r := add(r, 1) } {
                    zero(add(mm, @ACC@), 256)
                    for { let j := 0 } lt(j, 4) { j := add(j, 1) } {
                        rej(mm, j, r)
                        let zh := ZH(mm, j)
                        for { let n := 0 } lt(n, 8192) { n := add(n, 32) } {
                            mstore(add(mm, add(@ACC@, n)), addmod(mload(add(mm, add(@ACC@, n))), mulmod(mload(add(mm, add(@AP@, n))), mload(add(zh, n)), @Q@), @Q@))
                        }
                    }
                    decodeT1(add(PK(mm), add(32, mul(r, 320))), add(mm, @T@))
                    fwd(mm, add(mm, @T@))
                    for { let n := 0 } lt(n, 8192) { n := add(n, 32) } {
                        mstore(add(mm, add(@ACC@, n)), addmod(mload(add(mm, add(@ACC@, n))), sub(@Q@, mulmod(mload(add(mm, add(@CH@, n))), mload(add(mm, add(@T@, n))), @Q@)), @Q@))
                    }
                    inv(mm, add(mm, @ACC@))
                    packW1(mm, r)
                }
                // c-tilde' = SHAKE256(mu || w1, 32)
                mstore(add(mm, @HASHIN@), mload(add(mm, @MU@)))
                mstore(add(mm, add(@HASHIN@, 32)), mload(add(mm, add(@MU@, 32))))
                for { let i := 0 } lt(i, 768) { i := add(i, 32) } { mstore(add(mm, add(@HASHIN@, add(64, i))), mload(add(mm, add(@W1@, i)))) }
                sh(mm, add(mm, @HASHIN@), 832, add(mm, @CT2@), 32)
                okAll := eq(mload(add(mm, @CT2@)), mload(add(mm, @CTM@)))
            }
            res := mainRun(base)
        }
    }
}
