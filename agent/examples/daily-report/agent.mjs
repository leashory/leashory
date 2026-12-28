// An agent that buys a report from a paid service, again and again, until today's limit is used up. Then it waits for the next day.
// It has no limits of its own that matter: the vault refuses whatever the owner did not allow.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { LeashError } from '../../src/index.js';
import { open } from '../../src/setup.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problem = (message) => new LeashError('Service', message);

/**
 * `decide(offer, limits)` is the place for a judgement, for example by an AI model. It says whether the report is worth the price.
 * It can turn an offer down. It can't make the vault pay more than the leash allows.
 */
export function buyer({ leash, url, file, decide = () => true, log = () => {} }) {
  // The open order is written down before any money moves. After a crash the agent collects what it paid for, and doesn't pay twice.
  const load = () => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw problem(
        `The open order in ${file} can not be read. Look at it before you delete it: it may be paid.`
      );
    }
  };
  const save = (o) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.new', JSON.stringify(o));
    fs.renameSync(file + '.new', file);
  };
  const ask = async (order) => {
    const r = await fetch(url, {
      headers: order ? { 'x-leash-order': JSON.stringify(order) } : {},
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    }).catch(() => {
      throw problem('The service does not answer.');
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };

  async function offer() {
    const { status, body: o } = await ask();
    if (status !== 402) throw problem(`The service sent no offer (${status}).`);
    if (
      typeof o.order !== 'string' ||
      typeof o.price !== 'string' ||
      typeof o.payTo !== 'string' ||
      typeof o.claim !== 'string' ||
      !Number.isInteger(o.payBefore)
    )
      throw problem('The offer is incomplete.');
    if (o.chainId !== leash.net.chainId || o.asset !== leash.asset)
      throw problem(
        `The service wants ${String(o.asset).slice(0, 12)} on chain ${o.chainId}. This leash pays ${
          leash.asset
        } on chain ${leash.net.chainId}.`
      );
    return o;
  }

  async function collect(o) {
    for (let i = 0; ; i++) {
      const { status, body } = await ask(o).catch((e) => ({ status: 0, body: { error: e.message } }));
      if (status === 200) {
        fs.rmSync(file, { force: true });
        return { price: o.price, asset: o.asset, tx: o.tx, report: body };
      }
      if (i >= 4)
        throw problem(
          `Paid with ${o.tx}, but there is no report yet: ${String(body.error).slice(
            0,
            200
          )} The order is kept in ${file}.`
        );
      await sleep(500 * 2 ** i);
    }
  }

  /** Buys one report. Throws a LeashError; with `refused: true` the vault said no and nothing was paid. */
  async function buy() {
    let o = load();
    if (o && !o.tx) {
      const old = (await leash.history({ limit: 100 })).find((x) => x.ref === o.order);
      if (old) o.tx = old.tx;
    }
    if (o?.tx) {
      const s = await leash.status(o.tx);
      if (s.state === 'waiting')
        throw new LeashError('Pending', 'The last payment is still on its way.', { tx: o.tx });
      if (s.state === 'paid') {
        log('Collecting a report that was already paid.');
        save(o);
        return collect(o);
      }
    }
    // An order that never reached the chain is given up. Should its transaction still turn up, only one of the two counts: they share a nonce.
    o = await offer();
    const limits = await leash.limits(),
      c = await leash.check({ to: o.payTo, amount: o.price });
    if (!c.ok) throw new LeashError(c.reason, c.why, { refused: true, limits, offer: o });
    if (!(await decide(o, limits))) throw new LeashError('Declined', `Not worth ${o.price} ${o.asset}.`);
    save(o);
    try {
      o.tx = (await leash.pay({ to: o.payTo, amount: o.price, ref: o.order })).tx;
    } catch (e) {
      if (e.tx) {
        o.tx = e.tx;
        save(o);
      }
      if (e.refused) {
        fs.rmSync(file, { force: true });
        e.limits = limits;
        e.offer = o;
      }
      throw e;
    }
    save(o);
    return collect(o);
  }
  return { buy };
}

const WAIT = new Set(['Pending', 'Busy', 'Network', 'Service', 'FeeTooHigh']); // may be fine next time

async function main() {
  const e = process.env,
    once = process.argv.includes('once'),
    minutes = Number(e.EVERY_MINUTES || 60);
  if (!e.SERVICE_URL || !(minutes >= 1))
    throw new LeashError(
      'Setup',
      'Settings: SERVICE_URL, LEASHORY_VAULT, and if you like EVERY_MINUTES (1 or more).'
    );
  const leash = await open(),
    say = (s) => console.log(new Date().toISOString().slice(0, 19) + 'Z', s);
  const { buy } = buyer({
    leash,
    url: e.SERVICE_URL,
    file: e.ORDER_FILE || path.join(os.homedir(), '.leashory', 'daily-report.json'),
    log: say,
  });
  for (;;) {
    let next = minutes * 60000;
    try {
      const b = await buy();
      say(`Paid ${b.price} ${b.asset}: ${JSON.stringify(b.report)}`);
    } catch (x) {
      if (x.code === 'OverDaily' && x.limits) {
        next = Math.max(60000, Date.parse(x.limits.dayRestarts) - Date.now() + 5000);
        say(`Today's limit is used up. Going on at ${x.limits.dayRestarts}.`);
        if (once) process.exitCode = 2;
      } else if (WAIT.has(x.code) && !once) say(`${x.message} Trying again later.`);
      else throw x; // anything else needs a person: the leash ended, the vault is frozen, the service asks for something else
    }
    if (once) return;
    await sleep(next);
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href)
  main().catch((e) => {
    console.error(e.refused ? `Refused by the vault: ${e.code}. ${e.message}` : e.message);
    process.exitCode = e.refused ? 2 : 1;
  });
