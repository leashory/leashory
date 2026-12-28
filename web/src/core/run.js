// The first real run, read back from the chain: what came into the vault, what was paid, what went out. Used by the proof page and by run-data.mjs.
export const TOPICS = {
  in: '0x8752a472e571a816aea92eec8dae9baf628e840f4929fbcc2d155e6233ff68a7',
  paid: '0x09690a6cb43c2ee733c38f477a1474d444e2cab13dc3c8cc4a07ea21682bb560',
  out: '0xd1c19fbcd4551a5edfb66d43d2e337c04837afda3482b42bdf569a8fccdae5fb',
};
const at = { in: 2, paid: 3, out: 1 }; // where the event keeps the asset
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
export const ask = (steps, vault, usdg) =>
  [
    ...steps.map((s, i) => ['eth_getTransactionReceipt', [s.tx], i]),
    ['eth_getBalance', [vault, 'latest'], 90],
    [
      'eth_call',
      [{ to: usdg, data: '0x70a08231' + vault.slice(2).toLowerCase().padStart(64, '0') }, 'latest'],
      91,
    ],
  ].map(([method, params, id]) => ({ jsonrpc: '2.0', id, method, params }));
/** The answers of the chain -> one line for each step and the sums. Amounts are strings in the smallest unit. */
export function read(answers, steps, vault) {
  const by = new Map(answers.map((a) => [a.id, a.result])),
    sum = { ETH: { in: 0n, paid: 0n, out: 0n }, USDG: { in: 0n, paid: 0n, out: 0n } };
  const rows = steps.map((s, i) => {
    const r = by.get(i);
    if (!r || !same(r.transactionHash, s.tx)) throw new Error('no receipt for ' + s.id);
    const row = { id: s.id, block: Number(r.blockNumber), ok: r.status === '0x1' };
    for (const l of r.logs) {
      if (!same(l.address, vault)) continue;
      const kind = Object.keys(TOPICS).find((k) => TOPICS[k] === l.topics[0]);
      if (!kind) continue;
      const asset = BigInt(l.topics[at[kind]]) === 0n ? 'ETH' : 'USDG',
        amount = BigInt(l.data.slice(0, 66));
      sum[asset][kind] += amount;
      Object.assign(row, { kind, asset, amount: String(amount) });
    }
    return row;
  });
  if (by.get(90) == null || by.get(91) == null) throw new Error('no balance');
  for (const [a, id] of [
    ['ETH', 90],
    ['USDG', 91],
  ]) {
    sum[a].left = BigInt(by.get(id));
    for (const k in sum[a]) sum[a][k] = String(sum[a][k]);
  }
  return { rows, sum };
}
export const money = (v, asset) => {
  const d = asset === 'ETH' ? 18 : 6,
    s = String(v).padStart(d + 1, '0');
  return `${s.slice(0, -d)}.${s.slice(-d)}`.replace(/\.?0+$/, '') + ' ' + asset;
};
