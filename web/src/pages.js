import './address.js';
// Docs: the cord beside the contents is paid out down to the part you are reading. Below it, the search.
const $ = (s) => document.querySelector(s),
  toc = $('.toc'),
  links = [...document.querySelectorAll('.on a')],
  parts = links.map((a) => $(a.hash)),
  cord = $('#paid'),
  small = matchMedia('(max-width:860px)');
let on = -1;
const read = () => {
  let i = parts.findLastIndex((s) => s.getBoundingClientRect().top < innerHeight * 0.35);
  if (scrollY > 40 && scrollY + innerHeight > document.documentElement.scrollHeight - 80)
    i = parts.length - 1;
  i = Math.max(0, i);
  if (i === on) return;
  on = i;
  links.forEach((a, k) => {
    a.classList.toggle('past', k < i);
    a.classList.toggle('at', k === i);
    k === i ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current');
  });
  place();
};
const place = () => {
  cord.style.height = Math.max(0, links[on].offsetTop - links[0].offsetTop) + 'px';
  const a = links[on];
  if (
    !small.matches &&
    (a.getBoundingClientRect().bottom > innerHeight - 20 || a.getBoundingClientRect().top < 40)
  )
    toc.scrollTop = a.offsetTop - toc.clientHeight / 2;
};
const fold = () => {
  toc.open = !small.matches;
};
fold();
small.addEventListener('change', fold);
toc.addEventListener('toggle', () => on >= 0 && place());
toc.addEventListener('click', (e) => {
  if (small.matches && e.target.closest('a')) toc.open = false;
});
addEventListener('scroll', read, { passive: true });
addEventListener('resize', () => {
  on = -1;
  read();
});
if (links.length) read();

const q = $('#q'),
  found = $('#found');
let all;
const low = (s) => s.toLowerCase().replace(/[’']/g, "'");
const load = () =>
  (all ||= fetch('/search.json')
    .then((r) => r.json())
    .catch(() => {
      all = null;
      return null;
    }));
q.addEventListener('focus', load, { once: true });
q.addEventListener('input', async () => {
  const words = low(q.value)
    .split(/\s+/)
    .filter((w) => w.length > 1);
  toc.classList.toggle('seek', words.length > 0);
  if (!words.length) return found.replaceChildren();
  const L = await load(),
    now = low(q.value)
      .split(/\s+/)
      .filter((w) => w.length > 1);
  if (now.join() !== words.join()) return;
  if (!L) {
    found.textContent = 'The search did not load. Try again.';
    return;
  }
  const hits = L.map(([page, url, t, x]) => {
    const T = low(page + ' ' + t),
      X = low(x);
    return {
      page,
      url,
      t,
      s: words.every((w) => T.includes(w) || X.includes(w))
        ? words.reduce((a, w) => a + (T.includes(w) ? 5 : 0) + 1, 0)
        : 0,
    };
  })
    .filter((h) => h.s)
    .sort((a, b) => b.s - a.s)
    .slice(0, 8);
  found.replaceChildren(
    ...(hits.length
      ? hits.map((h) => {
          const a = document.createElement('a'),
            b = document.createElement('small');
          a.href = h.url;
          b.textContent = h.page;
          a.append(h.t, b);
          return a;
        })
      : ['Nothing found. Try another word.'])
  );
});

// Costs: the fee of the moment, asked from the chain.
const cells = [...document.querySelectorAll('[data-gas]')];
if (cells.length)
  (async () => {
    for (const u of __CFG__.mainnet.rpc)
      try {
        const j = await (
            await fetch(u, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: '[{"jsonrpc":"2.0","id":1,"method":"eth_gasPrice","params":[]}]',
              signal: AbortSignal.timeout(6000),
            })
          ).json(),
          p = Number(BigInt(j[0].result));
        if (!(p > 0)) continue;
        const g = p / 1e9;
        for (const c of cells) {
          const v = (c.dataset.gas * p) / 1e18;
          c.nextElementSibling.textContent = v < 1e-4 ? v.toFixed(7) : v.toFixed(5);
        }
        cells[0]
          .closest('table')
          .querySelector('thead th:last-child').textContent = `ETH right now, at ${+g.toPrecision(3)} gwei`;
        return;
      } catch {
        /* the next one, or the numbers from the build */
      }
  })();
