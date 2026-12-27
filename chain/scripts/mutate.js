// Breaks one guard at a time in a copy of the contracts and expects the tests to notice.
const fs = require('fs'),
  path = require('path'),
  os = require('os'),
  { spawn } = require('child_process');
const root = path.join(__dirname, '..'),
  dir = path.resolve(process.argv[2]);
const V = fs.readFileSync(path.join(root, 'contracts/LeashVault.sol'), 'utf8').replace(/\r\n/g, '\n'),
  F = fs.readFileSync(path.join(root, 'contracts/LeashFactory.sol'), 'utf8').replace(/\r\n/g, '\n');
const ALL = [
  ['if (msg.sender != owner) revert NotOwner();', ''],
  ['if (address(this).balance > maxEth) revert OverDepositLimit();', ''],
  ['if (Money.held(usdg) > maxUsdg) revert OverDepositLimit();', ''],
  ['if (agent != l.agent) return NotAgent.selector;', ''],
  ['if (frozen) return IsFrozen.selector;', ''],
  ['if (l.revoked) return IsRevoked.selector;', ''],
  ['block.timestamp >= l.expires) return Ended', 'block.timestamp > l.expires) return Ended'],
  ['if (!_listed(id, to)) return NotAllowed.selector;', ''],
  ['if (amount == 0) return ZeroAmount.selector;', ''],
  ['if (amount > l.perPayment) return OverPayment.selector;', ''],
  ['if (_spentToday(l) + amount > l.perDay) return OverDaily.selector;', ''],
  ['if (uint256(l.spent) + amount > l.total) return OverTotal.selector;', ''],
  ['if (amount > Money.held(l.asset)) return NotEnough.selector;', ''],
  ['(l.day == today ? l.spentToday : 0)', '0'],
  ['l.spent += uint128(amount);', ''],
  ['l.day = today;', ''],
  ['perPayment > l.perPayment || perDay', 'perDay'],
  ['perDay > l.perDay || total', 'total'],
  ['total > l.total || expires', 'expires'],
  [' || expires > l.expires) revert NotShorter', ') revert NotShorter'],
  ['t.agent == owner || ', ''],
  [' || t.agent == recovery) revert', ') revert'],
  ['if (t.asset != address(0) && t.asset != usdg) revert BadAsset();', ''],
  ['if (t.agent != l.agent) revert BadAddress();', ''],
  ['if (t.asset != l.asset) revert BadAsset();', ''],
  ['if (to == address(0) || to == address(this) || to == asset) revert BadAddress();', ''],
  [
    'if (!keys.verify(newKeyHash, digest(ACCEPT_KEY, abi.encode(newKeyHash), nonce, deadline), newKeySig)) revert BadSignature();',
    '',
  ],
  [
    '_stopRecovery();\n        _dropOffer();\n        emit KeyChanged',
    '_dropOffer();\n        emit KeyChanged',
  ],
  ['_dropOffer();\n        emit KeyChanged', 'emit KeyChanged'],
  ['_dropOffer();\n        recovery = recovery_;', 'recovery = recovery_;'],
  ['if (block.timestamp >= offerEnds) revert Late();', ''],
  ['        if (frozen) revert IsFrozen();\n', ''],
  ['nonce++;\n        _stopRecovery();', '_stopRecovery();'],
  [
    '_freeze();\n        _setOwner(msg.sender);\n    }\n\n    // ------------------------------------------------------------------ recovery',
    '_setOwner(msg.sender);\n    }\n\n    // ------------------------------------------------------------------ recovery',
  ],
  ['_stopRecovery();\n        _freeze();\n        _setOwner', '_freeze();\n        _setOwner'],
  ['_stopRecovery();\n        _dropOffer();\n        recovery', '_dropOffer();\n        recovery'],
  ['if (msg.sender != pendingOwner) revert NotPendingOwner();', ''],
  ['if (msg.sender != owner && msg.sender != guard) revert NotOwner();', ''],
  [' && msg.sender != guard) revert', ') revert'],
  ['            guard = address(0);\n', ''],
  ['guard = guard_;', ''],
  ['_signed(SET_GUARD, abi.encode(guard_), deadline, sig);', ''],
  ['if (wasAgent[msg.sender]) revert BadAddress();', ''],
  ['if (recovery_ == owner || ', 'if ('],
  [' || wasAgent[recovery_]', ''],
  [' || wasAgent[newOwner]', ''],
  ['if (block.timestamp < at) revert TooEarly();', ''],
  ['if (at == 0) revert NotRunning();', ''],
  ['emit RecoverySet(address(0));\n        _freeze();', 'emit RecoverySet(address(0));'],
  [
    'if (block.timestamp > deadline) revert Late();\n        if (!keys.verify(keyHash',
    'if (!keys.verify(keyHash',
  ],
  ['digest(action, args, nonce++, deadline)', 'digest(action, args, nonce, deadline)'],
  [
    'digest(action, args, nonce++, deadline), sig)) revert',
    'digest(action, args, nonce++, deadline), sig) && false) revert',
  ],
  ['block.chainid, address(this), nonce_', 'block.chainid, address(factory), nonce_'],
  ['nonce_, deadline, keccak256(args)', 'nonce_, deadline, bytes32(0)'],
  ['t.perPayment == 0 || ', ''],
  ['t.perPayment > t.perDay || ', ''],
  [' || t.perDay > t.total) revert', ') revert'],
  ['t.expires <= block.timestamp || ', ''],
  [' || t.expires > block.timestamp + MAX_LENGTH', ''],
  ['n == 0 || ', ''],
  ['|| n > MAX_RECIPIENTS', ''],
  ['|| r == t.agent ', ''],
  ['|| r == usdg)', ')'],
  ['if (recipients[j] == r) revert BadRecipients();', '{}'],
  ['        if (l.revoked) revert IsRevoked();\n', ''],
  [
    'pendingOwner = address(0);\n        offerEnds = 0;\n        if (guard',
    'offerEnds = 0;\n        if (guard',
  ],
  ['if (msg.sender != recovery) revert NotRecovery();\n        if (block', 'if (block'],
  ['if (msg.sender != recovery) revert NotRecovery();\n        uint64 at', 'uint64 at'],
  ['if (!keys.verify(keyHash, openDigest(msg.sender, keyHash), sig)) revert BadSignature();', '', 1],
  ['if (!isVault[msg.sender]) revert NotVault();', '', 1],
];
// A third argument "multi" runs only the changes that span lines or were given as a text to look for.
const only = process.argv[4],
  M = ALL.filter(
    ([a]) => !only || (only === 'multi' ? a.includes('\n') || a.includes('Ended') : a.includes(only))
  );
// Runs in parallel, each worker in its own copy. Usage: node scripts/mutate.js <empty folder> [workers]
const N = Number(process.argv[3] || Math.max(2, Math.floor(os.cpus().length / 2))),
  t0 = Date.now();
let next = 0,
  alive = 0,
  bad = 0;
const CLI = path.join(root, 'node_modules/hardhat/internal/cli/cli.js');
const run = (d) =>
  new Promise((ok) => {
    let out = '';
    const p = spawn(process.execPath, [CLI, 'test', 'test/vault.test.js', '--bail'], { cwd: d });
    p.stdout.on('data', (x) => (out += x));
    p.stderr.on('data', (x) => (out += x));
    p.on('close', (code) => ok({ code, out }));
  });
async function worker(w) {
  const d = path.join(dir, 'w' + w);
  fs.mkdirSync(d, { recursive: true });
  for (const x of ['contracts', 'test', 'cache', 'artifacts', 'package.json', 'hardhat.config.js'])
    fs.cpSync(path.join(root, x), path.join(d, x), { recursive: true });
  if (!fs.existsSync(path.join(d, 'node_modules')))
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(d, 'node_modules'), 'junction');
  while (next < M.length) {
    const [a, b, fac] = M[next++],
      S = fac ? F : V;
    if (S.split(a).length !== 2) {
      bad++;
      console.log('NOT FOUND ONCE:', a);
      continue;
    }
    fs.writeFileSync(path.join(d, 'contracts/LeashVault.sol'), fac ? V : S.replace(a, () => b));
    fs.writeFileSync(path.join(d, 'contracts/LeashFactory.sol'), fac ? S.replace(a, () => b) : F);
    const { code, out } = await run(d);
    if (code !== 0 && !/\d+ failing/.test(out)) {
      bad++;
      console.log('DID NOT RUN:', a, out.slice(-300));
    } else if (code === 0) {
      alive++;
      console.log('SURVIVED:', a.replace(/\s+/g, ' '));
    }
  }
}
Promise.all(Array.from({ length: N }, (_, w) => worker(w))).then(() => {
  console.log(
    `${M.length} changes, ${alive} survived, ${bad} not tested, ${N} workers, ${Math.round(
      (Date.now() - t0) / 1000
    )} s`
  );
  process.exitCode = alive || bad ? 1 : 0;
});
