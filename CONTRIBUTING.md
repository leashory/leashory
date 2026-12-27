# Contributing

Issues and pull requests are welcome. For anything that touches money, open an issue first.

- A change to a contract needs a test that fails without it. Run `node chain/scripts/mutate.js <empty folder>` too.
- The demo follows the same rules as the contract. If you change one, change `web/src/core/model.js` as well: `chain/test/model.test.js` compares them.
- `web/data/proof.json` is made by `node web/proof-data.mjs`, which runs every contract test. The build refuses to work if a contract changed since. Never edit it by hand.
- `contracts/MLDSA44.sol` is generated. Edit `chain/src` and run `node chain/scripts/build_verifier.js`.
- Texts are in plain English. Say what is not done or not known.

Never commit a key, an `.env` file or anything from `chain/deployments` except `mainnet.json` and `mainnet-flow.json`.
