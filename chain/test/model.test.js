// The demo runs web/src/core/model.js. This plays the same random actions on the contract and on the model and compares every answer.
const { expect } = require('chai');
const { ethers } = require('hardhat');
const { time } = require('@nomicfoundation/hardhat-network-helpers');
const crypto = require('crypto'),
  path = require('path'),
  { pathToFileURL } = require('url');
const { ml_dsa44 } = require('@noble/post-quantum/ml-dsa.js');
const hex = (b) => '0x' + Buffer.from(b).toString('hex'),
  bin = (h) => Uint8Array.from(Buffer.from(h.slice(2), 'hex')),
  DAY = 86400;
const load = (f) => import(pathToFileURL(path.join(__dirname, '../../web/src/core', f)).href);

describe('Demo model', () => {
  for (const seed0 of [11, 4242])
    it(`gives the same answer as the contract, 260 random steps (seed ${seed0})`, async () => {
      const { Model } = await load('model.js'),
        { digest, openDigest, vaultI, ETH } = await load('abi.js');
      let seed = seed0;
      const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n,
        pick = (l) => l[rnd(l.length)];
      const W = (await ethers.getSigners()).slice(0, 7),
        [o, , , shop, shop2] = W;
      const keys = {};
      for (const s of ['a', 'b']) {
        const k = ml_dsa44.keygen(
            crypto
              .createHash('sha256')
              .update('k' + s)
              .digest()
          ),
          h = ethers.keccak256(hex(k.publicKey));
        keys[h] = k;
      }
      const H = Object.keys(keys),
        sign = (h, d) => hex(ml_dsa44.sign(bin(d), keys[h].secretKey));
      const store = await (await ethers.getContractFactory('LeashKeys')).deploy(),
        usdg = await (await ethers.getContractFactory('MockUSDG')).deploy();
      for (const h of H) await store.register(hex(keys[h].publicKey));
      const F = await (await ethers.getContractFactory('LeashFactory')).deploy(store, usdg, 100000n, 50000n),
        fa = await F.getAddress();
      expect(openDigest(31337, fa, o.address, H[0])).to.eq(await F.openDigest(o.address, H[0]));
      await F.open(H[0], sign(H[0], openDigest(31337, fa, o.address, H[0])));
      const addr = (await F.vaultsOf(o.address))[0];
      let now = await time.latest();
      const m = new Model({
        owner: o.address,
        keyHash: H[0],
        address: addr,
        chainId: 31337,
        usdg: await usdg.getAddress(),
        maxEth: 100000n,
        maxUsdg: 50000n,
        now: () => now,
        verify: (h, d, s) => !!keys[h] && ml_dsa44.verify(bin(s), bin(d), keys[h].publicKey),
      });
      for (const w of W) {
        await usdg.mint(w, 10n ** 9n);
        await usdg.connect(w).approve(addr, 10n ** 9n);
      }
      now = await time.latest();
      const other = async (k) => {
        await ethers.provider.send('evm_setNextBlockTimestamp', [now]);
        return k();
      };
      const assets = [ETH, await usdg.getAddress()],
        any = () => pick([...W.map((w) => w.address), ...W.slice(3, 5).map((w) => w.address), addr, ETH]);
      const owner = () => (rnd(9) ? W.find((w) => w.address === m.s.owner) : pick(W)),
        dl = () => BigInt(now + (rnd(25) ? 3600 : -5));
      const S = (a, args, d, h) =>
        sign(
          rnd(14) ? h ?? m.s.keyHash : pick(H),
          digest(a, args, {
            chainId: 31337,
            vault: addr,
            nonce: rnd(25) ? m.s.nonce : m.s.nonce + 1n,
            deadline: d,
          })
        );
      const terms = (l) => {
        const p = BigInt(rnd(12) * 100),
          d = p * BigInt(1 + rnd(3));
        return {
          agent: l && rnd(12) ? l.agent : pick(W.slice(1, 3)).address,
          asset: l && rnd(12) ? l.asset : pick(assets),
          perPayment: p,
          perDay: d,
          total: d * BigInt(1 + rnd(5)),
          expires: now + pick([5, 20, 40, 400, 0]) * DAY,
        };
      };
      const list = () =>
          Array.from({ length: rnd(12) ? 1 + rnd(4) : rnd(11) }, (_, i) =>
            rnd(9) ? [shop.address, shop2.address, W[5].address, W[6].address][(i + 1) % 4] : any()
          ),
        ID = () => BigInt(rnd(12) ? 1 + rnd(Math.max(1, m.s.leashes.length)) : 99);
      const two = (fn, a, args) => () => {
        const d = dl();
        return [owner(), fn, [...args, d, S(a, args, d)]];
      };
      const ops = {
        pay: () => {
          const id = ID(),
            l = m.s.leashes[Number(id) - 1];
          return [
            l && rnd(10) ? W.find((w) => w.address === l.agent) : pick(W),
            'pay',
            [
              id,
              l && rnd(8) ? pick([...l.recipients, shop.address]) : any(),
              BigInt(rnd(1400)),
              ethers.ZeroHash,
            ],
          ];
        },
        newLeash: () => two('newLeash', 'NEW_LEASH', [terms(), list()])(),
        changeLeash: () => {
          const id = ID();
          return two('changeLeash', 'CHANGE_LEASH', [id, terms(m.s.leashes[Number(id) - 1]), list()])();
        },
        shorten: () => {
          const id = ID(),
            l = m.s.leashes[Number(id) - 1] || terms();
          return [
            owner(),
            'shorten',
            [
              id,
              l.perPayment - BigInt(rnd(3)),
              l.perDay - BigInt(rnd(3)),
              l.total - BigInt(rnd(5)) + (rnd(6) ? 0n : 9n),
              l.expires - rnd(3),
            ],
          ].map((x, i) => (i < 2 ? x : x.map((v) => (BigInt(v) < 0n ? 0n : BigInt(v)))));
        },
        removeRecipient: () => {
          const id = ID(),
            l = m.s.leashes[Number(id) - 1];
          return [owner(), 'removeRecipient', [id, l && rnd(4) ? l.recipients[0] ?? any() : any()]];
        },
        revoke: () => [owner(), 'revoke', [ID()]],
        freeze: () => [rnd(3) ? owner() : W.find((w) => w.address === m.s.guard) || pick(W), 'freeze', []],
        setGuard: () => two('setGuard', 'SET_GUARD', [any()])(),
        freezeWithKey: () => {
          const d = dl();
          return [pick(W), 'freezeWithKey', [d, S('FREEZE', [], d)]];
        },
        unfreeze: two('unfreeze', 'UNFREEZE', []),
        withdraw: () => two('withdraw', 'WITHDRAW', [pick(assets), any(), BigInt(rnd(4000))])(),
        changeKey: () => {
          const h = pick(H),
            d = dl();
          return [owner(), 'changeKey', [h, d, S('NEW_KEY', [h], d), S('ACCEPT_KEY', [h], d, h)]];
        },
        proposeOwner: () => two('proposeOwner', 'NEW_OWNER', [any()])(),
        acceptOwner: () => [
          rnd(3) ? W.find((w) => w.address === m.s.pendingOwner) || pick(W) : pick(W),
          'acceptOwner',
          [],
        ],
        setRecovery: () => two('setRecovery', 'SET_RECOVERY', [any()])(),
        startRecovery: () => {
          const w = W.find((x) => x.address === m.s.recovery) || pick(W),
            h = pick(H),
            d = dl();
          return [w, 'startRecovery', [h, d, S('RECOVER_KEY', [w.address, h], d, h)]];
        },
        finishRecovery: () => [W.find((x) => x.address === m.s.recovery) || pick(W), 'finishRecovery', []],
        cancelRecovery: () => [owner(), 'cancelRecovery', []],
        cancelRecoveryWithKey: () => {
          const d = dl();
          return [pick(W), 'cancelRecoveryWithKey', [d, S('CANCEL_RECOVERY', [], d)]];
        },
      };
      const weights = Object.keys(ops).flatMap((k) =>
        Array(
          {
            pay: 14,
            newLeash: 4,
            changeLeash: 3,
            unfreeze: 5,
            setRecovery: 2,
            startRecovery: 3,
            finishRecovery: 2,
            freeze: 1,
            withdraw: 2,
          }[k] || 1
        ).fill(k)
      );
      const seen = {};
      let good = 0;
      for (let i = 0; i < 260; i++) {
        now += 1 + pick([0, 60, 9000, 40000, rnd(9) ? 0 : 15 * DAY]);
        if (i % 9 === 0) {
          const as = pick(assets),
            n = BigInt(rnd(30000)),
            w = pick(W);
          let a = null,
            b = null;
          try {
            await other(() =>
              as === ETH
                ? w.sendTransaction({ to: addr, value: n })
                : new ethers.Contract(addr, vaultI, w).depositUsdg(n)
            );
          } catch (e) {
            a = String(e.message).match(/custom error '(\w+)\(\)'/)?.[1];
            if (!a) throw e;
          }
          try {
            m.tx('deposit', w.address, as, n);
          } catch (e) {
            b = e.reason;
          }
          expect(b, `deposit ${i}`).to.eq(a);
          now += 1;
        }
        const [w, fn, args] = ops[pick(weights)](),
          v = new ethers.Contract(addr, vaultI, w);
        let real = 'ok',
          mine = 'ok';
        try {
          await other(() => v[fn](...args, { gasLimit: 90000000n }));
        } catch (e) {
          const s = String(e.message).match(/custom error '(\w+)\(\)'/);
          if (!s) throw e;
          real = s[1];
        }
        try {
          m.tx(fn, w.address, ...args.map((a) => (fn === 'shorten' && a === args[4] ? Number(a) : a)));
        } catch (e) {
          if (!e.reason) throw e;
          mine = e.reason;
        }
        expect(mine, `step ${i}: ${fn}`).to.eq(real);
        seen[real] = (seen[real] || 0) + 1;
        if (real === 'ok') good++;
        const c = new ethers.Contract(addr, vaultI, ethers.provider),
          s = m.s;
        expect(
          [
            s.owner,
            s.pendingOwner,
            s.keyHash,
            s.nonce,
            s.frozen,
            s.guard,
            s.recovery,
            s.recoveryKey,
            BigInt(s.recoveryReadyAt),
            BigInt(s.offerEnds),
            s.eth,
            s.usdg,
            BigInt(s.leashes.length),
          ],
          `state ${i} ${fn}`
        ).to.deep.eq([
          ...(await Promise.all([
            c.owner(),
            c.pendingOwner(),
            c.keyHash(),
            c.nonce(),
            c.frozen(),
            c.guard(),
            c.recovery(),
            c.recoveryKey(),
            c.recoveryReadyAt(),
            c.offerEnds(),
          ])),
          await ethers.provider.getBalance(addr),
          await usdg.balanceOf(addr),
          await c.leashCount(),
        ]);
        if (s.leashes.length) {
          const id = 1 + rnd(s.leashes.length),
            l = s.leashes[id - 1],
            r = await c.leash(id);
          expect([
            l.agent,
            l.asset,
            l.perPayment,
            l.perDay,
            l.total,
            l.spent,
            l.spentToday,
            BigInt(l.day),
            BigInt(l.expires),
            l.revoked,
          ]).to.deep.eq([...r]);
          expect(l.recipients).to.deep.eq([...(await c.recipientsOf(id))]);
        }
      }
      console.log(
        `      ${good} went through; refusals: ${Object.entries(seen)
          .filter(([k]) => k !== 'ok')
          .map(([k, n]) => k + ' ' + n)
          .join(', ')}`
      );
      expect(good).to.be.gt(60);
    });
});
