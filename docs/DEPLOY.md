# Deploy

The contracts can't be changed afterwards. Use a new wallet made for this, with about 0.003 ETH on Robinhood Chain, and at least 1 USDG if you also want to try the USDG part.

Put `PRIVATE_KEY=0x...` in `chain/.env`. Never share that file. Then, from `chain`:

| Step | Command | What it does |
|---|---|---|
| 1 | `node scripts/rehearse.js` | Everything below on a local copy of the chain. Sends nothing |
| 2 | `node scripts/mainnet-sim.js` | Runs the signature check inside the real chain, read-only |
| 3 | `npx hardhat run scripts/preflight.js --network mainnet` | Checks the balance and the cost, read-only |
| 4 | `npx hardhat run scripts/deploy.js --network mainnet` | Deploys. Safe to repeat if it was interrupted |
| 5 | `npx hardhat run scripts/flow.js --network mainnet` | Tries every step with 0.0003 ETH and 1 USDG, refusals included. The money comes back |
| 6 | `node scripts/verify.js` | Publishes the source on Sourcify |

Then run `node build.js` in `web` and upload the folder `site`. The addresses and the first transactions appear on the proof page by themselves. Remove the key from `chain/.env`.
