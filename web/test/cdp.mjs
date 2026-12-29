// A small driver for a real headless browser: no extra packages.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const BIN = [
  process.env.CHROME || '',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((f) => f && fs.existsSync(f));
// A build server has no graphics card. There the pages are tested without 3D, with the still picture instead, and the messages about that are expected.
const CI = !!process.env.CI,
  NO3D = /WebGL context|^No 3D here/;
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function browser({
  width = 1280,
  height = 860,
  init = '',
  reduced = true,
  mobile = false,
  args = [],
} = {}) {
  const start = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leash-'));
    return {
      dir,
      f: path.join(dir, 'DevToolsActivePort'),
      p: spawn(
        BIN,
        [
          '--headless=new',
          ...(CI ? ['--no-sandbox', '--disable-3d-apis'] : []),
          '--remote-debugging-port=0',
          '--user-data-dir=' + dir,
          '--no-first-run',
          '--mute-audio',
          ...args,
          'about:blank',
        ],
        { stdio: 'ignore' }
      ),
    };
  };
  // a busy build server can be slow to start a browser: wait up to 20 seconds, then try once more
  let s0 = start();
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < 200 && !fs.existsSync(s0.f); i++) await wait(100);
    if (fs.existsSync(s0.f)) break;
    s0.p.kill();
    if (k) {
      if (CI) console.log('::error::The browser did not start');
      throw new Error('The browser did not start');
    }
    s0 = start();
  }
  const { dir, f, p } = s0;
  await wait(100);
  const port = fs.readFileSync(f, 'utf8').split('\n')[0],
    t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'),
    ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => {
    ws.onopen = r;
  });
  let n = 0;
  const P = new Map(),
    errors = [],
    heard = {};
  if (CI)
    errors.push = (...a) =>
      Array.prototype.push.apply(
        errors,
        a.filter((x) => !NO3D.test(x))
      );
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) {
      const q = P.get(d.id);
      P.delete(d.id);
      d.error ? q[1](new Error(d.error.message)) : q[0](d.result);
    } else if (heard[d.method]) heard[d.method](d.params);
    else if (d.method === 'Runtime.exceptionThrown')
      errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    else if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type))
      errors.push(d.params.args.map((a) => a.value || a.description).join(' '));
    else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error')
      errors.push(d.params.entry.text + ' ' + (d.params.entry.url || ''));
  };
  const send = (method, params = {}) =>
      new Promise((a, b) => {
        P.set(++n, [a, b]);
        ws.send(JSON.stringify({ id: n, method, params }));
      }),
    dl = path.join(dir, 'dl');
  fs.mkdirSync(dl);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  const size = (w, h, m) =>
    send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!m });
  await size(width, height, mobile);
  if (reduced)
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
  if (init) await send('Page.addScriptToEvaluateOnNewDocument', { source: init });
  const ev = async (x) => {
    const r = await send('Runtime.evaluate', {
      expression: `(async()=>{${x}})()`,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (x, what = x, ms = 15000) => {
    const t0 = Date.now();
    for (;;) {
      if (await ev(`return !!(${x})`).catch(() => 0)) return;
      if (Date.now() - t0 > ms)
        throw new Error(
          `Timed out: ${what}\n--- page ---\n` + (await ev('return document.body.innerText')).slice(0, 1800)
        );
      await wait(60);
    }
  };
  const Q = `const vis=e=>e.getClientRects().length&&!e.disabled,all=(s)=>[...((document.querySelector('dialog[open]'))||document).querySelectorAll(s)].filter(vis);`;
  const click = async (text, i = 0) => {
    const f2 = `${Q}const e=all('button,summary').filter(b=>b.textContent.trim()===${JSON.stringify(
      text
    )}||b.getAttribute('aria-label')===${JSON.stringify(text)})[${i}]`;
    await until(`(()=>{${f2};return e})()`, 'button ' + text);
    await ev(`${f2};e.click()`);
    await wait(40);
  };
  const fill = async (label, v, i = 0) => {
    const f2 = `${Q}const e=all('label').filter(l=>l.textContent.trim().startsWith(${JSON.stringify(
      label
    )})).map(l=>l.querySelector('input,select')).filter(x=>x&&vis(x))[${i}]`;
    await until(`(()=>{${f2};return e})()`, 'field ' + label); // text is typed key by key, so a field that swallows keys fails here too
    if (
      await ev(
        `${f2};if(e.tagName==='SELECT'){e.value=[...e.options].find(o=>o.text.startsWith(${JSON.stringify(
          v
        )})).value;e.dispatchEvent(new Event('change',{bubbles:true}));return 0}e.focus();e.select?.();return 1`
      )
    ) {
      if (!v)
        await send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'Backspace',
          code: 'Backspace',
          windowsVirtualKeyCode: 8,
        });
      for (const c of String(v)) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', text: c, unmodifiedText: c, key: c });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: c });
      }
      const got = await ev(`${f2};return e.value`);
      if (got !== String(v)) throw new Error(`Typed "${v}" into ${label}, but it holds "${got}"`);
    }
  };
  const text = () => ev('return document.body.innerText'),
    has = (s, ms) => until(`document.body.innerText.includes(${JSON.stringify(s)})`, 'text ' + s, ms),
    shot = async (file) => {
      const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    };
  const files = async (i, file) => {
    const { root } = await send('DOM.getDocument', { depth: 1 }),
      { nodeIds } = await send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'input[type=file]' });
    await send('DOM.setFileInputFiles', { nodeId: nodeIds.at(i), files: [file] });
    await wait(150);
  };
  const download = async () => {
    for (let i = 0; i < 60; i++) {
      const f3 = fs.readdirSync(dl).filter((x) => x.endsWith('.json'));
      if (f3.length)
        return f3
          .map((x) => path.join(dl, x))
          .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
      await wait(100);
    }
    throw new Error('no download');
  };
  return {
    on: (m, f) => {
      heard[m] = f;
    },
    ev,
    until,
    click,
    fill,
    text,
    has,
    shot,
    size,
    send,
    files,
    download,
    errors,
    open: async (u) => {
      await send('Page.navigate', { url: u });
      await until('document.readyState==="complete"&&document.querySelector("#view h2")', 'page ' + u);
    },
    close: async () => {
      await send('Browser.close').catch(() => {});
      for (let i = 0; i < 30 && p.exitCode === null; i++) await wait(100);
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        /* temp folder */
      }
    },
  };
}
