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
            mstore(add(m, 0), pkOff)
            mstore(add(m, add(0, 32)), sgOff)
            mstore(add(m, add(0, 64)), msg)
            mstore(add(m, add(0, 96)), 0)
            mstore(add(m, add(0, 160)), 0)
        }
        uint256 res = _run(m);
        ok = res & 1 == 1;
        assembly {
            dbg := add(m, 119840)
            mstore(dbg, 864)
            mstore(add(dbg, 32), mload(add(m, 11584)))
            mstore(add(dbg, 64), mload(add(m, add(11584, 32))))
            for { let i := 0 } lt(i, 768) { i := add(i, 32) } { mstore(add(dbg, add(96, i)), mload(add(m, add(13504, i)))) }
            mstore(add(dbg, 864), mload(add(m, 15552)))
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
            mstore(add(m, 0), pkOff)
            mstore(add(m, add(0, 32)), sgOff)
            mstore(add(m, add(0, 64)), msg)
            mstore(add(m, add(0, 96)), 0)
            mstore(add(m, add(0, 160)), 0)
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
            mstore(add(base, 0), pk.offset)
        }
        _expandPart(base, part);
        assembly {
            switch lt(part, 4)
            case 1 {
                out := add(base, 91936)
                mstore(out, 3072)
            }
            default {
                out := add(base, 115040)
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
            mstore(add(base, add(0, 32)), sig.offset)
            mstore(add(base, add(0, 64)), digest)
            mstore(add(base, add(0, 96)), 0)
            mstore(add(base, add(0, 160)), 0)
        }
        _load(base, aStores, tStore);
        ok = _runReg(base) & 1 == 1;
    }

    function _load(uint256 base, address[4] memory aStores, address tStore) private view {
        assembly {
            for { let r := 0 } lt(r, 4) { r := add(r, 1) } {
                let a := mload(add(aStores, shl(5, r)))
                if iszero(eq(extcodesize(a), 3073)) { revert(0, 0) } // an empty account would read as an all-zero matrix
                extcodecopy(a, add(base, add(91936, add(32, mul(r, 3072)))), 1, 3072)
            }
            if iszero(eq(extcodesize(tStore), 3137)) { revert(0, 0) }
            extcodecopy(tStore, add(base, add(115040, 32)), 1, 3136)
        }
    }

    /// @notice Verify over an arbitrary M' (internal interface of FIPS 204; used for NIST ACVP vectors). mu = SHAKE256(tr || M', 64).
    function verifyMprime(bytes calldata pk, bytes calldata mprime, bytes calldata sig) internal view returns (bool ok) {
        if (pk.length != PK_LEN || sig.length != SIG_LEN || mprime.length == 0 || mprime.length > 16384) return false;
        uint256 base = 4096;
        require(_freePtr() <= 4096, "mem");
        assembly {
            mstore(add(base, 0), pk.offset)
            mstore(add(base, add(0, 32)), sig.offset)
            mstore(add(base, add(0, 96)), mprime.length)
            mstore(add(base, add(0, 128)), mprime.offset)
            mstore(add(base, add(0, 160)), 0)
        }
        ok = _run(base) & 1 == 1;
    }

    /// @notice Verify with a precomputed 64-byte mu (externalMu interface of FIPS 204; used for NIST ACVP vectors).
    function verifyMu(bytes calldata pk, bytes calldata mu, bytes calldata sig) internal view returns (bool ok) {
        if (pk.length != PK_LEN || sig.length != SIG_LEN || mu.length != 64) return false;
        uint256 base = 4096;
        require(_freePtr() <= 4096, "mem");
        assembly {
            mstore(add(base, 0), pk.offset)
            mstore(add(base, add(0, 32)), sig.offset)
            mstore(add(base, add(0, 96)), 0)
            mstore(add(base, add(0, 160)), mu.offset)
        }
        ok = _run(base) & 1 == 1;
    }

    /// @notice Same as verifyMu on the registered-key path.
    function verifyExpandedMu(address[4] memory aStores, address tStore, bytes calldata mu, bytes calldata sig) internal view returns (bool ok) {
        if (sig.length != SIG_LEN || mu.length != 64) return false;
        uint256 base = 4096;
        require(_freePtr() <= 4096, "mem");
        assembly {
            mstore(add(base, add(0, 32)), sig.offset)
            mstore(add(base, add(0, 96)), 0)
            mstore(add(base, add(0, 160)), mu.offset)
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
            mstore(add(base, add(0, 32)), sig.offset)
            mstore(add(base, add(0, 96)), mprime.length)
            mstore(add(base, add(0, 128)), mprime.offset)
            mstore(add(base, add(0, 160)), 0)
        }
        _load(base, aStores, tStore);
        ok = _runReg(base) & 1 == 1;
    }

    function _expandPart(uint256 base, uint256 which) private view {
        assembly {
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
                mstore(add(zt, 0), 1)
                mstore(add(zt, 32), 4808194)
                mstore(add(zt, 64), 3765607)
                mstore(add(zt, 96), 3761513)
                mstore(add(zt, 128), 5178923)
                mstore(add(zt, 160), 5496691)
                mstore(add(zt, 192), 5234739)
                mstore(add(zt, 224), 5178987)
                mstore(add(zt, 256), 7778734)
                mstore(add(zt, 288), 3542485)
                mstore(add(zt, 320), 2682288)
                mstore(add(zt, 352), 2129892)
                mstore(add(zt, 384), 3764867)
                mstore(add(zt, 416), 7375178)
                mstore(add(zt, 448), 557458)
                mstore(add(zt, 480), 7159240)
                mstore(add(zt, 512), 5010068)
                mstore(add(zt, 544), 4317364)
                mstore(add(zt, 576), 2663378)
                mstore(add(zt, 608), 6705802)
                mstore(add(zt, 640), 4855975)
                mstore(add(zt, 672), 7946292)
                mstore(add(zt, 704), 676590)
                mstore(add(zt, 736), 7044481)
                mstore(add(zt, 768), 5152541)
                mstore(add(zt, 800), 1714295)
                mstore(add(zt, 832), 2453983)
                mstore(add(zt, 864), 1460718)
                mstore(add(zt, 896), 7737789)
                mstore(add(zt, 928), 4795319)
                mstore(add(zt, 960), 2815639)
                mstore(add(zt, 992), 2283733)
                mstore(add(zt, 1024), 3602218)
                mstore(add(zt, 1056), 3182878)
                mstore(add(zt, 1088), 2740543)
                mstore(add(zt, 1120), 4793971)
                mstore(add(zt, 1152), 5269599)
                mstore(add(zt, 1184), 2101410)
                mstore(add(zt, 1216), 3704823)
                mstore(add(zt, 1248), 1159875)
                mstore(add(zt, 1280), 394148)
                mstore(add(zt, 1312), 928749)
                mstore(add(zt, 1344), 1095468)
                mstore(add(zt, 1376), 4874037)
                mstore(add(zt, 1408), 2071829)
                mstore(add(zt, 1440), 4361428)
                mstore(add(zt, 1472), 3241972)
                mstore(add(zt, 1504), 2156050)
                mstore(add(zt, 1536), 3415069)
                mstore(add(zt, 1568), 1759347)
                mstore(add(zt, 1600), 7562881)
                mstore(add(zt, 1632), 4805951)
                mstore(add(zt, 1664), 3756790)
                mstore(add(zt, 1696), 6444618)
                mstore(add(zt, 1728), 6663429)
                mstore(add(zt, 1760), 4430364)
                mstore(add(zt, 1792), 5483103)
                mstore(add(zt, 1824), 3192354)
                mstore(add(zt, 1856), 556856)
                mstore(add(zt, 1888), 3870317)
                mstore(add(zt, 1920), 2917338)
                mstore(add(zt, 1952), 1853806)
                mstore(add(zt, 1984), 3345963)
                mstore(add(zt, 2016), 1858416)
                mstore(add(zt, 2048), 3073009)
                mstore(add(zt, 2080), 1277625)
                mstore(add(zt, 2112), 5744944)
                mstore(add(zt, 2144), 3852015)
                mstore(add(zt, 2176), 4183372)
                mstore(add(zt, 2208), 5157610)
                mstore(add(zt, 2240), 5258977)
                mstore(add(zt, 2272), 8106357)
                mstore(add(zt, 2304), 2508980)
                mstore(add(zt, 2336), 2028118)
                mstore(add(zt, 2368), 1937570)
                mstore(add(zt, 2400), 4564692)
                mstore(add(zt, 2432), 2811291)
                mstore(add(zt, 2464), 5396636)
                mstore(add(zt, 2496), 7270901)
                mstore(add(zt, 2528), 4158088)
                mstore(add(zt, 2560), 1528066)
                mstore(add(zt, 2592), 482649)
                mstore(add(zt, 2624), 1148858)
                mstore(add(zt, 2656), 5418153)
                mstore(add(zt, 2688), 7814814)
                mstore(add(zt, 2720), 169688)
                mstore(add(zt, 2752), 2462444)
                mstore(add(zt, 2784), 5046034)
                mstore(add(zt, 2816), 4213992)
                mstore(add(zt, 2848), 4892034)
                mstore(add(zt, 2880), 1987814)
                mstore(add(zt, 2912), 5183169)
                mstore(add(zt, 2944), 1736313)
                mstore(add(zt, 2976), 235407)
                mstore(add(zt, 3008), 5130263)
                mstore(add(zt, 3040), 3258457)
                mstore(add(zt, 3072), 5801164)
                mstore(add(zt, 3104), 1787943)
                mstore(add(zt, 3136), 5989328)
                mstore(add(zt, 3168), 6125690)
                mstore(add(zt, 3200), 3482206)
                mstore(add(zt, 3232), 4197502)
                mstore(add(zt, 3264), 7080401)
                mstore(add(zt, 3296), 6018354)
                mstore(add(zt, 3328), 7062739)
                mstore(add(zt, 3360), 2461387)
                mstore(add(zt, 3392), 3035980)
                mstore(add(zt, 3424), 621164)
                mstore(add(zt, 3456), 3901472)
                mstore(add(zt, 3488), 7153756)
                mstore(add(zt, 3520), 2925816)
                mstore(add(zt, 3552), 3374250)
                mstore(add(zt, 3584), 1356448)
                mstore(add(zt, 3616), 5604662)
                mstore(add(zt, 3648), 2683270)
                mstore(add(zt, 3680), 5601629)
                mstore(add(zt, 3712), 4912752)
                mstore(add(zt, 3744), 2312838)
                mstore(add(zt, 3776), 7727142)
                mstore(add(zt, 3808), 7921254)
                mstore(add(zt, 3840), 348812)
                mstore(add(zt, 3872), 8052569)
                mstore(add(zt, 3904), 1011223)
                mstore(add(zt, 3936), 6026202)
                mstore(add(zt, 3968), 4561790)
                mstore(add(zt, 4000), 6458164)
                mstore(add(zt, 4032), 6143691)
                mstore(add(zt, 4064), 1744507)
                mstore(add(zt, 4096), 1753)
                mstore(add(zt, 4128), 6444997)
                mstore(add(zt, 4160), 5720892)
                mstore(add(zt, 4192), 6924527)
                mstore(add(zt, 4224), 2660408)
                mstore(add(zt, 4256), 6600190)
                mstore(add(zt, 4288), 8321269)
                mstore(add(zt, 4320), 2772600)
                mstore(add(zt, 4352), 1182243)
                mstore(add(zt, 4384), 87208)
                mstore(add(zt, 4416), 636927)
                mstore(add(zt, 4448), 4415111)
                mstore(add(zt, 4480), 4423672)
                mstore(add(zt, 4512), 6084020)
                mstore(add(zt, 4544), 5095502)
                mstore(add(zt, 4576), 4663471)
                mstore(add(zt, 4608), 8352605)
                mstore(add(zt, 4640), 822541)
                mstore(add(zt, 4672), 1009365)
                mstore(add(zt, 4704), 5926272)
                mstore(add(zt, 4736), 6400920)
                mstore(add(zt, 4768), 1596822)
                mstore(add(zt, 4800), 4423473)
                mstore(add(zt, 4832), 4620952)
                mstore(add(zt, 4864), 6695264)
                mstore(add(zt, 4896), 4969849)
                mstore(add(zt, 4928), 2678278)
                mstore(add(zt, 4960), 4611469)
                mstore(add(zt, 4992), 4829411)
                mstore(add(zt, 5024), 635956)
                mstore(add(zt, 5056), 8129971)
                mstore(add(zt, 5088), 5925040)
                mstore(add(zt, 5120), 4234153)
                mstore(add(zt, 5152), 6607829)
                mstore(add(zt, 5184), 2192938)
                mstore(add(zt, 5216), 6653329)
                mstore(add(zt, 5248), 2387513)
                mstore(add(zt, 5280), 4768667)
                mstore(add(zt, 5312), 8111961)
                mstore(add(zt, 5344), 5199961)
                mstore(add(zt, 5376), 3747250)
                mstore(add(zt, 5408), 2296099)
                mstore(add(zt, 5440), 1239911)
                mstore(add(zt, 5472), 4541938)
                mstore(add(zt, 5504), 3195676)
                mstore(add(zt, 5536), 2642980)
                mstore(add(zt, 5568), 1254190)
                mstore(add(zt, 5600), 8368000)
                mstore(add(zt, 5632), 2998219)
                mstore(add(zt, 5664), 141835)
                mstore(add(zt, 5696), 8291116)
                mstore(add(zt, 5728), 2513018)
                mstore(add(zt, 5760), 7025525)
                mstore(add(zt, 5792), 613238)
                mstore(add(zt, 5824), 7070156)
                mstore(add(zt, 5856), 6161950)
                mstore(add(zt, 5888), 7921677)
                mstore(add(zt, 5920), 6458423)
                mstore(add(zt, 5952), 4040196)
                mstore(add(zt, 5984), 4908348)
                mstore(add(zt, 6016), 2039144)
                mstore(add(zt, 6048), 6500539)
                mstore(add(zt, 6080), 7561656)
                mstore(add(zt, 6112), 6201452)
                mstore(add(zt, 6144), 6757063)
                mstore(add(zt, 6176), 2105286)
                mstore(add(zt, 6208), 6006015)
                mstore(add(zt, 6240), 6346610)
                mstore(add(zt, 6272), 586241)
                mstore(add(zt, 6304), 7200804)
                mstore(add(zt, 6336), 527981)
                mstore(add(zt, 6368), 5637006)
                mstore(add(zt, 6400), 6903432)
                mstore(add(zt, 6432), 1994046)
                mstore(add(zt, 6464), 2491325)
                mstore(add(zt, 6496), 6987258)
                mstore(add(zt, 6528), 507927)
                mstore(add(zt, 6560), 7192532)
                mstore(add(zt, 6592), 7655613)
                mstore(add(zt, 6624), 6545891)
                mstore(add(zt, 6656), 5346675)
                mstore(add(zt, 6688), 8041997)
                mstore(add(zt, 6720), 2647994)
                mstore(add(zt, 6752), 3009748)
                mstore(add(zt, 6784), 5767564)
                mstore(add(zt, 6816), 4148469)
                mstore(add(zt, 6848), 749577)
                mstore(add(zt, 6880), 4357667)
                mstore(add(zt, 6912), 3980599)
                mstore(add(zt, 6944), 2569011)
                mstore(add(zt, 6976), 6764887)
                mstore(add(zt, 7008), 1723229)
                mstore(add(zt, 7040), 1665318)
                mstore(add(zt, 7072), 2028038)
                mstore(add(zt, 7104), 1163598)
                mstore(add(zt, 7136), 5011144)
                mstore(add(zt, 7168), 3994671)
                mstore(add(zt, 7200), 8368538)
                mstore(add(zt, 7232), 7009900)
                mstore(add(zt, 7264), 3020393)
                mstore(add(zt, 7296), 3363542)
                mstore(add(zt, 7328), 214880)
                mstore(add(zt, 7360), 545376)
                mstore(add(zt, 7392), 7609976)
                mstore(add(zt, 7424), 3105558)
                mstore(add(zt, 7456), 7277073)
                mstore(add(zt, 7488), 508145)
                mstore(add(zt, 7520), 7826699)
                mstore(add(zt, 7552), 860144)
                mstore(add(zt, 7584), 3430436)
                mstore(add(zt, 7616), 140244)
                mstore(add(zt, 7648), 6866265)
                mstore(add(zt, 7680), 6195333)
                mstore(add(zt, 7712), 3123762)
                mstore(add(zt, 7744), 2358373)
                mstore(add(zt, 7776), 6187330)
                mstore(add(zt, 7808), 5365997)
                mstore(add(zt, 7840), 6663603)
                mstore(add(zt, 7872), 2926054)
                mstore(add(zt, 7904), 7987710)
                mstore(add(zt, 7936), 8077412)
                mstore(add(zt, 7968), 3531229)
                mstore(add(zt, 8000), 4405932)
                mstore(add(zt, 8032), 4606686)
                mstore(add(zt, 8064), 1900052)
                mstore(add(zt, 8096), 7598542)
                mstore(add(zt, 8128), 1054478)
                mstore(add(zt, 8160), 7648983)
            }
            function keccakF() {
                for { let rd := 0 } lt(rd, 768) { rd := add(rd, 32) } {
                    { let c0 := xor(xor(xor(xor(mload(4352), mload(4512)), mload(4672)), mload(4832)), mload(4992)) let c1 := xor(xor(xor(xor(mload(4384), mload(4544)), mload(4704)), mload(4864)), mload(5024)) let c2 := xor(xor(xor(xor(mload(4416), mload(4576)), mload(4736)), mload(4896)), mload(5056)) let c3 := xor(xor(xor(xor(mload(4448), mload(4608)), mload(4768)), mload(4928)), mload(5088)) let c4 := xor(xor(xor(xor(mload(4480), mload(4640)), mload(4800)), mload(4960)), mload(5120))
        mstore(5984, xor(c4, or(and(shl(1, c1), 0xffffffffffffffff), shr(63, c1))))
        mstore(6016, xor(c0, or(and(shl(1, c2), 0xffffffffffffffff), shr(63, c2))))
        mstore(6048, xor(c1, or(and(shl(1, c3), 0xffffffffffffffff), shr(63, c3))))
        mstore(6080, xor(c2, or(and(shl(1, c4), 0xffffffffffffffff), shr(63, c4))))
        mstore(6112, xor(c3, or(and(shl(1, c0), 0xffffffffffffffff), shr(63, c0)))) }
        { let v := xor(mload(4352), mload(5984)) mstore(5184, v) }
        { let v := xor(mload(4384), mload(6016)) mstore(5504, or(and(shl(1, v), 0xffffffffffffffff), shr(63, v))) }
        { let v := xor(mload(4416), mload(6048)) mstore(5824, or(and(shl(62, v), 0xffffffffffffffff), shr(2, v))) }
        { let v := xor(mload(4448), mload(6080)) mstore(5344, or(and(shl(28, v), 0xffffffffffffffff), shr(36, v))) }
        { let v := xor(mload(4480), mload(6112)) mstore(5664, or(and(shl(27, v), 0xffffffffffffffff), shr(37, v))) }
        { let v := xor(mload(4512), mload(5984)) mstore(5696, or(and(shl(36, v), 0xffffffffffffffff), shr(28, v))) }
        { let v := xor(mload(4544), mload(6016)) mstore(5216, or(and(shl(44, v), 0xffffffffffffffff), shr(20, v))) }
        { let v := xor(mload(4576), mload(6048)) mstore(5536, or(and(shl(6, v), 0xffffffffffffffff), shr(58, v))) }
        { let v := xor(mload(4608), mload(6080)) mstore(5856, or(and(shl(55, v), 0xffffffffffffffff), shr(9, v))) }
        { let v := xor(mload(4640), mload(6112)) mstore(5376, or(and(shl(20, v), 0xffffffffffffffff), shr(44, v))) }
        { let v := xor(mload(4672), mload(5984)) mstore(5408, or(and(shl(3, v), 0xffffffffffffffff), shr(61, v))) }
        { let v := xor(mload(4704), mload(6016)) mstore(5728, or(and(shl(10, v), 0xffffffffffffffff), shr(54, v))) }
        { let v := xor(mload(4736), mload(6048)) mstore(5248, or(and(shl(43, v), 0xffffffffffffffff), shr(21, v))) }
        { let v := xor(mload(4768), mload(6080)) mstore(5568, or(and(shl(25, v), 0xffffffffffffffff), shr(39, v))) }
        { let v := xor(mload(4800), mload(6112)) mstore(5888, or(and(shl(39, v), 0xffffffffffffffff), shr(25, v))) }
        { let v := xor(mload(4832), mload(5984)) mstore(5920, or(and(shl(41, v), 0xffffffffffffffff), shr(23, v))) }
        { let v := xor(mload(4864), mload(6016)) mstore(5440, or(and(shl(45, v), 0xffffffffffffffff), shr(19, v))) }
        { let v := xor(mload(4896), mload(6048)) mstore(5760, or(and(shl(15, v), 0xffffffffffffffff), shr(49, v))) }
        { let v := xor(mload(4928), mload(6080)) mstore(5280, or(and(shl(21, v), 0xffffffffffffffff), shr(43, v))) }
        { let v := xor(mload(4960), mload(6112)) mstore(5600, or(and(shl(8, v), 0xffffffffffffffff), shr(56, v))) }
        { let v := xor(mload(4992), mload(5984)) mstore(5632, or(and(shl(18, v), 0xffffffffffffffff), shr(46, v))) }
        { let v := xor(mload(5024), mload(6016)) mstore(5952, or(and(shl(2, v), 0xffffffffffffffff), shr(62, v))) }
        { let v := xor(mload(5056), mload(6048)) mstore(5472, or(and(shl(61, v), 0xffffffffffffffff), shr(3, v))) }
        { let v := xor(mload(5088), mload(6080)) mstore(5792, or(and(shl(56, v), 0xffffffffffffffff), shr(8, v))) }
        { let v := xor(mload(5120), mload(6112)) mstore(5312, or(and(shl(14, v), 0xffffffffffffffff), shr(50, v))) }
        { let a0 := mload(5184) let a1 := mload(5216) let a2 := mload(5248) let a3 := mload(5280) let a4 := mload(5312)
        mstore(4352, xor(a0, and(not(a1), a2)))
        mstore(4384, xor(a1, and(not(a2), a3)))
        mstore(4416, xor(a2, and(not(a3), a4)))
        mstore(4448, xor(a3, and(not(a4), a0)))
        mstore(4480, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5344) let a1 := mload(5376) let a2 := mload(5408) let a3 := mload(5440) let a4 := mload(5472)
        mstore(4512, xor(a0, and(not(a1), a2)))
        mstore(4544, xor(a1, and(not(a2), a3)))
        mstore(4576, xor(a2, and(not(a3), a4)))
        mstore(4608, xor(a3, and(not(a4), a0)))
        mstore(4640, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5504) let a1 := mload(5536) let a2 := mload(5568) let a3 := mload(5600) let a4 := mload(5632)
        mstore(4672, xor(a0, and(not(a1), a2)))
        mstore(4704, xor(a1, and(not(a2), a3)))
        mstore(4736, xor(a2, and(not(a3), a4)))
        mstore(4768, xor(a3, and(not(a4), a0)))
        mstore(4800, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5664) let a1 := mload(5696) let a2 := mload(5728) let a3 := mload(5760) let a4 := mload(5792)
        mstore(4832, xor(a0, and(not(a1), a2)))
        mstore(4864, xor(a1, and(not(a2), a3)))
        mstore(4896, xor(a2, and(not(a3), a4)))
        mstore(4928, xor(a3, and(not(a4), a0)))
        mstore(4960, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5824) let a1 := mload(5856) let a2 := mload(5888) let a3 := mload(5920) let a4 := mload(5952)
        mstore(4992, xor(a0, and(not(a1), a2)))
        mstore(5024, xor(a1, and(not(a2), a3)))
        mstore(5056, xor(a2, and(not(a3), a4)))
        mstore(5088, xor(a3, and(not(a4), a0)))
        mstore(5120, xor(a4, and(not(a0), a1)))
        }
        mstore(4352, xor(mload(4352), mload(add(6208, rd))))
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
            function ntt(p, zt) {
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
                            { let a := mload(add(j, 0)) let t := mulmod(z, mload(add(h, 0)), 8380417) mstore(add(h, 0), sub(add(a, 8380417), t)) mstore(add(j, 0), add(a, t)) }
                            { let a := mload(add(j, 32)) let t := mulmod(z, mload(add(h, 32)), 8380417) mstore(add(h, 32), sub(add(a, 8380417), t)) mstore(add(j, 32), add(a, t)) }
                            { let a := mload(add(j, 64)) let t := mulmod(z, mload(add(h, 64)), 8380417) mstore(add(h, 64), sub(add(a, 8380417), t)) mstore(add(j, 64), add(a, t)) }
                            { let a := mload(add(j, 96)) let t := mulmod(z, mload(add(h, 96)), 8380417) mstore(add(h, 96), sub(add(a, 8380417), t)) mstore(add(j, 96), add(a, t)) }
                        }
                    }
                }
                for { let s := p } lt(s, pend) { s := add(s, 128) } {
                    mi := add(mi, 1)
                    let z := mload(add(zt, shl(5, mi)))
                    { let a := mload(s) let t := mulmod(z, mload(add(s, 64)), 8380417) mstore(add(s, 64), sub(add(a, 8380417), t)) mstore(s, add(a, t)) }
                    { let a := mload(add(s, 32)) let t := mulmod(z, mload(add(s, 96)), 8380417) mstore(add(s, 96), sub(add(a, 8380417), t)) mstore(add(s, 32), add(a, t)) }
                }
                for { let s := p } lt(s, pend) { s := add(s, 64) } {
                    mi := add(mi, 1)
                    let z := mload(add(zt, shl(5, mi)))
                    { let a := mload(s) let t := mulmod(z, mload(add(s, 32)), 8380417) mstore(add(s, 32), sub(add(a, 8380417), t)) mstore(s, add(a, t)) }
                }
            }
            function invNtt(p, zt) {
                let mi := 256
                let pend := add(p, 8192)
                for { let s := p } lt(s, pend) { s := add(s, 64) } {
                    mi := sub(mi, 1)
                    let z := sub(8380417, mload(add(zt, shl(5, mi))))
                    { let t := mload(s) let u := mload(add(s, 32)) mstore(s, add(t, u)) mstore(add(s, 32), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                }
                for { let s := p } lt(s, pend) { s := add(s, 128) } {
                    mi := sub(mi, 1)
                    let z := sub(8380417, mload(add(zt, shl(5, mi))))
                    { let t := mload(s) let u := mload(add(s, 64)) mstore(s, add(t, u)) mstore(add(s, 64), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                    { let t := mload(add(s, 32)) let u := mload(add(s, 96)) mstore(add(s, 32), add(t, u)) mstore(add(s, 96), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                }
                for { let len := 4 } lt(len, 256) { len := shl(1, len) } {
                    let lb := shl(5, len)
                    let step := shl(1, lb)
                    for { let s := p } lt(s, pend) { s := add(s, step) } {
                        mi := sub(mi, 1)
                        let z := sub(8380417, mload(add(zt, shl(5, mi))))
                        let end := add(s, lb)
                        for { let j := s } lt(j, end) { j := add(j, 128) } {
                            let h := add(j, lb)
                            { let t := mload(add(j, 0)) let u := mload(add(h, 0)) mstore(add(j, 0), add(t, u)) mstore(add(h, 0), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                            { let t := mload(add(j, 32)) let u := mload(add(h, 32)) mstore(add(j, 32), add(t, u)) mstore(add(h, 32), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                            { let t := mload(add(j, 64)) let u := mload(add(h, 64)) mstore(add(j, 64), add(t, u)) mstore(add(h, 64), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                            { let t := mload(add(j, 96)) let u := mload(add(h, 96)) mstore(add(j, 96), add(t, u)) mstore(add(h, 96), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                        }
                    }
                }
                for { let i := p } lt(i, pend) { i := add(i, 32) } { mstore(i, mulmod(mload(i), 8347681, 8380417)) }
            }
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
                        if lt(z, 8380417) {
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
                    if gt(mload(l), 1) { mstore(l, sub(8380417, 1)) }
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
                mstore(o, addmod(131072, sub(8380417, v), 8380417))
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
                    if sgt(r0, 4190208) { r0 := sub(r0, 8380417) }
                    switch sgt(r0, 0)
                    case 1 { r1 := add(r1, 1) if eq(r1, 44) { r1 := 0 } }
                    default { switch r1 case 0 { r1 := 43 } default { r1 := sub(r1, 1) } }
                }
            }
            // w1 row r: 4 coefficients of 6 bits -> 3 bytes (192 bytes per polynomial)
            function packW1(mm, r) {
                let hp := add(mm, add(11968, shl(8, r)))
                let ap := add(mm, 67360)
                let o := add(mm, add(13504, mul(r, 192)))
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
            function sh(mm, inp, len, out, olen) { shake256(inp, len, out, olen, add(mm, 256), add(mm, 1088), add(mm, 2112), add(mm, 11072)) }
            function rej(mm, s, r) { rejPoly(add(mm, 83744), add(mm, 16032), s, r, add(mm, 256), add(mm, 1088), add(mm, 2112), add(mm, 11072)) }
            function fwd(mm, p) { ntt(p, add(mm, 2880)) }
            function inv(mm, p) { invNtt(p, add(mm, 2880)) }
            function ZH(mm, j) -> r { r := add(mm, add(18208, mul(j, 8192))) }
            function PK(mm) -> r { r := mload(add(mm, 0)) }
            function SG(mm) -> r { r := mload(add(mm, add(0, 32))) }
            function MSG(mm) -> r { r := mload(add(mm, add(0, 64))) }
            // mu: from an external 64-byte mu (slot 5), or SHAKE256(tr || M') with M' from calldata (slots 3,4), or the digest form M' = 0x00 0x00 || msg
            function computeMu(mm, trp) {
                switch mload(add(mm, add(0, 160)))
                case 0 {
                    let ml := mload(add(mm, add(0, 96)))
                    switch ml
                    case 0 {
                        mstore(add(mm, 15744), mload(trp))
                        mstore(add(mm, add(15744, 32)), mload(add(trp, 32)))
                        mstore8(add(mm, add(15744, 64)), 0)
                        mstore8(add(mm, add(15744, 65)), 0)
                        mstore(add(mm, add(15744, 66)), MSG(mm))
                        sh(mm, add(mm, 15744), 98, add(mm, 11584), 64)
                    }
                    default {
                        mstore(add(mm, 120864), mload(trp))
                        mstore(add(mm, add(120864, 32)), mload(add(trp, 32)))
                        calldatacopy(add(mm, add(120864, 64)), mload(add(mm, add(0, 128))), ml)
                        sh(mm, add(mm, 120864), add(64, ml), add(mm, 11584), 64)
                    }
                }
                default {
                    let mo := mload(add(mm, add(0, 160)))
                    mstore(add(mm, 11584), calldataload(mo))
                    mstore(add(mm, add(11584, 32)), calldataload(add(mo, 32)))
                }
            }

            function pack3(src, dst) {
                for { let n := 0 } lt(n, 256) { n := add(n, 1) } { mstore(add(dst, mul(n, 3)), shl(232, mod(mload(add(src, shl(5, n))), 8380417))) }
            }
            function expandPart(mm, part) {
                initRC(add(mm, 2112))
                initZT(add(mm, 2880))
                switch lt(part, 4)
                case 1 {
                    for { let i := 0 } lt(i, 4) { i := add(i, 1) } {
                        mstore(add(mm, add(16032, shl(5, i))), bswap64(shr(192, calldataload(add(PK(mm), shl(3, i))))))
                    }
                    for { let j := 0 } lt(j, 4) { j := add(j, 1) } {
                        rej(mm, j, part)
                        pack3(add(mm, 83744), add(mm, add(91936, add(32, mul(j, 768)))))
                    }
                }
                default {
                    calldatacopy(add(mm, 16160), PK(mm), 1312)
                    sh(mm, add(mm, 16160), 1312, add(mm, add(115040, 32)), 64)
                    for { let r := 0 } lt(r, 4) { r := add(r, 1) } {
                        decodeT1(add(PK(mm), add(32, mul(r, 320))), add(mm, 75552))
                        fwd(mm, add(mm, 75552))
                        pack3(add(mm, 75552), add(mm, add(115040, add(96, mul(r, 768)))))
                    }
                }
            }
            function verifyReg(mm) -> okAll {
                okAll := 1
                initRC(add(mm, 2112))
                initZT(add(mm, 2880))
                zero(add(mm, 11968), 32)
                for { let j := 0 } lt(j, 4) { j := add(j, 1) } {
                    if iszero(decodeZ(add(SG(mm), add(32, mul(j, 576))), ZH(mm, j))) { okAll := 0 }
                }
                if iszero(decodeHints(add(SG(mm), 2336), add(mm, 11968))) { okAll := 0 }
                if iszero(okAll) { leave }
                // mu = SHAKE256(tr || 0x00 0x00 || msg)
                computeMu(mm, add(mm, add(115040, 32)))
                mstore(add(mm, 15904), calldataload(SG(mm)))
                sampleInBall(add(mm, 15904), add(mm, 59168), add(mm, 256), add(mm, 1088), add(mm, 2112), add(mm, 11072))
                fwd(mm, add(mm, 59168))
                for { let j := 0 } lt(j, 4) { j := add(j, 1) } { fwd(mm, ZH(mm, j)) }
                for { let r := 0 } lt(r, 4) { r := add(r, 1) } {
                    {
                        let a0 := add(mm, add(91936, add(32, mul(shl(2, r), 768))))
                        let tp := add(mm, add(115040, add(96, mul(r, 768))))
                        let zh0 := add(mm, 18208)
                        let chp := add(mm, 59168)
                        let accp := add(mm, 67360)
                        for { let n := 0 } lt(n, 256) { n := add(n, 1) } {
                            let n3 := mul(n, 3)
                            let nb := shl(5, n)
                            let s := mul(and(shr(232, mload(add(a0, n3))), 0xFFFFFF), mload(add(zh0, nb)))
                            s := add(s, mul(and(shr(232, mload(add(a0, add(n3, 768)))), 0xFFFFFF), mload(add(zh0, add(nb, 8192)))))
                            s := add(s, mul(and(shr(232, mload(add(a0, add(n3, 1536)))), 0xFFFFFF), mload(add(zh0, add(nb, 16384)))))
                            s := add(s, mul(and(shr(232, mload(add(a0, add(n3, 2304)))), 0xFFFFFF), mload(add(zh0, add(nb, 24576)))))
                            let tt := mul(mload(add(chp, nb)), and(shr(232, mload(add(tp, n3))), 0xFFFFFF))
                            mstore(add(accp, nb), mod(sub(add(s, 35993616941842432), tt), 8380417))
                        }
                    }
                    inv(mm, add(mm, 67360))
                    packW1(mm, r)
                }
                mstore(add(mm, 14528), mload(add(mm, 11584)))
                mstore(add(mm, add(14528, 32)), mload(add(mm, add(11584, 32))))
                for { let i := 0 } lt(i, 768) { i := add(i, 32) } { mstore(add(mm, add(14528, add(64, i))), mload(add(mm, add(13504, i)))) }
                sh(mm, add(mm, 14528), 832, add(mm, 15552), 32)
                okAll := eq(mload(add(mm, 15552)), mload(add(mm, 15904)))
            }
            expandPart(base, which)
        }
    }

    function _runReg(uint256 base) private view returns (uint256 res) {
        assembly {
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
                mstore(add(zt, 0), 1)
                mstore(add(zt, 32), 4808194)
                mstore(add(zt, 64), 3765607)
                mstore(add(zt, 96), 3761513)
                mstore(add(zt, 128), 5178923)
                mstore(add(zt, 160), 5496691)
                mstore(add(zt, 192), 5234739)
                mstore(add(zt, 224), 5178987)
                mstore(add(zt, 256), 7778734)
                mstore(add(zt, 288), 3542485)
                mstore(add(zt, 320), 2682288)
                mstore(add(zt, 352), 2129892)
                mstore(add(zt, 384), 3764867)
                mstore(add(zt, 416), 7375178)
                mstore(add(zt, 448), 557458)
                mstore(add(zt, 480), 7159240)
                mstore(add(zt, 512), 5010068)
                mstore(add(zt, 544), 4317364)
                mstore(add(zt, 576), 2663378)
                mstore(add(zt, 608), 6705802)
                mstore(add(zt, 640), 4855975)
                mstore(add(zt, 672), 7946292)
                mstore(add(zt, 704), 676590)
                mstore(add(zt, 736), 7044481)
                mstore(add(zt, 768), 5152541)
                mstore(add(zt, 800), 1714295)
                mstore(add(zt, 832), 2453983)
                mstore(add(zt, 864), 1460718)
                mstore(add(zt, 896), 7737789)
                mstore(add(zt, 928), 4795319)
                mstore(add(zt, 960), 2815639)
                mstore(add(zt, 992), 2283733)
                mstore(add(zt, 1024), 3602218)
                mstore(add(zt, 1056), 3182878)
                mstore(add(zt, 1088), 2740543)
                mstore(add(zt, 1120), 4793971)
                mstore(add(zt, 1152), 5269599)
                mstore(add(zt, 1184), 2101410)
                mstore(add(zt, 1216), 3704823)
                mstore(add(zt, 1248), 1159875)
                mstore(add(zt, 1280), 394148)
                mstore(add(zt, 1312), 928749)
                mstore(add(zt, 1344), 1095468)
                mstore(add(zt, 1376), 4874037)
                mstore(add(zt, 1408), 2071829)
                mstore(add(zt, 1440), 4361428)
                mstore(add(zt, 1472), 3241972)
                mstore(add(zt, 1504), 2156050)
                mstore(add(zt, 1536), 3415069)
                mstore(add(zt, 1568), 1759347)
                mstore(add(zt, 1600), 7562881)
                mstore(add(zt, 1632), 4805951)
                mstore(add(zt, 1664), 3756790)
                mstore(add(zt, 1696), 6444618)
                mstore(add(zt, 1728), 6663429)
                mstore(add(zt, 1760), 4430364)
                mstore(add(zt, 1792), 5483103)
                mstore(add(zt, 1824), 3192354)
                mstore(add(zt, 1856), 556856)
                mstore(add(zt, 1888), 3870317)
                mstore(add(zt, 1920), 2917338)
                mstore(add(zt, 1952), 1853806)
                mstore(add(zt, 1984), 3345963)
                mstore(add(zt, 2016), 1858416)
                mstore(add(zt, 2048), 3073009)
                mstore(add(zt, 2080), 1277625)
                mstore(add(zt, 2112), 5744944)
                mstore(add(zt, 2144), 3852015)
                mstore(add(zt, 2176), 4183372)
                mstore(add(zt, 2208), 5157610)
                mstore(add(zt, 2240), 5258977)
                mstore(add(zt, 2272), 8106357)
                mstore(add(zt, 2304), 2508980)
                mstore(add(zt, 2336), 2028118)
                mstore(add(zt, 2368), 1937570)
                mstore(add(zt, 2400), 4564692)
                mstore(add(zt, 2432), 2811291)
                mstore(add(zt, 2464), 5396636)
                mstore(add(zt, 2496), 7270901)
                mstore(add(zt, 2528), 4158088)
                mstore(add(zt, 2560), 1528066)
                mstore(add(zt, 2592), 482649)
                mstore(add(zt, 2624), 1148858)
                mstore(add(zt, 2656), 5418153)
                mstore(add(zt, 2688), 7814814)
                mstore(add(zt, 2720), 169688)
                mstore(add(zt, 2752), 2462444)
                mstore(add(zt, 2784), 5046034)
                mstore(add(zt, 2816), 4213992)
                mstore(add(zt, 2848), 4892034)
                mstore(add(zt, 2880), 1987814)
                mstore(add(zt, 2912), 5183169)
                mstore(add(zt, 2944), 1736313)
                mstore(add(zt, 2976), 235407)
                mstore(add(zt, 3008), 5130263)
                mstore(add(zt, 3040), 3258457)
                mstore(add(zt, 3072), 5801164)
                mstore(add(zt, 3104), 1787943)
                mstore(add(zt, 3136), 5989328)
                mstore(add(zt, 3168), 6125690)
                mstore(add(zt, 3200), 3482206)
                mstore(add(zt, 3232), 4197502)
                mstore(add(zt, 3264), 7080401)
                mstore(add(zt, 3296), 6018354)
                mstore(add(zt, 3328), 7062739)
                mstore(add(zt, 3360), 2461387)
                mstore(add(zt, 3392), 3035980)
                mstore(add(zt, 3424), 621164)
                mstore(add(zt, 3456), 3901472)
                mstore(add(zt, 3488), 7153756)
                mstore(add(zt, 3520), 2925816)
                mstore(add(zt, 3552), 3374250)
                mstore(add(zt, 3584), 1356448)
                mstore(add(zt, 3616), 5604662)
                mstore(add(zt, 3648), 2683270)
                mstore(add(zt, 3680), 5601629)
                mstore(add(zt, 3712), 4912752)
                mstore(add(zt, 3744), 2312838)
                mstore(add(zt, 3776), 7727142)
                mstore(add(zt, 3808), 7921254)
                mstore(add(zt, 3840), 348812)
                mstore(add(zt, 3872), 8052569)
                mstore(add(zt, 3904), 1011223)
                mstore(add(zt, 3936), 6026202)
                mstore(add(zt, 3968), 4561790)
                mstore(add(zt, 4000), 6458164)
                mstore(add(zt, 4032), 6143691)
                mstore(add(zt, 4064), 1744507)
                mstore(add(zt, 4096), 1753)
                mstore(add(zt, 4128), 6444997)
                mstore(add(zt, 4160), 5720892)
                mstore(add(zt, 4192), 6924527)
                mstore(add(zt, 4224), 2660408)
                mstore(add(zt, 4256), 6600190)
                mstore(add(zt, 4288), 8321269)
                mstore(add(zt, 4320), 2772600)
                mstore(add(zt, 4352), 1182243)
                mstore(add(zt, 4384), 87208)
                mstore(add(zt, 4416), 636927)
                mstore(add(zt, 4448), 4415111)
                mstore(add(zt, 4480), 4423672)
                mstore(add(zt, 4512), 6084020)
                mstore(add(zt, 4544), 5095502)
                mstore(add(zt, 4576), 4663471)
                mstore(add(zt, 4608), 8352605)
                mstore(add(zt, 4640), 822541)
                mstore(add(zt, 4672), 1009365)
                mstore(add(zt, 4704), 5926272)
                mstore(add(zt, 4736), 6400920)
                mstore(add(zt, 4768), 1596822)
                mstore(add(zt, 4800), 4423473)
                mstore(add(zt, 4832), 4620952)
                mstore(add(zt, 4864), 6695264)
                mstore(add(zt, 4896), 4969849)
                mstore(add(zt, 4928), 2678278)
                mstore(add(zt, 4960), 4611469)
                mstore(add(zt, 4992), 4829411)
                mstore(add(zt, 5024), 635956)
                mstore(add(zt, 5056), 8129971)
                mstore(add(zt, 5088), 5925040)
                mstore(add(zt, 5120), 4234153)
                mstore(add(zt, 5152), 6607829)
                mstore(add(zt, 5184), 2192938)
                mstore(add(zt, 5216), 6653329)
                mstore(add(zt, 5248), 2387513)
                mstore(add(zt, 5280), 4768667)
                mstore(add(zt, 5312), 8111961)
                mstore(add(zt, 5344), 5199961)
                mstore(add(zt, 5376), 3747250)
                mstore(add(zt, 5408), 2296099)
                mstore(add(zt, 5440), 1239911)
                mstore(add(zt, 5472), 4541938)
                mstore(add(zt, 5504), 3195676)
                mstore(add(zt, 5536), 2642980)
                mstore(add(zt, 5568), 1254190)
                mstore(add(zt, 5600), 8368000)
                mstore(add(zt, 5632), 2998219)
                mstore(add(zt, 5664), 141835)
                mstore(add(zt, 5696), 8291116)
                mstore(add(zt, 5728), 2513018)
                mstore(add(zt, 5760), 7025525)
                mstore(add(zt, 5792), 613238)
                mstore(add(zt, 5824), 7070156)
                mstore(add(zt, 5856), 6161950)
                mstore(add(zt, 5888), 7921677)
                mstore(add(zt, 5920), 6458423)
                mstore(add(zt, 5952), 4040196)
                mstore(add(zt, 5984), 4908348)
                mstore(add(zt, 6016), 2039144)
                mstore(add(zt, 6048), 6500539)
                mstore(add(zt, 6080), 7561656)
                mstore(add(zt, 6112), 6201452)
                mstore(add(zt, 6144), 6757063)
                mstore(add(zt, 6176), 2105286)
                mstore(add(zt, 6208), 6006015)
                mstore(add(zt, 6240), 6346610)
                mstore(add(zt, 6272), 586241)
                mstore(add(zt, 6304), 7200804)
                mstore(add(zt, 6336), 527981)
                mstore(add(zt, 6368), 5637006)
                mstore(add(zt, 6400), 6903432)
                mstore(add(zt, 6432), 1994046)
                mstore(add(zt, 6464), 2491325)
                mstore(add(zt, 6496), 6987258)
                mstore(add(zt, 6528), 507927)
                mstore(add(zt, 6560), 7192532)
                mstore(add(zt, 6592), 7655613)
                mstore(add(zt, 6624), 6545891)
                mstore(add(zt, 6656), 5346675)
                mstore(add(zt, 6688), 8041997)
                mstore(add(zt, 6720), 2647994)
                mstore(add(zt, 6752), 3009748)
                mstore(add(zt, 6784), 5767564)
                mstore(add(zt, 6816), 4148469)
                mstore(add(zt, 6848), 749577)
                mstore(add(zt, 6880), 4357667)
                mstore(add(zt, 6912), 3980599)
                mstore(add(zt, 6944), 2569011)
                mstore(add(zt, 6976), 6764887)
                mstore(add(zt, 7008), 1723229)
                mstore(add(zt, 7040), 1665318)
                mstore(add(zt, 7072), 2028038)
                mstore(add(zt, 7104), 1163598)
                mstore(add(zt, 7136), 5011144)
                mstore(add(zt, 7168), 3994671)
                mstore(add(zt, 7200), 8368538)
                mstore(add(zt, 7232), 7009900)
                mstore(add(zt, 7264), 3020393)
                mstore(add(zt, 7296), 3363542)
                mstore(add(zt, 7328), 214880)
                mstore(add(zt, 7360), 545376)
                mstore(add(zt, 7392), 7609976)
                mstore(add(zt, 7424), 3105558)
                mstore(add(zt, 7456), 7277073)
                mstore(add(zt, 7488), 508145)
                mstore(add(zt, 7520), 7826699)
                mstore(add(zt, 7552), 860144)
                mstore(add(zt, 7584), 3430436)
                mstore(add(zt, 7616), 140244)
                mstore(add(zt, 7648), 6866265)
                mstore(add(zt, 7680), 6195333)
                mstore(add(zt, 7712), 3123762)
                mstore(add(zt, 7744), 2358373)
                mstore(add(zt, 7776), 6187330)
                mstore(add(zt, 7808), 5365997)
                mstore(add(zt, 7840), 6663603)
                mstore(add(zt, 7872), 2926054)
                mstore(add(zt, 7904), 7987710)
                mstore(add(zt, 7936), 8077412)
                mstore(add(zt, 7968), 3531229)
                mstore(add(zt, 8000), 4405932)
                mstore(add(zt, 8032), 4606686)
                mstore(add(zt, 8064), 1900052)
                mstore(add(zt, 8096), 7598542)
                mstore(add(zt, 8128), 1054478)
                mstore(add(zt, 8160), 7648983)
            }
            function keccakF() {
                for { let rd := 0 } lt(rd, 768) { rd := add(rd, 32) } {
                    { let c0 := xor(xor(xor(xor(mload(4352), mload(4512)), mload(4672)), mload(4832)), mload(4992)) let c1 := xor(xor(xor(xor(mload(4384), mload(4544)), mload(4704)), mload(4864)), mload(5024)) let c2 := xor(xor(xor(xor(mload(4416), mload(4576)), mload(4736)), mload(4896)), mload(5056)) let c3 := xor(xor(xor(xor(mload(4448), mload(4608)), mload(4768)), mload(4928)), mload(5088)) let c4 := xor(xor(xor(xor(mload(4480), mload(4640)), mload(4800)), mload(4960)), mload(5120))
        mstore(5984, xor(c4, or(and(shl(1, c1), 0xffffffffffffffff), shr(63, c1))))
        mstore(6016, xor(c0, or(and(shl(1, c2), 0xffffffffffffffff), shr(63, c2))))
        mstore(6048, xor(c1, or(and(shl(1, c3), 0xffffffffffffffff), shr(63, c3))))
        mstore(6080, xor(c2, or(and(shl(1, c4), 0xffffffffffffffff), shr(63, c4))))
        mstore(6112, xor(c3, or(and(shl(1, c0), 0xffffffffffffffff), shr(63, c0)))) }
        { let v := xor(mload(4352), mload(5984)) mstore(5184, v) }
        { let v := xor(mload(4384), mload(6016)) mstore(5504, or(and(shl(1, v), 0xffffffffffffffff), shr(63, v))) }
        { let v := xor(mload(4416), mload(6048)) mstore(5824, or(and(shl(62, v), 0xffffffffffffffff), shr(2, v))) }
        { let v := xor(mload(4448), mload(6080)) mstore(5344, or(and(shl(28, v), 0xffffffffffffffff), shr(36, v))) }
        { let v := xor(mload(4480), mload(6112)) mstore(5664, or(and(shl(27, v), 0xffffffffffffffff), shr(37, v))) }
        { let v := xor(mload(4512), mload(5984)) mstore(5696, or(and(shl(36, v), 0xffffffffffffffff), shr(28, v))) }
        { let v := xor(mload(4544), mload(6016)) mstore(5216, or(and(shl(44, v), 0xffffffffffffffff), shr(20, v))) }
        { let v := xor(mload(4576), mload(6048)) mstore(5536, or(and(shl(6, v), 0xffffffffffffffff), shr(58, v))) }
        { let v := xor(mload(4608), mload(6080)) mstore(5856, or(and(shl(55, v), 0xffffffffffffffff), shr(9, v))) }
        { let v := xor(mload(4640), mload(6112)) mstore(5376, or(and(shl(20, v), 0xffffffffffffffff), shr(44, v))) }
        { let v := xor(mload(4672), mload(5984)) mstore(5408, or(and(shl(3, v), 0xffffffffffffffff), shr(61, v))) }
        { let v := xor(mload(4704), mload(6016)) mstore(5728, or(and(shl(10, v), 0xffffffffffffffff), shr(54, v))) }
        { let v := xor(mload(4736), mload(6048)) mstore(5248, or(and(shl(43, v), 0xffffffffffffffff), shr(21, v))) }
        { let v := xor(mload(4768), mload(6080)) mstore(5568, or(and(shl(25, v), 0xffffffffffffffff), shr(39, v))) }
        { let v := xor(mload(4800), mload(6112)) mstore(5888, or(and(shl(39, v), 0xffffffffffffffff), shr(25, v))) }
        { let v := xor(mload(4832), mload(5984)) mstore(5920, or(and(shl(41, v), 0xffffffffffffffff), shr(23, v))) }
        { let v := xor(mload(4864), mload(6016)) mstore(5440, or(and(shl(45, v), 0xffffffffffffffff), shr(19, v))) }
        { let v := xor(mload(4896), mload(6048)) mstore(5760, or(and(shl(15, v), 0xffffffffffffffff), shr(49, v))) }
        { let v := xor(mload(4928), mload(6080)) mstore(5280, or(and(shl(21, v), 0xffffffffffffffff), shr(43, v))) }
        { let v := xor(mload(4960), mload(6112)) mstore(5600, or(and(shl(8, v), 0xffffffffffffffff), shr(56, v))) }
        { let v := xor(mload(4992), mload(5984)) mstore(5632, or(and(shl(18, v), 0xffffffffffffffff), shr(46, v))) }
        { let v := xor(mload(5024), mload(6016)) mstore(5952, or(and(shl(2, v), 0xffffffffffffffff), shr(62, v))) }
        { let v := xor(mload(5056), mload(6048)) mstore(5472, or(and(shl(61, v), 0xffffffffffffffff), shr(3, v))) }
        { let v := xor(mload(5088), mload(6080)) mstore(5792, or(and(shl(56, v), 0xffffffffffffffff), shr(8, v))) }
        { let v := xor(mload(5120), mload(6112)) mstore(5312, or(and(shl(14, v), 0xffffffffffffffff), shr(50, v))) }
        { let a0 := mload(5184) let a1 := mload(5216) let a2 := mload(5248) let a3 := mload(5280) let a4 := mload(5312)
        mstore(4352, xor(a0, and(not(a1), a2)))
        mstore(4384, xor(a1, and(not(a2), a3)))
        mstore(4416, xor(a2, and(not(a3), a4)))
        mstore(4448, xor(a3, and(not(a4), a0)))
        mstore(4480, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5344) let a1 := mload(5376) let a2 := mload(5408) let a3 := mload(5440) let a4 := mload(5472)
        mstore(4512, xor(a0, and(not(a1), a2)))
        mstore(4544, xor(a1, and(not(a2), a3)))
        mstore(4576, xor(a2, and(not(a3), a4)))
        mstore(4608, xor(a3, and(not(a4), a0)))
        mstore(4640, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5504) let a1 := mload(5536) let a2 := mload(5568) let a3 := mload(5600) let a4 := mload(5632)
        mstore(4672, xor(a0, and(not(a1), a2)))
        mstore(4704, xor(a1, and(not(a2), a3)))
        mstore(4736, xor(a2, and(not(a3), a4)))
        mstore(4768, xor(a3, and(not(a4), a0)))
        mstore(4800, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5664) let a1 := mload(5696) let a2 := mload(5728) let a3 := mload(5760) let a4 := mload(5792)
        mstore(4832, xor(a0, and(not(a1), a2)))
        mstore(4864, xor(a1, and(not(a2), a3)))
        mstore(4896, xor(a2, and(not(a3), a4)))
        mstore(4928, xor(a3, and(not(a4), a0)))
        mstore(4960, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5824) let a1 := mload(5856) let a2 := mload(5888) let a3 := mload(5920) let a4 := mload(5952)
        mstore(4992, xor(a0, and(not(a1), a2)))
        mstore(5024, xor(a1, and(not(a2), a3)))
        mstore(5056, xor(a2, and(not(a3), a4)))
        mstore(5088, xor(a3, and(not(a4), a0)))
        mstore(5120, xor(a4, and(not(a0), a1)))
        }
        mstore(4352, xor(mload(4352), mload(add(6208, rd))))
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
            function ntt(p, zt) {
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
                            { let a := mload(add(j, 0)) let t := mulmod(z, mload(add(h, 0)), 8380417) mstore(add(h, 0), sub(add(a, 8380417), t)) mstore(add(j, 0), add(a, t)) }
                            { let a := mload(add(j, 32)) let t := mulmod(z, mload(add(h, 32)), 8380417) mstore(add(h, 32), sub(add(a, 8380417), t)) mstore(add(j, 32), add(a, t)) }
                            { let a := mload(add(j, 64)) let t := mulmod(z, mload(add(h, 64)), 8380417) mstore(add(h, 64), sub(add(a, 8380417), t)) mstore(add(j, 64), add(a, t)) }
                            { let a := mload(add(j, 96)) let t := mulmod(z, mload(add(h, 96)), 8380417) mstore(add(h, 96), sub(add(a, 8380417), t)) mstore(add(j, 96), add(a, t)) }
                        }
                    }
                }
                for { let s := p } lt(s, pend) { s := add(s, 128) } {
                    mi := add(mi, 1)
                    let z := mload(add(zt, shl(5, mi)))
                    { let a := mload(s) let t := mulmod(z, mload(add(s, 64)), 8380417) mstore(add(s, 64), sub(add(a, 8380417), t)) mstore(s, add(a, t)) }
                    { let a := mload(add(s, 32)) let t := mulmod(z, mload(add(s, 96)), 8380417) mstore(add(s, 96), sub(add(a, 8380417), t)) mstore(add(s, 32), add(a, t)) }
                }
                for { let s := p } lt(s, pend) { s := add(s, 64) } {
                    mi := add(mi, 1)
                    let z := mload(add(zt, shl(5, mi)))
                    { let a := mload(s) let t := mulmod(z, mload(add(s, 32)), 8380417) mstore(add(s, 32), sub(add(a, 8380417), t)) mstore(s, add(a, t)) }
                }
            }
            function invNtt(p, zt) {
                let mi := 256
                let pend := add(p, 8192)
                for { let s := p } lt(s, pend) { s := add(s, 64) } {
                    mi := sub(mi, 1)
                    let z := sub(8380417, mload(add(zt, shl(5, mi))))
                    { let t := mload(s) let u := mload(add(s, 32)) mstore(s, add(t, u)) mstore(add(s, 32), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                }
                for { let s := p } lt(s, pend) { s := add(s, 128) } {
                    mi := sub(mi, 1)
                    let z := sub(8380417, mload(add(zt, shl(5, mi))))
                    { let t := mload(s) let u := mload(add(s, 64)) mstore(s, add(t, u)) mstore(add(s, 64), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                    { let t := mload(add(s, 32)) let u := mload(add(s, 96)) mstore(add(s, 32), add(t, u)) mstore(add(s, 96), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                }
                for { let len := 4 } lt(len, 256) { len := shl(1, len) } {
                    let lb := shl(5, len)
                    let step := shl(1, lb)
                    for { let s := p } lt(s, pend) { s := add(s, step) } {
                        mi := sub(mi, 1)
                        let z := sub(8380417, mload(add(zt, shl(5, mi))))
                        let end := add(s, lb)
                        for { let j := s } lt(j, end) { j := add(j, 128) } {
                            let h := add(j, lb)
                            { let t := mload(add(j, 0)) let u := mload(add(h, 0)) mstore(add(j, 0), add(t, u)) mstore(add(h, 0), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                            { let t := mload(add(j, 32)) let u := mload(add(h, 32)) mstore(add(j, 32), add(t, u)) mstore(add(h, 32), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                            { let t := mload(add(j, 64)) let u := mload(add(h, 64)) mstore(add(j, 64), add(t, u)) mstore(add(h, 64), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                            { let t := mload(add(j, 96)) let u := mload(add(h, 96)) mstore(add(j, 96), add(t, u)) mstore(add(h, 96), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                        }
                    }
                }
                for { let i := p } lt(i, pend) { i := add(i, 32) } { mstore(i, mulmod(mload(i), 8347681, 8380417)) }
            }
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
                        if lt(z, 8380417) {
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
                    if gt(mload(l), 1) { mstore(l, sub(8380417, 1)) }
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
                mstore(o, addmod(131072, sub(8380417, v), 8380417))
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
                    if sgt(r0, 4190208) { r0 := sub(r0, 8380417) }
                    switch sgt(r0, 0)
                    case 1 { r1 := add(r1, 1) if eq(r1, 44) { r1 := 0 } }
                    default { switch r1 case 0 { r1 := 43 } default { r1 := sub(r1, 1) } }
                }
            }
            // w1 row r: 4 coefficients of 6 bits -> 3 bytes (192 bytes per polynomial)
            function packW1(mm, r) {
                let hp := add(mm, add(11968, shl(8, r)))
                let ap := add(mm, 67360)
                let o := add(mm, add(13504, mul(r, 192)))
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
            function sh(mm, inp, len, out, olen) { shake256(inp, len, out, olen, add(mm, 256), add(mm, 1088), add(mm, 2112), add(mm, 11072)) }
            function rej(mm, s, r) { rejPoly(add(mm, 83744), add(mm, 16032), s, r, add(mm, 256), add(mm, 1088), add(mm, 2112), add(mm, 11072)) }
            function fwd(mm, p) { ntt(p, add(mm, 2880)) }
            function inv(mm, p) { invNtt(p, add(mm, 2880)) }
            function ZH(mm, j) -> r { r := add(mm, add(18208, mul(j, 8192))) }
            function PK(mm) -> r { r := mload(add(mm, 0)) }
            function SG(mm) -> r { r := mload(add(mm, add(0, 32))) }
            function MSG(mm) -> r { r := mload(add(mm, add(0, 64))) }
            // mu: from an external 64-byte mu (slot 5), or SHAKE256(tr || M') with M' from calldata (slots 3,4), or the digest form M' = 0x00 0x00 || msg
            function computeMu(mm, trp) {
                switch mload(add(mm, add(0, 160)))
                case 0 {
                    let ml := mload(add(mm, add(0, 96)))
                    switch ml
                    case 0 {
                        mstore(add(mm, 15744), mload(trp))
                        mstore(add(mm, add(15744, 32)), mload(add(trp, 32)))
                        mstore8(add(mm, add(15744, 64)), 0)
                        mstore8(add(mm, add(15744, 65)), 0)
                        mstore(add(mm, add(15744, 66)), MSG(mm))
                        sh(mm, add(mm, 15744), 98, add(mm, 11584), 64)
                    }
                    default {
                        mstore(add(mm, 120864), mload(trp))
                        mstore(add(mm, add(120864, 32)), mload(add(trp, 32)))
                        calldatacopy(add(mm, add(120864, 64)), mload(add(mm, add(0, 128))), ml)
                        sh(mm, add(mm, 120864), add(64, ml), add(mm, 11584), 64)
                    }
                }
                default {
                    let mo := mload(add(mm, add(0, 160)))
                    mstore(add(mm, 11584), calldataload(mo))
                    mstore(add(mm, add(11584, 32)), calldataload(add(mo, 32)))
                }
            }

            function pack3(src, dst) {
                for { let n := 0 } lt(n, 256) { n := add(n, 1) } { mstore(add(dst, mul(n, 3)), shl(232, mod(mload(add(src, shl(5, n))), 8380417))) }
            }
            function expandPart(mm, part) {
                initRC(add(mm, 2112))
                initZT(add(mm, 2880))
                switch lt(part, 4)
                case 1 {
                    for { let i := 0 } lt(i, 4) { i := add(i, 1) } {
                        mstore(add(mm, add(16032, shl(5, i))), bswap64(shr(192, calldataload(add(PK(mm), shl(3, i))))))
                    }
                    for { let j := 0 } lt(j, 4) { j := add(j, 1) } {
                        rej(mm, j, part)
                        pack3(add(mm, 83744), add(mm, add(91936, add(32, mul(j, 768)))))
                    }
                }
                default {
                    calldatacopy(add(mm, 16160), PK(mm), 1312)
                    sh(mm, add(mm, 16160), 1312, add(mm, add(115040, 32)), 64)
                    for { let r := 0 } lt(r, 4) { r := add(r, 1) } {
                        decodeT1(add(PK(mm), add(32, mul(r, 320))), add(mm, 75552))
                        fwd(mm, add(mm, 75552))
                        pack3(add(mm, 75552), add(mm, add(115040, add(96, mul(r, 768)))))
                    }
                }
            }
            function verifyReg(mm) -> okAll {
                okAll := 1
                initRC(add(mm, 2112))
                initZT(add(mm, 2880))
                zero(add(mm, 11968), 32)
                for { let j := 0 } lt(j, 4) { j := add(j, 1) } {
                    if iszero(decodeZ(add(SG(mm), add(32, mul(j, 576))), ZH(mm, j))) { okAll := 0 }
                }
                if iszero(decodeHints(add(SG(mm), 2336), add(mm, 11968))) { okAll := 0 }
                if iszero(okAll) { leave }
                // mu = SHAKE256(tr || 0x00 0x00 || msg)
                computeMu(mm, add(mm, add(115040, 32)))
                mstore(add(mm, 15904), calldataload(SG(mm)))
                sampleInBall(add(mm, 15904), add(mm, 59168), add(mm, 256), add(mm, 1088), add(mm, 2112), add(mm, 11072))
                fwd(mm, add(mm, 59168))
                for { let j := 0 } lt(j, 4) { j := add(j, 1) } { fwd(mm, ZH(mm, j)) }
                for { let r := 0 } lt(r, 4) { r := add(r, 1) } {
                    {
                        let a0 := add(mm, add(91936, add(32, mul(shl(2, r), 768))))
                        let tp := add(mm, add(115040, add(96, mul(r, 768))))
                        let zh0 := add(mm, 18208)
                        let chp := add(mm, 59168)
                        let accp := add(mm, 67360)
                        for { let n := 0 } lt(n, 256) { n := add(n, 1) } {
                            let n3 := mul(n, 3)
                            let nb := shl(5, n)
                            let s := mul(and(shr(232, mload(add(a0, n3))), 0xFFFFFF), mload(add(zh0, nb)))
                            s := add(s, mul(and(shr(232, mload(add(a0, add(n3, 768)))), 0xFFFFFF), mload(add(zh0, add(nb, 8192)))))
                            s := add(s, mul(and(shr(232, mload(add(a0, add(n3, 1536)))), 0xFFFFFF), mload(add(zh0, add(nb, 16384)))))
                            s := add(s, mul(and(shr(232, mload(add(a0, add(n3, 2304)))), 0xFFFFFF), mload(add(zh0, add(nb, 24576)))))
                            let tt := mul(mload(add(chp, nb)), and(shr(232, mload(add(tp, n3))), 0xFFFFFF))
                            mstore(add(accp, nb), mod(sub(add(s, 35993616941842432), tt), 8380417))
                        }
                    }
                    inv(mm, add(mm, 67360))
                    packW1(mm, r)
                }
                mstore(add(mm, 14528), mload(add(mm, 11584)))
                mstore(add(mm, add(14528, 32)), mload(add(mm, add(11584, 32))))
                for { let i := 0 } lt(i, 768) { i := add(i, 32) } { mstore(add(mm, add(14528, add(64, i))), mload(add(mm, add(13504, i)))) }
                sh(mm, add(mm, 14528), 832, add(mm, 15552), 32)
                okAll := eq(mload(add(mm, 15552)), mload(add(mm, 15904)))
            }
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
                mstore(add(zt, 0), 1)
                mstore(add(zt, 32), 4808194)
                mstore(add(zt, 64), 3765607)
                mstore(add(zt, 96), 3761513)
                mstore(add(zt, 128), 5178923)
                mstore(add(zt, 160), 5496691)
                mstore(add(zt, 192), 5234739)
                mstore(add(zt, 224), 5178987)
                mstore(add(zt, 256), 7778734)
                mstore(add(zt, 288), 3542485)
                mstore(add(zt, 320), 2682288)
                mstore(add(zt, 352), 2129892)
                mstore(add(zt, 384), 3764867)
                mstore(add(zt, 416), 7375178)
                mstore(add(zt, 448), 557458)
                mstore(add(zt, 480), 7159240)
                mstore(add(zt, 512), 5010068)
                mstore(add(zt, 544), 4317364)
                mstore(add(zt, 576), 2663378)
                mstore(add(zt, 608), 6705802)
                mstore(add(zt, 640), 4855975)
                mstore(add(zt, 672), 7946292)
                mstore(add(zt, 704), 676590)
                mstore(add(zt, 736), 7044481)
                mstore(add(zt, 768), 5152541)
                mstore(add(zt, 800), 1714295)
                mstore(add(zt, 832), 2453983)
                mstore(add(zt, 864), 1460718)
                mstore(add(zt, 896), 7737789)
                mstore(add(zt, 928), 4795319)
                mstore(add(zt, 960), 2815639)
                mstore(add(zt, 992), 2283733)
                mstore(add(zt, 1024), 3602218)
                mstore(add(zt, 1056), 3182878)
                mstore(add(zt, 1088), 2740543)
                mstore(add(zt, 1120), 4793971)
                mstore(add(zt, 1152), 5269599)
                mstore(add(zt, 1184), 2101410)
                mstore(add(zt, 1216), 3704823)
                mstore(add(zt, 1248), 1159875)
                mstore(add(zt, 1280), 394148)
                mstore(add(zt, 1312), 928749)
                mstore(add(zt, 1344), 1095468)
                mstore(add(zt, 1376), 4874037)
                mstore(add(zt, 1408), 2071829)
                mstore(add(zt, 1440), 4361428)
                mstore(add(zt, 1472), 3241972)
                mstore(add(zt, 1504), 2156050)
                mstore(add(zt, 1536), 3415069)
                mstore(add(zt, 1568), 1759347)
                mstore(add(zt, 1600), 7562881)
                mstore(add(zt, 1632), 4805951)
                mstore(add(zt, 1664), 3756790)
                mstore(add(zt, 1696), 6444618)
                mstore(add(zt, 1728), 6663429)
                mstore(add(zt, 1760), 4430364)
                mstore(add(zt, 1792), 5483103)
                mstore(add(zt, 1824), 3192354)
                mstore(add(zt, 1856), 556856)
                mstore(add(zt, 1888), 3870317)
                mstore(add(zt, 1920), 2917338)
                mstore(add(zt, 1952), 1853806)
                mstore(add(zt, 1984), 3345963)
                mstore(add(zt, 2016), 1858416)
                mstore(add(zt, 2048), 3073009)
                mstore(add(zt, 2080), 1277625)
                mstore(add(zt, 2112), 5744944)
                mstore(add(zt, 2144), 3852015)
                mstore(add(zt, 2176), 4183372)
                mstore(add(zt, 2208), 5157610)
                mstore(add(zt, 2240), 5258977)
                mstore(add(zt, 2272), 8106357)
                mstore(add(zt, 2304), 2508980)
                mstore(add(zt, 2336), 2028118)
                mstore(add(zt, 2368), 1937570)
                mstore(add(zt, 2400), 4564692)
                mstore(add(zt, 2432), 2811291)
                mstore(add(zt, 2464), 5396636)
                mstore(add(zt, 2496), 7270901)
                mstore(add(zt, 2528), 4158088)
                mstore(add(zt, 2560), 1528066)
                mstore(add(zt, 2592), 482649)
                mstore(add(zt, 2624), 1148858)
                mstore(add(zt, 2656), 5418153)
                mstore(add(zt, 2688), 7814814)
                mstore(add(zt, 2720), 169688)
                mstore(add(zt, 2752), 2462444)
                mstore(add(zt, 2784), 5046034)
                mstore(add(zt, 2816), 4213992)
                mstore(add(zt, 2848), 4892034)
                mstore(add(zt, 2880), 1987814)
                mstore(add(zt, 2912), 5183169)
                mstore(add(zt, 2944), 1736313)
                mstore(add(zt, 2976), 235407)
                mstore(add(zt, 3008), 5130263)
                mstore(add(zt, 3040), 3258457)
                mstore(add(zt, 3072), 5801164)
                mstore(add(zt, 3104), 1787943)
                mstore(add(zt, 3136), 5989328)
                mstore(add(zt, 3168), 6125690)
                mstore(add(zt, 3200), 3482206)
                mstore(add(zt, 3232), 4197502)
                mstore(add(zt, 3264), 7080401)
                mstore(add(zt, 3296), 6018354)
                mstore(add(zt, 3328), 7062739)
                mstore(add(zt, 3360), 2461387)
                mstore(add(zt, 3392), 3035980)
                mstore(add(zt, 3424), 621164)
                mstore(add(zt, 3456), 3901472)
                mstore(add(zt, 3488), 7153756)
                mstore(add(zt, 3520), 2925816)
                mstore(add(zt, 3552), 3374250)
                mstore(add(zt, 3584), 1356448)
                mstore(add(zt, 3616), 5604662)
                mstore(add(zt, 3648), 2683270)
                mstore(add(zt, 3680), 5601629)
                mstore(add(zt, 3712), 4912752)
                mstore(add(zt, 3744), 2312838)
                mstore(add(zt, 3776), 7727142)
                mstore(add(zt, 3808), 7921254)
                mstore(add(zt, 3840), 348812)
                mstore(add(zt, 3872), 8052569)
                mstore(add(zt, 3904), 1011223)
                mstore(add(zt, 3936), 6026202)
                mstore(add(zt, 3968), 4561790)
                mstore(add(zt, 4000), 6458164)
                mstore(add(zt, 4032), 6143691)
                mstore(add(zt, 4064), 1744507)
                mstore(add(zt, 4096), 1753)
                mstore(add(zt, 4128), 6444997)
                mstore(add(zt, 4160), 5720892)
                mstore(add(zt, 4192), 6924527)
                mstore(add(zt, 4224), 2660408)
                mstore(add(zt, 4256), 6600190)
                mstore(add(zt, 4288), 8321269)
                mstore(add(zt, 4320), 2772600)
                mstore(add(zt, 4352), 1182243)
                mstore(add(zt, 4384), 87208)
                mstore(add(zt, 4416), 636927)
                mstore(add(zt, 4448), 4415111)
                mstore(add(zt, 4480), 4423672)
                mstore(add(zt, 4512), 6084020)
                mstore(add(zt, 4544), 5095502)
                mstore(add(zt, 4576), 4663471)
                mstore(add(zt, 4608), 8352605)
                mstore(add(zt, 4640), 822541)
                mstore(add(zt, 4672), 1009365)
                mstore(add(zt, 4704), 5926272)
                mstore(add(zt, 4736), 6400920)
                mstore(add(zt, 4768), 1596822)
                mstore(add(zt, 4800), 4423473)
                mstore(add(zt, 4832), 4620952)
                mstore(add(zt, 4864), 6695264)
                mstore(add(zt, 4896), 4969849)
                mstore(add(zt, 4928), 2678278)
                mstore(add(zt, 4960), 4611469)
                mstore(add(zt, 4992), 4829411)
                mstore(add(zt, 5024), 635956)
                mstore(add(zt, 5056), 8129971)
                mstore(add(zt, 5088), 5925040)
                mstore(add(zt, 5120), 4234153)
                mstore(add(zt, 5152), 6607829)
                mstore(add(zt, 5184), 2192938)
                mstore(add(zt, 5216), 6653329)
                mstore(add(zt, 5248), 2387513)
                mstore(add(zt, 5280), 4768667)
                mstore(add(zt, 5312), 8111961)
                mstore(add(zt, 5344), 5199961)
                mstore(add(zt, 5376), 3747250)
                mstore(add(zt, 5408), 2296099)
                mstore(add(zt, 5440), 1239911)
                mstore(add(zt, 5472), 4541938)
                mstore(add(zt, 5504), 3195676)
                mstore(add(zt, 5536), 2642980)
                mstore(add(zt, 5568), 1254190)
                mstore(add(zt, 5600), 8368000)
                mstore(add(zt, 5632), 2998219)
                mstore(add(zt, 5664), 141835)
                mstore(add(zt, 5696), 8291116)
                mstore(add(zt, 5728), 2513018)
                mstore(add(zt, 5760), 7025525)
                mstore(add(zt, 5792), 613238)
                mstore(add(zt, 5824), 7070156)
                mstore(add(zt, 5856), 6161950)
                mstore(add(zt, 5888), 7921677)
                mstore(add(zt, 5920), 6458423)
                mstore(add(zt, 5952), 4040196)
                mstore(add(zt, 5984), 4908348)
                mstore(add(zt, 6016), 2039144)
                mstore(add(zt, 6048), 6500539)
                mstore(add(zt, 6080), 7561656)
                mstore(add(zt, 6112), 6201452)
                mstore(add(zt, 6144), 6757063)
                mstore(add(zt, 6176), 2105286)
                mstore(add(zt, 6208), 6006015)
                mstore(add(zt, 6240), 6346610)
                mstore(add(zt, 6272), 586241)
                mstore(add(zt, 6304), 7200804)
                mstore(add(zt, 6336), 527981)
                mstore(add(zt, 6368), 5637006)
                mstore(add(zt, 6400), 6903432)
                mstore(add(zt, 6432), 1994046)
                mstore(add(zt, 6464), 2491325)
                mstore(add(zt, 6496), 6987258)
                mstore(add(zt, 6528), 507927)
                mstore(add(zt, 6560), 7192532)
                mstore(add(zt, 6592), 7655613)
                mstore(add(zt, 6624), 6545891)
                mstore(add(zt, 6656), 5346675)
                mstore(add(zt, 6688), 8041997)
                mstore(add(zt, 6720), 2647994)
                mstore(add(zt, 6752), 3009748)
                mstore(add(zt, 6784), 5767564)
                mstore(add(zt, 6816), 4148469)
                mstore(add(zt, 6848), 749577)
                mstore(add(zt, 6880), 4357667)
                mstore(add(zt, 6912), 3980599)
                mstore(add(zt, 6944), 2569011)
                mstore(add(zt, 6976), 6764887)
                mstore(add(zt, 7008), 1723229)
                mstore(add(zt, 7040), 1665318)
                mstore(add(zt, 7072), 2028038)
                mstore(add(zt, 7104), 1163598)
                mstore(add(zt, 7136), 5011144)
                mstore(add(zt, 7168), 3994671)
                mstore(add(zt, 7200), 8368538)
                mstore(add(zt, 7232), 7009900)
                mstore(add(zt, 7264), 3020393)
                mstore(add(zt, 7296), 3363542)
                mstore(add(zt, 7328), 214880)
                mstore(add(zt, 7360), 545376)
                mstore(add(zt, 7392), 7609976)
                mstore(add(zt, 7424), 3105558)
                mstore(add(zt, 7456), 7277073)
                mstore(add(zt, 7488), 508145)
                mstore(add(zt, 7520), 7826699)
                mstore(add(zt, 7552), 860144)
                mstore(add(zt, 7584), 3430436)
                mstore(add(zt, 7616), 140244)
                mstore(add(zt, 7648), 6866265)
                mstore(add(zt, 7680), 6195333)
                mstore(add(zt, 7712), 3123762)
                mstore(add(zt, 7744), 2358373)
                mstore(add(zt, 7776), 6187330)
                mstore(add(zt, 7808), 5365997)
                mstore(add(zt, 7840), 6663603)
                mstore(add(zt, 7872), 2926054)
                mstore(add(zt, 7904), 7987710)
                mstore(add(zt, 7936), 8077412)
                mstore(add(zt, 7968), 3531229)
                mstore(add(zt, 8000), 4405932)
                mstore(add(zt, 8032), 4606686)
                mstore(add(zt, 8064), 1900052)
                mstore(add(zt, 8096), 7598542)
                mstore(add(zt, 8128), 1054478)
                mstore(add(zt, 8160), 7648983)
            }
            function keccakF() {
                for { let rd := 0 } lt(rd, 768) { rd := add(rd, 32) } {
                    { let c0 := xor(xor(xor(xor(mload(4352), mload(4512)), mload(4672)), mload(4832)), mload(4992)) let c1 := xor(xor(xor(xor(mload(4384), mload(4544)), mload(4704)), mload(4864)), mload(5024)) let c2 := xor(xor(xor(xor(mload(4416), mload(4576)), mload(4736)), mload(4896)), mload(5056)) let c3 := xor(xor(xor(xor(mload(4448), mload(4608)), mload(4768)), mload(4928)), mload(5088)) let c4 := xor(xor(xor(xor(mload(4480), mload(4640)), mload(4800)), mload(4960)), mload(5120))
        mstore(5984, xor(c4, or(and(shl(1, c1), 0xffffffffffffffff), shr(63, c1))))
        mstore(6016, xor(c0, or(and(shl(1, c2), 0xffffffffffffffff), shr(63, c2))))
        mstore(6048, xor(c1, or(and(shl(1, c3), 0xffffffffffffffff), shr(63, c3))))
        mstore(6080, xor(c2, or(and(shl(1, c4), 0xffffffffffffffff), shr(63, c4))))
        mstore(6112, xor(c3, or(and(shl(1, c0), 0xffffffffffffffff), shr(63, c0)))) }
        { let v := xor(mload(4352), mload(5984)) mstore(5184, v) }
        { let v := xor(mload(4384), mload(6016)) mstore(5504, or(and(shl(1, v), 0xffffffffffffffff), shr(63, v))) }
        { let v := xor(mload(4416), mload(6048)) mstore(5824, or(and(shl(62, v), 0xffffffffffffffff), shr(2, v))) }
        { let v := xor(mload(4448), mload(6080)) mstore(5344, or(and(shl(28, v), 0xffffffffffffffff), shr(36, v))) }
        { let v := xor(mload(4480), mload(6112)) mstore(5664, or(and(shl(27, v), 0xffffffffffffffff), shr(37, v))) }
        { let v := xor(mload(4512), mload(5984)) mstore(5696, or(and(shl(36, v), 0xffffffffffffffff), shr(28, v))) }
        { let v := xor(mload(4544), mload(6016)) mstore(5216, or(and(shl(44, v), 0xffffffffffffffff), shr(20, v))) }
        { let v := xor(mload(4576), mload(6048)) mstore(5536, or(and(shl(6, v), 0xffffffffffffffff), shr(58, v))) }
        { let v := xor(mload(4608), mload(6080)) mstore(5856, or(and(shl(55, v), 0xffffffffffffffff), shr(9, v))) }
        { let v := xor(mload(4640), mload(6112)) mstore(5376, or(and(shl(20, v), 0xffffffffffffffff), shr(44, v))) }
        { let v := xor(mload(4672), mload(5984)) mstore(5408, or(and(shl(3, v), 0xffffffffffffffff), shr(61, v))) }
        { let v := xor(mload(4704), mload(6016)) mstore(5728, or(and(shl(10, v), 0xffffffffffffffff), shr(54, v))) }
        { let v := xor(mload(4736), mload(6048)) mstore(5248, or(and(shl(43, v), 0xffffffffffffffff), shr(21, v))) }
        { let v := xor(mload(4768), mload(6080)) mstore(5568, or(and(shl(25, v), 0xffffffffffffffff), shr(39, v))) }
        { let v := xor(mload(4800), mload(6112)) mstore(5888, or(and(shl(39, v), 0xffffffffffffffff), shr(25, v))) }
        { let v := xor(mload(4832), mload(5984)) mstore(5920, or(and(shl(41, v), 0xffffffffffffffff), shr(23, v))) }
        { let v := xor(mload(4864), mload(6016)) mstore(5440, or(and(shl(45, v), 0xffffffffffffffff), shr(19, v))) }
        { let v := xor(mload(4896), mload(6048)) mstore(5760, or(and(shl(15, v), 0xffffffffffffffff), shr(49, v))) }
        { let v := xor(mload(4928), mload(6080)) mstore(5280, or(and(shl(21, v), 0xffffffffffffffff), shr(43, v))) }
        { let v := xor(mload(4960), mload(6112)) mstore(5600, or(and(shl(8, v), 0xffffffffffffffff), shr(56, v))) }
        { let v := xor(mload(4992), mload(5984)) mstore(5632, or(and(shl(18, v), 0xffffffffffffffff), shr(46, v))) }
        { let v := xor(mload(5024), mload(6016)) mstore(5952, or(and(shl(2, v), 0xffffffffffffffff), shr(62, v))) }
        { let v := xor(mload(5056), mload(6048)) mstore(5472, or(and(shl(61, v), 0xffffffffffffffff), shr(3, v))) }
        { let v := xor(mload(5088), mload(6080)) mstore(5792, or(and(shl(56, v), 0xffffffffffffffff), shr(8, v))) }
        { let v := xor(mload(5120), mload(6112)) mstore(5312, or(and(shl(14, v), 0xffffffffffffffff), shr(50, v))) }
        { let a0 := mload(5184) let a1 := mload(5216) let a2 := mload(5248) let a3 := mload(5280) let a4 := mload(5312)
        mstore(4352, xor(a0, and(not(a1), a2)))
        mstore(4384, xor(a1, and(not(a2), a3)))
        mstore(4416, xor(a2, and(not(a3), a4)))
        mstore(4448, xor(a3, and(not(a4), a0)))
        mstore(4480, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5344) let a1 := mload(5376) let a2 := mload(5408) let a3 := mload(5440) let a4 := mload(5472)
        mstore(4512, xor(a0, and(not(a1), a2)))
        mstore(4544, xor(a1, and(not(a2), a3)))
        mstore(4576, xor(a2, and(not(a3), a4)))
        mstore(4608, xor(a3, and(not(a4), a0)))
        mstore(4640, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5504) let a1 := mload(5536) let a2 := mload(5568) let a3 := mload(5600) let a4 := mload(5632)
        mstore(4672, xor(a0, and(not(a1), a2)))
        mstore(4704, xor(a1, and(not(a2), a3)))
        mstore(4736, xor(a2, and(not(a3), a4)))
        mstore(4768, xor(a3, and(not(a4), a0)))
        mstore(4800, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5664) let a1 := mload(5696) let a2 := mload(5728) let a3 := mload(5760) let a4 := mload(5792)
        mstore(4832, xor(a0, and(not(a1), a2)))
        mstore(4864, xor(a1, and(not(a2), a3)))
        mstore(4896, xor(a2, and(not(a3), a4)))
        mstore(4928, xor(a3, and(not(a4), a0)))
        mstore(4960, xor(a4, and(not(a0), a1)))
        }
        { let a0 := mload(5824) let a1 := mload(5856) let a2 := mload(5888) let a3 := mload(5920) let a4 := mload(5952)
        mstore(4992, xor(a0, and(not(a1), a2)))
        mstore(5024, xor(a1, and(not(a2), a3)))
        mstore(5056, xor(a2, and(not(a3), a4)))
        mstore(5088, xor(a3, and(not(a4), a0)))
        mstore(5120, xor(a4, and(not(a0), a1)))
        }
        mstore(4352, xor(mload(4352), mload(add(6208, rd))))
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
            function ntt(p, zt) {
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
                            { let a := mload(add(j, 0)) let t := mulmod(z, mload(add(h, 0)), 8380417) mstore(add(h, 0), sub(add(a, 8380417), t)) mstore(add(j, 0), add(a, t)) }
                            { let a := mload(add(j, 32)) let t := mulmod(z, mload(add(h, 32)), 8380417) mstore(add(h, 32), sub(add(a, 8380417), t)) mstore(add(j, 32), add(a, t)) }
                            { let a := mload(add(j, 64)) let t := mulmod(z, mload(add(h, 64)), 8380417) mstore(add(h, 64), sub(add(a, 8380417), t)) mstore(add(j, 64), add(a, t)) }
                            { let a := mload(add(j, 96)) let t := mulmod(z, mload(add(h, 96)), 8380417) mstore(add(h, 96), sub(add(a, 8380417), t)) mstore(add(j, 96), add(a, t)) }
                        }
                    }
                }
                for { let s := p } lt(s, pend) { s := add(s, 128) } {
                    mi := add(mi, 1)
                    let z := mload(add(zt, shl(5, mi)))
                    { let a := mload(s) let t := mulmod(z, mload(add(s, 64)), 8380417) mstore(add(s, 64), sub(add(a, 8380417), t)) mstore(s, add(a, t)) }
                    { let a := mload(add(s, 32)) let t := mulmod(z, mload(add(s, 96)), 8380417) mstore(add(s, 96), sub(add(a, 8380417), t)) mstore(add(s, 32), add(a, t)) }
                }
                for { let s := p } lt(s, pend) { s := add(s, 64) } {
                    mi := add(mi, 1)
                    let z := mload(add(zt, shl(5, mi)))
                    { let a := mload(s) let t := mulmod(z, mload(add(s, 32)), 8380417) mstore(add(s, 32), sub(add(a, 8380417), t)) mstore(s, add(a, t)) }
                }
            }
            function invNtt(p, zt) {
                let mi := 256
                let pend := add(p, 8192)
                for { let s := p } lt(s, pend) { s := add(s, 64) } {
                    mi := sub(mi, 1)
                    let z := sub(8380417, mload(add(zt, shl(5, mi))))
                    { let t := mload(s) let u := mload(add(s, 32)) mstore(s, add(t, u)) mstore(add(s, 32), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                }
                for { let s := p } lt(s, pend) { s := add(s, 128) } {
                    mi := sub(mi, 1)
                    let z := sub(8380417, mload(add(zt, shl(5, mi))))
                    { let t := mload(s) let u := mload(add(s, 64)) mstore(s, add(t, u)) mstore(add(s, 64), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                    { let t := mload(add(s, 32)) let u := mload(add(s, 96)) mstore(add(s, 32), add(t, u)) mstore(add(s, 96), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                }
                for { let len := 4 } lt(len, 256) { len := shl(1, len) } {
                    let lb := shl(5, len)
                    let step := shl(1, lb)
                    for { let s := p } lt(s, pend) { s := add(s, step) } {
                        mi := sub(mi, 1)
                        let z := sub(8380417, mload(add(zt, shl(5, mi))))
                        let end := add(s, lb)
                        for { let j := s } lt(j, end) { j := add(j, 128) } {
                            let h := add(j, lb)
                            { let t := mload(add(j, 0)) let u := mload(add(h, 0)) mstore(add(j, 0), add(t, u)) mstore(add(h, 0), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                            { let t := mload(add(j, 32)) let u := mload(add(h, 32)) mstore(add(j, 32), add(t, u)) mstore(add(h, 32), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                            { let t := mload(add(j, 64)) let u := mload(add(h, 64)) mstore(add(j, 64), add(t, u)) mstore(add(h, 64), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                            { let t := mload(add(j, 96)) let u := mload(add(h, 96)) mstore(add(j, 96), add(t, u)) mstore(add(h, 96), mulmod(z, sub(add(t, 4290773504), u), 8380417)) }
                        }
                    }
                }
                for { let i := p } lt(i, pend) { i := add(i, 32) } { mstore(i, mulmod(mload(i), 8347681, 8380417)) }
            }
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
                        if lt(z, 8380417) {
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
                    if gt(mload(l), 1) { mstore(l, sub(8380417, 1)) }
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
                mstore(o, addmod(131072, sub(8380417, v), 8380417))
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
                    if sgt(r0, 4190208) { r0 := sub(r0, 8380417) }
                    switch sgt(r0, 0)
                    case 1 { r1 := add(r1, 1) if eq(r1, 44) { r1 := 0 } }
                    default { switch r1 case 0 { r1 := 43 } default { r1 := sub(r1, 1) } }
                }
            }
            // w1 row r: 4 coefficients of 6 bits -> 3 bytes (192 bytes per polynomial)
            function packW1(mm, r) {
                let hp := add(mm, add(11968, shl(8, r)))
                let ap := add(mm, 67360)
                let o := add(mm, add(13504, mul(r, 192)))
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
            function sh(mm, inp, len, out, olen) { shake256(inp, len, out, olen, add(mm, 256), add(mm, 1088), add(mm, 2112), add(mm, 11072)) }
            function rej(mm, s, r) { rejPoly(add(mm, 83744), add(mm, 16032), s, r, add(mm, 256), add(mm, 1088), add(mm, 2112), add(mm, 11072)) }
            function fwd(mm, p) { ntt(p, add(mm, 2880)) }
            function inv(mm, p) { invNtt(p, add(mm, 2880)) }
            function ZH(mm, j) -> r { r := add(mm, add(18208, mul(j, 8192))) }
            function PK(mm) -> r { r := mload(add(mm, 0)) }
            function SG(mm) -> r { r := mload(add(mm, add(0, 32))) }
            function MSG(mm) -> r { r := mload(add(mm, add(0, 64))) }
            // mu: from an external 64-byte mu (slot 5), or SHAKE256(tr || M') with M' from calldata (slots 3,4), or the digest form M' = 0x00 0x00 || msg
            function computeMu(mm, trp) {
                switch mload(add(mm, add(0, 160)))
                case 0 {
                    let ml := mload(add(mm, add(0, 96)))
                    switch ml
                    case 0 {
                        mstore(add(mm, 15744), mload(trp))
                        mstore(add(mm, add(15744, 32)), mload(add(trp, 32)))
                        mstore8(add(mm, add(15744, 64)), 0)
                        mstore8(add(mm, add(15744, 65)), 0)
                        mstore(add(mm, add(15744, 66)), MSG(mm))
                        sh(mm, add(mm, 15744), 98, add(mm, 11584), 64)
                    }
                    default {
                        mstore(add(mm, 120864), mload(trp))
                        mstore(add(mm, add(120864, 32)), mload(add(trp, 32)))
                        calldatacopy(add(mm, add(120864, 64)), mload(add(mm, add(0, 128))), ml)
                        sh(mm, add(mm, 120864), add(64, ml), add(mm, 11584), 64)
                    }
                }
                default {
                    let mo := mload(add(mm, add(0, 160)))
                    mstore(add(mm, 11584), calldataload(mo))
                    mstore(add(mm, add(11584, 32)), calldataload(add(mo, 32)))
                }
            }

            function mainRun(mm) -> okAll {
                okAll := 1
                initRC(add(mm, 2112))
                initZT(add(mm, 2880))
                zero(add(mm, 11968), 32)
                for { let j := 0 } lt(j, 4) { j := add(j, 1) } {
                    if iszero(decodeZ(add(SG(mm), add(32, mul(j, 576))), ZH(mm, j))) { okAll := 0 }
                }
                if iszero(decodeHints(add(SG(mm), 2336), add(mm, 11968))) { okAll := 0 }
                if iszero(okAll) { leave }
                // tr, mu
                calldatacopy(add(mm, 16160), PK(mm), 1312)
                sh(mm, add(mm, 16160), 1312, add(mm, 11776), 64)
                computeMu(mm, add(mm, 11776))
                // c-tilde, challenge polynomial
                mstore(add(mm, 15904), calldataload(SG(mm)))
                sampleInBall(add(mm, 15904), add(mm, 59168), add(mm, 256), add(mm, 1088), add(mm, 2112), add(mm, 11072))
                fwd(mm, add(mm, 59168))
                for { let j := 0 } lt(j, 4) { j := add(j, 1) } { fwd(mm, ZH(mm, j)) }
                // rho lanes for ExpandA
                for { let i := 0 } lt(i, 4) { i := add(i, 1) } {
                    mstore(add(mm, add(16032, shl(5, i))), bswap64(shr(192, calldataload(add(PK(mm), shl(3, i))))))
                }
                for { let r := 0 } lt(r, 4) { r := add(r, 1) } {
                    zero(add(mm, 67360), 256)
                    for { let j := 0 } lt(j, 4) { j := add(j, 1) } {
                        rej(mm, j, r)
                        let zh := ZH(mm, j)
                        for { let n := 0 } lt(n, 8192) { n := add(n, 32) } {
                            mstore(add(mm, add(67360, n)), addmod(mload(add(mm, add(67360, n))), mulmod(mload(add(mm, add(83744, n))), mload(add(zh, n)), 8380417), 8380417))
                        }
                    }
                    decodeT1(add(PK(mm), add(32, mul(r, 320))), add(mm, 75552))
                    fwd(mm, add(mm, 75552))
                    for { let n := 0 } lt(n, 8192) { n := add(n, 32) } {
                        mstore(add(mm, add(67360, n)), addmod(mload(add(mm, add(67360, n))), sub(8380417, mulmod(mload(add(mm, add(59168, n))), mload(add(mm, add(75552, n))), 8380417)), 8380417))
                    }
                    inv(mm, add(mm, 67360))
                    packW1(mm, r)
                }
                // c-tilde' = SHAKE256(mu || w1, 32)
                mstore(add(mm, 14528), mload(add(mm, 11584)))
                mstore(add(mm, add(14528, 32)), mload(add(mm, add(11584, 32))))
                for { let i := 0 } lt(i, 768) { i := add(i, 32) } { mstore(add(mm, add(14528, add(64, i))), mload(add(mm, add(13504, i)))) }
                sh(mm, add(mm, 14528), 832, add(mm, 15552), 32)
                okAll := eq(mload(add(mm, 15552)), mload(add(mm, 15904)))
            }
            res := mainRun(base)
        }
    }
}
