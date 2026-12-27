// Settings come from environment variables. The key comes from a file, so it never has to stand in a config file that gets shared.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Wallet } from 'ethers';
import { Leash, LeashError, NETWORKS } from './index.js';
import { Watch } from './watch.js';
export const keyFile = (e = process.env) =>
    e.LEASHORY_KEY_FILE || path.join(os.homedir(), '.leashory', 'agent.key'),
  guardFile = (e = process.env) =>
    e.LEASHORY_GUARD_KEY_FILE || path.join(os.homedir(), '.leashory', 'guard.key');
export function newKey(file = keyFile()) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const w = Wallet.createRandom();
  try {
    fs.writeFileSync(file, w.privateKey + '\n', { mode: 0o600, flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST')
      throw new LeashError('Setup', `There is already a key at ${file}. It was not touched.`);
    throw e;
  }
  return { address: w.address, file };
}
export function readKey(file = keyFile(), what = 'agent') {
  let t;
  try {
    t = fs.readFileSync(file, 'utf8').trim();
  } catch {
    throw new LeashError(
      'Setup',
      `No ${what} key at ${file}. Make one with: leashory ${what === 'guard' ? 'guard-key' : 'new-key'}`
    );
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(t))
    throw new LeashError('Setup', `The file ${file} does not hold a private key.`);
  return t;
}
const chainOf = (e) =>
  e.LEASHORY_FACTORY
    ? {
        chainId: Number(e.LEASHORY_CHAIN_ID || 4663),
        name: e.LEASHORY_CHAIN_NAME || 'the chosen chain',
        rpc: [e.LEASHORY_RPC || ''],
        explorer: null,
        factory: e.LEASHORY_FACTORY,
        block: Number(e.LEASHORY_FROM_BLOCK || 0),
      }
    : { ...NETWORKS.mainnet, ...(e.LEASHORY_RPC ? { rpc: [e.LEASHORY_RPC] } : {}) };
export function open(e = process.env) {
  return Leash.open({
    network: chainOf(e),
    vault: e.LEASHORY_VAULT,
    leash: e.LEASHORY_LEASH,
    key: readKey(keyFile(e)),
    ...(e.LEASHORY_MAX_FEE ? { maxFee: e.LEASHORY_MAX_FEE } : {}),
  });
}
const whole = (v, name, lo, hi) => {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi)
    throw new LeashError('Setup', `${name} must be a whole number from ${lo} to ${hi}.`);
  return n;
};
/** Settings of the watcher. It only needs the guard key if it should freeze. */
export function watcher(e = process.env) {
  const freezeOn = (e.LEASHORY_FREEZE_ON || '')
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
    hook = e.LEASHORY_WEBHOOK || null;
  if (hook) {
    let u;
    try {
      u = new URL(hook);
    } catch {
      throw new LeashError('Setup', 'LEASHORY_WEBHOOK is not a web address.');
    }
    if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname))
      throw new LeashError('Setup', 'LEASHORY_WEBHOOK must start with https.');
  }
  const rules = Object.fromEntries(
    [
      ['burst', whole(e.LEASHORY_BURST, 'LEASHORY_BURST', 2, 1000)],
      ['minutes', whole(e.LEASHORY_BURST_MINUTES, 'LEASHORY_BURST_MINUTES', 1, 1440)],
      ['day', whole(e.LEASHORY_DAY_PERCENT, 'LEASHORY_DAY_PERCENT', 1, 100)],
    ].filter(([, v]) => v !== undefined)
  );
  return {
    every: whole(e.LEASHORY_EVERY, 'LEASHORY_EVERY', 2, 3600) ?? 15,
    hook,
    open: () =>
      Watch.open({
        network: chainOf(e),
        vault: e.LEASHORY_VAULT,
        rules,
        freezeOn,
        key: freezeOn.length ? readKey(guardFile(e), 'guard') : undefined,
      }),
  };
}
