// The rules alone, without a chain. node test/rules.mjs
import assert from 'node:assert/strict';
import { signals } from '../src/rules.js';
const Z = '0x' + '0'.repeat(40),
  A = '0x' + 'a'.repeat(40),
  S1 = '0x' + '1'.repeat(40),
  S2 = '0x' + '2'.repeat(40),
  now = 1_800_000_000,
  day = Math.floor(now / 86400);
let n = 0;
const ok = (t, f) => {
  f();
  n++;
  console.log('ok', t);
};
const L = (o = {}) => ({
    agent: A,
    asset: Z,
    perPayment: 10n,
    perDay: 100n,
    total: 1000n,
    spent: 0n,
    spentToday: 0n,
    day,
    expires: now + 9e6,
    revoked: false,
    recipients: [S1, S2],
    ...o,
  }),
  S = (o = {}, l = [L()]) => ({
    owner: A,
    pendingOwner: Z,
    offerEnds: 0,
    recovery: A,
    recoveryReadyAt: 0,
    guard: Z,
    frozen: false,
    eth: 10n ** 18n,
    usdg: 0n,
    leashes: l,
    ...o,
  }),
  P = (ago, to = S1, id = 1) => ({
    name: 'Paid',
    args: { id, to, amount: 1n },
    time: now - ago,
    tx: `${to[2]}-${ago}-${id}`,
  }),
  go = (log, s = S(), rules) => signals({ s, log, now, rules }),
  of = (r, c) => r.filter((x) => x.code === c);
ok('a leash cut down to zero does not stop the rules', () => {
  for (const l of [
    L({ perPayment: 0n, perDay: 0n, total: 0n }),
    L({ perPayment: 0n, perDay: 0n, total: 5n, spent: 5n }),
  ]) {
    const r = go([P(5)], S({}, [l, L({ spentToday: 90n })]));
    assert.equal(of(r, 'day').length, 1);
    assert.equal(of(r, 'day')[0].id, 2);
  }
});
ok('a new place is seen even when a known one was paid after it', () => {
  const r = of(go([P(9e4), P(60, S2), P(30)]), 'newplace');
  assert.equal(r.length, 1);
  assert.equal(r[0].to, S2);
  assert.ok(r[0].fresh);
  assert.equal(
    of(go([P(60, S2), { name: 'Unfrozen', args: {}, time: now - 40, tx: 'u' }, P(30)]), 'newplace').find(
      (x) => x.to === S2
    ).fresh,
    false
  );
});
ok('a burst an hour ago is still told, once, under one name', () => {
  const a = [3600, 3590, 3580, 3570, 3560].map((x) => P(x)),
    r = of(go(a), 'burst');
  assert.equal(r.length, 1);
  assert.equal(r[0].count, 5);
  assert.equal(r[0].at, now - 3560);
  const b = of(go([...a, P(3300), P(3200)]), 'burst');
  assert.equal(b.length, 1);
  assert.equal(b[0].key, r[0].key);
  assert.equal(b[0].count, 7);
});
ok('two separate bursts are two, slow payments are none', () => {
  const f = (t) => [40, 30, 20, 10, 0].map((x) => P(t + x));
  assert.equal(of(go([...f(9000), ...f(100)]), 'burst').length, 2);
  assert.equal(of(go([1500, 1200, 900, 600, 300, 0].map((x) => P(x))), 'burst').length, 0);
  assert.equal(of(go(f(90000)), 'burst').length, 0);
});
ok('payments from before the owner let go do not count', () =>
  assert.equal(
    of(
      go([P(50), P(40), P(30), { name: 'Unfrozen', args: {}, time: now - 20, tx: 'u' }, P(10), P(5)]),
      'burst'
    ).length,
    0
  )
);
console.log(n + ' checks passed');
