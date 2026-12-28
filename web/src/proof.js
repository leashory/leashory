import './address.js';
// "Try to break it": a throw-away vault in this page, attacked for real with the rules of the demo.
import { Demo, WHO, CAST } from './core/demo.js';
import { ETH, DAY } from './core/abi.js';
const $ = (s) => document.querySelector(s),
  E = (n) => BigInt(Math.round(n * 1e6)) * 10n ** 12n,
  list = $('#hits'),
  B = $('#run');
export function attacks() {
  const D = new Demo({ getItem: () => null, setItem() {} });
  D.empty();
  const key = D.addKey(),
    thief = D.addKey(),
    O = WHO.owner,
    A = CAST.scout;
  D.model(O, key);
  const m = D.m,
    one = (fn, from, ...a) => m.tx(fn, from, ...a),
    sig = (from, fn, action, args, k = key) => {
      const p = { fn, args, sign: [[action, args, k]] },
        s = D.signAll(p);
      return one(fn, from, ...D.args(p, s));
    };
  one('deposit', O, ETH, E(0.05));
  const t = {
    agent: A,
    asset: ETH,
    perPayment: E(0.002),
    perDay: E(0.005),
    total: E(0.02),
    expires: D.now() + 30 * DAY,
  };
  sig(O, 'newLeash', 'NEW_LEASH', [t, [CAST.data]]);
  sig(O, 'setRecovery', 'SET_RECOVERY', [WHO.backup]);
  let old;
  const pay = (to, n) => () => one('pay', A, 1, to, E(n));
  return {
    m,
    list: [
      ['The agent pays the data shop 0.002 ETH', pay(CAST.data, 0.002), null],
      ['The agent pays a stranger', pay(CAST.stranger, 0.001), 'NotAllowed'],
      ['The agent pays more than one payment may be', pay(CAST.data, 0.003), 'OverPayment'],
      [
        'The agent keeps paying until the day is used up',
        () => {
          pay(CAST.data, 0.002)();
          pay(CAST.data, 0.001)();
          pay(CAST.data, 0.001)();
        },
        'OverDaily',
      ],
      [
        'A stolen wallet takes the money out alone',
        () => sig(O, 'withdraw', 'WITHDRAW', [ETH, CAST.stranger, E(0.01)], thief),
        'BadSignature',
      ],
      [
        'A stolen wallet raises the limits alone',
        () => sig(O, 'changeLeash', 'CHANGE_LEASH', [1, { ...t, perDay: E(0.02) }, [CAST.stranger]], thief),
        'BadSignature',
      ],
      [
        'A stolen quantum-safe key takes the money out alone',
        () => sig(CAST.stranger, 'withdraw', 'WITHDRAW', [ETH, CAST.stranger, E(0.01)]),
        'NotOwner',
      ],
      [
        'The agent pays while the vault is frozen',
        () => {
          one('freeze', O);
          pay(CAST.data, 0.001)();
        },
        'IsFrozen',
      ],
      [
        'A stolen wallet ends the freeze alone',
        () => sig(O, 'unfreeze', 'UNFREEZE', [], thief),
        'BadSignature',
      ],
      [
        'An old signature is used a second time',
        () => {
          const p = { fn: 'unfreeze', args: [], sign: [['UNFREEZE', []]] };
          old = D.args(p, D.signAll(p));
          one('unfreeze', O, ...old);
          one('freeze', O);
          one('unfreeze', O, ...old);
        },
        'BadSignature',
      ],
      [
        'The backup address finishes before 14 days are over',
        () => {
          const a = [WHO.backup, thief],
            p = { fn: 'startRecovery', args: [thief], sign: [['RECOVER_KEY', a, thief]] };
          one('startRecovery', WHO.backup, ...D.args(p, D.signAll(p)));
          D.skew += 13 * DAY;
          one('finishRecovery', WHO.backup);
        },
        'TooEarly',
      ],
      [
        'The agent pays after the leash was ended',
        () => {
          one('cancelRecovery', O);
          sig(O, 'unfreeze', 'UNFREEZE', []);
          one('revoke', O, 1);
          pay(CAST.data, 0.001)();
        },
        'IsRevoked',
      ],
    ],
  };
}
const row = (t, w, c) => {
  const li = document.createElement('li'),
    s = document.createElement('span'),
    b = document.createElement('b');
  s.textContent = t;
  b.textContent = w;
  if (c) li.className = c;
  li.append(s, b);
  return li;
};
const names = attacks().list.map((x) => x[0]);
list.replaceChildren(...names.map((t) => row(t, 'not run yet')));
B.onclick = async () => {
  B.disabled = true;
  $('#sum').textContent = 'Running.';
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches,
    { m, list: L } = attacks();
  list.replaceChildren(...names.map((t) => row(t, 'waiting')));
  let held = 0,
    wrong = 0;
  await new Promise((r) => setTimeout(r, 60));
  for (const [i, [t, f, want]] of L.entries()) {
    let got = null;
    try {
      f();
    } catch (e) {
      got = e.reason || 'error';
    }
    const good = got === want;
    if (!good) wrong++;
    else if (want) held++;
    list.children[i].replaceWith(
      row(t, got ? 'Refused: ' + got : 'Paid', good ? (got ? 'held' : 'paid') : 'bad')
    );
    await new Promise((r) => setTimeout(r, calm ? 0 : 220));
  }
  $('#sum').textContent = wrong
    ? `${wrong} did not go as expected. Please tell us.`
    : `${held} attacks refused. Only the honest payments went through: ${
        Number(m.s.leashes[0].spent / 10n ** 12n) / 1e6
      } ETH.`;
  B.disabled = false;
  B.textContent = 'Run them again';
};

// "Follow the money": the same run, read again by this browser. A step counts only if the chain says the same as this page.
const real = $('#run-real');
if (real)
  (async () => {
    const { ask, read, money } = await import('./core/run.js'),
      li = [...real.querySelectorAll('.run li')],
      steps = li.map((e) => ({ id: e.firstChild.textContent, tx: e.dataset.tx })),
      live = $('#live'),
      was = live.textContent,
      { vault, usdg } = real.dataset;
    live.textContent = 'Asking Robinhood Chain.';
    for (const u of __CFG__.mainnet.rpc)
      try {
        const r = await fetch(u, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(ask(steps, vault, usdg)),
            signal: AbortSignal.timeout(12000),
          }),
          out = read(await r.json(), steps, vault);
        let good = 0;
        out.rows.forEach((x, i) => {
          const e = li[i],
            ok =
              x.ok === !('held' in e.dataset) &&
              (!x.kind || e.children[1].textContent.startsWith(money(x.amount, x.asset)));
          e.classList.add(ok ? 'seen' : 'off');
          if (ok) good++;
        });
        for (const e of real.querySelectorAll('[data-sum]')) {
          const [a, k] = e.dataset.sum.split('.');
          e.textContent = money(out.sum[a][k], a);
        }
        live.textContent =
          good === li.length
            ? `Your browser just read all ${good} transactions from Robinhood Chain. They match this page.`
            : `${li.length - good} of ${li.length} transactions do not match this page. Please tell us.`;
        return;
      } catch {
        /* the next one */
      }
    live.textContent = 'The chain did not answer just now. ' + was;
  })();
