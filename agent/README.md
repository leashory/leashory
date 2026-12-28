# Leashory for agents

Lets an AI agent pay from a [Leashory](../web) vault. The owner of the vault sets a leash: which addresses the agent may pay, how much at a time, a day and in total, and until when. The contract enforces it. This package only asks and pays.

**State:** the contracts are live on Robinhood Chain and not audited. The package is not on npm yet, so it runs from this folder. Start with a small leash.

## Set it up

1. Node 20 or newer. In this folder: `npm install --omit=dev`
2. Make the key of the agent: `node src/cli.js new-key`. It shows an address and saves the key in `~/.leashory/agent.key`.
3. Give the address to the owner, who sets the leash in the vault app.
4. Send the agent a little ETH for network fees.

The key file is not encrypted. Whoever reads it can pay within the leash, and nothing more. The owner can freeze the vault or end the leash at any time. An agent key is an ordinary key and not quantum-safe.

## MCP: Claude, Cursor and others

```json
{
  "mcpServers": {
    "leashory": {
      "command": "node",
      "args": ["/full/path/to/agent/src/cli.js", "mcp"],
      "env": { "LEASHORY_VAULT": "0x..." }
    }
  }
}
```

| Tool | What it does |
|---|---|
| `leash_limits` | What may be paid right now, and to whom |
| `leash_check` | Would this payment pass? Sends nothing |
| `leash_pay` | Pays. Needs a reference, such as an invoice number |
| `leash_payment_status` | Is a payment on the chain? |
| `leash_history` | Earlier payments |

There is no tool that shows the key, changes a limit or takes money out. Let your AI app ask you before `leash_pay`, at least at first: a page or file the agent reads can try to talk it into a payment. The leash decides how much that could ever cost.

## For the owner: watch and freeze

`node src/cli.js watch` looks at the vault every 15 seconds and says what deserves a look: a burst of payments, a new place, most of a limit used, a recovery or an offer you may not know about, anything done with your keys. Set `LEASHORY_WEBHOOK` to also get each message in Slack, Discord or your own server.

It can also freeze the vault by itself. For that it needs the key of a guard, an address that can freeze and nothing else:

1. `node src/cli.js guard-key` makes the key and shows its address.
2. Set that address as the guard in the vault app, under Watch. This takes both of your keys.
3. Send it a little ETH for network fees, and start it with `LEASHORY_FREEZE_ON=burst`.

| `LEASHORY_FREEZE_ON` | Freezes when |
|---|---|
| `burst` | An agent makes 5 payments within 10 minutes. Change it with `LEASHORY_BURST` and `LEASHORY_BURST_MINUTES` |
| `day` | An agent used 80% of today's limit. Change it with `LEASHORY_DAY_PERCENT` |
| `total` | An agent used 90% of its total |
| `newplace` | An agent pays a place for the first time |

After you let the agents pay again, it waits for a new payment before it freezes again. It only works while it runs: put it on a computer that stays on, and not on the one the agent uses. It reacts after a payment, it does not stop that payment. The leash does.

## JavaScript

```js
import { Leash } from './src/index.js';

const leash = await Leash.open({ vault: '0x...', key: process.env.AGENT_KEY });
console.log(await leash.limits());

try {
  const p = await leash.pay({ to: '0x...', amount: '0.002', ref: 'INV-1042' });
  console.log(p.tx);
} catch (e) {
  if (e.refused) console.log('Refused:', e.code, e.message); // for example OverDaily
  else if (e.code === 'Pending') console.log(await leash.status(e.tx)); // sent, not seen yet: don't pay again
  else throw e;
}
```

Amounts are text, in the asset of the leash (ETH or USDG). `ref` is written on the chain, where everyone can read it. The same `ref` is never paid twice from one leash.

## A complete example

[An agent that buys one report at a time](https://github.com/leashory/leashory/tree/main/agent/examples/daily-report) from a paid service, until the daily limit is used up. You can try it on a test chain, without money.

## Why a payment is refused

| Code | Meaning |
|---|---|
| `IsFrozen` | The owner froze the vault |
| `IsRevoked`, `Ended` | The leash was ended, or its date has passed |
| `NotAllowed` | The recipient is not on the list |
| `OverPayment`, `OverDaily`, `OverTotal` | More than one payment, today or the total allows. A day starts at 00:00 UTC |
| `NotEnough` | The vault does not hold enough |
| `NotAgent`, `NoSuchLeash` | Wrong key or wrong leash number |

Other codes are not refusals: `BadInput`, `Setup`, `NoGas`, `FeeTooHigh`, `Busy` (an earlier payment is still waiting), `Pending`, `Network`, `Failed`.

## Settings

`LEASHORY_VAULT` is needed. The rest: `LEASHORY_LEASH` if the key has more than one, `LEASHORY_KEY_FILE`, `LEASHORY_RPC`, `LEASHORY_MAX_FEE` (highest network fee for one payment in ETH, 0.001 if left out). For a test chain also `LEASHORY_FACTORY`, `LEASHORY_CHAIN_ID` and `LEASHORY_FROM_BLOCK`.

## Tests

`npm test` starts its own test chains from `../chain` and needs nothing else. `node test/agent.mjs` lets Claude pay by itself; it needs a signed-in `claude` command.
