// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface ILeashKeys {
    function isRegistered(bytes32 keyHash) external view returns (bool);
    function verify(bytes32 keyHash, bytes32 digest, bytes calldata sig) external view returns (bool);
}

interface IBalance {
    function balanceOf(address who) external view returns (uint256);
}

/// @notice Moves ETH (asset = 0) and ERC-20 tokens. Everything that does not clearly succeed reverts.
library Money {
    error TransferFailed();

    function send(address asset, address to, uint256 amount) internal {
        if (asset == address(0)) {
            bool ok;
            // no return data is copied, so a recipient can't burn the caller's gas with a huge answer
            assembly {
                ok := call(gas(), to, amount, 0, 0, 0, 0)
            }
            if (!ok) revert TransferFailed();
        } else {
            _call(asset, abi.encodeWithSelector(0xa9059cbb, to, amount)); // transfer(address,uint256)
        }
    }

    function pull(address token, address from, uint256 amount) internal {
        _call(token, abi.encodeWithSelector(0x23b872dd, from, address(this), amount)); // transferFrom(address,address,uint256)
    }

    function held(address asset) internal view returns (uint256) {
        return asset == address(0) ? address(this).balance : IBalance(asset).balanceOf(address(this));
    }

    /// @dev Accepts tokens that return nothing. An address without code would "succeed" and move nothing, so it is refused.
    function _call(address token, bytes memory data) private {
        if (token.code.length == 0) revert TransferFailed();
        (bool ok, bytes memory r) = token.call(data);
        if (!ok || (r.length != 0 && !abi.decode(r, (bool)))) revert TransferFailed();
    }
}
