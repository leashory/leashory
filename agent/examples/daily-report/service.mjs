// A small paid service: it sells a report about the state of the chain. It answers "402 Payment Required" with an offer, looks
// for the payment on the chain by itself, and only then hands over the report. It keeps no list of orders and holds no key.
import http from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Interface, ZeroAddress, encodeBytes32String, getAddress } from 'ethers';
import { NETWORKS, Rpc, text, units } from '../../src/index.js';

const vaultI = new Interface([
  'event Paid(uint256 indexed id,address indexed to,address indexed asset,uint256 amount,bytes32 memo)',
  'function usdg() view returns (address)',
]);
const factoryI = new Interface([
  'function isVault(address) view returns (bool)',
  'function usdg() view returns (address)',
]);
const OFFER_SECONDS = 600; // how long an offer can be paid
const PAY_GAS = 62000n; // what one payment from a vault needs

/** `secret` signs the offers. Keep it the same after a restart, or offers that were already paid can't be collected any more. */
export async function service({ network = NETWORKS.mainnet, payTo, asset = 'USDG', price, secret }) {
  const rpc = new Rpc(network.rpc),
    eth = asset === 'ETH',
    dec = eth ? 18 : 6,
    shop = getAddress(payTo);
  if (!['ETH', 'USDG'].includes(asset)) throw new Error('The asset is ETH or USDG.');
  if (!units(price, dec)) throw new Error('The price is zero.');
  if (!secret || secret.length < 32) throw new Error('The secret needs at least 32 characters.');
  const token = eth ? ZeroAddress : await rpc.read(factoryI, network.factory, 'usdg');
  const block = async (n) => rpc.call('eth_getBlockByNumber', [n, false]);
  // The claim proves that an offer is ours and unchanged. Only the buyer gets it: the order number itself is public once it is paid.
  const claimOf = (o) =>
    createHmac('sha256', secret)
      .update([o.order, o.price, o.asset, o.payTo, o.payBefore].join('|'))
      .digest('hex');

  async function offer() {
    const o = {
      order: 'R-' + randomBytes(12).toString('hex'),
      price: text(units(price, dec), dec),
      asset,
      payTo: shop,
      chainId: network.chainId,
      payBefore: Number((await block('latest')).timestamp) + OFFER_SECONDS,
    };
    return { ...o, claim: claimOf(o) };
  }

  /** The block of the payment, or a sentence that says what is wrong with it. */
  async function paid(o, tx) {
    const r = await rpc.call('eth_getTransactionReceipt', [tx]);
    if (!r) return 'That transaction is not on the chain yet.';
    if (r.status !== '0x1') return 'That transaction failed.';
    for (const log of r.logs) {
      let e = null;
      try {
        e = vaultI.parseLog(log);
      } catch {
        /* not a payment */
      }
      if (e?.name !== 'Paid' || e.args.to !== shop || e.args.asset !== token) continue;
      if (e.args.memo !== encodeBytes32String(o.order) || e.args.amount < units(o.price, dec)) continue;
      // Anyone can write a contract that says "Paid". Only a vault of the factory moved real money.
      if (!(await rpc.read(factoryI, network.factory, 'isVault', [log.address]))) continue;
      const b = await block(r.blockNumber);
      return Number(b.timestamp) > o.payBefore ? 'This offer was paid too late.' : b;
    }
    return 'That transaction does not pay for this order.';
  }

  /** Made from the block of the payment. So the same order always gives the same report, and asking twice is no way to get a second one. */
  async function report(b) {
    const n = Number(b.number),
      back = Math.min(100, n),
      old = await block('0x' + (n - back).toString(16)),
      fee = BigInt(b.baseFeePerGas || 0),
      s = Number(b.timestamp) - Number(old.timestamp);
    return {
      chain: network.name,
      block: n,
      time: new Date(Number(b.timestamp) * 1000).toISOString(),
      baseFeeGwei: text(fee, 9),
      secondsPerBlock: back ? Number((s / back).toFixed(3)) : null,
      feeForOnePaymentEth: text(fee * PAY_GAS, 18),
    };
  }

  const server = http.createServer(async (req, res) => {
    const say = (code, body) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://service');
      if (req.method !== 'GET' || url.pathname !== '/report')
        return say(404, { error: 'There is only GET /report.' });
      const h = req.headers['x-leash-order'];
      if (!h) return say(402, await offer());
      let o, tx;
      try {
        ({ tx, ...o } = JSON.parse(h));
      } catch {
        return say(400, { error: 'The order can not be read.' });
      }
      const want = Buffer.from(claimOf(o)),
        got = Buffer.from(String(o.claim));
      if (want.length !== got.length || !timingSafeEqual(want, got))
        return say(403, { error: 'This is not an offer of ours.' });
      if (!/^0x[0-9a-f]{64}$/i.test(tx)) return say(400, { error: 'The transaction is missing.' });
      const p = await paid(o, tx);
      return typeof p === 'string' ? say(402, { error: p }) : say(200, await report(p));
    } catch {
      return say(503, {
        error: 'The chain can not be reached. Your payment is not lost: ask again with the same order.',
      });
    }
  });
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const e = process.env,
    port = Number(e.PORT || 8402);
  try {
    (
      await service({
        payTo: e.PAY_TO || '',
        asset: e.ASSET || 'USDG',
        price: e.PRICE || '0.05',
        secret: e.SERVICE_SECRET,
      })
    ).listen(port, '127.0.0.1', () => console.log(`Selling reports at http://127.0.0.1:${port}/report`));
  } catch (x) {
    console.error(x.message + ' Settings: PAY_TO, PRICE, ASSET, SERVICE_SECRET, PORT.');
    process.exitCode = 1;
  }
}
