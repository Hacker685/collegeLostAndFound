// Automated tests: run with  npm test   (starts a throw-away server with its own temporary database)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'), os = require('os'), path = require('path');

const PORT = 4300 + Math.floor(Math.random() * 400), BASE = `http://localhost:${PORT}`;
const DB_FILE = path.join(os.tmpdir(), `campusfind-test-${process.pid}.db`);
let server;

async function call(method, url, body, jar = {}, headers = {}) {
  const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(jar.c ? { cookie: jar.c } : {}), ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  const sc = res.headers.get('set-cookie'); if (sc) jar.c = sc.split(';')[0].startsWith('sid=;') || sc.includes('Max-Age=0') ? '' : sc.split(';')[0];
  return { status: res.status, body: await res.json().catch(() => ({})), headers: res.headers };
}
const login = async (email, password = 'campus123') => { const jar = {}; const r = await call('POST', '/api/auth/login', { email, password }, jar); return { jar, r }; };
const F = require('./fixtures');
const putImage = (id, body, jar) => fetch(`${BASE}/api/items/${id}/image`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg', cookie: jar.c }, body });
const getImage = (id, jar = {}, headers = {}) => fetch(`${BASE}/api/items/${id}/image`, { headers: { ...(jar.c ? { cookie: jar.c } : {}), ...headers } });
const item = { type: 'Lost', title: 'Red scarf', category: 'Clothing', description: 'Long red wool scarf with fringe', location: 'Cafeteria', date: '2026-11-01' };

before(async () => {
  server = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DB_FILE, NODE_ENV: 'test', RATE_LIMIT_MULTIPLIER: '20' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => { server.stdout.on('data', d => String(d).includes('running') && resolve()); server.on('exit', c => reject(new Error('server exited ' + c))); setTimeout(() => reject(new Error('server did not start')), 8000); });
});
after(() => { server.kill(); for (const s of ['', '-wal', '-shm', '-journal']) fs.rmSync(DB_FILE + s, { force: true }); });

test('passwords are stored as salted scrypt hashes, never in plain text', () => {
  const db = new DatabaseSync(DB_FILE, { readOnly: true });
  const rows = db.prepare('SELECT PasswordHash FROM Users').all(); db.close();
  assert.ok(rows.length >= 7);
  for (const r of rows) { assert.match(r.PasswordHash, /^[0-9a-f]{16,}:[0-9a-f]{64}$/); assert.ok(!r.PasswordHash.includes('campus123')); }
  assert.equal(new Set(rows.map(r => r.PasswordHash.split(':')[0])).size, rows.length, 'every user has a different salt');
});

test('security headers are sent', async () => {
  const r = await call('GET', '/api/stats');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.match(r.headers.get('permissions-policy'), /camera=\(self\)/, 'camera allowed for our own pages only');
  assert.match(r.headers.get('content-security-policy'), /img-src 'self' data: blob:/);
});

test('static files: pages load, other files and path tricks do not', async () => {
  assert.equal((await fetch(BASE + '/login.html')).status, 200);
  assert.equal((await fetch(BASE + '/account.html')).status, 200);
  assert.equal((await fetch(BASE + '/..%2fserver.js')).status, 404);
  assert.equal((await fetch(BASE + '/%2e%2e/campusfind.db')).status, 404);
  assert.equal((await fetch(BASE + '/img')).status, 404);
});

test('registration: weak passwords are rejected, valid sign-up is pending and cannot sign in', async () => {
  for (const pw of ['short1', 'onlyletters', '12345678', 'campus123', 'zed.newman99']) {
    const r = await call('POST', '/api/auth/register', { name: 'Zed Newman', email: 'zed.newman@nielsbrock.dk', password: pw });
    assert.equal(r.status, 400, pw);
  }
  const ok = await call('POST', '/api/auth/register', { name: 'Zed Newman', email: 'zed@nielsbrock.dk', password: 'Sunny-Day42' });
  assert.equal(ok.status, 201); assert.equal(ok.body.pending, true);
  assert.equal((await call('POST', '/api/auth/register', { name: 'Zed Again', email: 'ZED@nielsbrock.dk', password: 'Sunny-Day42' })).status, 409);
  assert.equal((await login('zed@nielsbrock.dk', 'Sunny-Day42')).r.status, 403);
});

test('authorization: anonymous 401, normal user 403 on admin API, ownership enforced', async () => {
  assert.equal((await call('GET', '/api/my/items')).status, 401);
  const { jar: maya } = await login('maya@nielsbrock.dk');
  assert.equal((await call('GET', '/api/admin/users', undefined, maya)).status, 403);
  assert.equal((await call('POST', '/api/admin/items/1/approve', undefined, maya)).status, 403);
  const mine = (await call('GET', '/api/my/items', undefined, maya)).body;
  const { jar: alex } = await login('alex@nielsbrock.dk');
  const id = mine[0].ItemID;
  assert.equal((await call('GET', `/api/items/${id}`, undefined, alex)).status, 403);
  assert.equal((await call('PUT', `/api/items/${id}`, item, alex)).status, 403);
  assert.equal((await call('DELETE', `/api/my/items/${id}`, undefined, alex)).status, 403);
  assert.equal((await call('POST', `/api/my/items/${id}/returned`, undefined, alex)).status, 403);
});

test('admin flow: approve account, approve post, moderate, audit log', async () => {
  const { jar: admin, r } = await login('admin@nielsbrock.dk', 'admin12345'); assert.equal(r.status, 200);
  const pending = (await call('GET', '/api/admin/users?status=Pending', undefined, admin)).body;
  assert.equal(pending.length, 1);
  assert.equal((await call('POST', `/api/admin/users/${pending[0].UserID}/approve`, undefined, admin)).status, 200);
  const { jar: zed, r: zr } = await login('zed@nielsbrock.dk', 'Sunny-Day42'); assert.equal(zr.status, 200);

  const created = await call('POST', '/api/items', item, zed);
  assert.equal(created.status, 201); assert.equal(created.body.approval, 'Pending');
  assert.equal((await call('GET', '/api/items?search=scarf')).body.total, 0, 'pending post is hidden');
  const waiting = (await call('GET', '/api/admin/items?status=Pending', undefined, admin)).body;
  assert.equal(waiting.length, 1);
  await call('POST', `/api/admin/items/${waiting[0].ItemID}/approve`, undefined, admin);
  assert.equal((await call('GET', '/api/items?search=scarf')).body.total, 1, 'approved post is visible');
  const edited = await call('PUT', `/api/items/${waiting[0].ItemID}`, { ...item, title: 'Red scarf (wool)' }, zed);
  assert.equal(edited.body.approval, 'Pending', 'editing sends it back for approval');
  assert.equal((await call('GET', '/api/items?search=scarf')).body.total, 0);
  assert.equal((await call('DELETE', `/api/admin/items/${waiting[0].ItemID}`, undefined, admin)).status, 200);
  assert.equal((await call('GET', '/api/my/items', undefined, zed)).body.length, 0, 'admin delete removes the report');

  const log = (await call('GET', '/api/admin/audit', undefined, admin)).body;
  const actions = log.map(l => l.Action);
  for (const a of ['approve_account', 'approve_report', 'delete_report']) assert.ok(actions.includes(a), a);
  assert.equal(log[0].AdminName, 'Admin');
});

test('rejecting an account signs it out immediately and blocks sign-in', async () => {
  const { jar: admin } = await login('admin@nielsbrock.dk', 'admin12345');
  const { jar: jamie } = await login('jamie@nielsbrock.dk');
  assert.ok((await call('GET', '/api/auth/me', undefined, jamie)).body.user);
  const id = (await call('GET', '/api/admin/users?status=Approved', undefined, admin)).body.find(u => u.Email === 'jamie@nielsbrock.dk').UserID;
  await call('POST', `/api/admin/users/${id}/reject`, undefined, admin);
  assert.equal((await call('GET', '/api/auth/me', undefined, jamie)).body.user, null);
  assert.equal((await login('jamie@nielsbrock.dk')).r.status, 403);
});

test('login lockout after 5 wrong passwords, with the same message for unknown emails', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await login('noah@nielsbrock.dk', 'wrong-pass-' + i)).r.status, 401);
  const locked = await login('noah@nielsbrock.dk', 'campus123');
  assert.equal(locked.r.status, 429, 'even the right password is refused while locked');
  const unknown = await login('nobody@nielsbrock.dk', 'whatever123');
  assert.equal(unknown.r.status, 401); assert.equal(unknown.r.body.error, 'Invalid email or password.');
});

test('change password: needs the current one, enforces rules, signs out other sessions', async () => {
  const a = (await login('sam@nielsbrock.dk')).jar, b = (await login('sam@nielsbrock.dk')).jar;
  assert.equal((await call('POST', '/api/auth/password', { current: 'nope-nope1', next: 'Brand-New-77' }, a)).status, 400);
  assert.equal((await call('POST', '/api/auth/password', { current: 'campus123', next: 'short1' }, a)).status, 400);
  assert.equal((await call('POST', '/api/auth/password', { current: 'campus123', next: 'Brand-New-77' }, a)).status, 200);
  assert.ok((await call('GET', '/api/auth/me', undefined, a)).body.user, 'this session stays signed in');
  assert.equal((await call('GET', '/api/auth/me', undefined, b)).body.user, null, 'the other session was signed out');
  assert.equal((await login('sam@nielsbrock.dk', 'campus123')).r.status, 401);
  assert.equal((await login('sam@nielsbrock.dk', 'Brand-New-77')).r.status, 200);
});

test('admin password reset gives a temporary password that works once set', async () => {
  const { jar: admin } = await login('admin@nielsbrock.dk', 'admin12345');
  const id = (await call('GET', '/api/admin/users?status=Approved', undefined, admin)).body.find(u => u.Email === 'ava@nielsbrock.dk').UserID;
  const { jar: ava } = await login('ava@nielsbrock.dk');
  for (let i = 0; i < 5; i++) await login('ava@nielsbrock.dk', 'i-forgot-' + i);          // a person who forgot their password keeps guessing...
  assert.equal((await login('ava@nielsbrock.dk')).r.status, 429, 'and ends up locked out');
  const r = await call('POST', `/api/admin/users/${id}/reset-password`, undefined, admin);
  assert.equal(r.status, 200); assert.ok(r.body.tempPassword.length >= 12);
  assert.equal((await call('GET', '/api/auth/me', undefined, ava)).body.user, null, 'old session ended');
  assert.equal((await login('ava@nielsbrock.dk', 'campus123')).r.status, 401);
  assert.equal((await login('ava@nielsbrock.dk', r.body.tempPassword)).r.status, 200);
});

test('browse is paginated and search wildcards are treated as plain text', async () => {
  const all = (await call('GET', '/api/items?pageSize=2&page=1')).body;
  assert.equal(all.items.length, 2); assert.ok(all.total > 2); assert.ok(all.pages > 1);
  assert.equal((await call('GET', '/api/items?search=%25')).body.total, 0, '"%" does not match everything');
  assert.equal((await call('GET', '/api/items?search=bottle')).body.total, 1);
  assert.equal((await call('GET', '/api/items?pageSize=999')).body.items.length <= 50, true);
});

test('bad input: invalid JSON is 400, cross-site requests are blocked', async () => {
  assert.equal((await call('POST', '/api/auth/login', '{not json')).status, 400);
  assert.equal((await call('POST', '/api/auth/login', '[1,2]')).status, 400);
  const x = await call('POST', '/api/auth/logout', undefined, {}, { Origin: 'http://evil.example' });
  assert.equal(x.status, 403);
});

test('sessions expire on the server (idle and absolute)', () => {
  const sessions = require('../lib/sessions'), realNow = Date.now, H = 3600e3;
  let clock = realNow(); Date.now = () => clock;                       // fixed fake clock so the test is exact
  try {
    const idle = sessions.create(1); assert.ok(sessions.get(idle));
    clock += 2 * H + 1000; assert.equal(sessions.get(idle), null, 'idle timeout after 2 hours');

    const busy = sessions.create(2);
    for (let i = 0; i < 15; i++) { clock += 1.5 * H; assert.ok(sessions.get(busy), 'still valid while in use'); }   // 22.5 hours of regular use
    clock += 1.5 * H + 1000; assert.equal(sessions.get(busy), null, 'absolute 24 hour lifetime, even if active');

    const other = sessions.create(3), keep = sessions.create(3), third = sessions.create(4);
    sessions.destroyUser(3, keep);
    assert.equal(sessions.get(other), null); assert.ok(sessions.get(keep)); assert.ok(sessions.get(third));
  } finally { Date.now = realNow; }
});

test('only @nielsbrock.dk emails can register', async () => {
  for (const email of ['someone@gmail.com', 'someone@nielsbrock.dk.evil.com', 'someone@evilnielsbrock.dk', 'someone@mail.nielsbrock.dk', 'nielsbrock.dk']) {
    const r = await call('POST', '/api/auth/register', { name: 'Some One', email, password: 'Sunny-Day42' });
    assert.equal(r.status, 400, email); if (email.includes('@')) assert.match(r.body.error, /nielsbrock\.dk/);
  }
  assert.equal((await call('POST', '/api/auth/register', { name: 'Some One', email: 'Some.One@NielsBrock.dk', password: 'Sunny-Day42' })).status, 201, 'upper/lower case is fine');
});

test('photos: upload, EXIF removal, access rules, moderation and delete', async () => {
  const { jar: noah } = await login('maya@nielsbrock.dk');                        // another member (not the owner)
  const { jar: alex } = await login('alex@nielsbrock.dk');
  const { jar: admin } = await login('admin@nielsbrock.dk', 'admin12345');
  // a member's own report (starts Pending)
  const made = await call('POST', '/api/items', { ...item, title: 'Photo test umbrella', category: 'Accessories' }, alex); const id = made.body.id;
  assert.ok(id > 0, 'POST returns the new id');
  assert.equal((await putImage(id, F.png, alex)).status, 400, 'PNG rejected');
  assert.equal((await putImage(id, F.cmyk, alex)).status, 400, 'CMYK JPEG rejected');
  assert.equal((await putImage(id, Buffer.alloc(0), alex)).status, 400, 'empty upload rejected');
  assert.equal((await putImage(id, Buffer.alloc(1_100_000, 1), alex)).status, 413, 'over 1 MB rejected');
  assert.equal((await putImage(id, F.plain, {})).status, 401, 'must be signed in');
  assert.equal((await putImage(id, F.plain, noah)).status, 403, "cannot change someone else's report");
  const up = await putImage(id, F.withExif, alex); assert.equal(up.status, 200);
  // the stored photo has no EXIF/GPS and nothing after the end of the image
  const mine = Buffer.from(await (await getImage(id, alex)).arrayBuffer());
  assert.equal(mine[0], 0xFF); assert.equal(mine[1], 0xD8); assert.equal(mine[mine.length - 1], 0xD9);
  assert.ok(!mine.includes('SECRETGPS') && !mine.includes('Exif'), 'EXIF removed');
  const trailing = await putImage(id, F.trailing, alex); assert.equal(trailing.status, 200);
  assert.ok(!Buffer.from(await (await getImage(id, alex)).arrayBuffer()).includes('<script>'), 'bytes after the image are cut off');
  await putImage(id, F.gray, alex); await putImage(id, F.withExif, alex);
  // while Pending: only the owner and admins can see it
  assert.equal((await getImage(id)).status, 404, 'public cannot see a pending photo');
  assert.equal((await getImage(id, noah)).status, 404, 'other members cannot see it');
  assert.equal((await getImage(id, alex)).status, 200);
  const adminView = await getImage(id, admin); assert.equal(adminView.status, 200); assert.equal(adminView.headers.get('content-type'), 'image/jpeg');
  assert.ok((await call('GET', '/api/admin/items?status=Pending', undefined, admin)).body.find(i => i.ItemID === id).ImageTag, 'admin list shows the photo');
  // approve -> public, with ETag caching
  await call('POST', `/api/admin/items/${id}/approve`, undefined, admin);
  const pub = await getImage(id); assert.equal(pub.status, 200);
  const etag = pub.headers.get('etag'); assert.ok(etag);
  assert.equal((await getImage(id, {}, { 'If-None-Match': etag })).status, 304);
  assert.ok((await call('GET', '/api/items?search=umbrella')).body.items.find(i => i.ItemID === id).ImageTag, 'browse shows the photo tag');
  // changing the photo sends the report back to the admin
  await putImage(id, F.plain, alex);
  assert.equal((await getImage(id)).status, 404, 'new photo hidden until approved again');
  // removing: owner only
  assert.equal((await call('DELETE', `/api/items/${id}/image`, undefined, noah)).status, 403);
  assert.equal((await call('DELETE', `/api/items/${id}/image`, undefined, alex)).status, 200);
  assert.equal((await getImage(id, alex)).status, 404);
  // deleting the report removes its photo too
  await putImage(id, F.plain, alex); await call('DELETE', `/api/my/items/${id}`, undefined, alex);
  const db = new DatabaseSync(DB_FILE, { readOnly: true });
  assert.equal(db.prepare('SELECT COUNT(*) c FROM ItemImages WHERE ItemID=?').get(id).c, 0); db.close();
});

test('PDF download: sign-in required, filters work, file is a real PDF', async () => {
  assert.equal((await call('GET', '/api/export/items.pdf')).status, 401);
  assert.equal((await call('GET', '/api/export/count')).status, 401);
  const { jar: admin } = await login('admin@nielsbrock.dk', 'admin12345');
  const { jar: maya } = await login('maya@nielsbrock.dk');
  // admin posts are approved straight away: one Found item in September with a photo, one Lost item in September
  const a = await call('POST', '/api/items', { ...item, type: 'Found', title: 'Æble-nøgle med ø', location: 'Bibliotek, Ålborg', date: '2026-09-05' }, admin);
  await putImage(a.body.id, F.plain, admin);
  await call('POST', '/api/items', { ...item, type: 'Lost', title: 'Grey scarf', date: '2026-09-07' }, admin);
  const count = async q => (await call('GET', '/api/export/count?' + q, undefined, maya)).body.count;
  assert.equal(await count('month=2026-09&filter=found'), 1);
  assert.equal(await count('month=2026-09&filter=lost'), 1);
  assert.equal(await count('month=2026-09&filter=yet_to_be_found'), 1, 'lost and still open');
  assert.equal(await count('month=2026-09'), 2);
  assert.equal(await count('month=2026-10&filter=yet_to_be_found') >= 1, true);
  assert.equal(await count('month=2025-01'), 0);
  const months = (await call('GET', '/api/export/months', undefined, maya)).body.months;
  assert.ok(months.some(m => m.value === '2026-09' && m.label === 'September 2026'));
  assert.equal((await call('GET', '/api/export/count?month=2026-13', undefined, maya)).status, 400);
  assert.equal((await call('GET', '/api/export/count?filter=nope', undefined, maya)).status, 400);
  const res = await fetch(`${BASE}/api/export/items.pdf?month=2026-09&filter=found`, { headers: { cookie: maya.c } });
  assert.equal(res.status, 200); assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(res.headers.get('content-disposition'), /attachment; filename="campusfind-items-2026-09-found\.pdf"/);
  const pdf = Buffer.from(await res.arrayBuffer());
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-'); assert.ok(pdf.subarray(-6).toString().includes('%%EOF'));
  fs.writeFileSync(path.join(os.tmpdir(), 'campusfind-test.pdf'), pdf);
  const empty = await fetch(`${BASE}/api/export/items.pdf?month=2025-01`, { headers: { cookie: maya.c } });
  assert.equal(empty.status, 200, 'an empty result still gives a valid PDF');
});

test('browse: category filter and strict validation of search/filter/page values', async () => {
  const q = async s => (await call('GET', '/api/items?' + s)).body;
  const all = (await q('')).total, keys = (await q('category=Keys'));
  assert.ok(keys.total >= 1 && keys.total < all, 'category narrows the list');
  assert.ok(keys.items.every(i => i.Category === 'Keys'), 'only that category is returned');
  assert.equal((await q('category=Keys&filter=Lost')).items.every(i => i.Category === 'Keys' && i.Type === 'Lost'), true, 'category + type combine');
  assert.equal((await q('category=Keys&search=zzzzznomatch')).total, 0, 'category + search combine');
  assert.equal((await q('category=All')).total, all, '"All" means no category filter');
  assert.equal((await call('GET', '/api/items?category=Weapons')).status, 400, 'unknown category');
  assert.equal((await call('GET', '/api/items?category=Keys%27%20OR%201%3D1')).status, 400, 'injection attempt in category');
  assert.equal((await call('GET', '/api/items?filter=Everything')).status, 400, 'unknown filter');
  assert.equal((await call('GET', '/api/items?search=' + 'x'.repeat(61))).status, 400, 'search over 60 characters');
  assert.equal((await call('GET', '/api/items?search=' + 'x'.repeat(60))).status, 200, '60 characters is fine');
  assert.equal((await call('GET', '/api/items?page=abc')).status, 400, 'page must be a number');
  assert.equal((await call('GET', '/api/items?pageSize=-3')).status, 400, 'pageSize must be a number');
  assert.equal((await call('GET', '/api/items?page=2&pageSize=2')).status, 200);
  assert.equal((await call('GET', '/api/items?search=%20%20')).body.total, all, 'blank search (spaces) shows everything');
});
