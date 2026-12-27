// No WebGL, the live page before the contracts exist, a rotated phone, a zoomed page, and the keyboard.
import { browser, wait } from './cdp.mjs';
const out = process.argv[2];
let B = await browser({
  args: ['--disable-gpu', '--disable-webgl', '--disable-webgl2', '--disable-3d-apis'],
});
await B.open('http://localhost:5996/app?demo');
await B.until('document.querySelector(".sky.still")', 'still picture');
await wait(500);
await B.shot(out + '/s-nogl.jpg');
await B.close();
B = await browser();
await B.open('http://localhost:5995/app');
await B.has('not open yet');
await wait(1500);
await B.shot(out + '/s-gate.jpg');
console.log('gate errors', B.errors, 'test hooks left in:', await B.ev('return !!(window.A||window.L)'));
await B.click('Open the demo');
await B.until('document.querySelector(".leash")', 'demo');
await B.size(844, 390, true);
await wait(800);
await B.shot(out + '/s-land.jpg');
await B.size(640, 430);
await wait(500);
await B.shot(out + '/s-zoom.jpg');
await B.size(1280, 860);
const f = [];
for (let i = 0; i < 14; i++) {
  await B.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
  });
  f.push(
    await B.ev(
      'const a=document.activeElement;return (a.textContent||a.getAttribute("aria-label")||a.tagName).trim().slice(0,18)'
    )
  );
}
console.log('tab order:', f.join(' | '));
await B.close();
