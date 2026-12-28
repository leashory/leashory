# Leashory contracts: internal reviews

Date: 2026-12-26. This is not an audit. Nothing is deployed. The first review was done by the author of the code (an AI agent), the second by two other AI agents that had not written it and did not see the first review. Nobody outside the project has checked the contracts.

## Scope

| File | Role |
|---|---|
| `contracts/LeashVault.sol` | One owner's vault: leashes, payments, keys, recovery |
| `contracts/LeashFactory.sol` | Opens vaults, lists them, no other power |
| `contracts/LeashKeys.sol`, `MLDSA44.sol`, `DataStore.sol` | ML-DSA-44 key store and verifier |
| `contracts/Common.sol` | ETH and token transfers |

`LeashKeys`, `MLDSA44` and `DataStore` are a copy of an earlier verifier. Its logic is unchanged.

## What a thief can do

| Stolen | Can | Cannot |
|---|---|---|
| Agent key | Spend what is left of its leash, to the listed recipients only. Around UTC midnight that can be two daily allowances in a row | Pay anyone else, raise a limit, freeze, withdraw, become owner or recovery address |
| Wallet key | Freeze, shorten, revoke, remove recipients, cancel a recovery | Withdraw, unfreeze, lengthen, add a leash, change a key |
| ML-DSA key | Freeze, cancel a recovery | Everything else |
| Guard key | Freeze, again and again until the owner removes the guard | Everything else |
| Recovery key | Take the vault over after 14 days if nobody cancels | Act sooner |
| Wallet and ML-DSA key | Everything | |

## Found and fixed during this review

- An address that was ever given a leash could later be made owner or recovery address. Agent keys live on servers, so this is now refused (`wasAgent`).

## Accepted, must be told to users

1. The agent key is an ordinary wallet key. It is not quantum-safe. The leash is the protection.
2. A listed recipient can be dishonest or work with the thief. Limits still hold.
3. A recovery address needs watching: the owner has 14 days to cancel. The app must show a running recovery prominently.
4. A thief who holds one of the two keys can cancel recovery again and again. If the other key is lost at the same time, the money is stuck.
5. Moving a vault to a new wallet does not change the ML-DSA key or the recovery address. It is for replacing your own wallet, not for selling a vault.
6. A freeze signed in advance stops working as soon as any other signed action uses the nonce.
7. The issuer of USDG can pause it or block an address. The vault can't prevent that.
8. The deposit limit covers normal deposits. ETH forced in, or USDG sent directly to the address, skips it.
9. Anyone can fill a vault up to its limit. The money then belongs to the owner.
10. Fees: every two-key action checks an ML-DSA signature on-chain and costs about 3 million gas. Payments cost about 62,000 (ETH).

## Second review

Two reviewers, one for the vault and one for the ML-DSA verifier. Neither found a way for an agent to exceed its leash, for one key to take money out, or for a false signature to pass. No critical, high or medium findings.

| Finding | Severity | What we did |
|---|---|---|
| A stolen ML-DSA key could freeze again and again, use up nonces and so block the owner's own two-key actions | Low | Fixed: a frozen vault refuses another `freezeWithKey` |
| One stolen key can cancel recovery for ever, so money can get stuck | Low | Accepted (it is the rule that either key can cancel). Told to users |
| An offer to a new owner never ran out and survived a key change | Low | Fixed: 7 days, and a new key or new recovery address ends it |
| Whoever accepts a vault also gets its leashes, ML-DSA key and recovery address. A trap for people who accept a stranger's vault | Low | Fixed in part: the vault comes back frozen, so its agents can't pay. The app and docs warn |
| An unused signature works until its deadline | Info | The app signs for one hour. A change of owner now uses up the nonce |
| `check()` can say yes when USDG is paused or a recipient refuses ETH | Info | Comment corrected. No allowance is lost |
| Old leashes work again after a recovery, once the new owner unfreezes | Info | The app lists who can pay again before you sign |
| Anyone can add 1 wei, so a deposit up to the exact limit fails | Info | Accepted |
| A public key made of zeros can be registered, and anyone can sign for it | Info | Accepted. Only the vault's own owner could choose it, and the app makes its own keys |
| The test setup allowed oversized contracts and blocks | Info | Fixed: a size test, and the rehearsal uses the strict limits |

The changes made after the second review have been tested, but not reviewed again by those two reviewers.

## Third review: guard and watcher

The guard role was added after the second review. A third reviewer, again an AI agent that had not seen the code, read the guard in the contract, the watcher in the agent package and the matching parts of the app.

- **Contract:** no findings. The guard can only call `freeze()`, which leaves the nonce alone, so it can't block a withdrawal, a recovery, an unfreeze or its own removal.
- **App and watcher:** one high, four medium and six low findings, all fixed, each of the first five with a test. The high one: a leash cut to a limit of zero stopped the watcher and the vault page, so one stolen wallet key could have kept the owner from using the page. The others were missed or repeated signals, a webhook message that was not sent, and a watcher that did not say that it had no ETH or was no longer the guard.

The fixes have been tested, but not reviewed again.

## Checks

- `test/vault.test.js`: every limit attacked by the agent, one-key attempts to gain power, replays, other vaults, expiry, re-entry, refusing recipients, odd tokens, recovery and offers timed to the second, and a random run of 400 steps against a separate model.
- `test/review.test.js`, `test/verifier.test.js`, `test/registry.test.js`: the tests of the second reviewers. More than 1,500 real, damaged and hand-built signatures compared with another implementation.
- `test/acvp.test.js`: 60 official NIST ACVP ML-DSA-44 vectors, on both paths.
- `scripts/mutate.js`: breaks one check at a time and expects the tests to fail. After the guard was added: now all 70 are caught

## Rehearsal

`scripts/rehearse.js` copies Robinhood Chain (chain 4663) to this computer and runs the real deployment and trial scripts on it, with the real USDG contract, the 24,576 byte size limit and 32M gas per block. `scripts/mainnet-sim.js` runs the verifier inside the real chain's own EVM, read-only.

- Deployment: 6.7 million gas, about 0.00013 ETH at 0.02 gwei. Registering a key: 12.2 million gas, estimated by the real chain.
- 22 steps with ETH and USDG, six of them refusals, all as expected. The vault was empty at the end.
- The finished site passed its 23 checks on the copy, with the guard and the ERC-8004 list, and the agent package paid once and was refused three times.

## After mainnet

- The contracts went live on 27 December 2026 without an outside audit. The deposit limits (0.1 ETH, 500 USDG) stay for that reason.
- The app was tried with MetaMask and real ETH, and an AI agent paid from a vault through the MCP server.
- Still open: an outside audit, and a round with other wallets.

## Automated scan

Slither 0.11.6 and Aderyn 0.6.8, 2026-12-28, on the deployed source. A scanner knows common mistakes, not what a contract is meant to do, so this is not an audit. The author of the code (an AI agent) compared every finding with the code and found nothing to change. Both scanners run again on GitHub when a contract changes (`.github/workflows/scan.yml`).

### Slither

No high findings.

| Finding | Level | Places | Answer |
|---|---|---|---|
| `incorrect-equality` | Medium | 5 | Meant that way. They ask "is it the same UTC day" and "is a recovery running" (0 = none). Nobody can shift these values with a transfer |
| `uninitialized-local` | Medium | 1 | The list in `LeashKeys.verify` starts as zeros and is filled in the loop right after |
| `timestamp` | Low | 12 | Limits per day, end dates and waiting times need the clock of the chain. A few seconds more or less change nothing in a wait of 7 or 14 days |
| `missing-zero-check` | Low | 3 | Guard 0 means "no guard". Owner is the caller of the factory, and the factory checks that USDG is a contract |
| `reentrancy-events` | Low | 1 | `depositUsdg` calls only USDG, and nothing is stored after the call |
| `shadowing-builtin` | Low | 2 | A parameter called `msg` in the verifier library. Only a name |

The rest is informational: assembly and long numbers in the ML-DSA verifier, one low-level call for tokens, one missing `is ILeashFactory`.

### Aderyn

It knows two levels, high and low. Three kinds of finding are marked high. All three are false alarms:

| Finding | Level | Places | Answer |
|---|---|---|---|
| `abi-encode-packed-hash-collision` | High | 1 | `DataStore` packs bytes to create a contract, not to make a hash. Only one part has a variable length, and its length is written in front |
| `contract-locks-ether` | High | 1 | ETH leaves the vault through `pay` and `withdraw`. The transfer sits in the `Money` library, where the scanner does not look. The tests and real withdrawals on Robinhood Chain show it |
| `reentrancy-state-change` | High | 3 | The call before the change goes to `LeashKeys.verify`. Its address is fixed, and it is a `view` call, so the chain itself forbids any change during it |
| `centralization-risk` | Low | 12 | The owner of a vault controls that vault. Nobody controls the vaults of others |
| `unchecked-return` | Low | 1 | `removeRecipient` calls `_live` only because it reverts when the leash has ended |
| `state-no-address-check` | Low | 3 | Guard 0 means "no guard". The two owner values are always the caller |
| `costly-loop`, `require-revert-in-loop` | Low | 5 | Loops are short: 5 key parts and at most 8 recipients. A bad entry must stop the whole action |
| `push-zero-opcode`, `unspecific-solidity-pragma` | Low | 9 | Compiled with exactly 0.8.28 for Shanghai. It runs on Robinhood Chain |
| `builtin-symbol-shadowing`, `literal-instead-of-constant`, `missing-inheritance` | Low | 28 | Style only |
