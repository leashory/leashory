// node art/make.mjs -> public/img/clasp-*.webp, rope*.webp, ring.webp. Needs Chrome and Python with Pillow.
import esbuild from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { browser, wait } from '../test/cdp.mjs';
const here = import.meta.dirname,
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'leash-art-')),
  js = path.join(tmp, 'a.js');
await esbuild.build({
  entryPoints: [path.join(here, 'parts.js')],
  bundle: true,
  outfile: js,
  format: 'iife',
});
fs.writeFileSync(path.join(tmp, 'a.html'), '<!doctype html><h2 id="view"></h2><script src="a.js"></script>');
const B = await browser();
await B.send('Page.navigate', { url: pathToFileURL(path.join(tmp, 'a.html')).href });
for (let i = 0; i < 100 && !(await B.ev('return !!window.OUT').catch(() => 0)); i++) await wait(200);
if (B.errors.length) console.log(B.errors);
const O = await B.ev('return window.OUT');
await B.close();
for (const [k, u] of Object.entries(O))
  fs.writeFileSync(path.join(tmp, k + '.png'), Buffer.from(u.split(',')[1], 'base64'));
const py = `import sys,glob,os\nfrom PIL import Image\nt,o=sys.argv[1:]\nfor f in glob.glob(t+'/*.png'):\n i=Image.open(f).convert('RGBA');k=os.path.basename(f)[:-4]\n i=i.resize((max(1,round(i.width*.5)),max(1,round(i.height*.5))),Image.LANCZOS) if 'clasp' in k else i\n i.save(os.path.join(o,k+'.webp'),quality=90,method=6);print(k,i.size,os.path.getsize(os.path.join(o,k+'.webp')))`;
const p = spawnSync('python', ['-c', py, tmp, path.join(here, '../public/img')], { encoding: 'utf8' });
console.log(p.stdout, p.stderr);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(p.status);
