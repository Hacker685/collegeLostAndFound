// Core server. Each team member's API lives in routes/<page>.js - you rarely need to edit this file.
// Built-in security: sessions with expiry, rate limiting, CSRF (Origin) check, security headers, safe static files.
const http = require('http'), fs = require('fs'), path = require('path');
const sessions = require('./lib/sessions');
// A route returns binary(...) to send a file (image, PDF) instead of JSON.
const binary = (type, body, headers = {}, status = 200) => ({ __binary: true, type, body, headers, status });
const lib = { ...require('./lib/db'), sessions, binary, lockout: require('./lib/lockout') };
const { db, fail } = lib;
const routes = [], PUBLIC = path.join(__dirname, 'public');
const PORT = process.env.PORT || 3000, TRUST_PROXY = process.env.TRUST_PROXY === '1';
const LIMIT_SCALE = Math.max(1, Number(process.env.RATE_LIMIT_MULTIPLIER) || 1);        // multiplies the per-route limits (the automated tests use a bigger number)

// ---- Route registration: app.get/post/put/delete(pattern, handler, { auth, admin, limit: [maxRequests, windowMs], raw: maxBytes (binary upload), cheap (not counted in the general limit) }) ----
const app = {};
for (const m of ['get', 'post', 'put', 'delete'])
  app[m] = (pattern, h, o = {}) => {
    const keys = [], re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method: m.toUpperCase(), re, keys, h, auth: !!o.auth, admin: !!o.admin, limit: o.limit || null, raw: o.raw || 0, cheap: !!o.cheap, id: m + ' ' + pattern });
  };
fs.readdirSync(path.join(__dirname, 'routes')).filter(f => f.endsWith('.js')).forEach(f => require('./routes/' + f)(app, lib));

// ---- Rate limiting (in memory): returns 0 when allowed, otherwise the seconds to wait ----
const buckets = new Map();
function hit(key, max, windowMs) {
  const now = Date.now(); let b = buckets.get(key);
  if (!b || b.reset <= now) b = { n: 0, reset: now + windowMs };
  b.n++; buckets.set(key, b);
  return b.n <= max ? 0 : Math.ceil((b.reset - now) / 1000);
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k); }, 60 * 1000).unref();
function tooMany(seconds) { const e = new Error('Too many requests. Please try again in a little while.'); e.status = 429; e.headers = { 'Retry-After': String(seconds) }; throw e; }

const clientIp = req => (TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || 'unknown';
const isSecure = req => process.env.COOKIE_SECURE === '1' || !!req.socket.encrypted || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https');

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '', big = false;
    req.on('data', c => { if (big) return; s += c; if (s.length > 1e5) { big = true; s = ''; } });
    req.on('error', reject);
    req.on('end', () => {
      const bad = (status, msg) => { const e = new Error(msg); e.status = status; return e; };
      if (big) return reject(bad(413, 'Request is too large.'));
      if (!s.trim()) return resolve({});
      try { const v = JSON.parse(s); if (v === null || typeof v !== 'object' || Array.isArray(v)) throw 0; resolve(v); }
      catch { reject(bad(400, 'Request body must be valid JSON.')); }
    });
  });
}
function readRaw(req, max) {                                          // binary upload (a photo), limited to `max` bytes
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', c => { n += c.length; if (n <= max) parts.push(c); });
    req.on('error', reject);
    req.on('end', () => { if (n > max) { const e = new Error('The file is too large.'); e.status = 413; return reject(e); } resolve(Buffer.concat(parts)); });
  });
}
const json = (res, status, data, cookie, extra) => {
  const h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra }; if (cookie) h['Set-Cookie'] = cookie;
  res.writeHead(status, h); res.end(JSON.stringify(data));
};

async function handleApi(req, res, url, ip, secure) {
  const general = () => { const w = hit('ip:' + ip, 300, 60 * 1000); if (w) tooMany(w); };   // overall limit per visitor
  if (req.method !== 'GET' && req.method !== 'HEAD') {                              // CSRF: a browser tells us which site sent the request
    let ok = true; const origin = req.headers.origin;
    if (origin) { try { ok = new URL(origin).host === req.headers.host; } catch { ok = false; } }
    if (!ok) fail(403, 'Cross-site request blocked.');
  }
  const sid = (/(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie || '') || [])[1];
  const sess = sessions.get(sid);                                                   // null when missing or expired
  let user = sess ? db.prepare('SELECT UserID,FullName,Email,Role,Approval FROM Users WHERE UserID=?').get(sess.uid) : null;
  if (user && user.Approval !== 'Approved') user = null;                            // an account that is (no longer) approved is signed out
  const cookie = (value, maxAge) => `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}` + (secure ? '; Secure' : '');
  const ctx = { user, ip, sid: user ? sid : null, query: url.searchParams, headers: req.headers, params: {}, status: 200, cookie: null,
    login(id) { ctx.sid = sessions.create(id); ctx.cookie = cookie(ctx.sid, sessions.ABSOLUTE_MS / 1000); },
    logout() { sessions.destroy(sid); ctx.cookie = cookie('', 0); } };
  for (const r of routes) {
    const m = r.method === req.method && r.re.exec(url.pathname);
    if (!m) continue;
    r.keys.forEach((k, i) => ctx.params[k] = decodeURIComponent(m[i + 1]));
    if (!r.cheap) general();
    if (r.limit) { const w = hit(r.id + ':' + ip, r.limit[0] * LIMIT_SCALE, r.limit[1]); if (w) tooMany(w); }
    if ((r.auth || r.admin) && !ctx.user) fail(401, 'Please sign in first.');
    if (r.admin && ctx.user.Role !== 'admin') fail(403, 'Admins only.');
    ctx.body = ['POST', 'PUT'].includes(req.method) && !r.raw ? await readBody(req) : {};
    if (r.raw) ctx.raw = await readRaw(req, r.raw);
    const data = await r.h(ctx);
    if (data && data.__binary) {
      res.writeHead(data.status, { 'Content-Type': data.type, 'Content-Length': data.body.length, 'Cache-Control': 'no-store', ...data.headers });
      return res.end(data.body);
    }
    return json(res, ctx.status, data ?? { ok: true }, ctx.cookie);
  }
  general(); fail(404, 'Not found.');
}

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const server = http.createServer(async (req, res) => {
  const started = Date.now(), ip = clientIp(req), secure = isSecure(req);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');                                         // no clickjacking
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(self), microphone=()');          // camera only for our own pages (photo of an item)
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.on('finish', () => { if (res.statusCode >= 400 && req.url.startsWith('/api/')) console.log(`${new Date().toISOString()} ${ip} ${req.method} ${req.url.split('?')[0]} -> ${res.statusCode} (${Date.now() - started}ms)`); });
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url, ip, secure);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
    let pathname; try { pathname = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
    const file = path.join(PUBLIC, pathname === '/' ? 'browse.html' : path.normalize(pathname));
    if (pathname.includes('\0') || !file.startsWith(PUBLIC + path.sep) || !types[path.extname(file)] || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Page not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)], 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    if (e.status) return json(res, e.status, { error: e.message }, null, e.headers);
    console.error(e); json(res, 500, { error: 'Server error.' });
  }
});
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Stop the other server or run with a different PORT.` : e); process.exit(1); });
server.listen(PORT, () => console.log('CampusFind running at http://localhost:' + PORT));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); db.close(); process.exit(0); });
