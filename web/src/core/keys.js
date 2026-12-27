// ML-DSA-44 keys, kept encrypted in this browser. Only the 32-byte seed is stored: PBKDF2-SHA-256 (600,000 rounds) -> AES-256-GCM.
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import { keccak256, hexlify, getBytes } from 'ethers';
const LS = 'leashory.keys.v1',
  ITER = 600000,
  te = new TextEncoder();
const b64 = (u) => btoa(String.fromCharCode(...u)),
  un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const read = () => {
  try {
    const v = JSON.parse(localStorage.getItem(LS));
    if (v && Array.isArray(v.keys)) return v;
    if (!v) return { keys: [], active: null };
    throw 0;
  } catch {
    localStorage.setItem(LS + '.damaged', localStorage.getItem(LS));
    return { keys: [], active: null };
  }
};
const write = (v) => localStorage.setItem(LS, JSON.stringify(v));

async function aes(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', te.encode(password.normalize('NFKC')), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}
// The public key is bound to the ciphertext as additional data, so a swapped record fails to decrypt.
async function seal(seed, pk, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: pk },
    await aes(password, salt, ITER),
    seed
  );
  return { salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)), iter: ITER };
}
async function open(k, password) {
  let seed;
  try {
    seed = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: un64(k.box.iv), additionalData: getBytes(k.pk) },
        await aes(password, un64(k.box.salt), k.box.iter),
        un64(k.box.ct)
      )
    );
  } catch {
    throw new Error('Wrong password, or the key file is damaged.');
  }
  const pair = ml_dsa44.keygen(seed);
  if (keccak256(pair.publicKey) !== k.hash) throw new Error('This key record does not match its public key.');
  return { seed, pair };
}
const check = (k) => {
  if (
    !k ||
    typeof k.pk !== 'string' ||
    !/^0x[0-9a-f]{2624}$/.test(k.pk) ||
    !k.box ||
    ![k.box.salt, k.box.iv, k.box.ct].every((x) => typeof x === 'string' && x.length < 200)
  )
    throw new Error('This is not a Leashory key file.');
  if (!Number.isInteger(k.box.iter) || k.box.iter < 100000 || k.box.iter > 5000000)
    throw new Error('This key file uses unsupported settings.');
  return {
    name: String(k.name || 'Imported key').slice(0, 40),
    pk: k.pk,
    hash: keccak256(k.pk),
    box: { salt: k.box.salt, iv: k.box.iv, ct: k.box.ct, iter: k.box.iter },
    created: Number(k.created) || Date.now(),
  };
};

export const list = () => read().keys;
export const active = () => {
  const v = read();
  return v.keys.find((k) => k.hash === v.active) || v.keys[0] || null;
};
export const setActive = (hash) => {
  const v = read();
  v.active = hash;
  write(v);
};
export const patch = (hash, p) => {
  const v = read();
  Object.assign(v.keys.find((k) => k.hash === hash) || {}, p);
  write(v);
};
export const remove = (hash) => {
  const v = read();
  v.keys = v.keys.filter((k) => k.hash !== hash);
  if (v.active === hash) v.active = v.keys[0]?.hash || null;
  write(v);
};
const add = (k) => {
  const v = read();
  if (v.keys.some((x) => x.hash === k.hash)) throw new Error('This key is already in this browser.');
  v.keys.push(k);
  v.active = k.hash;
  write(v);
  return k;
};

export async function create(name, password) {
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to evict the key under storage pressure
  const seed = crypto.getRandomValues(new Uint8Array(32)),
    pair = ml_dsa44.keygen(seed);
  const k = {
    name: (name || 'My key').slice(0, 40),
    pk: hexlify(pair.publicKey),
    hash: keccak256(pair.publicKey),
    box: await seal(seed, pair.publicKey, password),
    created: Date.now(),
    backedUp: false,
  };
  seed.fill(0);
  pair.secretKey.fill(0);
  return add(k);
}
export const exportFile = (k) =>
  JSON.stringify(
    {
      format: 'leashory-key',
      version: 1,
      scheme: 'ML-DSA-44',
      name: k.name,
      created: k.created,
      hash: k.hash,
      pk: k.pk,
      box: k.box,
    },
    null,
    2
  );
/** Import only succeeds if the password opens the file, so a bad backup is found now and not on the day it is needed. */
export async function importFile(text, password) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('This is not a Leashory key file.');
  }
  const k = check(j),
    { seed, pair } = await open(k, password);
  seed.fill(0);
  pair.secretKey.fill(0);
  return add({ ...k, backedUp: true });
}
export async function testBackup(text, password, hash) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('This is not a Leashory key file.');
  }
  const k = check(j);
  if (k.hash !== hash) throw new Error('This file belongs to a different key.');
  const { seed, pair } = await open(k, password);
  seed.fill(0);
  pair.secretKey.fill(0);
  patch(hash, { backedUp: true });
}
/** Sign one or more messages with a single unlock, check every signature, then wipe the secret. */
export async function sign(k, password, messages) {
  const { seed, pair } = await open(k, password);
  try {
    return messages.map((m) => {
      const b = typeof m === 'string' ? getBytes(m) : m,
        s = ml_dsa44.sign(b, pair.secretKey);
      if (!ml_dsa44.verify(s, b, pair.publicKey)) throw new Error('The signature failed its own check.');
      return hexlify(s);
    });
  } finally {
    seed.fill(0);
    pair.secretKey.fill(0);
  }
}
export const verify = (pk, msg, sig) => {
  try {
    return ml_dsa44.verify(sig, msg, pk);
  } catch {
    return false;
  }
};
