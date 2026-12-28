import './address.js';
import { ETH, DAY, REASONS, vaultI } from './core/abi.js';
import { Demo, WHO, CAST } from './core/demo.js';
import { Chain, NET, wallets } from './core/chain.js';
import * as keys from './core/keys.js';
import { practice } from './practice.js';
import { signals } from '../../agent/src/rules.js';
import {
  fmt,
  dec,
  sym,
  money,
  exact,
  plain,
  amount,
  address,
  short,
  same,
  day,
  clock,
  span,
  reach,
  refText,
  csv,
} from './core/util.js';
import { hexlify, randomBytes } from 'ethers';

const $ = (s) => document.querySelector(s),
  demo = new URLSearchParams(location.search).has('demo');
const E = demo ? new Demo(localStorage) : new Chain();
let sky = null,
  tab = 'leashes',
  open = null,
  sel = 0,
  draft = null,
  tried = null,
  busy = false;
/** h('tag.class', props?, ...children): text is always set as text, never as HTML. */
function h(t, ...a) {
  const [n, ...c] = t.split('.'),
    e = document.createElement(n || 'div');
  if (c.length) e.className = c.join(' ');
  if (a[0] && a[0].constructor === Object)
    for (const [k, v] of Object.entries(a.shift())) {
      if (k.startsWith('on'))
        e[k] = (ev) => {
          v(ev);
        }; /* never hand back false: the browser would cancel the key or click */
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
  e.append(...a.flat(9).filter((x) => x != null && x !== false));
  return e;
}
const btn = (t, onclick, cls = '', p = {}) => h('button.btn' + cls, { type: 'button', onclick, ...p }, t),
  lnk = (t, onclick, p = {}) => h('button.lnk', { type: 'button', onclick, ...p }, t);
const name = (a) => E.names[a] || short(a),
  who = (a) => (E.names[a] ? [h('b', E.names[a]), h('span.addr.dim.sm', short(a))] : [h('span.addr', a)]);
const isOwner = () => !!E.s && same(E.me, E.s.owner),
  isGuard = () => !!E.s && E.s.guard !== ETH && same(E.me, E.s.guard),
  leash = () => E.s?.leashes[sel],
  title = (i) => (E.s.leashes[i] ? name(E.s.leashes[i].agent) : ''),
  eod = () => (Math.floor(E.now() / DAY) + 1) * DAY;
let tt;
const toast = (m) => {
  const t = $('#toast');
  t.textContent = m;
  t.classList.add('on');
  clearTimeout(tt);
  tt = setTimeout(() => t.classList.remove('on'), 4200);
};
const cord = (part, off) => {
  const i = h('i');
  i.style.width = `calc((100% - 8px) * ${part})`;
  return h('.cord' + (off || !part ? '.off' : ''), { 'aria-hidden': 'true' }, i, h('b'));
};
const WHY = {
  IsFrozen: ['Frozen', 'No agent can pay.'],
  IsRevoked: ['Ended for good', 'It can never pay from this leash again.'],
  Ended: ['Ended', 'This leash passed its end date.'],
  NoRecipients: ['No places', 'There is nobody left it may pay.'],
  OverTotal: ['Used up', 'The total is used up.'],
  OverDaily: ['Done for today', 'Today’s limit is used up.'],
  NotEnough: ['Empty', 'The vault is empty.'],
};

/* ---------- the falcon ---------- */
function drawSky() {
  const s = E.s,
    o = $('#out'),
    f = $('#freeze'),
    l = leash();
  if (!s || !l) {
    o.replaceChildren(
      h('.big', s ? (s.frozen ? 'Frozen' : 'No leash yet') : 'Leashory'),
      h('p', s ? 'The falcon stays on the hand until you set a leash.' : 'Let it hunt. Hold the leash.')
    );
    sky?.set(0, true);
  } else {
    const R = reach(s, l, E.now()),
      n = s.leashes.length,
      go = (d) => () => {
        sel = (sel + d + n) % n;
        if (open !== null) open = sel;
        tried = null;
        render();
      };
    o.replaceChildren(
      ...[
        h(
          '.nm',
          n > 1 && h('button', { type: 'button', 'aria-label': 'Previous leash', onclick: go(-1) }, '‹'),
          title(sel),
          n > 1 && h('button', { type: 'button', 'aria-label': 'Next leash', onclick: go(1) }, '›')
        ),
        R.why ? h('.big', WHY[R.why][0]) : h('.big', fmt(R.left, dec(l.asset)), h('small', sym(l.asset))),
        h('p', R.why ? WHY[R.why][1] : `left today, of ${money(l.perDay, l.asset)}`),
        (!R.why || R.why === 'OverDaily') &&
          h('p.day', `The day starts again in ${span(eod() - E.now())}, at 00:00 UTC.`),
      ].filter(Boolean)
    );
    sky?.set(R.part, !!R.why);
    $('#gl').setAttribute(
      'aria-label',
      R.why
        ? `The falcon sits on the hand. ${WHY[R.why][1]}`
        : `The falcon flies on ${Math.round(R.part * 100)} percent of its cord.`
    );
  }
  document.body.classList.toggle('open', !!s);
  const mine = isOwner(),
    byKey = !!s && !mine && E.hasKey();
  f.hidden = !s || !(mine || byKey || isGuard()) || (s.frozen && !mine);
  if (s) {
    f.textContent = s.frozen ? 'Let them pay again' : 'Freeze';
    f.classList.toggle('on', s.frozen);
    f.disabled = busy;
    f.onclick = s.frozen ? unfreeze : freeze;
  }
}
const freeze = () =>
  isOwner() || isGuard()
    ? quick({ fn: 'freeze', args: [] }, 'Frozen. No agent can pay.')
    : approve({
        title: 'Freeze with the key',
        rows: [['What happens', 'Every agent payment stops']],
        plan: { fn: 'freezeWithKey', args: [], sign: [['FREEZE', []]] },
        done: 'Frozen. No agent can pay.',
      });
const unfreeze = () =>
  approve({
    title: 'Let the agents pay again',
    rows: [
      [
        'Can pay again',
        E.s.leashes
          .filter((l) => !l.revoked && l.expires > E.now())
          .map((l) => name(l.agent))
          .join(', ') || 'No leash is running',
      ],
    ],
    plan: { fn: 'unfreeze', args: [], sign: [['UNFREEZE', []]] },
    done: 'The agents can pay again.',
  });
async function quick(plan, done) {
  if (busy) return;
  busy = true;
  drawSky();
  try {
    await E.send(plan, null, toast);
    toast(done);
  } catch (e) {
    toast(e.message);
  }
  busy = false;
  render();
}

/* ---------- approval: one key, or two halves of a clasp ---------- */
// Pictures from art/make.mjs. The right ring lies over the left one until both keys have signed, then its back half drops behind: the rings are linked.
const clasp = () =>
  h(
    '.clasp',
    { 'aria-hidden': 'true' },
    [
      ['r', '/img/clasp-r.webp'],
      ['l', '/img/clasp-l.webp'],
      ['r', '/img/clasp-r-front.webp'],
      ['r top', '/img/clasp-r.webp'],
    ].map(([c, src]) => h('img', { class: c, src, alt: '', width: 315, height: 50 }))
  );
function approve({ title: t, rows, plan, done, warn, after }) {
  const d = $('#sheet'),
    two = !!plan.sign?.length,
    err = h('p.err', { role: 'alert' }),
    c = clasp(),
    need = [...new Set((plan.sign || []).map((x) => x[2] || E.s.keyHash))],
    pass = {};
  let signed = null,
    working = false;
  const say = (m) => {
      state.textContent = m;
    },
    state = h('p.dim.sm', { role: 'status' }),
    k1 = h('.key'),
    k2 = h('.key');
  const run = async (b, f) => {
    if (working) return;
    working = true;
    b.disabled = true;
    err.textContent = '';
    try {
      await f();
    } catch (e) {
      err.textContent = e.message;
    }
    working = false;
    b.disabled = false;
  };
  const finish = async (b) =>
    run(b, async () => {
      say(demo ? '' : 'Checking with the chain.');
      try {
        await E.send(plan, signed, say);
      } catch (e) {
        say('');
        if (e.reason === 'BadSignature' || e.reason === 'Late') {
          signed = null;
          c.classList.remove('a');
          draw();
        }
        throw e;
      }
      c.classList.add('b');
      after?.();
      await new Promise((r) => setTimeout(r, two ? 1100 : 0));
      d.close();
      toast(done);
      render();
    });
  const draw = () => {
    if (two) {
      k1.replaceChildren(
        h(
          'b',
          signed
            ? 'Quantum-safe key: signed'
            : need.length > 1
            ? 'First: both quantum-safe keys'
            : 'First: the quantum-safe key'
        )
      );
      if (!signed) {
        const go = btn(demo ? 'Sign with the key' : 'Sign', () =>
          run(go, async () => {
            await new Promise((r) => setTimeout(r, 30));
            signed = await E.sign(plan, pass);
            c.classList.add('a');
            draw();
            k2.querySelector('button').focus();
          })
        );
        if (demo) k1.append(h('p.dim', 'In the live vault this asks for the password of your key.'));
        else
          for (const x of need)
            k1.append(
              h(
                'label.f',
                E.key(x) ? `Password of “${E.key(x).name}”` : 'This browser does not hold the key',
                h('input', {
                  type: 'password',
                  autocomplete: 'off',
                  disabled: !E.key(x),
                  oninput: (e) => {
                    pass[x] = e.target.value;
                  },
                  onkeydown: (e) => {
                    if (e.key === 'Enter') go.click();
                  },
                })
              )
            );
        k1.append(go);
      }
    }
    k2.className = 'key' + (two && !signed ? ' wait' : '');
    const b = btn(two ? 'Confirm with the wallet' : 'Confirm', () => finish(b), '', {
      disabled: two && !signed,
    });
    k2.replaceChildren(
      h('b', two ? 'Then: the wallet' : 'The wallet alone is enough'),
      h(
        'p.dim',
        two
          ? 'Neither key can do this without the other.'
          : 'Making a leash tighter never needs the second key.'
      ),
      b
    );
  };
  draw();
  d.replaceChildren(
    h(
      '.sh',
      h('h2', { id: 'sheet-t' }, t),
      two && c,
      h(
        'dl.kv',
        rows.map(([a, b]) => [h('dt', a), h('dd', b)])
      ),
      warn && h('.res.no', warn),
      h('div', two && k1, k2),
      err,
      state,
      h(
        '.row',
        lnk('Cancel', () => {
          if (!working) d.close();
        })
      )
    )
  );
  d.oncancel = (e) => {
    if (working) e.preventDefault();
  };
  d.onclose = () => {
    d.replaceChildren();
    render();
  };
  d.showModal();
  d.scrollTop = 0;
}

/* ---------- panel ---------- */
const TABS = [
  ['leashes', 'Leashes'],
  ['money', 'Money'],
  ['keys', 'Keys'],
  ['watch', 'Watch'],
  ['history', 'History'],
];
function render(keep) {
  if (busy && keep) return; // someone is answering the wallet: leave the words and the locked button where they are
  const p = $('#panel'),
    y = p.scrollTop;
  if (E.s && sel >= E.s.leashes.length) sel = Math.max(0, E.s.leashes.length - 1);
  if (open !== null && !E.s?.leashes[open]) open = null;
  drawSky();
  drawWho();
  drawNotes();
  $('#tabs').replaceChildren(
    ...(E.s
      ? TABS.map(([k, t]) =>
          h(
            'button',
            {
              type: 'button',
              'aria-current': tab === k && 'page',
              onclick: () => {
                tab = k;
                open = draft = tried = null;
                render();
                top();
              },
            },
            t,
            k === 'watch' &&
              need() > 0 &&
              h('b.n', { 'aria-label': `, ${need()} to look at` }, String(need()))
          )
        )
      : [])
  );
  $('#tabs').hidden = !E.s;
  if (keep && $('#view').contains(document.activeElement)) return;
  const F = () => [...$('#view').querySelectorAll('button,input,select,summary')],
    at = F().indexOf(document.activeElement),
    L = (e) => e?.textContent + '|' + (e?.closest('label')?.textContent || ''),
    n0 = L(document.activeElement),
    c0 = at < 0 ? null : document.activeElement.selectionStart,
    c1 = at < 0 ? null : document.activeElement.selectionEnd;
  const v = !E.s
    ? setup()
    : draft
    ? wizard()
    : tab === 'leashes'
    ? open === null
      ? list()
      : detail()
    : tab === 'money'
    ? moneyView()
    : tab === 'keys'
    ? keysView()
    : tab === 'watch'
    ? watchView()
    : history();
  $('#view').replaceChildren(...[v].flat(9).filter(Boolean));
  p.scrollTop = y;
  if (at >= 0 && L(F()[at]) === n0) {
    F()[at].focus({ preventScroll: true });
    if (c0 != null)
      try {
        F()[at].setSelectionRange(c0, c1);
      } catch {
        /* a kind of field without a caret */
      }
  } // a redraw keeps the keyboard where it was
}
function top() {
  $('#panel').scrollTop = 0;
  if (innerWidth <= 920) $('#view').scrollIntoView({ block: 'start' });
  const t = $('#view h2');
  if (t) {
    t.tabIndex = -1;
    t.focus({ preventScroll: true });
  }
}
const go = (f, up) => () => {
  f();
  render();
  top();
  if (up) scrollTo(0, 0);
};

function drawWho() {
  const w = $('#who');
  if (demo) return w.replaceChildren(h('b', 'Demo'));
  if (!NET.contracts) return w.replaceChildren();
  w.replaceChildren(
    E.me ? h('span.addr', short(E.me)) : '',
    E.me
      ? lnk('Disconnect', () => {
          E.disconnect();
          render();
        })
      : ''
  );
}
function drawNotes() {
  const o = [],
    s = E.s;
  if (demo) {
    const roles = [
      [WHO.owner, 'owner wallet'],
      [WHO.backup, 'backup wallet'],
      [WHO.guard, 'guard'],
      [WHO.spare, 'another wallet'],
    ];
    o.push(
      h(
        '.demo',
        h('span', h('b', 'Demo.'), ' No wallet, no real money.'),
        h('span.sp'),
        s &&
          h(
            'label',
            'Act as ',
            h(
              'select',
              {
                'aria-label': 'Act as',
                onchange: (e) => {
                  E.me = e.target.value;
                  E.save();
                  render();
                },
              },
              roles.map(([a, t]) => h('option', { value: a, selected: same(a, E.me) }, t))
            )
          ),
        s &&
          lnk('Next day', () => {
            E.skip(eod() - E.now() + 60);
            tried = null;
            toast(`It is now ${day(E.now())}.`);
            render();
          }),
        s?.recoveryReadyAt
          ? lnk('Skip 14 days', () => {
              E.skip(14 * DAY);
              render();
            })
          : null,
        s &&
          lnk(
            'Open one yourself',
            go(() => {
              E.empty();
              open = draft = null;
              tab = 'leashes';
            }, 1)
          ),
        lnk(
          s ? 'Start over' : 'Use a ready vault',
          go(() => {
            E.fill();
            open = draft = null;
            sel = 0;
            tab = 'leashes';
          }, 1)
        )
      )
    );
  } else if (__PRACTICE__) o.push(practice({ E, h, lnk, toast, render }));
  else if (NET.contracts)
    o.push(
      h(
        '.alert.cool',
        h('b', 'Not audited'),
        'No outside expert has checked these contracts. Only put in what you can afford to lose.'
      )
    );
  if (s?.recoveryReadyAt) {
    const ready = E.now() >= s.recoveryReadyAt,
      mine = same(E.me, s.recovery);
    o.push(
      h(
        '.alert',
        { role: 'alert' },
        h('b', mine ? 'You are taking this vault over' : 'Someone is taking this vault over'),
        `The backup address ${name(s.recovery)} started a recovery. ${
          ready
            ? 'It can finish now'
            : `It can finish in ${span(s.recoveryReadyAt - E.now())}, on ${day(s.recoveryReadyAt)}`
        }, and then the vault gets a new owner and a new key. `,
        mine ? '' : 'If this is not you, stop it now.',
        h(
          '.row',
          isOwner() &&
            btn('Stop the recovery', () =>
              quick({ fn: 'cancelRecovery', args: [] }, 'The recovery was stopped.')
            ),
          !isOwner() &&
            !mine &&
            E.hasKey() &&
            btn('Stop it with the key', () =>
              approve({
                title: 'Stop the recovery',
                rows: [['What happens', 'The vault stays with its owner']],
                plan: { fn: 'cancelRecoveryWithKey', args: [], sign: [['CANCEL_RECOVERY', []]] },
                done: 'The recovery was stopped.',
              })
            ),
          mine &&
            btn(
              'Finish the recovery',
              () =>
                quick(
                  { fn: 'finishRecovery', args: [] },
                  'You are the new owner. The vault is frozen until you let the agents pay again.'
                ),
              '',
              { disabled: !ready }
            )
        )
      )
    );
  }
  if (s && s.pendingOwner !== ETH && E.now() < s.offerEnds)
    o.push(
      h(
        '.alert.cool',
        h('b', 'A new owner is offered'),
        `${name(s.pendingOwner)} can become the owner until ${day(
          s.offerEnds
        )}. Nothing changes until that wallet accepts.`,
        same(E.me, s.pendingOwner) &&
          h(
            'p',
            `Only accept a vault that was yours before. Its leashes (${
              s.leashes.filter((l) => !l.revoked && l.expires > E.now()).length
            } running), its quantum-safe key and its backup address (${
              s.recovery === ETH ? 'none' : name(s.recovery)
            }) stay as they are, and it comes back frozen.${
              E.hasKey()
                ? ''
                : ' This browser does not hold its quantum-safe key. Without that key you can never take money out.'
            }`
          ),
        same(E.me, s.pendingOwner) &&
          h(
            '.row',
            btn('Accept the vault', () =>
              quick(
                { fn: 'acceptOwner', args: [] },
                'You are the owner now. The vault is frozen until you let the agents pay again.'
              )
            )
          ),
        isOwner() &&
          h(
            '.row',
            btn(
              'Take the offer back',
              () =>
                approve({
                  title: 'Take the offer back',
                  rows: [['Offered to', name(s.pendingOwner)]],
                  plan: { fn: 'proposeOwner', args: [ETH], sign: [['NEW_OWNER', [ETH]]] },
                  done: 'The offer was taken back.',
                }),
              '.out'
            )
          )
      )
    );
  if (s && same(E.me, s.recovery) && !s.recoveryReadyAt)
    o.push(
      h(
        '.alert.cool',
        h('b', 'You are the backup of this vault'),
        'If the owner lost a key, this wallet can take the vault over after 14 days.',
        tab !== 'keys' &&
          h(
            '.row',
            btn(
              'Go to the recovery',
              go(() => {
                tab = 'keys';
                open = draft = null;
              }),
              '.out'
            )
          )
      )
    );
  if (s && isGuard())
    o.push(
      h(
        '.alert.cool',
        h('b', 'You are the guard of this vault'),
        'This wallet can freeze it, and nothing else.'
      )
    );
  if (s && !isOwner() && !isGuard() && !same(E.me, s.recovery) && !same(E.me, s.pendingOwner))
    o.push(
      h(
        '.alert.cool',
        h('b', 'You are looking, not holding'),
        `This vault belongs to ${name(s.owner)}. From this wallet you can read it${
          E.hasKey() ? ', and freeze it with the quantum-safe key' : ''
        }.`
      )
    );
  $('#notes').replaceChildren(...o);
}

/* leashes */
function list() {
  const s = E.s;
  return [
    h('.lead', h('h2', 'Leashes'), isOwner() && s.leashes.length > 0 && btn('Set a leash', go(newDraft))),
    !s.leashes.length && [
      h('p', 'A leash lets one agent pay on its own: a few places, up to a limit, until a date.'),
      h('.row.end', isOwner() && btn('Set the first leash', go(newDraft))),
    ],
    s.leashes.map((l, i) => {
      const R = reach(s, l, E.now());
      return h(
        'button.leash',
        {
          type: 'button',
          onclick: go(() => {
            sel = open = i;
          }),
        },
        h(
          'span.top',
          h('span.t', title(i)),
          h('span', R.why ? WHY[R.why][0] : `${money(R.left, l.asset)} left today`)
        ),
        cord(R.part, R.why),
        h(
          'span.dim.sm',
          R.why
            ? WHY[R.why][1]
            : `Up to ${money(l.perPayment, l.asset)} at a time, to ${l.recipients.length} place${
                l.recipients.length > 1 ? 's' : ''
              }, until ${day(l.expires)}`
        )
      );
    }),
  ];
}
function detail() {
  const s = E.s,
    l = s.leashes[open],
    id = open + 1,
    R = reach(s, l, E.now()),
    mine = isOwner() && !l.revoked,
    a = l.asset,
    frac = (x, y) => (y ? Number((x * 1000n) / y) / 1000 : 0);
  const lim = (t, left, of, note) =>
    h(
      '.lim',
      h('div', h('span', t), h('span', left === null ? money(of, a) : `${money(left, a)} left`)),
      left !== null && cord(frac(left, of)),
      h('p.dim.sm', note)
    );
  return [
    lnk(
      'All leashes',
      go(() => {
        open = tried = null;
      }),
      { class: 'lnk back' }
    ),
    h(
      '.lead',
      h('h2', title(open)),
      lnk('Rename', () => {
        const n = prompt('Name for this agent. It is kept in this browser only.', E.names[l.agent] || '');
        if (n !== null) {
          n.trim() ? (E.names[l.agent] = n.trim().slice(0, 30)) : delete E.names[l.agent];
          E.save();
          render();
        }
      })
    ),
    h('p.addr.dim.sm', l.agent),
    R.why && h('.res.no', h('b', WHY[R.why][0]), WHY[R.why][1]),
    !R.why &&
      R.low &&
      h(
        '.res',
        h('b', 'The vault holds less than the limit'),
        `Only ${money(R.left, a)} can be paid until you add more.`
      ),
    h(
      'div',
      h('h3', 'Limits'),
      h(
        'div',
        lim('Each payment', null, l.perPayment, 'The most it can pay in one go.'),
        lim(
          'Today',
          R.dayLeft,
          l.perDay,
          `Of ${money(
            l.perDay,
            a
          )} a day. A day runs from 00:00 to 24:00 UTC, so right around midnight an agent can use two days’ limits.`
        ),
        lim('In total', R.totalLeft, l.total, `Of ${money(l.total, a)}. This never starts again.`)
      )
    ),
    h('dl.kv', h('dt', 'Ends'), h('dd', `${day(l.expires)}, ${clock(l.expires)} UTC`)),
    h('h3', 'It may only pay'),
    l.recipients.length
      ? l.recipients.map((r) =>
          h(
            '.who',
            h('div', who(r)),
            mine &&
              lnk(
                'Remove',
                () =>
                  approve({
                    title: 'Remove a place',
                    rows: [
                      ['Agent', title(open)],
                      ['No longer paid', name(r)],
                    ],
                    plan: { fn: 'removeRecipient', args: [id, r] },
                    done: `${name(r)} was removed.`,
                  }),
                { 'aria-label': `Remove ${name(r)}` }
              )
          )
        )
      : h('p.dim', 'Nobody.'),
    mine &&
      h(
        '.row.end',
        btn(
          'Change this leash',
          go(() => editDraft(open))
        ),
        btn(
          'End it for good',
          () =>
            approve({
              title: 'End this leash for good',
              rows: [
                ['Agent', title(open)],
                ['After this', 'It can never pay from this leash again'],
              ],
              plan: { fn: 'revoke', args: [id] },
              done: 'The leash was ended.',
            }),
          '.out'
        )
      ),
    tryBox(l, id),
  ];
}
let tryForm = {};
function tryBox(l, id) {
  const F = (tryForm[id] ||= { to: l.recipients[0] || '', n: plain(l.perPayment / 2n || 1n, dec(l.asset)) }),
    places = [...l.recipients, ...(demo ? [CAST.stranger] : [])],
    err = h('p.err', { role: 'alert' });
  if (demo && !places.includes(F.to)) F.to = places[0];
  const run = async (to, text) => {
    err.textContent = '';
    try {
      const r = address(to, 'recipient'),
        n = amount(text, l.asset);
      const why = await E.check(id, l.agent, r, n);
      if (!why && demo) {
        await E.send({ fn: 'pay', from: l.agent, args: [id, r, n] });
        const b =
          same(E.s.guard, WHO.guard) &&
          look().find((x) => x.code === 'burst' && x.fresh && x.at > E.now() - 600);
        if (b) {
          await E.send({ fn: 'freeze', from: WHO.guard, args: [] });
          toast(`The guard froze the vault: ${b.count} payments within ${b.minutes} minutes.`);
        }
      } else if (why) sky?.tug();
      tried = { id, why, r, n };
      render();
      $('#tried')?.scrollIntoView({ block: 'nearest' });
    } catch (e) {
      err.textContent = e.message;
    }
  };
  return h(
    'section',
    h('h3', demo ? 'Be the agent' : 'Would this payment go through?'),
    h(
      'p.dim',
      demo
        ? 'Try to pay with this leash. The rules are the same as in the contract.'
        : 'This asks the contract. Nothing is sent and it costs nothing.'
    ),
    h(
      'label.f',
      'Pay to',
      demo
        ? h(
            'select.in',
            {
              onchange: (e) => {
                F.to = e.target.value;
              },
            },
            places.map((p) =>
              h(
                'option',
                { value: p, selected: p === F.to },
                name(p) + (p === CAST.stranger ? ', not on the list' : '')
              )
            )
          )
        : h('input', {
            value: F.to,
            spellcheck: 'false',
            autocomplete: 'off',
            oninput: (e) => {
              F.to = e.target.value;
            },
          })
    ),
    h(
      'label.f',
      'Amount',
      h(
        'span.with',
        h('input', {
          value: F.n,
          inputmode: 'decimal',
          autocomplete: 'off',
          oninput: (e) => {
            F.n = e.target.value;
          },
          onkeydown: (e) => {
            if (e.key === 'Enter') run(F.to, F.n);
          },
        }),
        h('span', sym(l.asset))
      )
    ),
    h(
      '.row.end',
      btn(demo ? 'Pay as the agent' : 'Check it', () => run(F.to, F.n)),
      demo &&
        btn(
          'Pay too much',
          () => run(F.to, plain(l.perPayment + 10n ** BigInt(dec(l.asset) - 3), dec(l.asset))),
          '.out'
        )
    ),
    err,
    tried?.id === id &&
      h(
        '.res' + (tried.why ? '.no' : ''),
        { id: 'tried', role: 'status' },
        h('b', tried.why ? `Refused: ${tried.why}` : demo ? 'Paid' : 'Yes, it would go through'),
        tried.why
          ? `${REASONS[tried.why] || ''} ${demo ? 'Nothing left the vault.' : ''}`
          : `${exact(tried.n, l.asset)} to ${name(tried.r)}.`
      )
  );
}

/* set or change a leash */
const newDraft = () => {
  draft = { step: 0, agent: '', asset: ETH, a: '', b: '', c: '', days: 30, list: [''], names: {} };
};
const editDraft = (i) => {
  const l = E.s.leashes[i],
    d = dec(l.asset);
  draft = {
    step: 0,
    edit: i + 1,
    agent: l.agent,
    asset: l.asset,
    a: plain(l.perPayment, d),
    b: plain(l.perDay, d),
    c: plain(l.total, d),
    days: null,
    expires: l.expires,
    list: l.recipients.length ? [...l.recipients] : [''],
    names: {},
  };
};
async function findAgent(D, e2) {
  e2.textContent = '';
  try {
    const n = (D.no || '').trim();
    if (!/^\d{1,20}$/.test(n)) throw new Error('Enter the number of the agent, for example 7.');
    const f = await E.identity(BigInt(n));
    if (draft !== D) return;
    Object.assign(D, { found: f, agent: f.wallet, nm: f.name || D.nm });
    render();
  } catch (e) {
    e2.textContent = e.message;
  }
}
function wizard() {
  const D = draft,
    s = E.s,
    err = h('p.err', { role: 'alert' }),
    e2 = h('p.err', { role: 'alert' }),
    l = D.edit && s.leashes[D.edit - 1],
    steps = D.edit ? ['limits', 'places', 'end', 'review'] : ['agent', 'limits', 'places', 'end', 'review'],
    at = steps[D.step];
  const T = () => ({
    agent: D.agent,
    asset: D.asset,
    perPayment: amount(D.a, D.asset, 'limit for each payment'),
    perDay: amount(D.b, D.asset, 'limit for a day'),
    total: amount(D.c, D.asset, 'total limit'),
    expires: D.days ? Math.floor(E.now() / 60) * 60 + D.days * DAY : D.expires,
  });
  const next = () => {
    try {
      ({
        agent() {
          D.agent = address(D.agent, 'agent address');
          if ([s.owner, s.recovery, E.address].some((x) => same(x, D.agent)))
            throw new Error(REASONS.BadAddress);
          if (D.nm) E.names[D.agent] = D.nm.trim().slice(0, 30);
        },
        limits() {
          const t = T();
          if (t.perPayment > t.perDay) throw new Error('One payment can’t be more than the limit for a day.');
          if (t.perDay > t.total) throw new Error('The limit for a day can’t be more than the total.');
          if (l && t.total <= l.spent)
            throw new Error(
              `This agent already paid ${money(l.spent, l.asset)}. The total must be higher than that.`
            );
        },
        places() {
          D.list = D.list.filter((x) => x.trim()).map((x) => address(x, 'recipient'));
          if (!D.list.length) {
            D.list = [''];
            throw new Error('Add at least one place it may pay.');
          }
          if (new Set(D.list).size < D.list.length) throw new Error('The same address is in the list twice.');
          if (D.list.some((x) => [D.agent, E.address, E.usdg].some((y) => same(x, y))))
            throw new Error('The agent, the vault and the USDG contract can’t be on the list.');
          for (const [a, n] of Object.entries(D.names))
            try {
              if (n.trim()) E.names[address(a)] = n.trim().slice(0, 30);
            } catch {
              /* left out */
            }
        },
        end() {
          if (!D.days && D.expires <= E.now()) throw new Error('That date has passed. Choose a later one.');
        },
      })[at]?.();
      E.save();
      D.step++;
      render();
      top();
    } catch (e) {
      err.textContent = e.message;
      err.scrollIntoView({ block: 'nearest' });
    }
  };
  const foot = h(
      '.row.end',
      btn('Next', next),
      lnk(
        D.step ? 'Back' : 'Cancel',
        go(() => {
          D.step ? D.step-- : (draft = null);
        })
      )
    ),
    money3 = (k, t, n) =>
      h(
        'label.f',
        t,
        h('small', n),
        h(
          'span.with',
          h('input', {
            value: D[k],
            inputmode: 'decimal',
            autocomplete: 'off',
            oninput: (e) => {
              D[k] = e.target.value;
            },
            onkeydown: (e) => e.key === 'Enter' && next(),
          }),
          h('span', sym(D.asset))
        )
      );
  const head = (t, p) => [
    h(
      '.steps',
      { role: 'img', 'aria-label': `Step ${D.step + 1} of ${steps.length}` },
      steps.map((_, i) => h('i' + (i <= D.step ? '.on' : '')))
    ),
    h('h2', t),
    p && h('p.dim', p),
  ];
  if (at === 'agent')
    return [
      head(
        'Who gets the leash?',
        'The address your agent pays from. It needs no money of its own except a little ETH for network fees.'
      ),
      h(
        'label.f',
        'Address of the agent',
        h('input.addr', {
          value: D.agent,
          spellcheck: 'false',
          autocomplete: 'off',
          placeholder: '0x…',
          oninput: (e) => {
            D.agent = e.target.value;
            D.found = null;
          },
        })
      ),
      h(
        'details',
        { open: !!D.found },
        h('summary', 'Find it by its ERC-8004 number'),
        h('p.dim', 'ERC-8004 is a public list of agents on the chain.'),
        h(
          'label.f',
          'Agent number',
          h(
            'span.with',
            h('input', {
              value: D.no || '',
              inputmode: 'numeric',
              autocomplete: 'off',
              oninput: (e) => {
                D.no = e.target.value;
              },
              onkeydown: (e) => {
                if (e.key === 'Enter') findAgent(D, e2);
              },
            }),
            btn('Look it up', () => findAgent(D, e2), '.out')
          )
        ),
        e2,
        D.found &&
          h(
            '.res',
            { role: 'status' },
            h('b', D.found.name ? `“${D.found.name}”` : 'Found, without a name on the chain'),
            'Registered by ',
            h('span.addr', D.found.owner),
            '. Anyone can register any name, so compare the address with the one its maker gives you.'
          )
      ),
      h(
        'label.f',
        'Name',
        h('small', 'Only for you, kept in this browser.'),
        h('input', {
          value: D.nm || '',
          maxlength: 30,
          autocomplete: 'off',
          oninput: (e) => {
            D.nm = e.target.value;
          },
        })
      ),
      demo &&
        h(
          '.row.end',
          lnk('Fill in a sample agent', () => {
            D.agent = address(hexlify(randomBytes(20)));
            D.nm = 'Runner';
            render();
          })
        ),
      h(
        'p.hint',
        'The agent signs with an ordinary key, which is not quantum-safe. If that key is stolen, the thief gets this leash and nothing more.'
      ),
      err,
      foot,
    ];
  if (at === 'limits')
    return [
      head(D.edit ? 'Change the limits' : 'How long is the cord?'),
      !D.edit &&
        h(
          '.pick',
          { role: 'group', 'aria-label': 'Currency' },
          [
            [ETH, 'ETH'],
            [E.usdg, 'USDG'],
          ].map(([a, t]) =>
            h(
              'button',
              {
                type: 'button',
                'aria-pressed': String(D.asset === a),
                onclick: () => {
                  D.asset = a;
                  render();
                },
              },
              t
            )
          )
        ),
      money3('a', 'Each payment', 'The most it can pay in one go.'),
      money3('b', 'Each day', 'From 00:00 to 24:00 UTC.'),
      money3(
        'c',
        'In total',
        l
          ? `It already paid ${money(l.spent, l.asset)}, which counts.`
          : 'When this is used up, the leash is done.'
      ),
      err,
      foot,
    ];
  if (at === 'places')
    return [
      head('Where may it pay?', 'Only these addresses, up to 8. Every other payment is refused.'),
      D.list.map((x, i) =>
        h(
          '.who',
          h(
            'div',
            { class: 'grow' },
            h(
              'label.f',
              `Place ${i + 1}`,
              h('input.addr', {
                value: x,
                spellcheck: 'false',
                autocomplete: 'off',
                placeholder: '0x…',
                oninput: (e) => {
                  D.list[i] = e.target.value;
                },
              })
            ),
            h(
              'label.f',
              h('small', 'Name, if you like'),
              h('input', {
                value: D.names[x] ?? E.names[x] ?? '',
                maxlength: 30,
                'aria-label': `Name of place ${i + 1}`,
                autocomplete: 'off',
                oninput: (e) => {
                  D.names[D.list[i]] = e.target.value;
                },
              })
            )
          ),
          D.list.length > 1 &&
            lnk(
              'Remove',
              () => {
                D.list.splice(i, 1);
                render();
              },
              { 'aria-label': `Remove place ${i + 1}` }
            )
        )
      ),
      h(
        '.row.end',
        D.list.length < 8 &&
          btn(
            'Add a place',
            () => {
              D.list.push('');
              render();
              $('#view').querySelectorAll('input.addr')[D.list.length - 1]?.focus();
            },
            '.out'
          ),
        demo &&
          [CAST.data, CAST.compute, CAST.host]
            .filter((a) => !D.list.includes(a))
            .slice(0, 1)
            .map((a) =>
              lnk(`Add ${name(a)}`, () => {
                D.list = [...D.list.filter((x) => x.trim()), a].slice(0, 8);
                render();
              })
            )
      ),
      err,
      foot,
    ];
  if (at === 'end')
    return [
      head('When does it end?', 'After this moment the agent can’t pay any more. The longest is 366 days.'),
      h(
        '.pick',
        { role: 'group', 'aria-label': 'Length' },
        l &&
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': String(!D.days),
              onclick: () => {
                D.days = null;
                D.expires = l.expires;
                render();
              },
            },
            `Keep ${day(l.expires)}`
          ),
        [1, 7, 30, 90, 365].map((n) =>
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': String(D.days === n),
              onclick: () => {
                D.days = n;
                render();
              },
            },
            n === 1 ? '1 day' : `${n} days`
          )
        )
      ),
      h('p', h('br'), `It ends on ${day(T().expires)} at ${clock(T().expires)} UTC.`),
      err,
      foot,
    ];
  const t = T(),
    a = t.asset,
    sameList =
      l && D.list.length === l.recipients.length && D.list.every((x) => l.recipients.some((y) => same(x, y))),
    tighter =
      l &&
      !l.revoked &&
      sameList &&
      t.perPayment <= l.perPayment &&
      t.perDay <= l.perDay &&
      t.total <= l.total &&
      t.expires <= l.expires,
    none =
      tighter &&
      t.perPayment === l.perPayment &&
      t.perDay === l.perDay &&
      t.total === l.total &&
      t.expires === l.expires;
  const rows = [
    ['Agent', h('span.addr', D.agent)],
    ['Each payment', exact(t.perPayment, a)],
    ['Each day', exact(t.perDay, a)],
    ['In total', exact(t.total, a)],
    ['Ends', `${day(t.expires)}, ${clock(t.expires)} UTC`],
    ['May pay', D.list.map((x) => h('div', name(x), E.names[x] && h('div.addr.dim.sm', short(x))))],
  ];
  const plan = tighter
    ? { fn: 'shorten', args: [D.edit, t.perPayment, t.perDay, t.total, t.expires] }
    : l
    ? { fn: 'changeLeash', args: [D.edit, t, D.list], sign: [['CHANGE_LEASH', [D.edit, t, D.list]]] }
    : { fn: 'newLeash', args: [t, D.list], sign: [['NEW_LEASH', [t, D.list]]] };
  return [
    head('Read it back'),
    h(
      'p.sum',
      h('b', name(D.agent)),
      ' may pay up to ',
      h('b', money(t.perPayment, a)),
      ' at a time and ',
      h('b', money(t.perDay, a)),
      ' a day, to ',
      h(
        'b',
        D.list
          .map(name)
          .join(', ')
          .replace(/, ([^,]*)$/, ' or $1')
      ),
      ', until ',
      h('b', day(t.expires)),
      ' or until it has paid ',
      h('b', money(t.total, a)),
      '.'
    ),
    h(
      '.res',
      none
        ? 'Nothing is different from the leash as it is now.'
        : tighter
        ? [h('b', 'One key is enough'), 'This makes the leash shorter.']
        : [
            h('b', 'Two keys are needed'),
            l
              ? 'This loosens the leash, or changes where it can pay.'
              : 'A new leash gives an agent new freedom.',
          ]
    ),
    h(
      '.row.end',
      btn(
        l ? 'Change the leash' : 'Set the leash',
        () =>
          approve({
            title: l ? (tighter ? 'Shorten the leash' : 'Change the leash') : 'Set the leash',
            rows,
            plan,
            done: l ? 'The leash was changed.' : 'The leash is set. Off it goes.',
            after: () => {
              const n = E.s.leashes.length;
              draft = null;
              tab = 'leashes';
              sel = open = l ? D.edit - 1 : n - 1;
            },
          }),
        '',
        { disabled: none }
      ),
      lnk(
        'Back',
        go(() => {
          D.step--;
        })
      )
    ),
  ];
}

/* money */
let M = { asset: ETH, to: '', n: '', d: '', da: ETH };
function moneyView() {
  const s = E.s,
    e1 = h('p.err', { role: 'alert' }),
    e2 = h('p.err', { role: 'alert' }),
    coin = (k) =>
      h(
        '.pick',
        { role: 'group', 'aria-label': 'Currency' },
        [
          [ETH, 'ETH'],
          [E.usdg, 'USDG'],
        ].map(([a, t]) =>
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': String(M[k] === a),
              onclick: () => {
                M[k] = a;
                render();
              },
            },
            t
          )
        )
      ),
    inp = (k, u) =>
      h(
        'span.with',
        h('input', {
          value: M[k],
          inputmode: 'decimal',
          autocomplete: 'off',
          oninput: (e) => {
            M[k] = e.target.value;
          },
        }),
        h('span', sym(u))
      );
  return [
    h('h2', 'Money'),
    h('.bal', h('div', h('b', fmt(s.eth, 18)), 'ETH'), h('div', h('b', fmt(s.usdg, 6)), 'USDG')),
    h(
      'p.dim.sm',
      `The vault takes at most ${money(E.maxEth, ETH)} and ${money(E.maxUsdg, E.usdg)} while it is new.`
    ),
    h('h3', 'Add'),
    h('p.dim', 'Anyone can add money. No key can move it out alone.'),
    coin('da'),
    h('label.f', 'Amount', inp('d', M.da)),
    e1,
    h(
      '.row.end',
      btn(
        'Add to the vault',
        () => {
          try {
            const n = amount(M.d, M.da);
            if ((M.da === ETH ? s.eth : s.usdg) + n > (M.da === ETH ? E.maxEth : E.maxUsdg))
              throw new Error(REASONS.OverDepositLimit);
            M.d = '';
            quick({ fn: 'deposit', args: [M.da, n] }, `${exact(n, M.da)} added.`);
          } catch (x) {
            e1.textContent = x.message;
          }
        },
        '',
        { disabled: !E.me || busy }
      )
    ),
    isOwner() && [
      h('h3', 'Take out'),
      h('p.dim', 'To any address, with both keys. This also works while the vault is frozen.'),
      coin('asset'),
      h(
        'label.f',
        'To',
        h('input.addr', {
          value: M.to,
          spellcheck: 'false',
          autocomplete: 'off',
          placeholder: '0x…',
          oninput: (e) => {
            M.to = e.target.value;
          },
        })
      ),
      h(
        '.row',
        lnk('Use the owner wallet', () => {
          M.to = s.owner;
          render();
        })
      ),
      h('label.f', 'Amount', inp('n', M.asset)),
      h(
        '.row',
        lnk('Everything', () => {
          M.n = plain(M.asset === ETH ? s.eth : s.usdg, dec(M.asset));
          render();
        })
      ),
      e2,
      h(
        '.row.end',
        btn('Take out', () => {
          try {
            const to = address(M.to),
              n = amount(M.n, M.asset);
            if (same(to, E.address) || same(to, E.usdg))
              throw new Error('Money sent there would be lost or stay where it is.');
            if (n > (M.asset === ETH ? s.eth : s.usdg)) throw new Error(REASONS.NotEnough);
            const x = [M.asset, to, n];
            approve({
              title: 'Take money out',
              rows: [
                ['Amount', exact(n, M.asset)],
                ['To', h('span', E.names[to] && h('div', E.names[to]), h('span.addr', to))],
              ],
              plan: { fn: 'withdraw', args: x, sign: [['WITHDRAW', x]] },
              done: `${exact(n, M.asset)} sent.`,
              after: () => {
                M.n = '';
              },
            });
          } catch (x) {
            e2.textContent = x.message;
          }
        })
      ),
    ],
  ];
}

/* keys */
const save = (k) => {
  const a = h('a', {
    href: URL.createObjectURL(new Blob([keys.exportFile(k)], { type: 'application/json' })),
    download: `leashory-key-${k.hash.slice(2, 10)}.json`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
let K = {};
const field = (k, t, p = {}, note) =>
  h(
    'label.f',
    t,
    note && h('small', note),
    h('input', {
      value: K[k] || '',
      autocomplete: 'off',
      spellcheck: 'false',
      oninput: (e) => {
        K[k] = e.target.value;
      },
      ...p,
    })
  );
const file = async (e) => {
  K.file = e.target.files[0] && (await e.target.files[0].text());
};
/** Make a key in this browser. The contract only ever sees its hash and its public half. */
function maker(done) {
  const err = h('p.err', { role: 'alert' }),
    b = btn('Make the key', async () => {
      err.textContent = '';
      try {
        if (demo) return done(E.addKey());
        if ((K.p1 || '').length < 10) throw new Error('Use at least 10 characters for the password.');
        if (K.p1 !== K.p2) throw new Error('The two passwords are different.');
        b.disabled = true;
        const k = await keys.create(K.nm || 'Leashory key', K.p1);
        K = {};
        done(k.hash);
      } catch (e) {
        b.disabled = false;
        err.textContent = e.message;
      }
    });
  return [
    demo
      ? h(
          'p.dim',
          'The demo makes a real ML-DSA-44 key. In the live vault you also choose a password and save a backup file here.'
        )
      : [
          field(
            'p1',
            'Password',
            { type: 'password', autocomplete: 'new-password' },
            'It locks the key in this browser. Nobody can reset it.'
          ),
          field('p2', 'Password again', { type: 'password', autocomplete: 'new-password' }),
        ],
    err,
    h('.row.end', b),
  ];
}
function loader(done) {
  const err = h('p.err', { role: 'alert' }),
    b = btn(
      'Load the key',
      async () => {
        err.textContent = '';
        b.disabled = true;
        try {
          if (!K.file) throw new Error('Choose the backup file first.');
          const k = await keys.importFile(K.file, K.pi || '');
          K = {};
          done(k.hash);
        } catch (e) {
          err.textContent = e.message;
        }
        b.disabled = false;
      },
      '.out'
    );
  return h(
    'details',
    h('summary', 'I have a backup file'),
    h(
      'label.f',
      'Backup file',
      h('input', { type: 'file', accept: '.json,application/json', onchange: file })
    ),
    field('pi', 'Its password', { type: 'password' }),
    err,
    h('.row.end', b)
  );
}
function backup(k, done) {
  const err = h('p.err', { role: 'alert' }),
    b = btn('Test the backup', async () => {
      err.textContent = '';
      b.disabled = true;
      try {
        if (!K.file) throw new Error('Choose the file you just saved.');
        await keys.testBackup(K.file, K.pt || '', k.hash);
        delete K.file;
        delete K.pt;
        toast('The backup works.');
        done();
      } catch (e) {
        err.textContent = e.message;
      }
      b.disabled = false;
    });
  return [
    h(
      'p',
      'If this browser loses the key and there is no backup, the money can only come back through a backup address. Keep the file somewhere else.'
    ),
    h(
      '.row.end',
      btn('Save the backup file', () => save(k), '.out')
    ),
    h(
      'label.f',
      'Then open it again here',
      h('input', { type: 'file', accept: '.json,application/json', onchange: file })
    ),
    field('pt', 'Its password', { type: 'password' }),
    err,
    h('.row.end', b),
  ];
}

function keysView() {
  const s = E.s,
    k = demo ? null : E.key(),
    has = E.hasKey(),
    mine = isOwner(),
    e1 = h('p.err', { role: 'alert' }),
    e2 = h('p.err', { role: 'alert' }),
    backupMe = same(E.me, s.recovery);
  const set = (r) =>
    approve({
      title: r === ETH ? 'Remove the backup address' : 'Set the backup address',
      rows: [['Backup address', r === ETH ? 'None' : h('span.addr', r)]],
      warn:
        r !== ETH &&
        'This address can take the whole vault over after 14 days, unless you stop it in time. Use one that only you control.',
      plan: { fn: 'setRecovery', args: [r], sign: [['SET_RECOVERY', [r]]] },
      done: r === ETH ? 'The backup address was removed.' : 'The backup address is set.',
      after: () => {
        K = {};
      },
    });
  return [
    h('h2', 'Keys'),
    h('p', 'Loosening needs both keys. Freezing or tightening needs only one.'),
    h(
      'dl.kv',
      !demo && [
        h('dt', 'Connected'),
        h(
          'dd',
          h('span.addr', short(E.me || ETH)),
          ' ',
          lnk('Disconnect', () => {
            E.disconnect();
            render();
          })
        ),
      ],
      h('dt', 'Vault'),
      h('dd', h('span.addr', demo ? short(E.address) : E.address)),
      h('dt', 'Wallet'),
      h('dd', demo ? name(s.owner) : h('span.addr', s.owner)),
      h('dt', 'Quantum-safe key'),
      h(
        'dd',
        h('span.addr', s.keyHash.slice(0, 10) + '…' + s.keyHash.slice(-6)),
        h(
          'div.dim.sm',
          has
            ? demo || k.backedUp
              ? 'In this browser'
              : 'In this browser, not backed up'
            : 'Not in this browser'
        )
      ),
      h('dt', 'Backup address'),
      h('dd', s.recovery === ETH ? 'None' : demo ? name(s.recovery) : h('span.addr', s.recovery))
    ),
    !demo &&
      !has &&
      (mine || !backupMe) &&
      h(
        '.task',
        h('h3', 'The key is not in this browser'),
        loader((x) => {
          if (x !== s.keyHash)
            toast('That is a different key. It was loaded, but this vault does not use it.');
          render();
        })
      ),
    !demo && has && !k.backedUp && h('.task', h('h3', 'Back up the key'), backup(k, render)),
    !demo &&
      has &&
      k.backedUp &&
      h(
        '.row.end',
        btn('Save the backup file again', () => save(k), '.out')
      ),
    backupMe &&
      !s.recoveryReadyAt &&
      h(
        '.task',
        h('h3', 'Lost the wallet or the key?'),
        h(
          'p.dim',
          'You are the backup address of this vault. Start a recovery with a new key. The owner has 14 days to stop it.'
        ),
        K.rk
          ? recoverKey()
          : [
              maker((x) => {
                K.rk = x;
                render();
              }),
              others((x) => {
                K.rk = x;
                render();
              }),
              !demo &&
                loader((x) => {
                  K.rk = x;
                  render();
                }),
            ]
      ),
    mine && [
      h(
        '.task',
        h('h3', 'Backup address'),
        h(
          'p.dim',
          'A second wallet that can take the vault over after 14 days if you lose a key. You can stop it at any time in those 14 days.'
        ),
        h(
          'label.f',
          'Address',
          h('input.addr', {
            value: K.rec || '',
            placeholder: '0x…',
            spellcheck: 'false',
            autocomplete: 'off',
            oninput: (e) => {
              K.rec = e.target.value;
            },
          })
        ),
        demo &&
          h(
            '.row',
            lnk('Use the backup wallet', () => {
              K.rec = WHO.backup;
              render();
            })
          ),
        e1,
        h(
          '.row.end',
          btn('Set the backup address', () => {
            try {
              const r = address(K.rec || '', 'backup address');
              if ([s.owner, E.address].some((x) => same(x, r)))
                throw new Error('Choose an address that is not the owner wallet or the vault.');
              set(r);
            } catch (e) {
              e1.textContent = e.message;
            }
          }),
          s.recovery !== ETH && lnk('Remove it', () => set(ETH))
        )
      ),
      h(
        '.task',
        h('h3', 'New quantum-safe key'),
        h(
          'p.dim',
          'Replace the key if you think someone else has it. The old key and the new key both sign.'
        ),
        K.nk
          ? changeKey()
          : K.mk
          ? [
              maker((x) => {
                K.nk = x;
                K.mk = 0;
                render();
              }),
              others((x) => {
                K.nk = x;
                K.mk = 0;
                render();
              }),
              !demo &&
                loader((x) => {
                  K.nk = x;
                  K.mk = 0;
                  render();
                }),
            ]
          : h(
              '.row.end',
              btn(
                'Replace the key',
                () => {
                  K.mk = 1;
                  render();
                },
                '.out'
              )
            )
      ),
      h(
        '.task',
        h('h3', 'New owner wallet'),
        h(
          'p.dim',
          'The new wallet has 7 days to accept. The vault then comes back frozen, until you let the agents pay again.'
        ),
        h(
          'label.f',
          'Address',
          h('input.addr', {
            value: K.own || '',
            placeholder: '0x…',
            spellcheck: 'false',
            autocomplete: 'off',
            oninput: (e) => {
              K.own = e.target.value;
            },
          })
        ),
        demo &&
          h(
            '.row',
            lnk('Use another wallet', () => {
              K.own = WHO.spare;
              render();
            })
          ),
        e2,
        h(
          '.row.end',
          btn(
            'Offer the vault',
            () => {
              try {
                const w = address(K.own || '', 'new owner');
                if ([s.owner, s.recovery, E.address].some((x) => same(x, w)))
                  throw new Error('Choose an address that is not the owner, the backup or the vault.');
                approve({
                  title: 'Offer the vault to a new owner',
                  rows: [['New owner', h('span.addr', w)]],
                  plan: { fn: 'proposeOwner', args: [w], sign: [['NEW_OWNER', [w]]] },
                  done: 'Offered. The new wallet can accept it now.',
                  after: () => {
                    K = {};
                  },
                });
              } catch (e) {
                e2.textContent = e.message;
              }
            },
            '.out'
          )
        )
      ),
    ],
  ];
}
/** Keys made or loaded here before, for example when the page was closed half way. */
const others = (use) => {
  const l = demo ? [] : keys.list().filter((k) => k.hash !== E.s.keyHash);
  return (
    l.length > 0 &&
    h(
      'div',
      h('label.f', 'Or use a key that is already here'),
      h(
        '.pick',
        l.map((k) =>
          h(
            'button',
            { type: 'button', onclick: () => use(k.hash) },
            `Key ${k.hash.slice(2, 8)}, made ${day(k.created / 1000)}`
          )
        )
      )
    )
  );
};
/** A new key first gets a backup and a place on the chain, then it is used. */
function ready(h0, then) {
  if (demo) return then();
  const k = E.key(h0);
  if (!k.backedUp) return backup(k, render);
  if (!K['reg' + h0]) {
    const err = h('p.err', { role: 'alert' }),
      st = h('p.dim.sm', { role: 'status' }),
      b = btn('Register the key', async () => {
        b.disabled = true;
        err.textContent = '';
        try {
          await E.register(k, (m) => {
            st.textContent = m;
          });
          K['reg' + h0] = 1;
          render();
        } catch (e) {
          err.textContent = e.message;
          b.disabled = false;
        }
      });
    E.registered(h0)
      .then((y) => {
        if (y) {
          K['reg' + h0] = 1;
          render(true);
        }
      })
      .catch(() => {});
    return [
      h(
        'p',
        'The contract works your public key out once and keeps the result, so later checks cost less. This is the most expensive step, about 12 million gas.'
      ),
      err,
      st,
      h('.row.end', b),
    ];
  }
  return then();
}
const changeKey = () =>
  ready(K.nk, () =>
    h(
      '.row.end',
      btn('Switch to the new key', () =>
        approve({
          title: 'Switch to the new key',
          rows: [['New key', h('span.addr', K.nk.slice(0, 18) + '…')]],
          plan: {
            fn: 'changeKey',
            args: [K.nk],
            sign: [
              ['NEW_KEY', [K.nk]],
              ['ACCEPT_KEY', [K.nk], K.nk],
            ],
          },
          done: 'The vault uses the new key now.',
          after: () => {
            K = {};
          },
        })
      ),
      lnk('Cancel', () => {
        K = {};
        render();
      })
    )
  );
const recoverKey = () =>
  ready(K.rk, () =>
    h(
      '.row.end',
      btn('Start the recovery', () =>
        approve({
          title: 'Start a recovery',
          rows: [
            ['New owner', 'This wallet'],
            ['Can finish', 'In 14 days'],
          ],
          plan: { fn: 'startRecovery', args: [K.rk], sign: [['RECOVER_KEY', [E.me, K.rk], K.rk]] },
          done: 'The recovery has started.',
          after: () => {
            K = {};
          },
        })
      )
    )
  );

/* watch: the same rules as the watcher in the agent package */
let lookFailed = false;
const look = () => {
    lookFailed = false;
    try {
      return E.s ? signals({ s: E.s, log: E.log, now: E.now() }) : [];
    } catch (e) {
      console.warn(e);
      lookFailed = true;
      return [];
    }
  }, // a mistake here must never keep the owner from the vault
  need = () => look().filter((x) => x.level !== 'note').length;
const DID = {
  out: (a) => `${money(a.amount, a.asset)} was taken out, to ${name(a.to)}`,
  set: (a) => `A leash was set for ${name(a.agent)}`,
  key: () => 'The quantum-safe key was replaced',
  backup: (a) =>
    a.recovery === ETH
      ? 'The backup address was removed'
      : `The backup address was set to ${name(a.recovery)}`,
  guard: (a) => (a.guard === ETH ? 'The guard was removed' : `The guard was set to ${name(a.guard)}`),
  owner: (a) => `New owner: ${name(a.newOwner)}`,
  go: () => 'The agents were allowed to pay again',
};
const SIG = {
  recovery: (x) => [
    'Someone is taking the vault over',
    `${name(x.by)} can finish on ${day(x.readyAt)}. Stop it if this is not you.`,
  ],
  offer: (x) => [
    'The vault is offered to a new owner',
    `${name(x.to)} can accept until ${day(x.ends)}. Take the offer back if this is not you.`,
  ],
  burst: (x) => [`${name(x.agent)} is paying fast`, `${x.count} payments within ${x.minutes} minutes.`],
  day: (x) => [`${name(x.agent)} used ${x.percent}% of today`, 'The day starts again at 00:00 UTC.'],
  total: (x) => [
    `${name(x.agent)} used ${x.percent}% of its total`,
    'When it is used up, the leash is done.',
  ],
  newplace: (x) => [
    `${name(x.agent)} paid a place for the first time`,
    `${money(x.amount, x.asset)} to ${name(x.to)}.`,
  ],
  ends: (x) => [`The leash of ${name(x.agent)} ends soon`, `On ${day(x.at)}, ${clock(x.at)} UTC.`],
  low: (x) => [
    'The vault is running low',
    `It holds ${money(x.held, x.asset)}, less than ${name(x.agent)} may still pay today.`,
  ],
  did: (x) => [DID[x.what](x.args), `${day(x.time)}, ${clock(x.time)} UTC. Fine if this was you.`],
  nobackup: () => ['No backup address', 'If a key and its backup file are lost, the money stays locked.'],
};
let W = '';
function watchView() {
  const s = E.s,
    L = look(),
    order = { act: 0, look: 1, note: 2 },
    err = h('p.err', { role: 'alert' }),
    on = s.guard !== ETH,
    go1 = {
      nobackup: ['Set one', 'keys'],
      recovery: ['Go to the keys', 'keys'],
      low: ['Add money', 'money'],
    };
  const set = (g) =>
    approve({
      title: g === ETH ? 'Remove the guard' : 'Set the guard',
      rows: [
        ['Guard', g === ETH ? 'None' : h('span.addr', g)],
        ['It can', g === ETH ? 'Nothing any more' : 'Freeze the vault, and nothing else'],
      ],
      plan: { fn: 'setGuard', args: [g], sign: [['SET_GUARD', [g]]] },
      done: g === ETH ? 'The guard was removed.' : 'The guard is set.',
      after: () => {
        W = '';
      },
    });
  return [
    h('h2', 'Watch'),
    h('p.dim', 'Worked out from the vault and its history each time you look.'),
    L.length
      ? h(
          'ul.sig',
          L.sort((a, b) => order[a.level] - order[b.level]).map((x) => {
            const [a, b] = SIG[x.code](x),
              t = go1[x.code];
            return h(
              'li.' + x.level,
              h('b', a),
              h('span', b),
              t &&
                isOwner() &&
                lnk(
                  t[0],
                  go(() => {
                    tab = t[1];
                  })
                )
            );
          })
        )
      : h(
          'p',
          lookFailed
            ? 'This could not be worked out. Look at the history yourself.'
            : E.logFailed
            ? 'The history could not be loaded, so some signals may be missing.'
            : 'Nothing needs a look.'
        ),
    h(
      '.task',
      h('h3', 'Guard'),
      h(
        'p.dim',
        'An address that can freeze the vault and nothing else: a program that watches while you sleep, or someone you trust.'
      ),
      h(
        'dl.kv',
        h('dt', 'Now'),
        h('dd', on ? [E.names[s.guard] && h('div', E.names[s.guard]), h('span.addr', s.guard)] : 'None')
      ),
      isOwner() && [
        h(
          'label.f',
          'Address',
          h('input.addr', {
            value: W,
            placeholder: '0x…',
            spellcheck: 'false',
            autocomplete: 'off',
            oninput: (e) => {
              W = e.target.value;
            },
          })
        ),
        demo &&
          !on &&
          h(
            '.row',
            lnk('Use the sample guard', () => {
              W = WHO.guard;
              render();
            })
          ),
        err,
        h(
          '.row.end',
          btn(on ? 'Change the guard' : 'Set the guard', () => {
            try {
              const g = address(W, 'guard');
              if ([s.owner, E.address].some((x) => same(x, g)))
                throw new Error('Choose an address that is not the owner wallet or the vault.');
              if (s.leashes.some((l) => same(l.agent, g)))
                throw new Error('An agent should not guard itself. Choose another address.');
              set(g);
            } catch (e) {
              err.textContent = e.message;
            }
          }),
          on && lnk('Remove it', () => set(ETH))
        ),
      ]
    ),
    h(
      '.task',
      h('h3', demo ? 'The sample guard' : 'Let a program watch'),
      demo
        ? h(
            'p.dim',
            'In this demo the guard freezes the vault when an agent makes 5 payments within 10 minutes. Set it, then try that under Leashes, with small amounts.'
          )
        : [
            h(
              'p.dim',
              'The Leashory package has a watcher. It tells you what you see above, and it freezes the vault on a signal you choose. Run it on a computer that stays on, not on the one the agent uses.'
            ),
            h('p', h('a', { href: '/docs/watch' }, 'How to set it up')),
          ]
    ),
  ];
}

/* history */
const SAY = {
  Deposited: (a) => ['Money added', `from ${name(a.from)}`, '+' + money(a.amount, a.asset)],
  Withdrawn: (a) => ['Money taken out', `to ${name(a.to)}`, '-' + money(a.amount, a.asset)],
  Paid: (a) => [
    `${title(a.id - 1)} paid ${name(a.to)}`,
    refText(a.memo) && `Reference: ${refText(a.memo)}`,
    '-' + money(a.amount, a.asset),
  ],
  LeashSet: (a) => [
    `Leash set for ${name(a.agent)}`,
    `${money(a.terms.perDay, a.terms.asset)} a day until ${day(Number(a.terms.expires))}`,
  ],
  LeashShortened: (a) => [`Leash of ${title(a.id - 1)} shortened`, ''],
  RecipientRemoved: (a) => [`${name(a.recipient)} removed`, `from the leash of ${title(a.id - 1)}`],
  LeashRevoked: (a) => [`Leash of ${title(a.id - 1)} ended for good`, ''],
  Frozen: () => ['Frozen', ''],
  Unfrozen: () => ['Agents can pay again', ''],
  KeyChanged: () => ['Quantum-safe key replaced', ''],
  OwnerProposed: (a) =>
    a.newOwner === ETH
      ? ['Offer to a new owner taken back', '']
      : ['Vault offered to a new owner', name(a.newOwner)],
  OwnerChanged: (a) => ['New owner', name(a.newOwner)],
  GuardSet: (a) => (a.guard === ETH ? ['Guard removed', ''] : ['Guard set', name(a.guard)]),
  RecoverySet: (a) =>
    a.recovery === ETH ? ['Backup address removed', ''] : ['Backup address set', name(a.recovery)],
  RecoveryStarted: (a) => ['Recovery started', `by ${name(a.recovery)}`],
  RecoveryCancelled: () => ['Recovery stopped', ''],
};
/** The whole log as CSV, for bookkeeping. */
async function saveLog() {
  try {
    await E.fullLog();
  } catch (e) {
    return toast(e.message);
  }
  const rows = [
    [
      'Time (UTC)',
      'What',
      'Leash',
      'Agent',
      'Address',
      'Name',
      'Amount',
      'Currency',
      'Reference',
      'Transaction',
    ],
  ];
  for (const { name: n, args: a, time, tx } of E.log) {
    const to = a.to || a.from || a.recipient || a.recovery || a.newOwner || a.guard || '';
    rows.push([
      time ? new Date(time * 1000).toISOString().slice(0, 19).replace('T', ' ') : '',
      n,
      a.id ?? '',
      a.id ? E.s.leashes[a.id - 1]?.agent : '',
      to === ETH ? '' : to,
      E.names[to] || '',
      a.amount === undefined ? '' : (n === 'Deposited' ? '' : '-') + plain(a.amount, dec(a.asset)),
      a.amount === undefined ? '' : sym(a.asset),
      n === 'Paid' ? refText(a.memo) : '',
      tx || '',
    ]);
  }
  const a = h('a', {
    href: URL.createObjectURL(new Blob(['\ufeff' + rows.map(csv).join('\r\n')], { type: 'text/csv' })),
    download: `leashory-${demo ? 'demo' : E.address.slice(2, 8)}-${new Date(E.now() * 1000)
      .toISOString()
      .slice(0, 10)}.csv`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`${rows.length - 1} lines saved.`);
}
function history() {
  const L = [...E.log].reverse().slice(0, 120),
    o = [];
  let d = '',
    ul;
  for (const x of L) {
    const t = day(x.time);
    if (t !== d) {
      d = t;
      o.push(h('li', h('h3', t)));
    }
    const [a, b, m] = SAY[x.name] ? SAY[x.name](x.args) : [x.name, ''];
    o.push(
      h(
        'li',
        h(
          'div',
          h('time', clock(x.time)),
          h(
            'span',
            a,
            b && h('div.dim.sm', b),
            x.tx &&
              E.chain.explorer &&
              h(
                'a.sm',
                { href: `${E.chain.explorer}/tx/${x.tx}`, target: '_blank', rel: 'noopener' },
                'See it on the chain'
              )
          ),
          h('span.m', m || '')
        )
      )
    );
  }
  return [
    h('h2', 'History'),
    h(
      'p.dim',
      'Times are in UTC. Refused payments are not here: a refusal leaves nothing in the vault’s log.'
    ),
    E.logFailed &&
      h('.res.no', 'The history could not be loaded right now. Balances and leashes are not affected.'),
    E.log.length > 120 &&
      h('p.dim', `The newest 120 of ${E.log.length} lines. The spreadsheet has them all.`),
    E.log.length > 0 && h('.row.end', btn('Save as a spreadsheet', saveLog, '.out')),
    h('ul.hist', o),
  ];
}

/* opening a vault */
function setup() {
  if (!demo && !NET.contracts)
    return [
      h('h2', 'The live vault is not open yet'),
      h(
        'p',
        'The contracts are written and tested, but not on Robinhood Chain yet. Until then you can try every step in the demo, without a wallet.'
      ),
      h(
        '.row.end',
        btn('Open the demo', () => {
          location.href = '/app?demo';
        })
      ),
    ];
  if (!demo && !E.me) {
    const l = wallets(),
      err = h('p.err', { role: 'alert' });
    return [
      h('h2', 'Connect your wallet'),
      h(
        'p',
        'The wallet is one of the two keys of your vault. Connecting shows your address and moves nothing.'
      ),
      h(
        'p.dim',
        'By using the app you agree to the ',
        h('a', { href: '/docs/terms' }, 'terms'),
        '. They also say what this page knows about you.'
      ),
      l.length
        ? h(
            '.row.end',
            l.map((w) =>
              btn(w.name, async () => {
                err.textContent = '';
                try {
                  await E.connect(w);
                  render();
                } catch (e) {
                  err.textContent = e.message;
                }
              })
            )
          )
        : /Android|iPhone|iPad/i.test(navigator.userAgent) ||
          (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
        ? [
            h(
              '.row.end',
              h(
                'a.btn',
                { href: `https://link.metamask.io/dapp/${location.host}/app` },
                'Open it in MetaMask'
              )
            ),
            h(
              'p.dim',
              `On a phone the vault opens inside your wallet app. With another wallet, open its browser and go to ${location.host}/app.`
            ),
          ]
        : h('.res', h('b', 'No wallet found'), 'Open this page in a browser with a wallet installed.'),
      err,
      h(
        '.row.end',
        lnk('Or try the demo first', () => {
          location.href = '/app?demo';
        })
      ),
    ];
  }
  const st = demo ? E.step : (K.step ||= {}),
    k = demo ? null : E.key(st.key) || ((st.key = null), null),
    err = h('p.err', { role: 'alert' }),
    say = h('p.dim.sm', { role: 'status' }),
    task = (n, t, done, ...c) => h('.task' + (done ? '.done' : ''), h('h3', `${n}. ${t}`), !done && c);
  const keep = () => {
    if (demo) E.save();
    render();
  };
  if (!demo && !st.key && keys.list().length) st.key = keys.list().at(-1).hash;
  const have = !!st.key && !st.fresh,
    safe = demo ? have : !!E.key(st.key)?.backedUp;
  if (!demo && safe && !st.reg)
    E.registered(st.key)
      .then((y) => {
        if (y && !st.reg && !busy) {
          st.reg = 1;
          render();
        }
      })
      .catch(() => {});
  const opened = () => {
    open = null;
    sel = 0;
    tab = 'money';
    render();
    top();
    toast('Your vault is open. Add some money.');
  };
  return [
    h('h2', 'Open a vault'),
    h('p', 'Your vault has two keys: your wallet, and a quantum-safe key made here.'),
    task(
      1,
      'Make the quantum-safe key',
      have,
      maker((x) => {
        st.key = x;
        keep();
      }),
      !demo &&
        loader((x) => {
          st.key = x;
          keep();
        }),
      !demo &&
        st.fresh &&
        h(
          '.row.end',
          lnk('Keep the key I have', () => {
            st.fresh = 0;
            render();
          })
        )
    ),
    !demo && have && task(2, 'Back it up', safe, !safe && backup(E.key(st.key), render)),
    have &&
      safe &&
      task(
        demo ? 2 : 3,
        'Register it',
        st.reg,
        h(
          'p.dim',
          'The contract works your public key out once and keeps the result. This is the most expensive step, about 12 million gas.'
        ),
        err,
        say,
        h(
          '.row.end',
          ((b) => b)(
            btn('Register the key', async (ev) => {
              const b = ev.currentTarget;
              b.disabled = busy = true;
              err.textContent = '';
              try {
                if (!demo)
                  await E.register(E.key(st.key), (m) => {
                    say.textContent = m;
                  });
                busy = false;
                st.reg = 1;
                keep();
              } catch (e) {
                b.disabled = busy = false;
                say.textContent = '';
                err.textContent = e.message;
              }
            })
          )
        )
      ),
    have &&
      st.reg &&
      task(
        demo ? 3 : 4,
        'Open the vault',
        false,
        h('p.dim', 'Both keys sign once. After this, only the two together can take money out.'),
        !demo && field('po', 'Password of the key', { type: 'password' }),
        err,
        say,
        h(
          '.row.end',
          btn('Open the vault', async (ev) => {
            const b = ev.currentTarget;
            b.disabled = busy = true;
            err.textContent = '';
            try {
              await E.open(st.key, K.po, (m) => {
                say.textContent = m;
              });
              busy = false;
              K = {};
              opened();
            } catch (e) {
              b.disabled = busy = false;
              say.textContent = '';
              err.textContent = e.message;
            }
          })
        )
      ),
    !demo &&
      have &&
      h(
        'details.task',
        h('summary', 'I forgot the password'),
        h(
          'p.dim',
          'Nobody can reset it. This vault is not open yet, so nothing is locked in: make a new key and choose a new password. The old key stays in this browser, but this vault will not use it.'
        ),
        h(
          '.row.end',
          btn(
            'Make a new key',
            () => {
              K = { step: { fresh: 1 } };
              render();
              top();
            },
            '.out'
          )
        )
      ),
    !demo &&
      h(
        'details.task',
        h('summary', 'I have the address of a vault'),
        h('p.dim', 'For a backup address or a new owner.'),
        field('v', 'Address of the vault'),
        h(
          '.row.end',
          btn(
            'Show it',
            async () => {
              try {
                await E.pick(K.v || '');
                K = {};
                render();
              } catch (e) {
                toast(e.message.startsWith('invalid') ? 'That is not a valid address.' : e.message);
              }
            },
            '.out'
          )
        )
      ),
  ];
}

/* ---------- start ---------- */
document.title = demo ? 'Demo · Leashory vault' : 'Leashory vault';
E.onchange = () => render();
import('./stage/stage.js')
  .then((m) => {
    sky = m.stage($('#gl'), $('#sky'));
    drawSky();
  })
  .catch((e) => {
    console.warn('No 3D here:', e.message);
    $('#sky').classList.add('still');
  });
E.load()
  .catch((e) => toast(e.message))
  .then(() => render());
if (__DEV__)
  window.A = {
    E,
    render,
    pay: vaultI.getFunction('pay').selector,
    get S() {
      return { tab, open, sel, draft };
    },
  };
setInterval(async () => {
  if (document.hidden || busy || $('#sheet').open) return;
  if (!demo && NET.contracts && E.address) await E.refresh().catch(() => {});
  render(true);
}, 15000);
