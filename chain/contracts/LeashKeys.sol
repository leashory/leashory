// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MLDSA44} from "./MLDSA44.sol";
import {DataStore} from "./DataStore.sol";

/// @title LeashKeys
/// @notice Shared, permissionless store of expanded ML-DSA-44 public keys, and the signature check every Leashory
///         contract calls. No owner, no upgrade path, no way to change or remove a key. Unaudited.
/// @dev    The expansion (ExpandA and the NTT of t1) is computed on-chain from the public key and stored as contract code,
///         so nobody can register a key together with a manipulated matrix. A key is identified by keccak256(publicKey).
contract LeashKeys {
    uint256 public constant PARTS = 5;
    mapping(bytes32 => address[5]) private _parts;

    event PartRegistered(bytes32 indexed keyHash, uint256 part, address store);
    event KeyRegistered(bytes32 indexed keyHash);

    /// @notice Register one part (0..3 = rows of A-hat, 4 = tr || t1-hat). Stored parts are skipped, so this is resumable.
    function registerPart(bytes calldata pk, uint256 part) external returns (bytes32 keyHash, bool complete) {
        require(part < PARTS, "part");
        keyHash = keccak256(pk);
        if (_parts[keyHash][part] == address(0)) _store(keyHash, pk, part);
        complete = isRegistered(keyHash);
    }

    /// @notice Register every missing part in one transaction.
    function register(bytes calldata pk) external returns (bytes32 keyHash) {
        keyHash = keccak256(pk);
        uint256 fp;
        assembly {
            fp := mload(0x40)
        }
        for (uint256 i = 0; i < PARTS; i++) {
            if (_parts[keyHash][i] == address(0)) _store(keyHash, pk, i);
            assembly {
                mstore(0x40, fp) // the verifier arena needs the free pointer to stay low
            }
        }
    }

    function _store(bytes32 keyHash, bytes calldata pk, uint256 part) private {
        address s = DataStore.write(MLDSA44.expandPart(pk, part)); // reverts unless pk is 1,312 bytes
        _parts[keyHash][part] = s;
        emit PartRegistered(keyHash, part, s);
        if (isRegistered(keyHash)) emit KeyRegistered(keyHash);
    }

    function partStore(bytes32 keyHash, uint256 part) external view returns (address) {
        return _parts[keyHash][part];
    }

    function isRegistered(bytes32 keyHash) public view returns (bool) {
        address[5] storage p = _parts[keyHash];
        for (uint256 i = 0; i < PARTS; i++) if (p[i] == address(0)) return false;
        return true;
    }

    /// @notice True only if `sig` is a valid ML-DSA-44 signature (FIPS 204, empty context) of `digest` by a registered key.
    function verify(bytes32 keyHash, bytes32 digest, bytes calldata sig) external view returns (bool) {
        address[5] storage p = _parts[keyHash];
        address[4] memory a;
        for (uint256 i = 0; i < 4; i++) {
            a[i] = p[i];
            if (a[i] == address(0)) return false;
        }
        address t = p[4];
        if (t == address(0)) return false;
        return MLDSA44.verifyExpanded(a, t, digest, sig);
    }
}
