// The relay without a network: what it forwards and what it turns away.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const { relay } = await import(
  'data:text/javascript;base64,' +
    fs.readFileSync(new URL('../worker/relay.js', import.meta.url)).toString('base64')
);
const O = 'https://leashory.xyz',
  A = '0x' + 'ab'.repeat(20),
  call = (method, params = [], id = 1) => ({ jsonrpc: '2.0', id, method, params });
let sent = null,
  n = 0;
const go = async (body, { origin = O, method = 'POST' } = {}) => {
  sent = null;
  const r = await relay(
    new Request(O + '/rpc/mainnet', {
      method,
      headers: origin ? { origin } : {},
      ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
    }),
    async (u, o) => {
      sent = JSON.parse(o.body);
      return new Response(JSON.stringify(sent.map((c) => ({ jsonrpc: '2.0', id: c.id, result: '0x' }))));
    }
  );
  return r.status;
};
const is = async (t, want, ...a) => {
  assert.equal(await go(...a), want, t);
  assert.equal(!!sent, want === 200, t);
  n++;
};
await is('reads', 200, [
  call('eth_call', [{ to: A, data: '0x' }, 'latest']),
  call('eth_getBalance', [A, 'latest'], 2),
  call('eth_getLogs', [{ address: A, fromBlock: '0x1', toBlock: '0x2' }], 3),
  call('eth_getBlockByNumber', ['latest', false], 4),
]);
for (const m of [
  'eth_sendRawTransaction',
  'eth_sendTransaction',
  'debug_traceTransaction',
  'constructor',
  '__proto__',
  'toString',
])
  await is(m, 400, [call(m, [])]);
await is('one bad call stops the batch', 400, [call('eth_chainId'), call('eth_sendRawTransaction', ['0x'])]);
await is('logs of the whole chain', 400, [call('eth_getLogs', [{ fromBlock: '0x1' }])]);
await is('full blocks', 400, [call('eth_getBlockByNumber', ['latest', true])]);
await is('another site', 403, [call('eth_chainId')], { origin: 'https://example.com' });
await is('no origin', 403, [call('eth_chainId')], { origin: '' });
await is('GET', 405, null, { method: 'GET' });
await is('not JSON', 400, '{');
await is('not a list', 400, call('eth_chainId'));
await is(
  'too many',
  400,
  Array.from({ length: 25 }, (_, i) => call('eth_chainId', [], i))
);
await is('too large', 413, 'x'.repeat(130 * 1024));
await go([{ ...call('eth_chainId'), extra: 1 }]);
assert.deepEqual(sent, [call('eth_chainId')]);
n++;
assert.equal(
  (
    await relay(
      new Request(O + '/rpc/mainnet', {
        method: 'POST',
        headers: { origin: O },
        body: JSON.stringify([call('eth_chainId')]),
      }),
      async () => {
        throw new Error('down');
      },
      1
    )
  ).status,
  503
);
n++;
const seq = async (method, params, answers) => {
    const seen = [];
    const r = await relay(
      new Request(O + '/rpc/mainnet', {
        method: 'POST',
        headers: { origin: O },
        body: JSON.stringify([call(method, params)]),
      }),
      async (u) => {
        seen.push(new URL(u).host.split('.')[0]);
        const a = answers[seen.length - 1];
        if (a === undefined) return new Response('{}', { status: 429 });
        return new Response(JSON.stringify([{ jsonrpc: '2.0', id: 1, ...a }]));
      },
      1
    );
    return [r.status, seen.join(), await r.text()];
  },
  L = [{ address: A, fromBlock: '0x1', toBlock: '0x2' }];
let q = await seq('eth_getLogs', L, [
  { error: { code: -32602, message: 'Log response size exceeded.' } },
  { error: { code: 429, message: 'Too Many Requests' } },
  { result: [] },
]);
assert.deepEqual(q.slice(0, 2), [200, '4663,rpc,rpc']);
n++;
q = await seq('eth_getLogs', L, []);
assert.deepEqual(q.slice(0, 2), [503, '4663,rpc,rpc,rpc,rpc']);
n++;
q = await seq(
  'eth_call',
  [{ to: A }, 'latest'],
  [{ error: { code: 3, message: 'execution reverted', data: '0x1234' } }]
);
assert.equal(q[1], 'robinhood-rpc');
assert.match(q[2], /0x1234/);
n++;
q = await seq('eth_call', [{ to: A }, 'latest'], []);
assert.deepEqual(q.slice(0, 2), [503, 'robinhood-rpc,rpc,4663']);
n++;
q = await seq('eth_getLogs', [{ address: A, fromBlock: '0x1', toBlock: '0xffffff' }], [{ result: [] }]);
assert.equal(q[1], 'rpc');
n++;
console.log(n, 'relay checks passed');
