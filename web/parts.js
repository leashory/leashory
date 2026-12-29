// Pieces that the pages share, filled in by build.js. Numbers on the pages come from data/proof.json (made by proof-data.mjs), never typed by hand; the number of mutations comes from the security review.
import { money } from './src/core/run.js';
export const esc = (s) =>
    String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  n = (x) => Number(x).toLocaleString('en');
const X =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.8 3h3.3l-7.2 8.2L22.4 21h-6.600l-5.200-6.800L4.700 21H1.400l7.700-8.800L1 3h6.800l4.700 6.200L17.800 3zm-1.200 16h1.800L6.900 4.900H4.900z"/></svg>',
  TG =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.9 4.100 18.700 19.600c-.2 1.100-.9 1.300-1.800.8l-4.900-3.600-2.400 2.300c-.3.3-.5.5-1 .5l.4-5 9.100-8.200c.4-.4-.1-.6-.6-.2L6.200 13.300l-4.900-1.500c-1-.3-1-1 .2-1.500L20.500 2.900c.9-.3 1.700.2 1.400 1.200z"/></svg>',
  GH =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.800 8.205 11.385.6.113.820-.258.820-.577 0-.285-.010-1.040-.015-2.040-3.338.724-4.042-1.610-4.042-1.610C4.422 18.070 3.633 17.700 3.633 17.700c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.070 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.760-1.605-2.665-.300-5.466-1.332-5.466-5.930 0-1.310.465-2.380 1.235-3.220-.135-.303-.540-1.523.105-3.176 0 0 1.005-.322 3.300 1.230.960-.267 1.980-.399 3-.405 1.020.006 2.040.138 3 .405 2.280-1.552 3.285-1.230 3.285-1.230.645 1.653.240 2.873.120 3.176.765.840 1.230 1.910 1.230 3.220 0 4.610-2.805 5.625-5.475 5.920.420.360.810 1.096.810 2.220 0 1.606-.015 2.896-.015 3.286 0 .315.210.690.825.570C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>';
const soc = (name, url, icon) =>
  url
    ? `<a class="ic" href="${esc(url)}" target="_blank" rel="noopener" aria-label="${name}">${icon}</a>`
    : `<a class="ic" role="link" aria-disabled="true" aria-label="${name}, coming soon">${icon}<small>Soon</small></a>`;
const socs = (site) =>
  soc('X', site.x, X) + soc('GitHub', site.github, GH) + soc('Telegram', site.telegram, TG);
const share = (site, p) =>
  site.url
    ? `<link rel="canonical" href="${esc(site.url + p)}"><meta property="og:url" content="${esc(
        site.url + p
      )}"><meta property="og:image" content="${esc(
        site.url
      )}/img/share.jpg"><meta name="twitter:card" content="summary_large_image">`
    : '';
/** A whole page around some content. */
export const page =
  (site) =>
  ({ title, sum, url, cls, bar, foot, js, body }) =>
    `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(
      sum
    )}"><meta property="og:title" content="${title}"><meta property="og:description" content="${esc(
      sum
    )}"><meta name="theme-color" content="#E8ECEF">${share(site, url)}
<link rel="icon" href="/mark.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/img/icon.png"><link rel="alternate" type="application/rss+xml" title="Leashory changes" href="/changelog.xml"><link rel="preload" href="/fonts/anton.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/css/pages.css">
</head>
<body class="${cls}">
${bar}
<main id="main">
${body}
</main>
${foot}
<script type="module" src="/js/${js}.js"></script>
</body></html>
`;
export function parts(P, site, main, flow, run) {
  const count = P.files.reduce((a, f) => a + f.tests.length, 0),
    gas = Object.fromEntries(P.gas),
    lead = (cur) =>
      `<a class="skip" href="#main">Skip to content</a>\n<header class="bar"><a class="brand" href="/"><img src="/img/logo.webp" alt="" width="46" height="35">Leashory</a><nav aria-label="Main">${[
        ['/docs', 'Docs'],
        ['/proof', 'Proof'],
      ]
        .map(([h, t]) => `<a href="${h}"${h === cur ? ' aria-current="page"' : ''}>${t}</a>`)
        .join('')}<span class="soc">${socs(
        site
      )}</span><a class="open" href="/app?demo"><span class="try">Try the </span>demo</a></nav></header>`;
  const groups = new Map();
  for (const f of P.files)
    for (const t of f.tests) {
      const g = GROUP[f.file] || t.group.replace(/^Leashory( vault)?\s*/i, '') || 'Everything at once';
      groups.set(g, [...(groups.get(g) || []), t.title]);
    }
  const ex = 'https://robinhoodchain.blockscout.com/address/',
    link = (a) => `<a class="mono" href="${ex}${a}" target="_blank" rel="noopener">${a}</a>`;
  return {
    'bar-docs': lead('/docs'),
    'bar-proof': lead('/proof'),
    'bar-none': lead(''),
    foot: `<footer class="foot"><p>Leashory is an independent project, not affiliated with Robinhood. The contracts have had no outside audit.</p><nav aria-label="Footer">${[
      ['/app', 'App'],
      ['/docs', 'Docs'],
      ['/docs/agents', 'For agents'],
      ['/proof', 'Proof'],
      ['/docs/security', 'Security'],
      ['/docs/status', 'Status'],
      ['/docs/changes', 'Changes'],
      ['/docs/terms', 'Terms and privacy'],
    ]
      .map(([h, t]) => `<a href="${h}">${t}</a>`)
      .join('')}<span class="soc">${socs(site)}</span></nav></footer>`,
    soc: socs(site),
    'live-note': main
      ? 'Vaults are live on Robinhood Chain and not audited. Start with a small amount.'
      : 'The live vault is not open yet. These are the steps as they will be, and you can try them all in the demo.',
    cli: site.npm ? `npx ${esc(site.npm)}` : 'node src/cli.js',
    'mcp-run': site.npm
      ? `"command": "npx",
      "args": ["-y", "${esc(site.npm)}", "mcp"]`
      : '"command": "node",\n      "args": ["/full/path/to/agent/src/cli.js", "mcp"]',
    install: site.npm
      ? `Node 20 or newer is all it needs. <code>npx ${esc(
          site.npm
        )}</code> gets the package from npm when you first use it.`
      : `Node 20 or newer. Get the code from ${
          site.github ? `<a href="${esc(site.github)}" target="_blank" rel="noopener">GitHub</a>` : 'us'
        }, then <code>npm install --omit=dev</code> in its <code>agent</code> folder.`,
    contact: [
      site.github && `<a href="${esc(site.github)}/issues" target="_blank" rel="noopener">GitHub</a>`,
      site.x && `<a href="${esc(site.x)}" target="_blank" rel="noopener">X</a>`,
      site.telegram && `<a href="${esc(site.telegram)}" target="_blank" rel="noopener">Telegram</a>`,
    ]
      .filter(Boolean)
      .join(' or '),
    'agent-note': site.npm
      ? `The package is on <a href="https://www.npmjs.com/package/${esc(
          site.npm
        )}" target="_blank" rel="noopener">npm</a>. Not audited.`
      : main
      ? 'The package is not on npm yet. It runs from its folder.'
      : 'The package is written and tested. It is published when the contracts go live.',
    'contracts-short': main
      ? 'Live on Robinhood Chain. <a href="/proof#chain">Addresses</a>'
      : 'Not on the chain yet. Addresses will be listed here.',
    'tests-short': `${count} tests passed on ${esc(P.date)}, on a test chain on our own computer.`,
    count,
    date: P.date,
    compiler: esc(P.compiler),
    repo: site.github
      ? `<p>Everything, with the tests and the website, is on <a href="${esc(
          site.github
        )}" target="_blank" rel="noopener">GitHub</a>.</p>`
      : '',
    chain: main
      ? `<table><tbody>${[
          ['Vault factory', main.factory],
          ['Key store and verifier', main.keys],
          ['USDG', main.usdg],
        ]
          .map(([t, a]) => `<tr><th scope="row">${t}</th><td>${link(a)}</td></tr>`)
          .join('')}</tbody></table>`
      : '<p class="big">Nothing yet.</p><p>The contracts are not on Robinhood Chain. No vault can be opened and no address that claims to be ours is real. When they go live, their addresses are listed here, with the first real payments and refusals.</p>',
    ...Object.fromEntries(
      [
        ['index', '/'],
        ['proof', '/proof'],
      ].map(([k, p]) => ['share:' + k, share(site, p)])
    ),
    flow:
      flow?.done && run
        ? cord(flow, run, main)
        : flow?.done
        ? `<h3>The first real run</h3><p>On ${esc(
            flow.date
          )} we tried the whole vault with a few cents. The refusals were sent on purpose.</p><div class="wide" tabindex="0" role="region" aria-label="First transactions"><table><tbody>${flow.steps
            .map(
              (x) =>
                `<tr><th scope="row">${esc(x.what)}</th><td>${
                  x.refused ? 'Refused: ' + esc(x.refused) : 'Done'
                }</td><td><a href="https://robinhoodchain.blockscout.com/tx/${
                  x.tx
                }" target="_blank" rel="noopener">Transaction</a></td></tr>`
            )
            .join('')}</tbody></table></div>`
        : '',
    state: main ? 'Live, not audited' : 'Not on the chain yet',
    tests: [...groups]
      .map(
        ([g, l]) =>
          `<details><summary><span>${esc(g[0].toUpperCase() + g.slice(1))}</span><b>${
            l.length
          } passed</b></summary><ul>${l
            .map((t) => `<li>${esc(t[0].toUpperCase() + t.slice(1))}</li>`)
            .join('')}</ul></details>`
      )
      .join('\n'),
    gas: P.gas
      .map(
        ([k, v]) => `<tr><th scope="row">${esc(k[0].toUpperCase() + k.slice(1))}</th><td>${n(v)}</td></tr>`
      )
      .join(''),
    ...Object.fromEntries(
      Object.entries(gas).map(([k, v]) => [
        'gas:' + k,
        `${(v / 1e6).toFixed(v < 1e6 ? 3 : 1).replace(/\.?0+$/, '')} million`,
      ])
    ),
    'gas:pay': n(gas['next payment'] || 0),
    source: P.sources
      .map(
        (s) =>
          `<tr><th scope="row"><a href="/source/${s.name}.sol" download>${s.name}.sol</a></th><td>${n(
            s.lines
          )}</td><td class="mono">${s.sha256}</td></tr>`
      )
      .join(''),
    vectors: P.vectors,
    mutations: P.mutations,
  };
}
const GROUP = {
  'test/mldsa.test.js': 'The quantum-safe signature check',
  'test/acvp.test.js': 'Official NIST test vectors',
  'test/model.test.js': 'The demo gives the same answers as the contract',
  'test/review.test.js': 'Second review: the vault',
  'test/verifier.test.js': 'Second review: forged signatures',
  'test/registry.test.js': 'Second review: the key store',
};
// The first real run as a cord: a red bead moved money, a steel bead changed a rule, and a knot is where the contract held. proof.js reads the same things again from the chain.
const SAY = { in: 'came in', paid: 'paid', out: 'taken out' };
function cord(flow, run, main) {
  if (
    run.vault !== flow.vault ||
    run.rows.length !== flow.steps.length ||
    run.rows.some((r, i) => r.id !== flow.steps[i].id)
  )
    throw new Error('data/run.json is about another run. Run: node run-data.mjs');
  const cell = (k) =>
      ['ETH', 'USDG'].map((a) => `<span data-sum="${a}.${k}">${money(run.sum[a][k], a)}</span>`).join(''),
    held = flow.steps.filter((s) => s.refused).length;
  return `<div id="run-real" data-vault="${run.vault}" data-usdg="${
    main.usdg
  }"><h3>Follow the money of the first real run</h3><p>On ${new Date(
    flow.date + 'T00:00:00Z'
  ).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })} we tried the whole vault with a few cents of our own. The ${held} refusals were sent on purpose.</p>
<dl class="sums"><div><dt>Came in</dt><dd>${cell('in')}</dd></div><div><dt>Paid by the agent</dt><dd>${cell(
    'paid'
  )}</dd></div><div><dt>Taken out by the owner</dt><dd>${cell(
    'out'
  )}</dd></div><div><dt>In the vault now</dt><dd>${cell('left')}</dd></div></dl>
<p>What came in is what was paid plus what went out. The contracts have no fee, so nothing went to Leashory. The network fees were paid by the wallets.</p>
<p class="now" id="live" role="status">Read from Robinhood Chain on ${esc(run.read)}.</p>
<p class="key" aria-hidden="true"><span class="mv">Money moved</span><span class="set">A rule or a key</span><span class="held">Refused</span></p>
<ol class="run">${flow.steps
    .map((s, i) => {
      const r = run.rows[i],
        c = s.refused ? 'held' : r.kind ? 'mv' : 'set';
      return `<li class="${c}" data-tx="${s.tx}"${s.refused ? ' data-held' : ''}><span>${esc(
        s.what
      )}</span><b>${
        s.refused
          ? 'Refused: ' + esc(s.refused)
          : r.kind
          ? `${money(r.amount, r.asset)} ${SAY[r.kind]}`
          : 'Done'
      }</b><a href="https://robinhoodchain.blockscout.com/tx/${
        s.tx
      }" target="_blank" rel="noopener" aria-label="Transaction: ${esc(s.what)}">Block ${n(
        r.block
      )}</a></li>`;
    })
    .join('')}</ol></div>`;
}
