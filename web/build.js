// node build.js        -> ../site  (what would go live)
// node build.js --fork -> ../.fork (what would go live, on the copy of Robinhood Chain that chain/scripts/rehearse.js --stay keeps running)
// node build.js --practice -> ../.practice (for trying a real wallet on the chain of chain/scripts/practice.js)
// node build.js --dev  -> ../.dev  (the same, plus a local test chain behind ?net=local)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import { parts, page } from './parts.js';
import { docs } from './docs.js';
const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.join(here, '..'),
  dev = process.argv.includes('--dev'),
  fork = process.argv.includes('--fork'),
  prac = process.argv.includes('--practice'),
  out = path.join(root, dev ? '.dev' : fork ? '.fork' : prac ? '.practice' : 'site');
const json = (f) => {
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  },
  site = json(path.join(here, 'site.json')),
  dep = (n) => json(path.join(root, 'chain/deployments', n + '.json')),
  RPC = 'https://rpc.mainnet.chain.robinhood.com',
  BACK = 'https://robinhood-rpc.publicnode.com';
const cfg = {
  mainnet: {
    id: 4663,
    name: 'Robinhood Chain',
    rpc: fork ? ['/rpc/mainnet'] : ['/rpc/mainnet', RPC, BACK],
    publicRpc: fork ? 'http://127.0.0.1:8559' : RPC,
    ...(fork ? {} : { walletRpc: [BACK, RPC] }),
    explorer: 'https://robinhoodchain.blockscout.com',
    contracts: dep(fork ? 'fork' : 'mainnet'),
  },
  ...(prac
    ? {
        local: {
          id: 46639999,
          name: 'Leashory practice chain',
          rpc: ['/rpc/local'],
          publicRpc: 'http://127.0.0.1:8560',
          explorer: null,
          contracts: dep('practice'),
        },
      }
    : {}),
  ...(dev
    ? {
        local: {
          id: 31337,
          name: 'Local test chain',
          rpc: ['/rpc/local'],
          publicRpc: 'http://127.0.0.1:8555',
          explorer: null,
          contracts: dep('local'),
        },
      }
    : {}),
};
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(here, 'public'), out, { recursive: true });
await esbuild.build({
  entryPoints: {
    app: path.join(here, 'src/app.js'),
    stage: path.join(here, 'src/stage/stage.js'),
    home: path.join(here, 'src/home.js'),
    pages: path.join(here, 'src/pages.js'),
    proof: path.join(here, 'src/proof.js'),
  },
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  minify: !dev,
  legalComments: 'none',
  outdir: path.join(out, 'js'),
  define: {
    __CFG__: JSON.stringify(cfg),
    __DEV__: String(dev || fork || prac),
    __PRACTICE__: String(prac),
    __SITE__: JSON.stringify(site),
  },
});
await esbuild.build({
  entryPoints: ['app', 'home', 'pages'].map((n) => path.join(here, `src/${n}.css`)),
  bundle: true,
  minify: !dev,
  external: ['/fonts/*', '/img/*'],
  outdir: path.join(out, 'css'),
});
const V = parts(
  json(path.join(here, 'data/proof.json')),
  site,
  cfg.mainnet.contracts,
  json(path.join(root, 'chain/deployments', (fork ? 'fork' : 'mainnet') + '-flow.json')),
  fork ? null : json(path.join(here, 'data/run.json'))
); // {{name}} in a page is filled in from here
for (const f of fs.readdirSync(path.join(here, 'pages')))
  fs.writeFileSync(
    path.join(out, f),
    fs.readFileSync(path.join(here, 'pages', f), 'utf8').replace(/\{\{([\w:. -]+)\}\}/g, (_, k) => {
      if (V[k] === undefined) throw new Error(`${f}: nothing for {{${k}}}`);
      return V[k];
    })
  );
const pagesMade = docs({
  here,
  root,
  out,
  V,
  P: json(path.join(here, 'data/proof.json')),
  site,
  main: cfg.mainnet.contracts,
  page: page(site),
});
fs.mkdirSync(path.join(out, 'source'));
for (const s of json(path.join(here, 'data/proof.json')).sources) {
  const b = fs.readFileSync(path.join(root, 'chain/contracts', s.name + '.sol'));
  if (createHash('sha256').update(b).digest('hex') !== s.sha256 && !dev && !fork && !prac)
    throw new Error(`${s.name}.sol changed after the tests ran. Run: node proof-data.mjs`);
  fs.writeFileSync(path.join(out, 'source', s.name + '.sol'), b);
}
fs.writeFileSync(
  path.join(out, '_headers'),
  `/*\n  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' ${RPC} ${BACK}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Strict-Transport-Security: max-age=31536000\n` +
    ['/', '/app', '/docs', '/docs/*', '/proof']
      .map((x) => `${x}\n  Cache-Control: public, max-age=0, must-revalidate, no-transform\n`)
      .join('')
); // no-transform: the host must not add scripts of its own to a page
if (site.github) {
  fs.mkdirSync(path.join(out, '.well-known'));
  fs.writeFileSync(
    path.join(out, '.well-known/security.txt'),
    `Contact: ${site.github}/security/advisories/new\nExpires: 2027-12-01T00:00:00.000Z\nPreferred-Languages: en\nCanonical: ${site.url}/.well-known/security.txt\nPolicy: ${site.url}/docs/security#report\n`
  );
}
// Every address of a script, a style or a picture carries the fingerprint of its content, so a browser never mixes files of two versions. Pictures first, then what names them.
{
  const mark = (f) =>
      createHash('sha256')
        .update(fs.readFileSync(path.join(out, f)))
        .digest('hex')
        .slice(0, 10),
    edit = (f, g) => {
      const p = path.join(out, f),
        a = fs.readFileSync(p, 'utf8'),
        b = g(a);
      if (a !== b) fs.writeFileSync(p, b);
    },
    all = (d, x) =>
      fs
        .readdirSync(path.join(out, d), { recursive: true })
        .map((f) => path.join(d, f).replaceAll('\\', '/'))
        .filter((f) => f.endsWith(x));
  const img = (t) =>
      t.replace(/\/img\/[\w-]+\.webp(?!\?)/g, (u) =>
        fs.existsSync(path.join(out, u)) ? `${u}?v=${mark(u)}` : u
      ),
    js = all('js', '.js'),
    chunks = js.filter((f) => /chunk-/.test(f)),
    pagesJs = js.filter((f) => !chunks.includes(f) && f !== 'js/stage.js');
  for (const f of [...js, ...all('css', '.css')]) edit(f, img);
  const deep = {},
    has = new Set(chunks.map((f) => path.basename(f))),
    refs = (t) =>
      t.replace(/\.\/(chunk-[A-Z0-9]+\.js)(?!\?)/g, (u, n) => (has.has(n) ? `${u}?v=${chunk(n)}` : u)),
    chunk = (n) => {
      if (!deep[n]) {
        edit('js/' + n, refs);
        deep[n] = mark('js/' + n);
      }
      return deep[n];
    };
  edit('js/stage.js', refs);
  for (const f of pagesJs)
    edit(f, (t) => refs(t).replace(/\.\/stage\.js(?!\?)/g, `./stage.js?v=${mark('js/stage.js')}`));
  for (const f of all('.', '.html'))
    edit(f, (t) =>
      img(t).replace(
        /((?:href|src)=")(\/(?:css|js)\/[\w-]+\.(?:css|js))"/g,
        (_, a, u) => `${a}${u}?v=${mark(u)}"`
      )
    );
}
const kb = (f) => Math.round(fs.statSync(path.join(out, f)).size / 1024) + ' KB';
console.log(
  path.basename(out),
  pagesMade,
  'docs pages',
  'app',
  kb('js/app.js'),
  'stage',
  kb('js/stage.js'),
  'home',
  kb('js/home.js'),
  'proof',
  kb('js/proof.js'),
  cfg.mainnet.contracts ? 'mainnet contracts set' : 'no mainnet contracts'
);
