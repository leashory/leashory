// node scripts/verify.js      Publishes the source on Sourcify (the explorer's own API sits behind a bot check). Needs no key or gas.
const fs = require('fs'),
  path = require('path'),
  at = (f) => path.join(__dirname, '..', f),
  rd = (f) => JSON.parse(fs.readFileSync(at(f), 'utf8')),
  sleep = (ms) => new Promise((o) => setTimeout(o, ms));
const file = 'deployments/mainnet.json',
  d = rd(file),
  S = 'https://sourcify.dev/server/v2';
const status = async (a) => (await fetch(`${S}/contract/4663/${a}`)).json();
(async () => {
  let ok = 0;
  for (const [k, n, f] of [
    ['keys', 'LeashKeys', 'LeashKeys'],
    ['factory', 'LeashFactory', 'LeashFactory'],
  ]) {
    const src = `contracts/${f}.sol`,
      a = d[k],
      b = rd(path.join('artifacts', src, rd(`artifacts/${src}/${n}.dbg.json`).buildInfo));
    let s = await status(a);
    if (s.match !== 'exact_match') {
      const sources = Object.fromEntries(
        Object.entries(b.input.sources).filter(([p]) => !p.startsWith('contracts/test/'))
      );
      const r = await fetch(`${S}/verify/4663/${a}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            stdJsonInput: { ...b.input, sources },
            compilerVersion: b.solcLongVersion,
            contractIdentifier: `${src}:${n}`,
            creationTransactionHash: d.txs[k],
          }),
        }),
        j = await r.json();
      if (!j.verificationId) console.log(n, r.status, JSON.stringify(j).slice(0, 300));
      else
        for (let i = 0; i < 40; i++) {
          await sleep(3000);
          const v = await (await fetch(`${S}/verify/${j.verificationId}`)).json();
          if (v.isJobCompleted) {
            if (v.error) console.log(n, JSON.stringify(v.error).slice(0, 400));
            break;
          }
        }
      s = await status(a);
    }
    if (s.match === 'exact_match') ok++;
    console.log(n.padEnd(18), s.match || 'not verified');
  }
  d.verified = ok === 2;
  fs.writeFileSync(at(file), JSON.stringify(d, null, 2) + '\n');
  console.log(ok + ' of 2 verified');
  if (ok < 2) process.exit(1);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
