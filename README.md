# Leashory

[![Tests](https://github.com/leashory/leashory/actions/workflows/test.yml/badge.svg)](https://github.com/leashory/leashory/actions/workflows/test.yml)

A vault that lets an AI agent pay, inside limits its owner set. For Robinhood Chain (chain ID 4663).

**Live on Robinhood Chain. Not audited.** Start with a small amount, or try it in the demo at [leashory.xyz](https://leashory.xyz/app?demo), without a wallet and without money.

| Contract | Address |
|---|---|
| `LeashFactory` | [`0x484b68261B1D392E73EAF9fC3B928B0490eAbD15`](https://robinhoodchain.blockscout.com/address/0x484b68261B1D392E73EAF9fC3B928B0490eAbD15) |
| `LeashKeys` | [`0x0d69334D9447c7573cE1ac2c59F99Ef382c6A2Ea`](https://robinhoodchain.blockscout.com/address/0x0d69334D9447c7573cE1ac2c59F99Ef382c6A2Ea) |

## What it does

Your ETH and USDG stay in a vault contract of your own. Each agent gets a leash: up to 8 addresses it may pay, how much at a time, a day and in total, and an end date. The contract checks every payment.

One rule is behind everything: **loosening takes two keys, tightening and stopping take one.** The two keys are your wallet and a quantum-safe key (ML-DSA-44, FIPS 204) made in your browser.

| Action | Agent | Guard | Wallet alone | Quantum-safe key alone | Both |
|---|---|---|---|---|---|
| Pay a listed place | Yes | | | | |
| Freeze every payment | | Yes | Yes | Yes | Yes |
| Lower a limit, end a leash, remove a place | | | Yes | | Yes |
| Stop a recovery | | | Yes | Yes | Yes |
| Set or loosen a leash, unfreeze, withdraw, change keys | | | | | Yes |

The contracts have no admin, no upgrades and no fee. A mistake in them can't be repaired in place, which is why each vault takes at most 0.1 ETH and 500 USDG.

## What is here

| Folder | Content |
|---|---|
| [`chain`](chain) | The contracts, their tests, and the scripts to deploy and rehearse |
| [`web`](web) | The website, the vault app with its demo, and the docs |
| [`agent`](agent) | For agents: JavaScript, command line and MCP server. For owners: a watcher that can freeze the vault. With an [example agent](agent/examples/daily-report) you can try without money |

`LeashVault.sol` is the one to read first. `MLDSA44.sol` is generated from `chain/src` by `chain/scripts/build_verifier.js`.

## Run it

You need Node 22 or newer.

```sh
cd chain && npm ci && npx hardhat compile && cd ..
cd agent && npm ci && cd ..
cd web && npm ci && node build.js && cd ..
node serve.js            # http://localhost:5995
```

To try the app with your own wallet on a chain that runs only on your computer:

```sh
node chain/scripts/practice.js    # http://localhost:5998/app
```

Use a new wallet account without real money in it. The page has a list of steps and a button for test money.

## Test it

```sh
cd chain && npx hardhat test                    # contracts, takes a while
cd agent && npm test                            # package, MCP server, watcher and example
cd web && node build.js --dev && cd .. && node serve.js --dev &
cd web && node test/demo.mjs && node test/watch.mjs && node test/site.mjs   # needs Chrome
```

`chain/scripts/mutate.js` breaks one check in the contracts at a time and expects the tests to notice. `chain/scripts/rehearse.js` runs the whole deployment on a copy of Robinhood Chain.

## Security

Read [chain/SECURITY-REVIEW.md](chain/SECURITY-REVIEW.md) for what was checked, what was found and which risks remain. Those reviews were done by AI agents, not by an outside auditor. To report a problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The fonts, images and NIST test data have their own terms, see [NOTICE.md](NOTICE.md).

Leashory is an independent project, not affiliated with Robinhood.
