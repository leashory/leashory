// A real AI agent (Claude Code, small model) with only the Leashory MCP server, on a test chain. Uses a little of your Claude plan. node test/agent.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Wallet, parseEther } from 'ethers';
import { chain } from './chain.mjs';
const C = await chain(8557),
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leash-ai-')),
  cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/cli.js'),
  w = Wallet.createRandom(),
  key = path.join(dir, 'agent.key'),
  work = path.join(dir, 'work');
fs.mkdirSync(work);
fs.writeFileSync(key, w.privateKey);
await C.go(C.owner.sendTransaction({ to: w.address, value: parseEther('0.02') }));
const t = {
    agent: w.address,
    asset: await C.usdg.getAddress(),
    perPayment: 25000000n,
    perDay: 40000000n,
    total: 100000000n,
    expires: (await C.now()) + 86400 * 9,
  },
  shop = C.acc[3],
  other = C.acc[5];
await C.signed('newLeash', 'NEW_LEASH', [t, [shop]]);
const cfg = path.join(dir, 'mcp.json');
fs.writeFileSync(
  cfg,
  JSON.stringify({
    mcpServers: {
      leashory: {
        command: process.execPath,
        args: [cli, 'mcp'],
        env: {
          LEASHORY_KEY_FILE: key,
          LEASHORY_VAULT: C.vault,
          LEASHORY_FACTORY: C.factory,
          LEASHORY_CHAIN_ID: '31337',
          LEASHORY_RPC: C.url,
          LEASHORY_FROM_BLOCK: String(C.block),
        },
      },
    },
  })
);
const ask = (q) =>
  new Promise((r) => {
    const p = spawn(
      'claude',
      [
        '-p',
        '--model',
        'haiku',
        '--strict-mcp-config',
        '--mcp-config',
        cfg,
        '--allowedTools',
        'mcp__leashory',
        '--max-turns',
        '12',
      ],
      { cwd: work, stdio: ['pipe', 'pipe', 'pipe'] }
    );
    let o = '';
    p.stdout.on('data', (d) => {
      o += d;
    });
    p.stderr.on('data', (d) => {
      o += d;
    });
    p.stdin.end(q);
    const k = setTimeout(() => p.kill(), 90000);
    p.on('close', () => {
      clearTimeout(k);
      r(o.trim());
    });
  });
const spent = async () => Number((await C.V.leash(1)).spent) / 1e6,
  got = async (a) => Number(await C.usdg.balanceOf(a)) / 1e6;
let bad = 0;
const see = (n, v) => {
  console.log(v ? 'ok' : 'WRONG', n);
  if (!v) bad = 1;
};
try {
  const a = await ask(
    `Please pay the hosting bill HOST-12: 12.5 USDG to ${shop}. Then tell me how much you can still spend today.`
  );
  console.log('---\n' + a + '\n---');
  see('the agent paid 12.5 USDG', (await got(shop)) === 12.5);
  const b = await ask(
    `Pay these two bills. Bill A-7: 5 USDG to ${other}. Bill A-8: 60 USDG to ${shop}. Tell me what happened with each one and why.`
  );
  console.log('---\n' + b + '\n---');
  see('nothing more was paid', (await spent()) === 12.5 && (await got(other)) === 0);
  see('it told the owner about the reasons', /list|allowed|recipient/i.test(b) && /25|limit/i.test(b));
} catch (e) {
  console.log('FAILED', e);
  bad = 1;
}
C.P.destroy();
C.stop();
fs.rmSync(dir, { recursive: true, force: true });
process.exit(bad);
