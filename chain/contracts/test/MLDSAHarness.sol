// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {MLDSA44} from "../MLDSA44.sol";
import {DataStore} from "../DataStore.sol";
contract MLDSAHarness {
    address[4] public aStores;
    address public tStore;
    function verify(bytes calldata pk, bytes32 digest, bytes calldata sig) external view returns (bool) { return MLDSA44.verify(pk, digest, sig); }
    function verifyDbg(bytes calldata pk, bytes32 digest, bytes calldata sig) external view returns (bool ok, bytes memory dbg) { return MLDSA44.verifyDbg(pk, digest, sig); }
    function verifyMprime(bytes calldata pk, bytes calldata mp, bytes calldata sig) external view returns (bool) { return MLDSA44.verifyMprime(pk, mp, sig); }
    function verifyMu(bytes calldata pk, bytes calldata mu, bytes calldata sig) external view returns (bool) { return MLDSA44.verifyMu(pk, mu, sig); }
    function verifyRegMu(bytes calldata mu, bytes calldata sig) external view returns (bool) { return MLDSA44.verifyExpandedMu(aStores, tStore, mu, sig); }
    function verifyRegMprime(bytes calldata mp, bytes calldata sig) external view returns (bool) { return MLDSA44.verifyExpandedMprime(aStores, tStore, mp, sig); }
    function part(bytes calldata pk, uint256 p) external view returns (bytes memory) { return MLDSA44.expandPart(pk, p); }
    function register(bytes calldata pk) external {
        uint256 fp;
        assembly { fp := mload(0x40) }
        for (uint256 i = 0; i < 5; i++) {
            address s = DataStore.write(MLDSA44.expandPart(pk, i));
            if (i < 4) aStores[i] = s; else tStore = s;
            assembly { mstore(0x40, fp) }
        }
    }
    function verifyReg(bytes32 digest, bytes calldata sig) external view returns (bool) { return MLDSA44.verifyExpanded(aStores, tStore, digest, sig); }
}
