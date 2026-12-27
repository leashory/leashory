#!/usr/bin/env node
import { newKey, open, keyFile, guardFile, readKey, watcher } from './setup.js';
import { Wallet } from 'ethers';
const HELP = `leashory: pay from a Leashory vault, within the leash its owner set. Unaudited.

  leashory new-key                      make the agent key and show its address
  leashory address                      show the address of the agent key
  leashory limits                       what may be paid right now
  leashory check <to> <amount>          would this payment pass? Sends nothing
  leashory pay <to> <amount> [ref]      pay. The same ref is never paid twice
  leashory status <tx>                  is that payment on the chain?
  leashory history [how many]           earlier payments
  leashory mcp                          MCP server for Claude, Cursor and others

  For the owner:
  leashory guard-key                    make the key of a guard, which can freeze and nothing else
  leashory watch                        watch the vault, and freeze it if you chose to
  leashory watch once                   look once. Exit code 3 if something needs you now

  Exit code: 0 done, 2 refused by the leash, 1 something else went wrong.

  LEASHORY_VAULT      address of the vault (needed)
  LEASHORY_LEASH      number of the leash, if the key has more than one
  LEASHORY_KEY_FILE   where the agent key is (now: ${keyFile()})
  LEASHORY_RPC        your own RPC
  LEASHORY_MAX_FEE    highest network fee for one payment in ETH (0.001)

  Only for watch:
  LEASHORY_FREEZE_ON       freeze on: burst, day, total, newplace (nothing)
  LEASHORY_GUARD_KEY_FILE  where the guard key is (now: ${guardFile()})
  LEASHORY_BURST           payments that count as a burst (5), within LEASHORY_BURST_MINUTES (10)
  LEASHORY_DAY_PERCENT     tell me at this share of the day's limit (80)
  LEASHORY_WEBHOOK         also send each message to this https address
  LEASHORY_EVERY           seconds between two looks (15)`;
async function watch(once) {
  const c = watcher(),
    w = await c.open(),
    { post, frozeText, message } = await import('./watch.js'),
    mark = { act: 'NOW ', look: 'LOOK', note: 'NOTE' };
  const tell = async (m) => {
    console.log(`${new Date().toISOString()} ${mark[m.level] || 'NOTE'} ${m.text}${m.tx ? ' ' + m.tx : ''}`);
    if (c.hook)
      await post(c.hook, { vault: w.vault, ...m }).catch((e) =>
        console.error(`The message could not be sent to the webhook: ${e.message}`)
      );
  };
  if (once) {
    const r = await w.look();
    for (const x of r.signals) await tell(message(x));
    if (r.froze)
      await tell({
        kind: r.froze.tx ? 'froze' : 'trouble',
        level: 'act',
        text: frozeText(r.froze),
        tx: r.froze.tx,
      });
    if (!r.signals.length) console.log('Nothing needs a look.');
    if (r.froze || r.signals.some((x) => x.level === 'act')) process.exitCode = 3;
    return;
  }
  console.log(
    `Watching ${w.vault} on ${w.net.name}, every ${c.every} seconds. ${
      w.freezeOn.length
        ? `It freezes on: ${w.freezeOn.join(', ')}.`
        : 'It only tells you, it does not freeze.'
    }`
  );
  const stop = { now: false };
  process.once('SIGINT', () => {
    stop.now = true;
    process.exit();
  });
  await w.run({ every: c.every, tell, stop });
}
const [cmd, ...a] = process.argv.slice(2),
  show = (o) => console.log(JSON.stringify(o, null, 2));
try {
  if (cmd === 'mcp') (await import('./mcp.js')).serve();
  else if (cmd === 'new-key') {
    const k = newKey();
    console.log(
      `Agent address: ${k.address}\nKey saved in:  ${k.file}\n\nGive the address to the owner of the vault, who sets the leash.\nThe file is not encrypted: whoever reads it can pay within the leash.\nThe agent also needs a little ETH for network fees.`
    );
  } else if (cmd === 'guard-key') {
    const k = newKey(guardFile());
    console.log(
      `Guard address: ${k.address}\nKey saved in:  ${k.file}\n\nSet this address as the guard in the vault app, under Watch.\nIt can freeze the vault and nothing else. It needs a little ETH for network fees.`
    );
  } else if (cmd === 'watch' && (!a.length || (a.length === 1 && a[0] === 'once')))
    await watch(a[0] === 'once');
  else if (cmd === 'address') console.log(new Wallet(readKey()).address);
  else if (cmd === 'limits') show(await (await open()).limits());
  else if (cmd === 'check' && a.length === 2) {
    const r = await (await open()).check({ to: a[0], amount: a[1] });
    show(r);
    if (!r.ok) process.exitCode = 2;
  } else if (cmd === 'pay' && (a.length === 2 || a.length === 3))
    show(await (await open()).pay({ to: a[0], amount: a[1], ref: a[2] }));
  else if (cmd === 'status' && a.length === 1) show(await (await open()).status(a[0]));
  else if (cmd === 'history') show(await (await open()).history(a[0] ? { limit: Number(a[0]) } : {}));
  else {
    console.log(HELP);
    if (cmd && !['help', '--help', '-h'].includes(cmd)) process.exitCode = 1;
  }
} catch (e) {
  console.error(
    `${e.refused ? 'Refused: ' : ''}${e.code || 'Error'}. ${
      e.name === 'LeashError' ? e.message : 'Something went wrong.'
    }${e.tx ? `\n${e.tx}` : ''}`
  );
  process.exitCode = e.refused ? 2 : 1;
}
