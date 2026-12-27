import { getAddress } from 'ethers';
import { ETH } from './abi.js';
export const dec = (asset) => (asset === ETH ? 18 : 6),
  sym = (asset) => (asset === ETH ? 'ETH' : 'USDG');
export const fmt = (v, d, max = d === 18 ? 6 : 2) => {
  v = BigInt(v);
  const s = v.toString().padStart(d + 1, '0'),
    i = s.slice(0, -d),
    f = s.slice(-d).slice(0, max).replace(/0+$/, '');
  if (v && i === '0' && !f) return '<0.' + '0'.repeat(max - 1) + '1';
  return i.replace(/\B(?=(\d{3})+$)/g, ',') + (f ? '.' + f : '');
};
export const plain = (v, d) => {
  const s = BigInt(v)
      .toString()
      .padStart(d + 1, '0'),
    f = s.slice(-d).replace(/0+$/, '');
  return s.slice(0, -d) + (f ? '.' + f : '');
};
export const money = (v, asset) => `${fmt(v, dec(asset))} ${sym(asset)}`;
export const exact = (v, asset) => `${plain(v, dec(asset))} ${sym(asset)}`;
export function amount(text, asset, what = 'amount') {
  const s = String(text).trim(),
    d = dec(asset);
  if (!s) throw new Error(`Enter the ${what}.`);
  if (s.includes(',')) throw new Error('Use a dot for decimals, and no commas.');
  if (!/^\d{1,12}(\.\d*)?$|^\.\d+$/.test(s)) throw new Error(`The ${what} is not a number.`);
  const [i, f = ''] = s.split('.');
  if (f.length > d) throw new Error(`${sym(asset)} has at most ${d} decimals.`);
  const v = BigInt((i || '0') + f.padEnd(d, '0'));
  if (!v) throw new Error(`The ${what} must be more than zero.`);
  return v;
}
export function address(text, what = 'address') {
  const s = String(text).trim();
  try {
    if (!/^0x[0-9a-fA-F]{40}$/.test(s)) throw 0;
    return getAddress(s);
  } catch {
    throw new Error(`The ${what} is not a valid address. Check every character.`);
  }
}
export const short = (a) => a.slice(0, 6) + '…' + a.slice(-4),
  same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const two = (n) => String(n).padStart(2, '0'),
  M = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
export const day = (t) => {
    const d = new Date(t * 1000);
    return `${d.getUTCDate()} ${M[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  },
  clock = (t) => {
    const d = new Date(t * 1000);
    return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
  };
/** The reference an agent wrote with a payment, if it is plain text. */
export const refText = (memo) => {
  const h = String(memo || '0x')
    .slice(2)
    .replace(/(00)+$/, '');
  if (!h || h.length % 2) return '';
  const t = h
    .match(/../g)
    .map((x) => String.fromCharCode(parseInt(x, 16)))
    .join('');
  return /^[\x20-\x7e]+$/.test(t) ? t : '';
};
/** One line of a CSV file. A cell that a spreadsheet could take for a formula gets a quote in front. */
export const csv = (row) =>
  row
    .map((x) => {
      const t = String(x ?? '');
      return '"' + (/^[=+@\t\r-]/.test(t) && !/^-?[\d.]+$/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"';
    })
    .join(',');
/** Name of an agent in its ERC-8004 file, if the file is stored on the chain itself. We don't fetch files from elsewhere. */
export const cardName = (uri) => {
  try {
    const m = uri.match(/^data:application\/json(;[^,]*)?,([\s\S]*)$/);
    if (!m) return '';
    const t = /base64/.test(m[1] || '')
        ? new TextDecoder().decode(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)))
        : decodeURIComponent(m[2]),
      n = JSON.parse(t).name;
    return typeof n === 'string'
      ? n
          .replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
          .trim()
          .slice(0, 30)
      : '';
  } catch {
    return '';
  }
};
export const span = (s) => {
  s = Math.max(0, Math.round(s));
  const d = Math.floor(s / 86400),
    h = Math.floor((s % 86400) / 3600),
    m = Math.floor((s % 3600) / 60);
  return d
    ? `${d} day${d > 1 ? 's' : ''}${h && d < 3 ? ` ${h} h` : ''}`
    : h
    ? `${h} h ${m} min`
    : `${Math.max(1, m)} min`;
};
/** What an agent can still pay on this leash right now, and why it can't if it can't. */
export function reach(s, l, now) {
  const today = Math.floor(now / 86400),
    spentToday = Number(l.day) === today ? l.spentToday : 0n,
    dayLeft = l.perDay > spentToday ? l.perDay - spentToday : 0n,
    totalLeft = l.total > l.spent ? l.total - l.spent : 0n,
    held = l.asset === ETH ? s.eth : s.usdg;
  let left = dayLeft < totalLeft ? dayLeft : totalLeft;
  const why = l.revoked
    ? 'IsRevoked'
    : s.frozen
    ? 'IsFrozen'
    : now >= Number(l.expires)
    ? 'Ended'
    : !l.recipients.length
    ? 'NoRecipients'
    : !totalLeft
    ? 'OverTotal'
    : !dayLeft
    ? 'OverDaily'
    : !held
    ? 'NotEnough'
    : null;
  const low = held < left;
  if (low) left = held;
  return {
    left: why ? 0n : left,
    dayLeft,
    totalLeft,
    spentToday,
    why,
    low,
    part: why || !l.perDay ? 0 : Number((left * 1000n) / l.perDay) / 1000,
  };
}
