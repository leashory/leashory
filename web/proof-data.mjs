// Runs every contract test and writes what happened to data/proof.json, which the proof page shows. node proof-data.mjs   (takes a few minutes)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { keccak256 } from 'ethers';
const here = path.dirname(fileURLToPath(import.meta.url)),
  dir = path.join(here, '../chain'),
  tmp = path.join(here, 'data'),
  run = (f, i) =>
    new Promise((ok) => {
      const j = path.join(tmp, `t${i}.json`),
        p = spawn(
          process.execPath,
          ['node_modules/hardhat/internal/cli/bootstrap.js', 'test', '--no-compile', f],
          { cwd: dir, env: { ...process.env, TEST_JSON: j } }
        );
      let o = '';
      p.stdout.on('data', (d) => {
        o += d;
      });
      p.stderr.on('data', (d) => {
        o += d;
      });
      p.on('close', () => {
        let r = null;
        try {
          r = JSON.parse(fs.readFileSync(j, 'utf8'));
          fs.unlinkSync(j);
        } catch {
          /* did not run */
        }
        ok({ f, r, o });
      });
    });
const cache = path.join(here, '.test-cache');
fs.mkdirSync(cache, { recursive: true });
const tree = (d) =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((e) => (e.isDirectory() ? tree(path.join(d, e.name)) : [path.join(d, e.name)]));
const stamp = (f) => {
  const h = createHash('sha256');
  for (const p of [
    ...tree(path.join(dir, 'contracts')),
    ...tree(path.join(dir, 'lib')),
    path.join(dir, 'hardhat.config.js'),
    path.join(here, 'src/core/model.js'),
    path.join(here, 'src/core/abi.js'),
    path.join(dir, f),
  ])
    h.update(p).update(fs.readFileSync(p));
  return h.digest('hex');
};
const files = [
    'test/vault.test.js',
    'test/mldsa.test.js',
    'test/acvp.test.js',
    'test/model.test.js',
    'test/review.test.js',
    'test/verifier.test.js',
    'test/registry.test.js',
  ],
  out = [],
  q = [...files.entries()];
await Promise.all(
  [0, 1, 2].map(async () => {
    for (let x; (x = q.shift()); ) {
      // a file that passed on exactly these contracts and this test code is not run again
      const id = stamp(x[1]),
        keep = path.join(cache, path.basename(x[1]) + '.json'),
        old = fs.existsSync(keep) ? JSON.parse(fs.readFileSync(keep, 'utf8')) : null;
      if (old?.id === id) {
        out[x[0]] = old.x;
        continue;
      }
      const y = (out[x[0]] = await run(x[1], x[0]));
      console.log(x[1], y.r ? `${y.r.stats.passes} passed, ${y.r.stats.failures} failed` : 'did not run');
      if (y.r && !y.r.stats.failures && y.r.stats.passes)
        fs.writeFileSync(keep, JSON.stringify({ id, x: y }));
    }
  })
);
const bad = out.filter((x) => !x.r || x.r.stats.failures || !x.r.stats.passes);
if (bad.length) {
  for (const b of bad)
    console.log(
      b.f,
      b.o.slice(-1500),
      JSON.stringify(b.r?.failures?.map((t) => [t.fullTitle, t.err?.message])).slice(0, 1500)
    );
  process.exit(1);
}
const S = ['LeashVault', 'LeashFactory', 'LeashKeys', 'MLDSA44', 'DataStore', 'Common'].map((n) => {
  const b = fs.readFileSync(path.join(dir, 'contracts', n + '.sol')),
    a = path.join(dir, 'artifacts/contracts', n + '.sol', n + '.json'),
    art = fs.existsSync(a) ? JSON.parse(fs.readFileSync(a)) : null;
  return {
    name: n,
    sha256: createHash('sha256').update(b).digest('hex'),
    lines: b.toString().split('\n').length - 1,
    bytes: art ? (art.deployedBytecode.length - 2) / 2 : null,
    code: art ? keccak256(art.deployedBytecode) : null,
  };
});
const all = out.map((x) => x.o).join('\n'),
  data = {
    date: new Date().toISOString().slice(0, 10),
    compiler: 'solc 0.8.28, optimizer 200 runs, EVM shanghai',
    files: out.map((x) => ({
      file: x.f,
      tests: x.r.passes.map((t) => ({ group: t.fullTitle.slice(0, -t.title.length).trim(), title: t.title })),
    })),
    gas: [...all.matchAll(/^ {4,}([a-z][a-z ]+?) {1,}([\d,]{4,})\s*$/gm)].map((m) => [
      m[1],
      Number(m[2].replaceAll(',', '')),
    ]),
    vectors: Number(all.match(/(\d+) vectors \(/)[1]),
    mutations: Number(
      fs.readFileSync(path.join(dir, 'SECURITY-REVIEW.md'), 'utf8').match(/now all (\d+) are caught/)[1]
    ),
    sources: S,
  };
fs.writeFileSync(path.join(tmp, 'proof.json'), JSON.stringify(data, null, 1));
console.log(
  data.gas,
  data.vectors,
  'vectors',
  'passed',
  data.files.map((f) => `${f.file} ${f.tests.length}`).join(', ')
);
