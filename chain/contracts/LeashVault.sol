// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ILeashKeys, Money} from "./Common.sol";

interface ILeashFactory {
    function ownerChanged(address newOwner) external;
}

/// @title LeashVault
/// @notice Holds ETH and USDG for one owner. AI agents may pay from it, each inside its own leash: a limit per payment, per UTC day
///         and in total, an end date, and up to 8 recipients.
///         Anything that gives more power needs two keys: the owner's wallet and an ML-DSA-44 key.
///         Anything that takes power away needs one.
///         No admin, no upgrade, no arbitrary calls. Unaudited.
/// @dev    "Two keys" = the call comes from `owner` and carries an ML-DSA-44 signature over a digest that commits to the chain, this
///         vault, the action, its arguments, the current nonce and a deadline. A failed call reverts everything, nonce included.
///         The agent key is an ordinary wallet key and is not quantum-safe: what it can lose is bounded by its leash.
contract LeashVault {
    struct Terms {
        address agent;
        address asset; // 0 = ETH, otherwise USDG
        uint128 perPayment;
        uint128 perDay;
        uint128 total;
        uint64 expires;
    }

    struct Leash {
        address agent;
        address asset;
        uint128 perPayment;
        uint128 perDay;
        uint128 total;
        uint128 spent; // since the start
        uint128 spentToday; // on `day`
        uint64 day;
        uint64 expires;
        bool revoked;
    }

    uint256 public constant MAX_RECIPIENTS = 8;
    uint64 public constant MAX_LENGTH = 366 days;
    uint64 public constant RECOVERY_DELAY = 14 days;
    uint64 public constant OFFER_LENGTH = 7 days;

    bytes32 public constant NEW_LEASH = keccak256("Leashory.v1.NewLeash(Terms terms,address[] recipients)");
    bytes32 public constant CHANGE_LEASH = keccak256("Leashory.v1.ChangeLeash(uint256 id,Terms terms,address[] recipients)");
    bytes32 public constant WITHDRAW = keccak256("Leashory.v1.Withdraw(address asset,address to,uint256 amount)");
    bytes32 public constant UNFREEZE = keccak256("Leashory.v1.Unfreeze()");
    bytes32 public constant FREEZE = keccak256("Leashory.v1.Freeze()");
    bytes32 public constant NEW_KEY = keccak256("Leashory.v1.NewKey(bytes32 newKeyHash)");
    bytes32 public constant ACCEPT_KEY = keccak256("Leashory.v1.AcceptKey(bytes32 newKeyHash)");
    bytes32 public constant NEW_OWNER = keccak256("Leashory.v1.NewOwner(address newOwner)");
    bytes32 public constant SET_RECOVERY = keccak256("Leashory.v1.SetRecovery(address recovery)");
    bytes32 public constant SET_GUARD = keccak256("Leashory.v1.SetGuard(address guard)");
    bytes32 public constant RECOVER_KEY = keccak256("Leashory.v1.RecoverKey(address recovery,bytes32 newKeyHash)");
    bytes32 public constant CANCEL_RECOVERY = keccak256("Leashory.v1.CancelRecovery()");

    ILeashKeys public immutable keys;
    ILeashFactory public immutable factory;
    address public immutable usdg;
    uint256 public immutable maxEth; // deposit limits while the contracts are unaudited
    uint256 public immutable maxUsdg;

    address public owner;
    address public pendingOwner;
    uint64 public offerEnds; // when the offer to `pendingOwner` runs out
    bytes32 public keyHash;
    uint256 public nonce;
    bool public frozen;

    address public guard; // may freeze, and nothing else
    address public recovery;
    bytes32 public recoveryKey; // the key that takes over when the wait is done
    uint64 public recoveryReadyAt; // 0 = no recovery is running

    uint256 public leashCount;
    mapping(uint256 => Leash) private _leashes; // ids start at 1
    mapping(uint256 => address[]) private _recipients;
    mapping(address => bool) public wasAgent; // an agent key can never become the owner or the recovery address

    event Deposited(address indexed from, address indexed asset, uint256 amount);
    event Withdrawn(address indexed asset, address indexed to, uint256 amount);
    event LeashSet(uint256 indexed id, address indexed agent, Terms terms, address[] recipients);
    event LeashShortened(uint256 indexed id, uint128 perPayment, uint128 perDay, uint128 total, uint64 expires);
    event RecipientRemoved(uint256 indexed id, address indexed recipient);
    event LeashRevoked(uint256 indexed id);
    event Paid(uint256 indexed id, address indexed to, address indexed asset, uint256 amount, bytes32 memo);
    event Frozen();
    event Unfrozen();
    event KeyChanged(bytes32 indexed oldKeyHash, bytes32 indexed newKeyHash);
    event OwnerProposed(address indexed newOwner);
    event OwnerChanged(address indexed oldOwner, address indexed newOwner);
    event GuardSet(address indexed guard);
    event RecoverySet(address indexed recovery);
    event RecoveryStarted(address indexed recovery, bytes32 indexed newKeyHash, uint64 readyAt);
    event RecoveryCancelled();

    error NotOwner();
    error NotPendingOwner();
    error NotRecovery();
    error BadSignature();
    error Late();
    error BadAddress();
    error BadTerms();
    error BadRecipients();
    error BadAsset();
    error NotShorter();
    error NoSuchLeash();
    error OverDepositLimit();
    error NotRunning();
    error TooEarly();
    // why a payment is refused
    error NotAgent();
    error IsFrozen();
    error IsRevoked();
    error Ended();
    error NotAllowed();
    error ZeroAmount();
    error OverPayment();
    error OverDaily();
    error OverTotal();
    error NotEnough();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address owner_, bytes32 keyHash_, ILeashKeys keys_, address usdg_, uint256 maxEth_, uint256 maxUsdg_) {
        owner = owner_;
        keyHash = keyHash_;
        keys = keys_;
        usdg = usdg_;
        maxEth = maxEth_;
        maxUsdg = maxUsdg_;
        factory = ILeashFactory(msg.sender);
    }

    // ------------------------------------------------------------------ deposits: anyone

    receive() external payable {
        if (address(this).balance > maxEth) revert OverDepositLimit();
        emit Deposited(msg.sender, address(0), msg.value);
    }

    /// @notice Deposit USDG after approving this vault. USDG sent here directly also counts, but skips the deposit limit.
    function depositUsdg(uint256 amount) external {
        Money.pull(usdg, msg.sender, amount);
        if (Money.held(usdg) > maxUsdg) revert OverDepositLimit();
        emit Deposited(msg.sender, usdg, amount);
    }

    // ------------------------------------------------------------------ payments: the agent

    /// @notice Pay a listed recipient. `memo` is free text for the owner's records, such as an invoice number.
    function pay(uint256 id, address to, uint256 amount, bytes32 memo) external {
        bytes4 why = check(id, msg.sender, to, amount);
        if (why != 0) {
            assembly {
                mstore(0, why)
                revert(0, 4)
            }
        }
        Leash storage l = _leashes[id];
        uint64 today = uint64(block.timestamp / 1 days);
        // amount <= perPayment, and both sums passed the limits, so all of this fits uint128
        l.spentToday = (l.day == today ? l.spentToday : 0) + uint128(amount);
        l.spent += uint128(amount);
        l.day = today;
        emit Paid(id, to, l.asset, amount, memo);
        Money.send(l.asset, to, amount);
    }

    /// @notice Would this payment pass the leash right now? Returns 0 for yes, otherwise the selector of the error `pay` would give.
    ///         A transfer can still fail: a recipient may refuse ETH, and the issuer of USDG may have paused it or blocked an address.
    function check(uint256 id, address agent, address to, uint256 amount) public view returns (bytes4) {
        Leash storage l = _leashes[id];
        if (l.agent == address(0)) return NoSuchLeash.selector;
        if (agent != l.agent) return NotAgent.selector;
        if (frozen) return IsFrozen.selector;
        if (l.revoked) return IsRevoked.selector;
        if (block.timestamp >= l.expires) return Ended.selector;
        if (!_listed(id, to)) return NotAllowed.selector;
        if (amount == 0) return ZeroAmount.selector;
        if (amount > l.perPayment) return OverPayment.selector;
        if (_spentToday(l) + amount > l.perDay) return OverDaily.selector;
        if (uint256(l.spent) + amount > l.total) return OverTotal.selector;
        if (amount > Money.held(l.asset)) return NotEnough.selector;
        return 0;
    }

    // ------------------------------------------------------------------ taking power away: one key

    /// @notice Stop every agent payment at once. The guard, such as a program that watches the vault, can do this too.
    function freeze() external {
        if (msg.sender != owner && msg.sender != guard) revert NotOwner();
        _freeze();
    }

    /// @notice The same with only the ML-DSA key. Anyone may send it, so it works without the wallet.
    function freezeWithKey(uint64 deadline, bytes calldata sig) external {
        // a frozen vault needs no second freeze: a stolen key could otherwise use up nonces and block the owner's own actions
        if (frozen) revert IsFrozen();
        _signed(FREEZE, "", deadline, sig);
        _freeze();
    }

    /// @notice Lower the limits or bring the end date closer. No value may grow.
    function shorten(uint256 id, uint128 perPayment, uint128 perDay, uint128 total, uint64 expires) external onlyOwner {
        Leash storage l = _live(id);
        if (perPayment > l.perPayment || perDay > l.perDay || total > l.total || expires > l.expires) revert NotShorter();
        (l.perPayment, l.perDay, l.total, l.expires) = (perPayment, perDay, total, expires);
        emit LeashShortened(id, perPayment, perDay, total, expires);
    }

    function removeRecipient(uint256 id, address recipient) external onlyOwner {
        _live(id);
        address[] storage list = _recipients[id];
        uint256 n = list.length;
        for (uint256 i = 0; i < n; i++) {
            if (list[i] == recipient) {
                list[i] = list[n - 1];
                list.pop();
                emit RecipientRemoved(id, recipient);
                return;
            }
        }
        revert BadRecipients();
    }

    /// @notice End a leash for good. It can't be brought back, only replaced by a new one.
    function revoke(uint256 id) external onlyOwner {
        _live(id).revoked = true;
        emit LeashRevoked(id);
    }

    // ------------------------------------------------------------------ giving power: both keys

    function newLeash(Terms calldata t, address[] calldata recipients, uint64 deadline, bytes calldata sig)
        external
        onlyOwner
        returns (uint256 id)
    {
        _signed(NEW_LEASH, abi.encode(t, recipients), deadline, sig);
        // an agent key lives on a server or a laptop, so it must not double as one of the owner's keys
        if (t.agent == address(0) || t.agent == address(this) || t.agent == owner || t.agent == recovery) revert BadAddress();
        if (t.asset != address(0) && t.asset != usdg) revert BadAsset();
        id = ++leashCount;
        _leashes[id].agent = t.agent;
        wasAgent[t.agent] = true;
        _leashes[id].asset = t.asset;
        _setTerms(id, t, recipients);
    }

    /// @notice Replace the limits, end date and recipients of a leash. Agent and asset stay. What was already spent still counts.
    function changeLeash(uint256 id, Terms calldata t, address[] calldata recipients, uint64 deadline, bytes calldata sig) external onlyOwner {
        _signed(CHANGE_LEASH, abi.encode(id, t, recipients), deadline, sig);
        Leash storage l = _live(id);
        if (t.agent != l.agent) revert BadAddress();
        if (t.asset != l.asset) revert BadAsset();
        _setTerms(id, t, recipients);
    }

    /// @notice Let the agents pay again.
    function unfreeze(uint64 deadline, bytes calldata sig) external onlyOwner {
        _signed(UNFREEZE, "", deadline, sig);
        frozen = false;
        emit Unfrozen();
    }

    /// @notice Withdraw ETH (asset = 0) or any ERC-20. Works while frozen.
    function withdraw(address asset, address to, uint256 amount, uint64 deadline, bytes calldata sig) external onlyOwner {
        _signed(WITHDRAW, abi.encode(asset, to, amount), deadline, sig);
        if (to == address(0) || to == address(this) || to == asset) revert BadAddress();
        emit Withdrawn(asset, to, amount);
        Money.send(asset, to, amount);
    }

    /// @notice Switch the ML-DSA key. The new key signs too, so a typo can't lock the vault.
    function changeKey(bytes32 newKeyHash, uint64 deadline, bytes calldata sig, bytes calldata newKeySig) external onlyOwner {
        if (!keys.verify(newKeyHash, digest(ACCEPT_KEY, abi.encode(newKeyHash), nonce, deadline), newKeySig)) revert BadSignature();
        _signed(NEW_KEY, abi.encode(newKeyHash), deadline, sig);
        _stopRecovery();
        _dropOffer();
        emit KeyChanged(keyHash, newKeyHash);
        keyHash = newKeyHash;
    }

    /// @notice Choose an address that may freeze and nothing else. Address 0 removes it. A new owner starts without one.
    function setGuard(address guard_, uint64 deadline, bytes calldata sig) external onlyOwner {
        _signed(SET_GUARD, abi.encode(guard_), deadline, sig);
        guard = guard_;
        emit GuardSet(guard_);
    }

    /// @notice Offer the vault to another wallet, which has 7 days to call `acceptOwner`. Address 0 withdraws the offer.
    ///         A new ML-DSA key or a new recovery address ends it too.
    function proposeOwner(address newOwner, uint64 deadline, bytes calldata sig) external onlyOwner {
        _signed(NEW_OWNER, abi.encode(newOwner), deadline, sig);
        if (newOwner == address(this) || wasAgent[newOwner] || (newOwner != address(0) && newOwner == recovery)) revert BadAddress();
        pendingOwner = newOwner;
        offerEnds = newOwner == address(0) ? 0 : uint64(block.timestamp) + OFFER_LENGTH;
        emit OwnerProposed(newOwner);
    }

    /// @notice Take over an offered vault. Leashes, ML-DSA key and recovery address stay, so this is for moving your own vault, not for
    ///         buying one. The vault comes back frozen, and signatures made for the old owner stop working.
    function acceptOwner() external {
        if (msg.sender != pendingOwner) revert NotPendingOwner();
        if (block.timestamp >= offerEnds) revert Late();
        if (wasAgent[msg.sender]) revert BadAddress();
        nonce++;
        _stopRecovery();
        _freeze();
        _setOwner(msg.sender);
    }

    // ------------------------------------------------------------------ recovery: optional, slow, can be cancelled

    /// @notice Choose the address that may take over after a 14-day wait. Address 0 turns recovery off.
    function setRecovery(address recovery_, uint64 deadline, bytes calldata sig) external onlyOwner {
        _signed(SET_RECOVERY, abi.encode(recovery_), deadline, sig);
        if (recovery_ == owner || recovery_ == address(this) || wasAgent[recovery_]) revert BadAddress();
        _stopRecovery();
        _dropOffer();
        recovery = recovery_;
        emit RecoverySet(recovery_);
    }

    /// @notice Start the wait. `newKeySig` proves that the new ML-DSA key works.
    function startRecovery(bytes32 newKeyHash, uint64 deadline, bytes calldata newKeySig) external {
        if (msg.sender != recovery) revert NotRecovery();
        if (block.timestamp > deadline) revert Late();
        if (!keys.verify(newKeyHash, digest(RECOVER_KEY, abi.encode(msg.sender, newKeyHash), nonce, deadline), newKeySig)) revert BadSignature();
        recoveryKey = newKeyHash;
        recoveryReadyAt = uint64(block.timestamp) + RECOVERY_DELAY;
        emit RecoveryStarted(msg.sender, newKeyHash, recoveryReadyAt);
    }

    /// @notice Either key alone can stop a recovery that is running.
    function cancelRecovery() external onlyOwner {
        if (recoveryReadyAt == 0) revert NotRunning();
        _stopRecovery();
    }

    function cancelRecoveryWithKey(uint64 deadline, bytes calldata sig) external {
        if (recoveryReadyAt == 0) revert NotRunning();
        _signed(CANCEL_RECOVERY, "", deadline, sig);
        _stopRecovery();
    }

    /// @notice After the wait, the recovery address becomes the owner with its new ML-DSA key. The vault comes back frozen.
    function finishRecovery() external {
        if (msg.sender != recovery) revert NotRecovery();
        uint64 at = recoveryReadyAt;
        if (at == 0) revert NotRunning();
        if (block.timestamp < at) revert TooEarly();
        emit KeyChanged(keyHash, recoveryKey);
        keyHash = recoveryKey;
        nonce++;
        recovery = address(0);
        recoveryKey = 0;
        recoveryReadyAt = 0;
        emit RecoverySet(address(0));
        _freeze();
        _setOwner(msg.sender);
    }

    // ------------------------------------------------------------------ views

    /// @notice What the ML-DSA key signs. `args` is the ABI encoding of the action's arguments, empty if it has none.
    function digest(bytes32 action, bytes memory args, uint256 nonce_, uint64 deadline) public view returns (bytes32) {
        return keccak256(abi.encode(action, block.chainid, address(this), nonce_, deadline, keccak256(args)));
    }

    function leash(uint256 id) external view returns (Leash memory) {
        return _leashes[id];
    }

    function recipientsOf(uint256 id) external view returns (address[] memory) {
        return _recipients[id];
    }

    /// @notice How much this leash may still spend today. Ignores the per-payment limit and the vault balance.
    function leftToday(uint256 id) external view returns (uint256) {
        Leash storage l = _leashes[id];
        if (frozen || l.revoked || block.timestamp >= l.expires) return 0;
        uint256 day = _left(l.perDay, _spentToday(l));
        uint256 all = _left(l.total, l.spent);
        return day < all ? day : all;
    }

    // ------------------------------------------------------------------ inside

    function _signed(bytes32 action, bytes memory args, uint64 deadline, bytes calldata sig) private {
        if (block.timestamp > deadline) revert Late();
        if (!keys.verify(keyHash, digest(action, args, nonce++, deadline), sig)) revert BadSignature();
    }

    function _setTerms(uint256 id, Terms calldata t, address[] calldata recipients) private {
        if (t.perPayment == 0 || t.perPayment > t.perDay || t.perDay > t.total) revert BadTerms();
        if (t.expires <= block.timestamp || t.expires > block.timestamp + MAX_LENGTH) revert BadTerms();
        uint256 n = recipients.length;
        if (n == 0 || n > MAX_RECIPIENTS) revert BadRecipients();
        for (uint256 i = 0; i < n; i++) {
            address r = recipients[i];
            if (r == address(0) || r == address(this) || r == t.agent || r == usdg) revert BadRecipients();
            for (uint256 j = 0; j < i; j++) if (recipients[j] == r) revert BadRecipients();
        }
        Leash storage l = _leashes[id];
        (l.perPayment, l.perDay, l.total, l.expires) = (t.perPayment, t.perDay, t.total, t.expires);
        _recipients[id] = recipients;
        emit LeashSet(id, t.agent, t, recipients);
    }

    function _live(uint256 id) private view returns (Leash storage l) {
        l = _leashes[id];
        if (l.agent == address(0)) revert NoSuchLeash();
        if (l.revoked) revert IsRevoked();
    }

    function _listed(uint256 id, address to) private view returns (bool) {
        address[] storage list = _recipients[id];
        uint256 n = list.length;
        for (uint256 i = 0; i < n; i++) if (list[i] == to) return true;
        return false;
    }

    function _spentToday(Leash storage l) private view returns (uint256) {
        return l.day == block.timestamp / 1 days ? l.spentToday : 0;
    }

    function _left(uint256 limit, uint256 used) private pure returns (uint256) {
        return limit > used ? limit - used : 0;
    }

    function _freeze() private {
        frozen = true;
        emit Frozen();
    }

    function _stopRecovery() private {
        if (recoveryReadyAt == 0) return;
        recoveryKey = 0;
        recoveryReadyAt = 0;
        emit RecoveryCancelled();
    }

    function _dropOffer() private {
        if (pendingOwner == address(0)) return;
        pendingOwner = address(0);
        offerEnds = 0;
        emit OwnerProposed(address(0));
    }

    function _setOwner(address newOwner) private {
        emit OwnerChanged(owner, newOwner);
        owner = newOwner;
        pendingOwner = address(0);
        offerEnds = 0;
        if (guard != address(0)) {
            guard = address(0);
            emit GuardSet(address(0));
        }
        factory.ownerChanged(newOwner);
    }
}
