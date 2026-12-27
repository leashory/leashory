// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ILeashKeys} from "./Common.sol";
import {LeashVault} from "./LeashVault.sol";

/// @title LeashFactory
/// @notice Opens vaults. It has no owner and no power over a vault once it exists. The deposit limits are fixed forever: a later,
///         audited version is a new factory, not a change to this one. Unaudited.
contract LeashFactory {
    bytes32 public constant OPEN = keccak256("Leashory.v1.Open(address owner,bytes32 keyHash)");

    ILeashKeys public immutable keys;
    address public immutable usdg;
    uint256 public immutable maxEth;
    uint256 public immutable maxUsdg;

    mapping(address => bool) public isVault; // true only for vaults opened here, so an app can refuse look-alikes
    mapping(address => address[]) private _vaultsOf;

    event VaultOpened(address indexed owner, address indexed vault, bytes32 indexed keyHash);
    event VaultMoved(address indexed vault, address indexed newOwner);

    error BadSignature();
    error NotVault();
    error BadSetup();

    constructor(ILeashKeys keys_, address usdg_, uint256 maxEth_, uint256 maxUsdg_) {
        if (address(keys_).code.length == 0 || usdg_.code.length == 0) revert BadSetup();
        keys = keys_;
        usdg = usdg_;
        maxEth = maxEth_;
        maxUsdg = maxUsdg_;
    }

    /// @notice What the ML-DSA key signs to open a vault for `owner`.
    function openDigest(address owner, bytes32 keyHash) public view returns (bytes32) {
        return keccak256(abi.encode(OPEN, block.chainid, address(this), owner, keyHash));
    }

    /// @notice Open a vault for the caller. The signature proves that the registered ML-DSA key works before any money goes in.
    function open(bytes32 keyHash, bytes calldata sig) external returns (address vault) {
        if (!keys.verify(keyHash, openDigest(msg.sender, keyHash), sig)) revert BadSignature();
        vault = address(new LeashVault(msg.sender, keyHash, keys, usdg, maxEth, maxUsdg));
        isVault[vault] = true;
        _vaultsOf[msg.sender].push(vault);
        emit VaultOpened(msg.sender, vault, keyHash);
    }

    /// @dev Called by a vault after its new owner accepted it.
    function ownerChanged(address newOwner) external {
        if (!isVault[msg.sender]) revert NotVault();
        _vaultsOf[newOwner].push(msg.sender);
        emit VaultMoved(msg.sender, newOwner);
    }

    /// @notice Every vault this wallet opened or received. A vault that moved on stays in the list: check `owner()`.
    function vaultsOf(address owner) external view returns (address[] memory) {
        return _vaultsOf[owner];
    }
}
