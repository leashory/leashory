// Preview: node serve.js -> ./site on :5995     node serve.js --dev -> ./.dev on :5996 (adds /rpc/local -> 127.0.0.1:8555)
const http = require('http'),
  fs = require('fs'),
  path = require('path');
const dev = process.argv.includes('--dev'),
  fork = process.argv.includes('--fork'),
  prac = process.argv.includes('--practice'),
  root = path.join(__dirname, dev ? '.dev' : fork ? '.fork' : prac ? '.practice' : 'site'),
  port = dev ? 5996 : fork ? 5997 : prac ? 5998 : 5995,
  UP = {
    mainnet: fork ? 'http://127.0.0.1:8559' : 'https://rpc.mainnet.chain.robinhood.com',
    ...(dev || prac ? { local: 'http://127.0.0.1:' + (prac ? 8560 : 8555) } : {}),
  };
const T = {
  json: 'application/json',
  xml: 'application/xml',
  txt: 'text/plain; charset=utf-8',
  html: 'text/html; charset=utf-8',
  sol: 'text/plain; charset=utf-8',
  css: 'text/css',
  js: 'text/javascript',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  woff2: 'font/woff2',
};
http
  .createServer(async (q, r) => {
    let u;
    try {
      u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    } catch {
      r.writeHead(400);
      return r.end();
    }
    const m = u.match(/^\/rpc\/(\w+)$/);
    if (m && UP[m[1]] && q.method === 'POST') {
      let b = '';
      for await (const c of q) b += c;
      try {
        const a = await fetch(UP[m[1]], {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: b,
        });
        r.writeHead(a.status, { 'content-type': 'application/json' });
        return r.end(await a.text());
      } catch {
        r.writeHead(502);
        return r.end();
      }
    }
    if (u === '/') u = '/index';
    if (!path.extname(u)) u += '.html';
    const f = path.join(root, u);
    if (!f.startsWith(root + path.sep) || path.basename(f).startsWith('_') || !fs.existsSync(f)) {
      const e = path.join(root, '404.html');
      r.writeHead(404, { 'content-type': T.html });
      return r.end(fs.existsSync(e) ? fs.readFileSync(e) : 'Not found');
    }
    const csp = (fs
      .readFileSync(path.join(root, '_headers'), 'utf8')
      .match(/Content-Security-Policy: (.*)/) || [])[1];
    r.writeHead(200, {
      'content-type': T[path.extname(f).slice(1)] || 'application/octet-stream',
      'cache-control': 'no-store',
      'content-security-policy': csp,
      'x-content-type-options': 'nosniff',
    });
    fs.createReadStream(f).pipe(r);
  })
  .listen(port, '127.0.0.1', () => console.log('http://localhost:' + port));
