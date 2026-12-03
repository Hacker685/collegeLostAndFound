// Account lockout: after 5 wrong passwords for one email, that email is locked for 15 minutes. Shared by sign-in, change-password and admin reset.
const MAX_FAILS = 5, LOCK_MS = 15 * 60 * 1000;
const fails = new Map();                                   // email -> { n, until, last }
setInterval(() => { const now = Date.now(); for (const [k, f] of fails) if (f.until < now && now - f.last > LOCK_MS) fails.delete(k); }, 5 * 60 * 1000).unref();

const lockedFor = key => { const f = fails.get(key); return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 60000) : 0; };   // minutes left, or 0
function recordFail(key) {
  const f = fails.get(key) || { n: 0, until: 0, last: 0 };
  if (f.until && f.until <= Date.now()) { f.n = 0; f.until = 0; }
  f.n++; f.last = Date.now(); if (f.n >= MAX_FAILS) f.until = Date.now() + LOCK_MS;
  fails.set(key, f);
}
const clear = key => { fails.delete(key); };
module.exports = { lockedFor, recordFail, clear, MAX_FAILS, LOCK_MS };
