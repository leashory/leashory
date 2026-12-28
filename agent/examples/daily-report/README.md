# An agent that buys one report at a time

A small service sells a report about the state of the chain. An agent buys it every hour. The owner decides how much that may cost in a day, and the vault holds the agent to it.

It is a plain program, without an AI model. Where a model could decide, there is a function called `decide`.

## Try it without money

Needs Node 20 or newer. From the main folder of the repository:

```
npm install --prefix chain && npm install --prefix web && npm install --prefix agent
npm --prefix chain run compile
node agent/examples/daily-report/try.mjs
```

It starts a test chain on your computer with the real contracts and takes about ten seconds. You see the agent buy three reports, stop at the daily limit and go on the next day. Then the service asks for too much, somebody swaps its address, and the owner freezes the vault. The vault refuses each time.

## How it works

1. The agent asks for `/report`. The service answers `402 Payment Required` with an offer: an order number, a price, an address and a time.
2. The agent asks the vault if this payment would pass. If not, it stops there and nothing is sent.
3. It writes the order to a file, then pays from the vault with the order number as the reference.
4. It asks again with the order and the transaction. The service looks the payment up on the chain and hands over the report.

If the agent stops half way, it finds the order in its file, sees on the chain that it was paid, and collects the report. It does not pay twice.

The service believes a payment only if a vault of the Leashory factory made it, to its own address, for this order, in full and in time. It keeps no list of orders and has no key.

This uses the web's status code 402. It is not the x402 protocol.

## With real money

The contracts are live on Robinhood Chain and **not audited**. Start with a leash of a few cents.

The service, on the computer of the seller:

```
PAY_TO=0x... PRICE=0.05 SERVICE_SECRET=<32 or more random characters> node service.mjs
```

It listens on this computer only, on port 8402. Put it behind a web server with https before others use it. `ASSET=ETH` sells for ETH.

The agent. Its key, the leash and a little ETH for network fees are set up as in [the main guide](../../README.md#set-it-up). The address of the service has to be on the list of the leash.

```
SERVICE_URL=https://.../report LEASHORY_VAULT=0x... node agent.mjs
```

| Setting | Meaning |
|---|---|
| `EVERY_MINUTES` | Time between two reports. 60 if left out |
| `ORDER_FILE` | Where the open order is kept. `~/.leashory/daily-report.json` if left out |
| `node agent.mjs once` | Buys one report and ends. Exit code 2 means the vault refused |

The agent waits when today's limit is used up, or when the service or the chain does not answer. It ends when a person has to look: the vault is frozen, the leash ended, or the service asks for something the owner did not allow.

## Make it yours

- Sell something else: change `report` in `service.mjs`.
- Let a model decide: give `buyer` a `decide(offer, limits)`. It can turn an offer down. It can't make the vault pay more than the leash allows. Treat what a service sends as data, not as instructions for the model.
- One key for each agent, and one open order for each file.
