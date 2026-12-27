// A vault that is months old: its log is asked for in parts, because the chain searches at most 10 million blocks at a time. Reads Robinhood Chain, needs serve.js --dev.
import { browser, wait } from './cdp.mjs';
const who = '0xE0Ed91Fed536A22fa6DeB3b40088C85c787FFB30',
  B = await browser({
    init: `(()=>{const p={on(){},async request({method,params}){if(/accounts/i.test(method))return['${who}'];if(/send|sign|wallet_/i.test(method))throw new Error('look only');const r=await(await fetch('/rpc/mainnet',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify([{jsonrpc:'2.0',id:1,method,params:params||[]}])})).json();return r[0].result}};const say=()=>dispatchEvent(new CustomEvent('eip6963:announceProvider',{detail:Object.freeze({info:{uuid:'t',name:'Test wallet',rdns:'test.wallet'},provider:p})}));addEventListener('eip6963:requestProvider',say);say()})()`,
  });
let code = 0;
try {
  await B.open('http://localhost:5996/app');
  await B.click('Test wallet');
  await B.until('A.E.log&&A.E.log.length>0', 'log', 25000);
  const a = await B.ev('return A.E.log.map(l=>l.tx+l.name).join()');
  const [b, n] = await B.ev(
    `const E=A.E;let n=0;const f=window.fetch;window.fetch=(u,o)=>{n+=(String(o?.body).match(/eth_getLogs/g)||[]).length;return f(u,o)};E.C={...E.C,block:E.C.block-30000000};const h=E.logHead;for(const k of Object.keys(localStorage))if(k.startsWith('leashory.log.'))localStorage.removeItem(k);E.logHead=0;await E.history(h);window.fetch=f;return[E.log.map(l=>l.tx+l.name).join(),n]`
  );
  if (a !== b || n < 4) throw new Error(`the logs differ, ${n} parts`);
  console.log(`history of 30 million blocks in ${n} parts, same ${a.split(',').length} lines`);
} catch (e) {
  code = 1;
  console.log('FAILED', e.message.slice(0, 500));
}
B.close();
await wait(300);
process.exit(code);
