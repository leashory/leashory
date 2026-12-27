// node test/chain.mjs fork -> the finished site on the copy of Robinhood Chain (chain/scripts/rehearse.js --stay, build.js --fork, serve.js --fork).
// The live vault against the contracts on a test chain on this computer. Needs: npx hardhat node --port 8555, scripts/local.js, node build.js --dev, node serve.js --dev
import fs from 'node:fs';
import { Wallet } from 'ethers';
import { browser, wait } from './cdp.mjs';
const FK = process.argv[2] === 'fork',
  RPC = FK ? 'http://127.0.0.1:8559' : 'http://127.0.0.1:8555',
  SITE = FK ? 'http://localhost:5997/app' : 'http://localhost:5996/app?net=local',
  NETP = FK ? '/rpc/mainnet' : '/rpc/local',
  USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
  rpc = async (method, params = []) => {
    const r = await (
      await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      })
    ).json();
    if (r.error) throw new Error(r.error.message);
    return r.result;
  };
const snap = await rpc('evm_snapshot'),
  acc = FK
    ? Array.from(
        { length: 5 },
        (_, i) => '0x' + (i + 1).toString(16).padStart(2, '0').repeat(2) + 'ab'.repeat(18)
      )
    : await rpc('eth_accounts'),
  W = { owner: acc[0], backup: acc[1], agent: acc[2], shop: acc[3], spare: acc[4] };
if (FK) {
  const pad = (a) => a.slice(2).toLowerCase().padStart(64, '0');
  for (const a of acc) {
    await rpc('hardhat_setBalance', [a, '0xde0b6b3a7640000']);
    await rpc('hardhat_impersonateAccount', [a]);
  }
  const rich = new Wallet(
    fs.readFileSync(new URL('../../chain/deployments/fork.key', import.meta.url), 'utf8')
  ).address;
  await rpc('hardhat_setBalance', [rich, '0xde0b6b3a7640000']);
  await rpc('hardhat_impersonateAccount', [rich]);
  await rpc('eth_sendTransaction', [
    { from: rich, to: USDG, data: '0xa9059cbb' + pad(acc[0]) + (400000000).toString(16).padStart(64, '0') },
  ]);
}
const init = `(()=>{const L={};let i=Number(sessionStorage.who||0);const p={on:(k,f)=>L[k]=f,async request({method,params}){const c=async(m,q=[])=>{const r=await(await fetch('${NETP}',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify([{jsonrpc:'2.0',id:1,method:m,params:q}])})).json();if(r[0].error)throw Object.assign(new Error(r[0].error.message),{data:r[0].error.data});return r[0].result};if(window.decline&&method==='eth_sendTransaction'){window.decline=0;throw Object.assign(new Error('no'),{code:4001})}if(method==='eth_requestAccounts'||method==='eth_accounts')return[${JSON.stringify(
  acc
)}[i]];return c(method,params)}};window.act=async n=>{i=n;sessionStorage.who=n;L.accountsChanged&&await L.accountsChanged(await p.request({method:'eth_accounts'}))};const say=()=>dispatchEvent(new CustomEvent('eip6963:announceProvider',{detail:Object.freeze({info:{uuid:'t',name:'Test wallet',rdns:'test.wallet'},provider:p})}));addEventListener('eip6963:requestProvider',say);say()})()`;
const B = await browser({ init }),
  { click, fill, has, ev, until } = B,
  S = 'A.E.s',
  PW = 'correct horse 42',
  PW2 = 'another horse 43';
let n = 0;
const t0 = Date.now(),
  ok = (t) => {
    n++;
    console.log('ok', t, Math.round((Date.now() - t0) / 1000) + 's');
  };
const two = async (...p) => {
    for (const [i, x] of (p.length ? p : [PW]).entries()) await fill('Password of', x, i);
    await click('Sign');
    await until(
      '[...document.querySelectorAll("dialog .btn")].some(b=>b.textContent==="Confirm with the wallet"&&!b.disabled)',
      'signed',
      20000
    );
    await click('Confirm with the wallet');
    await until('!document.querySelector("dialog[open]")', 'sheet closed', 30000);
  },
  one = async () => {
    await click('Confirm');
    await until('!document.querySelector("dialog[open]")');
  };
const make = async (pw, i = 0) => {
  await fill('Password', pw, 0);
  await fill('Password again', pw);
  await click('Make the key');
  await click('Save the backup file');
  await wait(300);
  const f = await B.download();
  await B.files(-1, f);
  await fill('Its password', pw, 0);
  await click('Test the backup');
  await has('The backup works', 20000);
  return f;
};
const act = (k) => ev(`await act(${Object.values(W).indexOf(W[k])});await A.E.refresh();A.render()`),
  is = (x, v, t) =>
    until(`String(${x})===${JSON.stringify(String(v))}`, `${t}: ${x} = ${v}`).then(() => ok(t));
try {
  await B.open(SITE);
  await has('Not audited');
  await click('Test wallet');
  await has('Open a vault');
  await fill('Password', 'short');
  await click('Make the key');
  await has('at least 10');
  const f1 = await make(PW);
  ok('key made, backup saved and tested');
  await click('Register the key');
  await fill('Password of the key', 'wrong password');
  await click('Open the vault');
  await has('Wrong password', 20000);
  await fill('Password of the key', PW);
  await click('Open the vault');
  await has('Your vault is open', 30000);
  ok('registered and opened on the chain');
  await fill('Amount', '0.05');
  await ev('window.decline=1');
  await click('Add to the vault');
  await has('You declined');
  await click('Money');
  await fill('Amount', '0.05');
  await click('Add to the vault');
  await is(`${S}.eth`, 5n * 10n ** 16n, 'ETH added, a declined request changes nothing');
  await click('USDG');
  await fill('Amount', '200');
  await click('Add to the vault');
  await is(`${S}.usdg`, 200000000, 'USDG added with an exact allowance');
  await click('Leashes');
  await click('Set the first leash');
  await fill('Address of the agent', W.owner);
  await click('Next');
  await has('can never be an owner');
  await fill('Address of the agent', W.agent);
  await fill('Name', 'Scout');
  await click('Next');
  await fill('Each payment', '0.002');
  await fill('Each day', '0.004');
  await fill('In total', '0.01');
  await click('Next');
  await fill('Place 1', W.shop);
  await fill('Name, if you like', 'Shop');
  await click('Next');
  await click('30 days');
  await click('Next');
  await click('Set the leash');
  await fill('Password of', 'nope nope nope');
  await click('Sign');
  await has('Wrong password', 20000);
  await two();
  await is(`${S}.leashes.length`, 1, 'leash set with both keys, a wrong password is refused');
  await fill('Pay to', W.shop);
  await fill('Amount', '0.002');
  await click('Check it');
  await has('Yes, it would go through');
  await fill('Pay to', W.spare);
  await click('Check it');
  await has('Refused: NotAllowed');
  ok('the dry run asks the contract');
  // the agent itself, straight to the contract
  const pay = (v) =>
    ev('return A.E.address').then((to) => rpc('eth_sendTransaction', [{ from: W.agent, to, data: v }]));
  const word = (x) => BigInt(x).toString(16).padStart(64, '0'),
    sel = await ev('return A.pay'),
    data = (amt) => sel + word(1) + word(W.shop) + word(amt) + word(0);
  await pay(data(2n * 10n ** 15n));
  await ev('await A.E.refresh();A.render()');
  await is(`${S}.leashes[0].spentToday`, 2n * 10n ** 15n, 'the agent paid, the page shows it');
  await pay(data(3n * 10n ** 15n)).then(
    () => {
      throw new Error('should be refused');
    },
    (e) => {
      if (!/OverPayment/.test(e.message)) throw e;
    }
  );
  ok('the contract refuses the agent above the limit');
  await click('Change this leash');
  await fill('Each payment', '0.001');
  for (let i = 0; i < 3; i++) await click('Next');
  await has('One key is enough');
  await click('Change the leash');
  await one();
  await is(`${S}.leashes[0].perPayment`, 10n ** 15n, 'tightened with the wallet alone');
  await click('Change this leash');
  await fill('Each payment', '0.003');
  for (let i = 0; i < 3; i++) await click('Next');
  await click('Change the leash');
  await two();
  await is(`${S}.leashes[0].perPayment`, 3n * 10n ** 15n, 'loosened with both');
  await click('Freeze');
  await is(`${S}.frozen`, true, 'frozen');
  await click('Let them pay again');
  await two();
  await is(`${S}.frozen`, false, 'let go');
  const watch = () =>
    ev(`[...document.querySelectorAll('#tabs button')].find(b=>b.textContent.startsWith('Watch')).click()`);
  await watch();
  await fill('Address', W.agent);
  await click('Set the guard');
  await has('should not guard itself');
  await fill('Address', W.spare);
  await click('Set the guard');
  await two();
  await is(`${S}.guard.toLowerCase()`, W.spare, 'guard set with both keys');
  const v0 = await ev('return A.E.address');
  await act('spare');
  await B.open(SITE + (FK ? '?' : '&') + 'vault=' + v0);
  await has('You are the guard of this vault');
  await click('Freeze');
  await is(`${S}.frozen`, true, 'the guard freezes');
  await act('owner');
  await B.open(SITE);
  await click('Let them pay again');
  await two();
  await is(`${S}.frozen`, false, 'only the owner lets go');
  if (FK) {
    const a = await ev(
      `for(const n of [1n,2n,3n,5n,10n]){try{const x=await A.E.identity(n);return {n:String(n),w:x.wallet}}catch(e){window.__why=e.message}}return {why:window.__why}`
    );
    if (!/^0x[0-9a-fA-F]{40}$/.test(a.w || '')) throw new Error('no agent found: ' + a.why);
    const no = await ev(`return A.E.identity(99999999999n).then(()=>'found',e=>e.message)`);
    if (!no.includes('There is no agent number')) throw new Error(no);
    ok('agent ' + a.n + ' found in the real ERC-8004 list, an unknown number is said');
  }
  await click('Money');
  await click('USDG', 1);
  await click('Use the owner wallet');
  await fill('Amount', '50', 1);
  await click('Take out');
  await two();
  await is(`${S}.usdg`, 150000000, 'took USDG out');
  await click('Keys');
  await fill('Address', W.backup);
  await click('Set the backup address');
  await two();
  await is(`${S}.recovery.toLowerCase()`, W.backup, 'backup address set');
  const old = await ev(`return ${S}.keyHash`);
  await click('Replace the key');
  await make(PW2);
  await has('Register the key');
  await B.open(SITE);
  await click('Keys');
  await click('Replace the key');
  await ev(
    `[...document.querySelectorAll('.pick button')].find(b=>b.textContent.startsWith('Key ')).click()`
  );
  ok('a new key is still there after a reload');
  await click('Register the key');
  await click('Switch to the new key');
  await two(PW, PW2);
  await until(`${S}.keyHash!=='${old}'`);
  ok('key replaced');
  const v = await ev('return A.E.address');
  await act('agent');
  await B.open(SITE + (FK ? '?' : '&') + 'vault=' + v);
  await has('You are looking, not holding');
  await click('Freeze');
  await two(PW2);
  await is(`${S}.frozen`, true, 'any wallet can freeze with the quantum-safe key');
  await act('backup');
  await click('Go to the recovery');
  await has('Lost the wallet or the key?');
  await make(PW);
  await click('Register the key');
  await click('Start the recovery');
  await two(PW);
  await has('You are taking this vault over');
  await rpc('evm_increaseTime', [14 * 86400 + 5]);
  await rpc('evm_mine');
  await ev('await A.E.refresh();A.render()');
  await click('Finish the recovery');
  await is(`${S}.owner.toLowerCase()`, W.backup, 'recovery after 14 days');
  await click('History');
  await has('Recovery started');
  await has('Shop');
  ok('history read from the chain');
  if (B.errors.filter((x) => !/Failed to load resource/.test(x)).length)
    throw new Error('console: ' + B.errors.join('\n'));
  console.log(n + ' checks passed');
} catch (e) {
  console.log('FAILED', e.message, B.errors.slice(0, 5));
  process.exitCode = 1;
}
await rpc('evm_revert', [snap]);
await B.close();
