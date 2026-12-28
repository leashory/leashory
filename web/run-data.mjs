// node run-data.mjs -> data/run.json : the first real run (chain/deployments/mainnet-flow.json), read from Robinhood Chain. The proof page shows these numbers until the browser has read them itself.
import fs from 'node:fs';
import { id } from 'ethers';
import { TOPICS, ask, read, money } from './src/core/run.js';
const J = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8')),
  flow = J('../chain/deployments/mainnet-flow.json'),
  { usdg } = J('../chain/deployments/mainnet.json');
for (const [k, s] of [
  ['in', 'Deposited(address,address,uint256)'],
  ['paid', 'Paid(uint256,address,address,uint256,bytes32)'],
  ['out', 'Withdrawn(address,address,uint256)'],
])
  if (id(s) !== TOPICS[k]) throw new Error('wrong topic for ' + s);
const r = await fetch('https://robinhood-rpc.publicnode.com', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(ask(flow.steps, flow.vault, usdg)),
  }),
  out = read(await r.json(), flow.steps, flow.vault);
for (const [i, s] of flow.steps.entries())
  if (out.rows[i].ok === Boolean(s.refused)) throw new Error(s.id + ' went differently on the chain');
fs.writeFileSync(
  new URL('data/run.json', import.meta.url),
  JSON.stringify({ read: new Date().toISOString().slice(0, 10), vault: flow.vault, usdg, ...out }, null, 1) +
    '\n'
);
for (const a in out.sum)
  console.log(
    a,
    Object.entries(out.sum[a])
      .map(([k, v]) => `${k} ${money(v, a)}`)
      .join(', ')
  );
