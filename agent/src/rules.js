// What deserves a look in a vault, worked out from its state and its log. No network here: the watcher and the vault app both use it.
const ZERO = '0x0000000000000000000000000000000000000000',
  DAY = 86400;
export const DEFAULTS = { burst: 5, minutes: 10, day: 80, total: 90, ends: 3 };
/** Signals a guard may answer with a freeze. All of them are about payments, the only thing a freeze stops. */
export const FREEZABLE = ['burst', 'day', 'total', 'newplace'];
/**
 * s: { owner, pendingOwner, offerEnds, recovery, recoveryReadyAt, guard, frozen, eth, usdg, leashes: [{ agent, asset, perPayment, perDay, total, spent, spentToday, day, expires, revoked, recipients }] }
 * log: [{ name, args, time, tx }], oldest first. now: seconds.
 * Gives [{ code, level: 'act' | 'look' | 'note', key, fresh, id?, ...facts }]. `key` stays the same while nothing new happens.
 * `at` = when it last happened, for a burst and a new place.
 * `fresh` = the leash has paid since the owner last let the agents go, so a freeze would not just undo the owner's decision.
 */
export function signals({ s, log, now, rules = {} }) {
  const R = { ...DEFAULTS, ...rules },
    out = [],
    add = (code, level, key, more = {}) =>
      out.push({ code, level, key: code + ':' + key, fresh: false, ...more }),
    today = Math.floor(now / DAY),
    free = log.findLastIndex((x) => x.name === 'Unfrozen');
  if (s.recoveryReadyAt)
    add('recovery', 'act', s.recoveryReadyAt, { by: s.recovery, readyAt: s.recoveryReadyAt });
  if (s.pendingOwner !== ZERO && now < s.offerEnds)
    add('offer', 'act', s.pendingOwner + s.offerEnds, { to: s.pendingOwner, ends: s.offerEnds });
  s.leashes.forEach((l, i) => {
    const id = i + 1;
    if (l.revoked || now >= Number(l.expires)) return;
    const paid = log
        .map((x, n) => ({ ...x, n }))
        .filter((x) => x.name === 'Paid' && Number(x.args.id) === id),
      fresh = !!paid.length && paid.at(-1).n > free,
      put = (code, level, key, more) =>
        add(code, level, `${id}:${key}`, { id, agent: l.agent, asset: l.asset, fresh, ...more });
    // every burst of the last day, not only one that is still going on. Bursts that touch are one, named after its first payment.
    const since = paid.filter((x) => x.n > free),
      runs = [];
    since.forEach((x, k) => {
      let j = k;
      while (j > 0 && x.time - since[j - 1].time < R.minutes * 60) j--;
      const count = k - j + 1,
        r = runs.at(-1);
      if (count < R.burst) return;
      if (r && j <= r.end) {
        r.end = k;
        r.count = Math.max(r.count, count);
      } else runs.push({ from: j, end: k, count });
    });
    for (const r of runs)
      if (since[r.end].time > now - DAY)
        put('burst', 'act', since[r.from].tx || since[r.from].time, {
          count: r.count,
          minutes: R.minutes,
          at: since[r.end].time,
        });
    const spent = Number(l.day) === today ? l.spentToday : 0n,
      held = l.asset === ZERO ? s.eth : s.usdg,
      left = l.perDay > spent ? l.perDay - spent : 0n,
      all = l.total > l.spent ? l.total - l.spent : 0n;
    if (l.perDay > 0n && spent * 100n >= l.perDay * BigInt(R.day))
      put('day', 'look', today, { percent: Number((spent * 100n) / l.perDay) });
    if (l.total > 0n && l.spent * 100n >= l.total * BigInt(R.total))
      put('total', 'look', l.total, { percent: Number((l.spent * 100n) / l.total) });
    const known = new Set();
    for (const x of paid) {
      const to = x.args.to.toLowerCase();
      if (!known.has(to) && x.time > now - DAY)
        put('newplace', 'note', to, {
          to: x.args.to,
          amount: x.args.amount,
          tx: x.tx,
          at: x.time,
          fresh: x.n > free,
        });
      known.add(to);
    }
    if (Number(l.expires) - now < R.ends * DAY) put('ends', 'note', l.expires, { at: Number(l.expires) });
    if (held < (left < all ? left : all)) put('low', 'look', today, { held });
  });
  // done with the owner's keys in the last day: fine if it was you
  const OWN = {
    Withdrawn: 'out',
    LeashSet: 'set',
    KeyChanged: 'key',
    RecoverySet: 'backup',
    GuardSet: 'guard',
    OwnerChanged: 'owner',
    Unfrozen: 'go',
  };
  for (const x of log)
    if (OWN[x.name] && x.time > now - DAY)
      add(
        'did',
        x.name === 'KeyChanged' || x.name === 'OwnerChanged' ? 'act' : 'note',
        `${x.name}:${x.tx || x.time}`,
        { what: OWN[x.name], args: x.args, time: x.time, tx: x.tx }
      );
  if (s.recovery === ZERO) add('nobackup', 'look', s.owner);
  return out;
}
