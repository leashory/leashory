// A browser keeps keys per address, so everyone has to end up at the same one: https and without www.
export const proper = (href) => {
  const u = new URL(href);
  if (
    !/^(www\.)?leashory\.xyz$/.test(u.hostname) ||
    (u.protocol === 'https:' && u.hostname === 'leashory.xyz')
  )
    return null;
  u.protocol = 'https:';
  u.hostname = 'leashory.xyz';
  u.port = '';
  return u.href;
};
const to = proper(location.href);
if (to) location.replace(to);
