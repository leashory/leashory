// The contract interface, and the message the ML-DSA key signs. Shared by the demo, the live vault and the tests.
import { Interface, AbiCoder, keccak256, id, ZeroAddress } from 'ethers';
export const ETH = ZeroAddress,
  DAY = 86400,
  MAX_LENGTH = 366 * DAY,
  RECOVERY_DELAY = 14 * DAY,
  OFFER_LENGTH = 7 * DAY;
export const TERMS =
  'tuple(address agent,address asset,uint128 perPayment,uint128 perDay,uint128 total,uint64 expires)';
export const REASONS = {
  NotAgent: 'This key is not the agent of that leash.',
  IsFrozen: 'The vault is frozen. No agent can pay.',
  IsRevoked: 'This leash was ended for good.',
  Ended: 'This leash has passed its end date.',
  NotAllowed: 'That recipient is not on the list.',
  ZeroAmount: 'The amount is zero.',
  OverPayment: 'That is more than one payment may be.',
  OverDaily: 'That is more than the leash has left today.',
  OverTotal: 'That is more than the leash has left in total.',
  NotEnough: 'The vault does not hold enough.',
  NoSuchLeash: 'There is no such leash.',
  NotOwner: 'Only the owner wallet can do this.',
  NotPendingOwner: 'This wallet was not offered the vault.',
  NotRecovery: 'Only the backup address can do this.',
  BadSignature:
    'The quantum-safe signature does not fit. The vault may have changed since you signed: sign again.',
  Late: 'The signature is too old. Sign again.',
  BadAddress: 'That address can’t be used here. An agent key can never be an owner or a backup.',
  BadTerms: 'The limits don’t fit together, or the end date is not within the next 366 days.',
  BadRecipients: 'Choose 1 to 8 different recipients. The agent and the vault can’t be on the list.',
  BadAsset: 'Only ETH and USDG can be used.',
  NotShorter: 'One key can only tighten a leash.',
  OverDepositLimit: 'That would go over the deposit limit of this vault.',
  NotRunning: 'No recovery is running.',
  TooEarly: 'The 14 days are not over yet.',
  TransferFailed: 'The transfer did not go through. Check the balance and the recipient.',
};
export const vaultI = new Interface([
  ...Object.keys(REASONS).map((n) => `error ${n}()`),
  `function newLeash(${TERMS} t,address[] recipients,uint64 deadline,bytes sig) returns (uint256)`,
  `function changeLeash(uint256 id,${TERMS} t,address[] recipients,uint64 deadline,bytes sig)`,
  'function pay(uint256 id,address to,uint256 amount,bytes32 memo)',
  'function check(uint256 id,address agent,address to,uint256 amount) view returns (bytes4)',
  'function depositUsdg(uint256 amount)',
  'function freeze()',
  'function freezeWithKey(uint64 deadline,bytes sig)',
  'function unfreeze(uint64 deadline,bytes sig)',
  'function shorten(uint256 id,uint128 perPayment,uint128 perDay,uint128 total,uint64 expires)',
  'function removeRecipient(uint256 id,address recipient)',
  'function revoke(uint256 id)',
  'function withdraw(address asset,address to,uint256 amount,uint64 deadline,bytes sig)',
  'function changeKey(bytes32 newKeyHash,uint64 deadline,bytes sig,bytes newKeySig)',
  'function proposeOwner(address newOwner,uint64 deadline,bytes sig)',
  'function acceptOwner()',
  'function setGuard(address guard,uint64 deadline,bytes sig)',
  'function setRecovery(address recovery,uint64 deadline,bytes sig)',
  'function startRecovery(bytes32 newKeyHash,uint64 deadline,bytes newKeySig)',
  'function cancelRecovery()',
  'function cancelRecoveryWithKey(uint64 deadline,bytes sig)',
  'function finishRecovery()',
  ...['owner', 'pendingOwner', 'recovery', 'guard', 'usdg'].map(
    (n) => `function ${n}() view returns (address)`
  ),
  ...['keyHash', 'recoveryKey'].map((n) => `function ${n}() view returns (bytes32)`),
  ...['nonce', 'leashCount', 'maxEth', 'maxUsdg'].map((n) => `function ${n}() view returns (uint256)`),
  'function frozen() view returns (bool)',
  'function recoveryReadyAt() view returns (uint64)',
  'function offerEnds() view returns (uint64)',
  'function wasAgent(address) view returns (bool)',
  'function leash(uint256) view returns (tuple(address agent,address asset,uint128 perPayment,uint128 perDay,uint128 total,uint128 spent,uint128 spentToday,uint64 day,uint64 expires,bool revoked))',
  'function recipientsOf(uint256) view returns (address[])',
  'function leftToday(uint256) view returns (uint256)',
  'event Deposited(address indexed from,address indexed asset,uint256 amount)',
  'event Withdrawn(address indexed asset,address indexed to,uint256 amount)',
  `event LeashSet(uint256 indexed id,address indexed agent,${TERMS} terms,address[] recipients)`,
  'event LeashShortened(uint256 indexed id,uint128 perPayment,uint128 perDay,uint128 total,uint64 expires)',
  'event RecipientRemoved(uint256 indexed id,address indexed recipient)',
  'event LeashRevoked(uint256 indexed id)',
  'event Paid(uint256 indexed id,address indexed to,address indexed asset,uint256 amount,bytes32 memo)',
  'event Frozen()',
  'event Unfrozen()',
  'event KeyChanged(bytes32 indexed oldKeyHash,bytes32 indexed newKeyHash)',
  'event OwnerProposed(address indexed newOwner)',
  'event OwnerChanged(address indexed oldOwner,address indexed newOwner)',
  'event GuardSet(address indexed guard)',
  'event RecoverySet(address indexed recovery)',
  'event RecoveryStarted(address indexed recovery,bytes32 indexed newKeyHash,uint64 readyAt)',
  'event RecoveryCancelled()',
]);
export const factoryI = new Interface([
  'function open(bytes32 keyHash,bytes sig) returns (address)',
  'function openDigest(address,bytes32) view returns (bytes32)',
  'function isVault(address) view returns (bool)',
  'function vaultsOf(address) view returns (address[])',
  'function keys() view returns (address)',
  'event VaultOpened(address indexed owner,address indexed vault,bytes32 indexed keyHash)',
  'error BadSignature()',
]);
/** ERC-8004: public list of agents. The same address on every chain, found on Robinhood Chain on 2026-12-26. */
export const IDENTITY = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432',
  identityI = new Interface([
    'function getAgentWallet(uint256) view returns (address)',
    'function ownerOf(uint256) view returns (address)',
    'function tokenURI(uint256) view returns (string)',
  ]);
export const keysI = new Interface([
  'function register(bytes pk)',
  'function registerPart(bytes pk,uint256 part)',
  'function partStore(bytes32,uint256) view returns (address)',
  'function isRegistered(bytes32) view returns (bool)',
]);
export const tokenI = new Interface([
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
]);

// action -> [text whose hash names it, types of its arguments]
const A = {
  NEW_LEASH: ['NewLeash(Terms terms,address[] recipients)', [TERMS, 'address[]']],
  CHANGE_LEASH: ['ChangeLeash(uint256 id,Terms terms,address[] recipients)', ['uint256', TERMS, 'address[]']],
  WITHDRAW: ['Withdraw(address asset,address to,uint256 amount)', ['address', 'address', 'uint256']],
  UNFREEZE: ['Unfreeze()', []],
  FREEZE: ['Freeze()', []],
  NEW_KEY: ['NewKey(bytes32 newKeyHash)', ['bytes32']],
  ACCEPT_KEY: ['AcceptKey(bytes32 newKeyHash)', ['bytes32']],
  NEW_OWNER: ['NewOwner(address newOwner)', ['address']],
  SET_RECOVERY: ['SetRecovery(address recovery)', ['address']],
  SET_GUARD: ['SetGuard(address guard)', ['address']],
  RECOVER_KEY: ['RecoverKey(address recovery,bytes32 newKeyHash)', ['address', 'bytes32']],
  CANCEL_RECOVERY: ['CancelRecovery()', []],
};
const co = AbiCoder.defaultAbiCoder();
export const actionId = (a) => id('Leashory.v1.' + A[a][0]);
/** The 32 bytes the ML-DSA key signs for `action`. */
export const digest = (action, args, { chainId, vault, nonce, deadline }) =>
  keccak256(
    co.encode(
      ['bytes32', 'uint256', 'address', 'uint256', 'uint64', 'bytes32'],
      [
        actionId(action),
        chainId,
        vault,
        nonce,
        deadline,
        keccak256(A[action][1].length ? co.encode(A[action][1], args) : '0x'),
      ]
    )
  );
export const openDigest = (chainId, factory, owner, keyHash) =>
  keccak256(
    co.encode(
      ['bytes32', 'uint256', 'address', 'address', 'bytes32'],
      [id('Leashory.v1.Open(address owner,bytes32 keyHash)'), chainId, factory, owner, keyHash]
    )
  );
