// The practice chain from start to end, with a stand-in that is as strict as MetaMask: it signs by itself, does not know the chain at first, and wraps its errors.
// Needs: node chain/scripts/practice.js. Then: node test/practice.mjs
import { browser, wait } from './cdp.mjs';
import os from 'node:os';
import path from 'node:path';
import { Wallet, hexlify, randomBytes } from 'ethers';
const RPC = 'http://127.0.0.1:8560',
  K = new Wallet(hexlify(randomBytes(32))),
  rpc = async (method, params = []) => {
    const j = await (
      await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      })
    ).json();
    if (j.error) throw Object.assign(new Error(j.error.message), { data: j.error.data });
    return j.result;
  },
  asked = [];
let chain = '0x1',
  known = false,
  decline = 0,
  open = true,
  refuse = 0;
const fail = (code, message, data) => {
  throw Object.assign(new Error(message), { code, data });
};
async function wallet(method, params = []) {
  asked.push(method);
  if (method === 'eth_requestAccounts' || method === 'wallet_requestPermissions') open = true;
  if (method === 'wallet_requestPermissions') return [{ parentCapability: 'eth_accounts' }];
  if (method === 'eth_requestAccounts' || method === 'eth_accounts')
    return open ? [K.address.toLowerCase()] : [];
  if (method === 'eth_chainId') return chain;
  if (method === 'wallet_switchEthereumChain') {
    if (params[0].chainId !== '0x2c7ab7f' || !known)
      fail(-32603, 'Internal JSON-RPC error.', { originalError: { code: 4902 } });
    chain = params[0].chainId;
    return null;
  }
  if (method === 'wallet_addEthereumChain') {
    const p = params[0];
    if (
      p.chainId !== '0x2c7ab7f' ||
      !p.rpcUrls?.length ||
      p.nativeCurrency.decimals !== 18 ||
      !/^0x[1-9a-f]/.test(p.chainId)
    )
      fail(-32602, 'Invalid params');
    if ('blockExplorerUrls' in p && p.blockExplorerUrls === null) fail(-32602, 'blockExplorerUrls');
    known = true;
    chain = p.chainId;
    return null;
  }
  if (method === 'eth_sendTransaction') {
    const t = params[0];
    if (!open || refuse) {
      refuse = 0;
      open = false;
      fail(4100, 'The requested account and/or method has not been authorized by the user.');
    }
    if (decline) {
      decline--;
      fail(4001, 'MetaMask Tx Signature: User denied transaction signature.');
    }
    if (t.chainId && t.chainId !== chain) fail(-32602, 'chainId');
    if (t.from.toLowerCase() !== K.address.toLowerCase()) fail(-32602, 'from');
    const h = await rpc('eth_feeHistory', ['0x5', 'latest', [50]]),
      base = BigInt(h.baseFeePerGas.at(-1));
    return rpc('eth_sendRawTransaction', [
      await K.signTransaction({
        type: 2,
        chainId: BigInt(chain),
        nonce: Number(await rpc('eth_getTransactionCount', [K.address, 'pending'])),
        to: t.to,
        data: t.data,
        value: BigInt(t.value || 0),
        gasLimit: BigInt(t.gas),
        maxFeePerGas: base * 2n + 1500000000n,
        maxPriorityFeePerGas: 1500000000n,
      }),
    ]);
  }
  fail(-32601, method);
}
const B = await browser(),
  { click, fill, has, ev, until } = B,
  S = 'A.E.s',
  PW = 'practice horse 42';
let n = 0;
const ok = (t) => {
    n++;
    console.log('ok', t);
  },
  two = async () => {
    await fill('Password of', PW);
    await click('Sign');
    await until(
      '[...document.querySelectorAll("dialog .btn")].some(b=>b.textContent==="Confirm with the wallet"&&!b.disabled)'
    );
    await click('Confirm with the wallet');
    await until('!document.querySelector("dialog[open]")', 'sheet closed', 25000);
  };
// the page may only talk to itself, so the wallet is reached through the test driver instead
await B.send('Runtime.addBinding', { name: 'toWallet' });
await B.send('Page.addScriptToEvaluateOnNewDocument', {
  source: `(()=>{let i=0;const W={};window.fromWallet=(k,j)=>{const[a,b]=W[k];delete W[k];j.error?b(Object.assign(new Error(j.error.message),j.error)):a(j.result)};const provider={on(){},request:({method,params})=>new Promise((a,b)=>{W[++i]=[a,b];toWallet(JSON.stringify({k:i,method,params}))})};const say=()=>dispatchEvent(new CustomEvent('eip6963:announceProvider',{detail:Object.freeze({info:{uuid:'1',name:'MetaMask',rdns:'io.metamask',icon:''},provider})}));addEventListener('eip6963:requestProvider',say);say()})()`,
});
B.on('Runtime.bindingCalled', async ({ payload }) => {
  const { k, method, params } = JSON.parse(payload);
  const j = await wallet(method, params).then(
    (result) => ({ result }),
    (e) => ({ error: { code: e.code, message: e.message, data: e.data } })
  );
  await ev(`fromWallet(${k},${JSON.stringify(j)})`);
});
try {
  await B.open('http://localhost:5998/app');
  await has('Practice chain.');
  await click('MetaMask');
  await has('Get test money');
  ok('connected');
  await fill('Password', PW, 0);
  await fill('Password again', PW + 'x');
  await click('Make the key');
  await has('The two passwords are different.');
  await fill('Password again', PW);
  await click('Make the key');
  await has('Save the backup file');
  await click('I forgot the password');
  await click('Make a new key');
  await click('Keep the key I have');
  await has('Save the backup file');
  await click('I forgot the password');
  await click('Make a new key');
  await fill('Password', PW, 0);
  await fill('Password again', PW);
  await click('Make the key');
  await has('Save the backup file');
  if ((await ev(`return JSON.parse(localStorage['leashory.keys.v1']).keys.length`)) !== 2)
    throw new Error('the old key should stay');
  ok('a forgotten password: a new key takes its place, the old one stays');
  await click('Save the backup file');
  await wait(300);
  await B.files(-1, await B.download());
  await fill('Its password', PW, 0);
  await click('Test the backup');
  await has('The backup works', 20000);
  await click('Register the key');
  await has('Press "Get test money"');
  if (asked.includes('eth_sendTransaction')) throw new Error('an empty wallet was asked to pay');
  await click('Get test money');
  await has('2 test ETH');
  ok('an empty wallet is told so first, then test money arrived');
  open = false;
  refuse = 1;
  await click('Register the key');
  await until(
    `[...document.querySelectorAll('.btn')].some(b=>b.textContent==='Open the vault')`,
    'registered',
    30000
  );
  if (!asked.includes('wallet_addEthereumChain')) throw new Error('the chain was not added');
  if (!asked.includes('wallet_requestPermissions')) throw new Error('permission was not asked again');
  ok('permission lost twice, asked for again and the key still registered');
  ok('the unknown chain was added, the key registered');
  await fill('Password of the key', PW);
  await click('Open the vault');
  await has('Your vault is open', 30000);
  ok('vault opened');
  await fill('Amount', '0.05');
  decline = 1;
  await click('Add to the vault');
  await has('You declined');
  await click('Money');
  await fill('Amount', '0.05');
  await click('Add to the vault');
  await until(`${S}.eth===5n*10n**16n`);
  await click('USDG');
  await fill('Amount', '100');
  await click('Add to the vault');
  await until(`${S}.usdg===100000000n`);
  ok('ETH and USDG added, a declined request changes nothing');
  await click('Leashes');
  await click('Set the first leash');
  await fill('Address of the agent', '0x' + 'a9e7'.repeat(10));
  await click('Next');
  await fill('Each payment', '0.001');
  await fill('Each day', '0.005');
  await fill('In total', '0.01');
  await click('Next');
  await fill('Place 1', '0x' + '5409'.repeat(10));
  await click('Next');
  await click('7 days');
  await click('Next');
  await click('Set the leash');
  await two();
  await until(`${S}.leashes.length===1`);
  await click('Pay as the agent');
  await until(`${S}.leashes[0].spent===10n**15n`);
  ok('leash set, the agent paid');
  await click('Freeze');
  await until(`${S}.frozen`);
  await click('Pay as the agent');
  await has('Refused. ');
  await click('Let them pay again');
  await two();
  await until(`!${S}.frozen`);
  await click('Change this leash');
  await fill('Each payment', '0.0005');
  for (let i = 0; i < 3; i++) await click('Next');
  await click('Change the leash');
  await click('Confirm');
  await until(`${S}.leashes[0].perPayment===5n*10n**14n`);
  ok('frozen, let go, tightened');
  await click('Money');
  await click('Use the owner wallet');
  await fill('Amount', '0.01', 1);
  await click('Take out');
  await two();
  await until(`${S}.eth===39n*10n**15n`);
  await has('10 of 10');
  ok('money taken out, the list is complete');
  await B.shot(process.argv[2] || path.join(os.tmpdir(), 'practice.jpg'));
  const e = B.errors.filter((x) => !/Failed to load/.test(x));
  if (e.length) throw new Error(e.join('\n'));
  console.log(n + ' checks passed');
} catch (e) {
  console.log('FAILED', e.message, B.errors.slice(0, 5), asked.slice(-8));
  process.exitCode = 1;
}
await B.close();
process.exit();
