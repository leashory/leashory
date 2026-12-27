// leashory.xyz on Cloudflare Workers (see wrangler.jsonc): static files, plus a small read-only relay to Robinhood Chain at /rpc/mainnet.
// Some internet providers block the chain's own address. The relay forwards the reads below, for this site only. It can't send a payment and never sees a key.
// The chain's own node often turns Cloudflare away (429), but it is the only one that keeps the whole history. So other nodes answer the plain reads and the last minutes of a log, and old history is asked for a few times.
const MAIN = 'https://rpc.mainnet.chain.robinhood.com',
  NODE = 'https://robinhood-rpc.publicnode.com',
  SPARE = 'https://4663.rpc.thirdweb.com';
const ORDER = [NODE, MAIN, SPARE],
  ORDER_LOGS = [MAIN, MAIN, MAIN, MAIN],
  BUSY = /too many requests|rate limit|archive requests|personal token|block range|log response size/i;
const READS = {
  eth_chainId: 0,
  eth_blockNumber: 0,
  eth_gasPrice: 0,
  eth_call: 2,
  eth_estimateGas: 1,
  eth_getBalance: 2,
  eth_getBlockByNumber: 2,
  eth_getTransactionReceipt: 1,
  eth_getLogs: 1,
};
const MAX_BODY = 128 * 1024,
  MAX_BATCH = 24;
const answer = (b, status = 200) =>
  new Response(typeof b === 'string' ? b : JSON.stringify(b), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });

const span = (f) => parseInt(f.toBlock, 16) - parseInt(f.fromBlock, 16) + 1 || Infinity;
function clean(c) {
  if (
    !c ||
    typeof c !== 'object' ||
    typeof c.method !== 'string' ||
    !Object.hasOwn(READS, c.method) ||
    !Number.isSafeInteger(c.id)
  )
    return null;
  const params = c.params ?? [];
  if (!Array.isArray(params) || params.length > READS[c.method]) return null;
  if (c.method === 'eth_getLogs' && !/^0x[0-9a-f]{40}$/i.test(params[0]?.address)) return null; // the log of one contract, never the whole chain
  if (c.method === 'eth_getBlockByNumber' && params[1] !== false) return null;
  return { jsonrpc: '2.0', id: c.id, method: c.method, params };
}
async function read(request) {
  // stops at the limit instead of trusting content-length
  const r = request.body?.getReader(),
    parts = [];
  let n = 0;
  if (!r) return '';
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    n += value.length;
    if (n > MAX_BODY) {
      await r.cancel();
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return new TextDecoder().decode(all);
}
export async function relay(request, send = (u, o) => fetch(u, o), pause = 250) {
  if (request.method !== 'POST') return answer({ error: 'POST only' }, 405);
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return answer({ error: 'this relay only serves its own site' }, 403);
  const text = await read(request);
  if (text === null) return answer({ error: 'too large' }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return answer({ error: 'not JSON' }, 400);
  }
  if (!Array.isArray(body) || !body.length || body.length > MAX_BATCH)
    return answer({ error: `send 1 to ${MAX_BATCH} calls` }, 400);
  const calls = body.map(clean);
  if (calls.includes(null)) return answer({ error: 'call not allowed' }, 400);
  const out = JSON.stringify(calls),
    logs = calls.filter((c) => c.method === 'eth_getLogs'),
    order = logs.length
      ? logs.every((c) => span(c.params[0]) <= 1000)
        ? [SPARE, ...ORDER_LOGS]
        : ORDER_LOGS
      : ORDER;
  let before = '';
  for (const url of order) {
    if (url === before)
      await new Promise((r) => {
        setTimeout(r, pause * (1 + Math.random()));
      });
    before = url;
    try {
      const r = await send(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: out,
          signal: AbortSignal.timeout(8000),
        }),
        t = await r.text();
      if (!r.ok) continue;
      const j = JSON.parse(t);
      if (
        Array.isArray(j) &&
        j.length === calls.length &&
        !j.some((x) => x?.error && (x.error.code === 429 || BUSY.test(x.error.message)))
      )
        return answer(t); // a refusal by the contract is an answer too
    } catch {
      /* the next one */
    }
  }
  return answer({ error: 'the chain did not answer' }, 503);
}
export default {
  fetch: (request, env) =>
    new URL(request.url).pathname === '/rpc/mainnet' ? relay(request) : env.ASSETS.fetch(request),
};
