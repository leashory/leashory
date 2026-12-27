// A test chain with a leash that stays up, for trying an agent by hand. node test/stay.mjs <folder for key and settings> [minutes]
import fs from 'node:fs';
import path from 'node:path';
import { Wallet, parseEther } from 'ethers';
import { chain } from './chain.mjs';
const [dir, min = 10] = process.argv.slice(2),
  C = await chain(8557),
  w = Wallet.createRandom(),
  key = path.resolve(dir, 'agent.key');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(key, w.privateKey);
await C.go(C.owner.sendTransaction({ to: w.address, value: parseEther('0.02') }));
await C.signed('newLeash', 'NEW_LEASH', [
  {
    agent: w.address,
    asset: await C.usdg.getAddress(),
    perPayment: 25000000n,
    perDay: 40000000n,
    total: 100000000n,
    expires: (await C.now()) + 86400 * 9,
  },
  [C.acc[3]],
]);
fs.writeFileSync(
  path.join(dir, 'env.sh'),
  Object.entries({
    LEASHORY_KEY_FILE: key.replaceAll('\\', '/'),
    LEASHORY_VAULT: C.vault,
    LEASHORY_FACTORY: C.factory,
    LEASHORY_CHAIN_ID: 31337,
    LEASHORY_RPC: C.url,
    LEASHORY_FROM_BLOCK: C.block,
  })
    .map(([k, v]) => `export ${k}="${v}"`)
    .join('\n')
);
console.log('ready', 'shop', C.acc[3], 'other', C.acc[5]);
setTimeout(async () => {
  C.stop();
  process.exit();
}, min * 60000);
