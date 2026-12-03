// Server-side sessions with an idle timeout and an absolute lifetime. Kept in memory (everyone is signed out on restart).
const crypto = require('crypto');
const IDLE_MS = 2 * 60 * 60 * 1000;          // signed out after 2 hours without activity
const ABSOLUTE_MS = 24 * 60 * 60 * 1000;     // and always after 24 hours
const store = new Map();                     // session id -> { uid, created, last }

const create = uid => { const id = crypto.randomBytes(24).toString('hex'), now = Date.now(); store.set(id, { uid, created: now, last: now }); return id; };
function get(id) {
  const s = id && store.get(id); if (!s) return null;
  const now = Date.now();
  if (now - s.last > IDLE_MS || now - s.created > ABSOLUTE_MS) { store.delete(id); return null; }
  s.last = now; return s;
}
const destroy = id => { store.delete(id); };
function destroyUser(uid, keepId) { for (const [id, s] of store) if (s.uid === uid && id !== keepId) store.delete(id); }
function sweep() { const now = Date.now(); for (const [id, s] of store) if (now - s.last > IDLE_MS || now - s.created > ABSOLUTE_MS) store.delete(id); }
setInterval(sweep, 10 * 60 * 1000).unref();

module.exports = { create, get, destroy, destroyUser, sweep, ABSOLUTE_MS, IDLE_MS, size: () => store.size };
