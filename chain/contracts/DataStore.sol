// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Writes immutable blobs as contract code (code = 0x00 || data, so the first byte is never 0xEF) and reads them back with extcodecopy.
library DataStore {
    error StoreFailed();

    function write(bytes memory data) internal returns (address addr) {
        uint256 n = data.length + 1;
        require(n <= 24576, "blob too large");
        bytes memory init = abi.encodePacked(hex"61", uint16(n), hex"80600c6000396000f3", hex"00", data);
        assembly {
            addr := create(0, add(init, 32), mload(init))
        }
        if (addr == address(0)) revert StoreFailed();
    }
}
