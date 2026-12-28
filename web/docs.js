// The documentation: docs/NN-name.html -> /docs/name. The first line of each file holds title | summary | group | short name. Also makes the search index, robots.txt, llms.txt, the feed and the sitemap.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { AbiCoder, Interface, id, keccak256, toUtf8Bytes } from 'ethers';
import { esc, n } from './parts.js';
const flat = (h) =>
  h
    .replace(/<pre[\s\S]*?<\/pre>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
const day = (d) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
// What each function is for. A function of the contract without a line here stops the build, so this list can't fall behind.
const DO = {
  pay: ['Agent', 'Pays a listed place. The memo is written in the event.'],
  receive: ['Anyone', 'Adds ETH.'],
  depositUsdg: ['Anyone', 'Adds USDG. Needs an allowance for the vault first.'],
  freeze: ['Owner or guard', 'Stops every agent.'],
  freezeWithKey: ['Key alone, sent by anyone', 'The same without the wallet.'],
  shorten: ['Owner', 'Lowers limits or brings the end closer.'],
  removeRecipient: [
    'Owner',
    'Takes a place off the list. The last one can’t be removed: end the leash instead.',
  ],
  revoke: ['Owner', 'Ends a leash for good.'],
  cancelRecovery: ['Owner', 'Stops a running recovery.'],
  cancelRecoveryWithKey: ['Key alone, sent by anyone', 'The same without the wallet.'],
  newLeash: ['Both keys', 'Sets a leash and gives its number.'],
  changeLeash: ['Both keys', 'Changes limits, places and end. The agent and the currency stay.'],
  unfreeze: ['Both keys', 'Lets the agents pay again.'],
  withdraw: ['Both keys', 'Takes out ETH, USDG or another ERC-20 token.'],
  changeKey: ['Both keys and the new key', 'Replaces the quantum-safe key.'],
  setRecovery: ['Both keys', 'Sets the backup address. The zero address removes it.'],
  setGuard: ['Both keys', 'Sets the guard. The zero address removes it.'],
  proposeOwner: [
    'Both keys',
    'Offers the vault to a new wallet for 7 days. The zero address takes the offer back.',
  ],
  acceptOwner: ['The new wallet', 'Accepts the offer. The vault comes back frozen.'],
  startRecovery: ['Backup address and its new key', 'Starts the 14 days.'],
  finishRecovery: ['Backup address', 'Takes the vault over after 14 days. It comes back frozen.'],
};
const READ = {
  owner: 'The owner wallet.',
  pendingOwner: 'The wallet the vault is offered to.',
  offerEnds: 'When that offer runs out.',
  guard: 'The guard, or the zero address.',
  recovery: 'The backup address, or the zero address.',
  recoveryReadyAt: 'When a running recovery can finish. 0 if none runs.',
  recoveryKey: 'The new key of a running recovery.',
  frozen: 'Are payments stopped?',
  keyHash: 'Hash of the quantum-safe public key.',
  nonce: 'Goes into the next two-key signature.',
  leashCount: 'Number of leashes. They are numbered from 1.',
  leash: 'Agent, asset, limits, what was spent, end, and whether it was ended.',
  recipientsOf: 'The listed places of a leash.',
  leftToday: 'What a leash may still pay today, at most.',
  check: '0 if the payment would pass, or the code of the error.',
  wasAgent: 'Was this address ever an agent here?',
  digest: 'The message the quantum-safe key has to sign.',
  factory: 'The factory that opened it.',
  keys: 'The key store.',
  usdg: 'The USDG contract.',
  maxEth: 'Deposit limit for ETH.',
  maxUsdg: 'Deposit limit for USDG.',
  MAX_RECIPIENTS: '8.',
  MAX_LENGTH: '366 days.',
  RECOVERY_DELAY: '14 days.',
  OFFER_LENGTH: '7 days.',
};
const FAC = {
    open: 'Opens a vault for the sender. The key signs once to prove that it works.',
    isVault: 'Was this vault opened here?',
    vaultsOf: 'Vaults a wallet opened or received.',
    openDigest: 'The message for opening.',
    keys: 'The key store.',
    usdg: 'The USDG contract.',
    maxEth: 'Deposit limit for ETH in new vaults.',
    maxUsdg: 'Deposit limit for USDG in new vaults.',
    register: 'Stores a public key in its worked-out form.',
    registerPart: 'The same in five smaller steps.',
    isRegistered: 'Is the key complete?',
    verify: 'Is this a valid signature by that key?',
    partStore: 'Where a part is stored.',
  },
  INTERNAL = ['ownerChanged', 'OPEN', 'PARTS'];
const sigOf = (f) =>
  `<code>${esc(
    f.type === 'receive'
      ? 'receive()'
      : `${f.name}(${(f.inputs || [])
          .map(
            (i) => (i.type === 'tuple' ? 'Terms' : i.type) + (i.name ? ' ' + i.name.replace(/_$/, '') : '')
          )
          .join(', ')})`
  )}</code>`;
const flow = (label, a) =>
  `<div class="flow" role="img" aria-label="${esc(label)}">${a
    .map((x) =>
      typeof x === 'string'
        ? `<i>${x}</i>`
        : `<div><b>${x[0]}</b>${x
            .slice(1)
            .map((t) => `<span>${t}</span>`)
            .join('')}</div>`
    )
    .join('')}</div>`;

export function docs({ here, root, out, V, P, site, main, page }) {
  const art = (c) =>
      createRequire(import.meta.url)(path.join(root, `chain/artifacts/contracts/${c}.sol/${c}.json`)).abi,
    vault = art('LeashVault'),
    fac = art('LeashFactory'),
    key = art('LeashKeys'),
    log = JSON.parse(fs.readFileSync(path.join(here, 'data/log.json'), 'utf8')),
    need = (m, k) => {
      if (!m[k]) throw new Error('docs.js: no line for ' + k);
      return m[k];
    };
  fs.mkdirSync(path.join(out, 'abi'));
  for (const [c, a] of [
    ['LeashVault', vault],
    ['LeashFactory', fac],
    ['LeashKeys', key],
  ])
    fs.writeFileSync(path.join(out, 'abi', c + '.json'), JSON.stringify(a, null, 1));
  const src = fs.readFileSync(path.join(root, 'chain/contracts/LeashVault.sol'), 'utf8'),
    acts = [...src.matchAll(/keccak256\(\s*"(Leashory\.v1\.[^"]+)"\s*\)/g)].map((m) => m[1]),
    fns = vault.filter((x) => x.type === 'function'),
    actNames = new Set([...src.matchAll(/bytes32 public constant (\w+)/g)].map((m) => m[1])),
    writes = [
      ...vault.filter((x) => x.type === 'receive'),
      ...fns.filter((f) => f.stateMutability !== 'view'),
    ],
    order = Object.keys(DO),
    nm = (f) => f.name || 'receive';
  const gas = Object.fromEntries(P.gas),
    eth = (g) => {
      const v = g * 0.02e-9;
      return v < 1e-4 ? v.toFixed(7) : v.toFixed(5);
    },
    start = gas['register the key'] + gas['open a vault'] + gas['set a leash'];
  const guardText = acts.find((x) => x.includes('SetGuard')),
    C = AbiCoder.defaultAbiCoder(),
    ex = {
      chain: 4663,
      vault: '0x1111111111111111111111111111111111111111',
      nonce: 5,
      deadline: 1800000000,
      guard: '0x2222222222222222222222222222222222222222',
    },
    dig = keccak256(
      C.encode(
        ['bytes32', 'uint256', 'address', 'uint256', 'uint64', 'bytes32'],
        [
          id(guardText),
          ex.chain,
          ex.vault,
          ex.nonce,
          ex.deadline,
          keccak256(C.encode(['address'], [ex.guard])),
        ]
      )
    );
  const errs = [
      'NoSuchLeash',
      'NotAgent',
      'IsFrozen',
      'IsRevoked',
      'Ended',
      'NotAllowed',
      'ZeroAmount',
      'OverPayment',
      'OverDaily',
      'OverTotal',
      'NotEnough',
    ],
    I = new Interface(vault),
    T = (rows) => rows.join('');
  const X = {
    ...V,
    'fig-parts': flow(
      'You set the leash with two keys. The vault holds the money. The agent pays the places on its list.',
      [
        ['You', 'Wallet', 'Quantum-safe key'],
        'set the leash',
        ['Vault', 'Your ETH and USDG', 'The limits'],
        'checks each payment',
        ['Agent', 'Its own key', 'Pays listed places'],
      ]
    ),
    'fig-contracts': flow('The factory opens vaults. A vault asks the key store to check signatures.', [
      ['LeashFactory', 'Opens vaults', 'Knows the real ones'],
      'opens',
      ['LeashVault', 'Money and rules', 'One for each vault'],
      'asks',
      ['LeashKeys', 'Public keys', 'Checks signatures'],
    ]),
    'gas-start': `${Math.round(start / 1e5) / 10} million`,
    'eth-start': eth(start),
    'gas:freeze-n': n(gas.freeze),
    'gas-eth': T(
      P.gas.map(
        ([k, v]) =>
          `<tr><th scope="row">${esc(k[0].toUpperCase() + k.slice(1))}</th><td data-gas="${v}">${n(
            v
          )}</td><td>${eth(v)}</td></tr>`
      )
    ),
    'log-date': day(log.changes[0].date),
    usdg: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
    'factory-or': main ? main.factory : '0x...   # listed on the proof page once it is live',
    'abi-do': T(
      writes
        .sort((a, b) => order.indexOf(nm(a)) - order.indexOf(nm(b)))
        .map((f) => {
          const [who, what] = need(DO, nm(f));
          return `<tr><td>${sigOf(f)}</td><td>${who}</td><td>${what}</td></tr>`;
        })
    ),
    'abi-read': T(
      fns
        .filter((f) => f.stateMutability === 'view' && !(actNames.has(f.name) && !READ[f.name]))
        .sort((a, b) => Object.keys(READ).indexOf(a.name) - Object.keys(READ).indexOf(b.name))
        .map((f) => `<tr><td>${sigOf(f)}</td><td>${need(READ, f.name)}</td></tr>`)
    ),
    'abi-events': T(
      vault
        .filter((x) => x.type === 'event')
        .map(
          (e) =>
            `<li><code>${esc(e.name)}(${e.inputs
              .map((i) => `${i.type === 'tuple' ? 'Terms' : i.type}${i.indexed ? ' indexed' : ''} ${i.name}`)
              .join(', ')})</code></li>`
        )
    ),
    'abi-factory': T(
      [...fac.map((f) => ['Factory', f]), ...key.map((f) => ['Key store', f])]
        .filter(([, f]) => f.type === 'function' && !INTERNAL.includes(f.name))
        .map(([w, f]) => `<tr><td>${sigOf(f)}</td><td>${w}. ${need(FAC, f.name)}</td></tr>`)
    ),
    selectors: T(
      errs.map((e) => `<tr><th scope="row">${e}</th><td class="mono">${I.getError(e).selector}</td></tr>`)
    ),
    actions: T(acts.map((a) => `<tr><td><code>${esc(a)}</code></td><td class="mono">${id(a)}</td></tr>`)),
    vector: `<dl class="def code vec"><dt>action</dt><dd class="mono">${esc(guardText)}</dd>${[
      ['chainId', ex.chain],
      ['vault', ex.vault],
      ['nonce', ex.nonce],
      ['deadline', ex.deadline],
      ['guard', ex.guard],
      ['digest', dig],
    ]
      .map(([k, v]) => `<dt>${k}</dt><dd class="mono">${v}</dd>`)
      .join('')}</dl>`,
    status: T(
      log.status.map(([a, b, c, d]) => {
        if (!d) throw new Error('log.json: no evidence for ' + a);
        return `<tr><th scope="row">${esc(a)}</th><td><b>${esc(b)}</b></td><td>${esc(c)}</td><td>${
          Array.isArray(d)
            ? d
                .map(
                  ([t, u]) =>
                    `<a href="${esc(u)}"${/^https/.test(u) ? ' target="_blank" rel="noopener"' : ''}>${esc(
                      t
                    )}</a>`
                )
                .join('<br>')
            : `<span class="dim">${esc(d)}</span>`
        }</td></tr>`;
      })
    ),
    plan: T(
      log.plan.map(([a, b, d]) => `<li><b>${esc(a)}</b> ${esc(b)} <span class="dim">${esc(d)}</span></li>`)
    ),
    changes:
      log.changes
        .map(
          (c) =>
            `<section id="${c.id}"><h2>${esc(c.title)}</h2><p class="dim"><time datetime="${c.date}">${day(
              c.date
            )}</time></p><ul>${c.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>`
        )
        .join('\n') + '\n<p class="dim">Also as a <a href="/changelog.xml">feed</a>.</p>',
    report: site.github
      ? `Report it privately on <a href="${esc(
          site.github
        )}/security/advisories/new" target="_blank" rel="noopener">GitHub</a>. Only the maintainers see it.`
      : site.x || site.telegram
      ? `Write to us on ${[
          site.x && `<a href="${esc(site.x)}" target="_blank" rel="noopener">X</a>`,
          site.telegram && `<a href="${esc(site.telegram)}" target="_blank" rel="noopener">Telegram</a>`,
        ]
          .filter(Boolean)
          .join(' or ')}. Ask for a private way first and don’t post the details.`
      : 'There is no address for this yet. It will be listed here before the contracts go live.',
    'token-note': site.ca
      ? `Yes, ${esc(
          site.ticker
        )}. Its address is on the <a href="/">home page</a>. The vault works the same without it.`
      : 'Not yet. If its address is not on the <a href="/">home page</a>, it is not ours. The vault works the same without one.',
  };
  const fill = (t, f) =>
    t.replace(/\{\{([\w:. -]+)\}\}/g, (_, k) => {
      if (X[k] === undefined) throw new Error(`${f}: nothing for {{${k}}}`);
      return X[k];
    });
  const L = fs
    .readdirSync(path.join(here, 'docs'))
    .sort()
    .map((f) => {
      const t = fs.readFileSync(path.join(here, 'docs', f), 'utf8'),
        m = t.match(/^<!-- (.+?) \| (.+?) \| (.+?) \| (.+?) -->\s*/),
        name = f.replace(/^\d+-|\.html$/g, ''),
        body = fill(t.slice(m[0].length), f);
      return {
        name,
        url: name === 'index' ? '/docs' : '/docs/' + name,
        title: m[1],
        sum: m[2],
        group: m[3],
        short: m[4],
        body,
        parts: [...body.matchAll(/<section id="([\w-]+)"><h2>(.*?)<\/h2>([\s\S]*?)<\/section>/g)].map(
          (x) => ({ id: x[1], t: flat(x[2]), x: flat(x[3]) })
        ),
      };
    });
  const groups = [...new Set(L.map((p) => p.group))];
  fs.mkdirSync(path.join(out, 'docs'));
  L.forEach((p, i) => {
    const nav = groups
        .map(
          (g) =>
            `<p>${g}</p><ul>${L.filter((q) => q.group === g)
              .map((q) =>
                q === p
                  ? `<li class="here"><a href="${q.url}" aria-current="page">${
                      q.short
                    }</a><div class="on"><i id="paid"></i>${p.parts
                      .map((s) => `<a href="#${s.id}">${esc(s.t)}</a>`)
                      .join('')}</div></li>`
                  : `<li><a href="${q.url}">${q.short}</a></li>`
              )
              .join('')}</ul>`
        )
        .join(''),
      a = L[i - 1],
      b = L[i + 1];
    fs.writeFileSync(
      path.join(out, i ? `docs/${p.name}.html` : 'docs.html'),
      page({
        title: (i ? p.title + ' · ' : '') + 'Leashory docs',
        sum: p.sum,
        url: p.url,
        cls: i ? 'docs' : 'docs first',
        bar: V['bar-docs'],
        foot: V.foot,
        js: 'pages',
        body: `<div class="title"><h1>${p.title}</h1><p>${p.sum}</p>${
          i ? '' : '<img src="/img/perch.webp" alt="" width="1000" height="1065">'
        }</div>
<div class="cols"><details class="toc" open><summary>Contents</summary><search><label for="q">Search the docs</label><input id="q" type="search" autocomplete="off"><div id="found" role="status"></div></search><nav aria-label="Docs">${nav}</nav></details>
<article>${p.body}<nav class="turn" aria-label="Next and previous page">${
          a ? `<a href="${a.url}"><small>Before</small>${a.short}</a>` : '<span></span>'
        }${b ? `<a href="${b.url}"><small>Next</small>${b.short}</a>` : ''}</nav></article></div>`,
      })
    );
  });
  fs.writeFileSync(
    path.join(out, 'search.json'),
    JSON.stringify(L.flatMap((p) => p.parts.map((s) => [p.short, `${p.url}#${s.id}`, s.t, s.x])))
  );
  const at = site.url || '',
    every = ['/', '/app', ...L.map((p) => p.url), '/proof'];
  fs.writeFileSync(
    path.join(out, 'robots.txt'),
    `User-agent: *\nAllow: /\n${at ? `Sitemap: ${at}/sitemap.xml\n` : ''}`
  );
  if (at)
    fs.writeFileSync(
      path.join(out, 'sitemap.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${every
        .map((u) => `<url><loc>${esc(at + u)}</loc></url>`)
        .join('\n')}\n</urlset>\n`
    );
  fs.writeFileSync(
    path.join(out, 'llms.txt'),
    `# Leashory\n\n> A vault on Robinhood Chain that lets an AI agent pay, inside limits its owner set. Loosening takes two keys (a wallet and a quantum-safe ML-DSA-44 key), tightening and stopping take one. ${
      main ? 'Live, not audited.' : 'Not on the chain yet.'
    }\n\n${groups
      .map(
        (g) =>
          `## ${g}\n\n${L.filter((p) => p.group === g)
            .map((p) => `- [${p.short}](${at}${p.url}): ${p.sum}`)
            .join('\n')}`
      )
      .join(
        '\n\n'
      )}\n\n## More\n\n- [Proof](${at}/proof): tests, source code, known risks\n- [Vault ABI](${at}/abi/LeashVault.json)\n`
  );
  fs.writeFileSync(
    path.join(out, 'changelog.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Leashory changes</title><link>${esc(
      at
    )}/docs/changes</link><description>What changed in Leashory</description>\n${log.changes
      .map(
        (c) =>
          `<item><title>${esc(c.title)}</title><link>${esc(at)}/docs/changes#${
            c.id
          }</link><guid isPermaLink="false">leashory-${c.id}</guid><pubDate>${new Date(
            c.date + 'T12:00:00Z'
          ).toUTCString()}</pubDate><description>${esc(c.items.join(' '))}</description></item>`
      )
      .join('\n')}\n</channel></rss>\n`
  );
  return L.length;
}
