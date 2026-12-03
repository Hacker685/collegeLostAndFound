// Member 4 - Sign in and user accounts: boundary, validation, security and admin tests for the Users table.
// Run with  npm test  (starts a throw-away server with its own temporary database, same as app.test.js).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'), os = require('os'), path = require('path');

const PORT = 4800 + Math.floor(Math.random() * 400), BASE = `http://localhost:${PORT}`;
const DB_FILE = path.join(os.tmpdir(), `campusfind-accounts-${process.pid}.db`);
const UNIT_DB = path.join(os.tmpdir(), `campusfind-accounts-unit-${process.pid}.db`);
let server, admin;

async function call(method, url, body, jar = {}, headers = {}) {
  const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', 'x-forwarded-for': fakeIp(), ...(jar.c ? { cookie: jar.c } : {}), ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  const sc = res.headers.get('set-cookie'); if (sc) jar.c = sc.includes('Max-Age=0') ? '' : sc.split(';')[0];
  return { status: res.status, body: await res.json().catch(() => ({})), headers: res.headers };
}
const login = async (email, password = 'campus123') => { const jar = {}; const r = await call('POST', '/api/auth/login', { email, password }, jar); return { jar, r }; };
let ipn = 0; const fakeIp = () => `10.${Math.floor(++ipn / 60000)}.${Math.floor(ipn / 250) % 240}.${ipn % 250 + 1}`;   // each request comes from its own address so the 300-per-minute visitor limit is never hit
const DOM = '@nielsbrock.dk', GOOD_PW = 'Zebra-Moon-71';
let n = 0; const nextEmail = () => `acct${++n}${DOM}`;
const rep = (len, seed = 'abcdefghij') => seed.repeat(Math.ceil(len / seed.length)).slice(0, len);
const reg = (over = {}) => call('POST', '/api/auth/register', { name: 'Test User', email: nextEmail(), password: GOOD_PW, ...over });
const row = (sql, ...args) => { const d = new DatabaseSync(DB_FILE, { readOnly: true }); try { return d.prepare(sql).get(...args); } finally { d.close(); } };
const idOf = email => row('SELECT UserID FROM Users WHERE Email=?', email.toLowerCase()).UserID;
async function makeUser(pw = GOOD_PW, name = 'Test User') {           // register + admin approves
  const email = nextEmail(); const r = await reg({ name, email, password: pw }); assert.equal(r.status, 201);
  assert.equal((await call('POST', `/api/admin/users/${idOf(email)}/approve`, undefined, admin)).status, 200); return email;
}
async function fresh(pw = GOOD_PW) { const email = await makeUser(pw); const s = await login(email, pw); assert.equal(s.r.status, 200); return { email, jar: s.jar }; }

before(async () => {
  server = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DB_FILE, NODE_ENV: 'test', RATE_LIMIT_MULTIPLIER: '1000', TRUST_PROXY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => { server.stdout.on('data', d => String(d).includes('running') && resolve()); server.on('exit', c => reject(new Error('server exited ' + c))); setTimeout(() => reject(new Error('server did not start')), 8000); });
  admin = (await login('admin@nielsbrock.dk', 'admin12345')).jar;
});
after(() => { server.kill(); for (const f of [DB_FILE, UNIT_DB]) for (const s of ['', '-wal', '-shm', '-journal']) fs.rmSync(f + s, { force: true }); });

// ---------- 1. Full Name: boundary tests (rule: 2 to 50 characters after trimming) ----------
const NAME_CASES = [
  ['empty name is rejected', '', 400], ['1 character (min -1) is rejected', 'A', 400], ['2 characters (min) is accepted', 'Jo', 201],
  ['3 characters (min +1) is accepted', 'Joe', 201], ['49 characters (max -1) is accepted', rep(49, 'Rohan'), 201], ['50 characters (max) is accepted', rep(50, 'Rohan'), 201],
  ['51 characters (max +1) is rejected', rep(51, 'Rohan'), 400], ['500 characters (extreme max) is rejected', rep(500, 'Rohan'), 400],
  ['spaces only is rejected', '     ', 400], ['1 character with spaces around it is rejected after trimming', ' A ', 400],
  ['51 characters made of 49 letters and 2 spaces is accepted after trimming', ' ' + rep(49, 'Rohan') + ' ', 201], ['unicode letters are accepted', 'S\u00f8ren \u00c6r\u00f8', 201],
  ['a script tag is accepted as plain text', '<script>alert(1)</script>', 201],
  ['null name is rejected', null, 400],
];
for (const [label, name, status] of NAME_CASES) test(`name: ${label}`, async () => { assert.equal((await reg({ name })).status, status); });
test('name: a JSON number is rejected (must be text)', async () => { assert.equal((await reg({ name: 12345 })).status, 400); });
test('name: a JSON object or list is rejected (must be text)', async () => { assert.equal((await reg({ name: { a: 1 } })).status, 400); assert.equal((await reg({ name: ['Jo'] })).status, 400); });
test('name: missing name field is rejected', async () => { assert.equal((await call('POST', '/api/auth/register', { email: nextEmail(), password: GOOD_PW })).status, 400); });
test('name: spaces around a valid name are removed before saving', async () => {
  const email = nextEmail(); assert.equal((await reg({ name: '  Jo  ', email })).status, 201); assert.equal(row('SELECT FullName FROM Users WHERE Email=?', email).FullName, 'Jo');
});

// ---------- 2. Email: format, domain, length (max 80) and uniqueness ----------
const EMAIL_CASES = [
  ['empty email', '', 400], ['no @ sign', 'rohan.bhattarai', 400], ['domain only', 'nielsbrock.dk', 400], ['nothing before the @ (min -1)', DOM, 400],
  ['a@nielsbrock.dk (shortest valid, min)', 'a' + DOM, 201], ['ab@nielsbrock.dk (min +1)', 'ab' + DOM, 201],
  ['79 characters (max -1)', rep(65) + DOM, 201], ['80 characters (max)', rep(66) + DOM, 201], ['81 characters (max +1)', rep(67) + DOM, 400], ['201 characters (extreme max)', rep(187) + DOM, 400],
  ['two @ signs', 'a@b' + DOM, 400], ['a space inside', 'a b' + DOM, 400], ['subdomain of the college', 'a@mail.nielsbrock.dk', 400], ['gmail address', 'rohan@gmail.com', 400],
  ['look-alike domain', 'rohan@evilnielsbrock.dk', 400], ['no top-level domain', 'a@nielsbrock', 400],
];
for (const [label, email, status] of EMAIL_CASES) test(`email: ${label}`, async () => { assert.equal((await reg({ email })).status, status); });
test('email: capital letters are saved in lower case', async () => {
  const e = `Caps${++n}${DOM}`.toUpperCase(); assert.equal((await reg({ email: e })).status, 201); assert.ok(row('SELECT 1 x FROM Users WHERE Email=?', e.toLowerCase()));
});
test('email: spaces around the address are removed', async () => { const e = nextEmail(); assert.equal((await reg({ email: `  ${e}  ` })).status, 201); assert.ok(row('SELECT 1 x FROM Users WHERE Email=?', e)); });
test('email: a second registration with the same email is a conflict (409)', async () => {
  const email = nextEmail(); assert.equal((await reg({ email })).status, 201); const again = await reg({ email });
  assert.equal(again.status, 409); assert.equal(again.body.error, 'An account with this email already exists.');
});
test('email: the duplicate check ignores capital letters', async () => { const email = nextEmail(); await reg({ email }); assert.equal((await reg({ email: email.toUpperCase() })).status, 409); });
test('email: the wrong-domain message names the college domain', async () => { assert.match((await reg({ email: 'rohan@gmail.com' })).body.error, /@nielsbrock\.dk/); });

// ---------- 3. Password: boundary and rule tests (8 to 72 characters, letter + number, not common, not the email name) ----------
const pwOf = len => 'a1' + rep(len - 2, 'bcdefgh');
const PW_CASES = [
  ['empty password', '', 400], ['1 character', 'a', 400], ['7 characters (min -1)', 'Abcdef1', 400], ['8 characters (min)', 'Abcdefg1', 201], ['9 characters (min +1)', 'Abcdefgh1', 201],
  ['71 characters (max -1)', pwOf(71), 201], ['72 characters (max)', pwOf(72), 201], ['73 characters (max +1)', pwOf(73), 400], ['500 characters (extreme max)', pwOf(500), 400],
  ['letters only (no number)', 'Abcdefgh', 400], ['numbers only (no letter)', '98765432', 400], ['spaces only', '        ', 400], ['non-English letters only plus a number', '\u00f1\u00f1\u00f1\u00f1\u00f1\u00f1\u00f1\u00f11', 400],
  ['common password: password123', 'password123', 400], ['common password in capital letters', 'PassWord123', 400], ['common password: campus123', 'campus123', 400],
  ['lower-case letters and a number are enough', 'abcdefg1', 201], ['capital letters and a number are enough', 'ABCDEFG1', 201], ['spaces inside a password are allowed', 'my pass 12', 201],
  ['special characters are allowed', 'P@ss-w0rd!', 201],
];
for (const [label, password, status] of PW_CASES) test(`password: ${label}`, async () => { assert.equal((await reg({ password })).status, status); });
test('password: a password containing the email name is rejected', async () => { assert.equal((await reg({ email: `zebrastar${DOM}`, password: 'my-zebrastar-9' })).status, 400); });
test('password: the email-name check ignores capital letters', async () => { const r = await reg({ email: `moonbeam${DOM}`, password: 'MOONBEAM-99' }); assert.equal(r.status, 400); assert.equal(r.body.error, 'Password must not contain your email name.'); });
test('password: an email name shorter than 4 characters is not checked', async () => { assert.equal((await reg({ email: `abc${DOM}`, password: 'abcdefgh1' })).status, 201); });

// ---------- 4. Registration result and what is stored ----------
test('register: a valid request returns 201 and the pending message', async () => {
  const r = await reg(); assert.equal(r.status, 201); assert.equal(r.body.pending, true); assert.match(r.body.message, /admin approves/);
});
test('register: the new account is saved as role user, status Pending', async () => {
  const email = nextEmail(); await reg({ email }); const u = row('SELECT Role, Approval FROM Users WHERE Email=?', email); assert.equal(u.Role, 'user'); assert.equal(u.Approval, 'Pending');
});
test('register: DateRegistered is today', async () => { const email = nextEmail(); await reg({ email }); assert.equal(row('SELECT DateRegistered d FROM Users WHERE Email=?', email).d, new Date().toISOString().slice(0, 10)); });
test('register: the stored value is salt:hash (32 + 64 hex characters), not the password', async () => {
  const email = nextEmail(); await reg({ email, password: 'Stored-Check-5' }); const h = row('SELECT PasswordHash h FROM Users WHERE Email=?', email).h;
  assert.match(h, /^[0-9a-f]{32}:[0-9a-f]{64}$/); assert.ok(!h.includes('Stored-Check-5'));
});
test('register: the same password gives a different salt and hash for two users', async () => {
  const a = nextEmail(), b = nextEmail(); await reg({ email: a, password: 'Same-Pass-33' }); await reg({ email: b, password: 'Same-Pass-33' });
  assert.notEqual(row('SELECT PasswordHash h FROM Users WHERE Email=?', a).h, row('SELECT PasswordHash h FROM Users WHERE Email=?', b).h);
});
test('register: the response never contains the password or a hash', async () => { const r = await reg({ password: 'Secret-Word-88' }); assert.ok(!JSON.stringify(r.body).includes('Secret-Word-88')); assert.ok(!JSON.stringify(r.body).includes('PasswordHash')); });
test('register: a role field in the request is ignored (no self-made admins)', async () => {
  const email = nextEmail(); await reg({ email, role: 'admin', Role: 'admin' }); assert.equal(row('SELECT Role r FROM Users WHERE Email=?', email).r, 'user');
});
test('register: invalid JSON is a 400 error', async () => { assert.equal((await call('POST', '/api/auth/register', '{not json')).status, 400); });
test('register: a pending account cannot sign in', async () => { const email = nextEmail(); await reg({ email }); const r = await login(email, GOOD_PW); assert.equal(r.r.status, 403); assert.match(r.r.body.error, /waiting for admin approval/); });
test('register: after approval the account can sign in', async () => { const email = await makeUser(); assert.equal((await login(email, GOOD_PW)).r.status, 200); });

// ---------- 5. Sign in, session and lockout ----------
test('login: correct email and password returns the user without a hash', async () => {
  const email = await makeUser(GOOD_PW, 'Login Person'); const r = (await login(email, GOOD_PW)).r;
  assert.equal(r.status, 200); assert.deepEqual(r.body.user, { name: 'Login Person', email, role: 'user' });
});
test('login: wrong password is 401 with a general message', async () => { const email = await makeUser(); const r = (await login(email, 'wrong-pass-1')).r; assert.equal(r.status, 401); assert.equal(r.body.error, 'Invalid email or password.'); });
test('login: unknown email gives the same message as a wrong password', async () => { const r = (await login('nobody' + DOM, GOOD_PW)).r; assert.equal(r.status, 401); assert.equal(r.body.error, 'Invalid email or password.'); });
test('login: the email is not case sensitive', async () => { const email = await makeUser(); assert.equal((await login(email.toUpperCase(), GOOD_PW)).r.status, 200); });
test('login: spaces around the email are removed', async () => { const email = await makeUser(); assert.equal((await login(`  ${email}  `, GOOD_PW)).r.status, 200); });
test('login: empty email and password are rejected', async () => { assert.equal((await login('', '')).r.status, 401); });
test('login: a 1000 character password is rejected without an error', async () => { const email = await makeUser(); assert.equal((await login(email, rep(1000))).r.status, 401); });
test('login: SQL injection in the email field fails', async () => { assert.equal((await login("' OR '1'='1' --", GOOD_PW)).r.status, 401); });
test('login: SQL injection in the password field fails', async () => { const email = await makeUser(); assert.equal((await login(email, "' OR '1'='1")).r.status, 401); });
test('login: a rejected account is refused with its own message', async () => {
  const email = await makeUser(); await call('POST', `/api/admin/users/${idOf(email)}/reject`, undefined, admin);
  const r = (await login(email, GOOD_PW)).r; assert.equal(r.status, 403); assert.match(r.body.error, /not approved/);
});
test('login: the session cookie is HttpOnly and SameSite=Strict', async () => {
  const email = await makeUser(); const res = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': fakeIp() }, body: JSON.stringify({ email, password: GOOD_PW }) });
  const c = res.headers.get('set-cookie'); assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Strict/);
});
test('login: no cookie is sent when the sign in fails', async () => {
  const res = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': fakeIp() }, body: JSON.stringify({ email: 'nobody' + DOM, password: GOOD_PW }) }); assert.equal(res.headers.get('set-cookie'), null);
});
test('session: /me is empty before sign in', async () => { assert.equal((await call('GET', '/api/auth/me')).body.user, null); });
test('session: /me returns the signed in user', async () => { const { email, jar } = await fresh(); assert.equal((await call('GET', '/api/auth/me', undefined, jar)).body.user.email, email); });
test('session: sign out ends the session', async () => { const { jar } = await fresh(); await call('POST', '/api/auth/logout', undefined, jar); assert.equal((await call('GET', '/api/auth/me', undefined, jar)).body.user, null); });
test('session: the admin account has the admin role', async () => { assert.equal((await login('admin' + DOM, 'admin12345')).r.body.user.role, 'admin'); });
test('lockout: 5 wrong passwords lock the email, even for the correct password', async () => {
  const email = await makeUser(); for (let i = 0; i < 5; i++) assert.equal((await login(email, 'wrong-pass-' + i)).r.status, 401);
  const r = (await login(email, GOOD_PW)).r; assert.equal(r.status, 429); assert.match(r.body.error, /15 minutes/);
});
test('lockout: 4 wrong passwords do not lock the email', async () => { const email = await makeUser(); for (let i = 0; i < 4; i++) await login(email, 'wrong-pass-' + i); assert.equal((await login(email, GOOD_PW)).r.status, 200); });
test('lockout: a correct sign in clears the failed attempts', async () => {
  const email = await makeUser(); for (let i = 0; i < 4; i++) await login(email, 'wrong-pass-' + i); await login(email, GOOD_PW);
  for (let i = 0; i < 4; i++) await login(email, 'wrong-pass-' + i); assert.equal((await login(email, GOOD_PW)).r.status, 200);
});
test('lockout: locking one email does not lock another', async () => {
  const a = await makeUser(), b = await makeUser(); for (let i = 0; i < 5; i++) await login(a, 'wrong-pass-' + i); assert.equal((await login(b, GOOD_PW)).r.status, 200);
});
test('lockout: attempts with capital letters count against the same email', async () => {
  const email = await makeUser(); for (let i = 0; i < 5; i++) await login(email.toUpperCase(), 'wrong-pass-' + i); assert.equal((await login(email, GOOD_PW)).r.status, 429);
});

// ---------- 6. Change password ----------
const change = (jar, current, next) => call('POST', '/api/auth/password', { current, next }, jar);
test('change password: needs sign in (401)', async () => { assert.equal((await change({}, GOOD_PW, 'Brand-New-77')).status, 401); });
test('change password: a wrong current password is rejected', async () => { const { jar } = await fresh(); const r = await change(jar, 'wrong-pass-1', 'Brand-New-77'); assert.equal(r.status, 400); assert.match(r.body.error, /current password is not correct/); });
test('change password: the new password must differ from the current one', async () => { const { jar } = await fresh(); assert.equal((await change(jar, GOOD_PW, GOOD_PW)).status, 400); });
const NEW_CASES = [['7 characters (min -1) is rejected', 'Abcdef1', 400], ['8 characters (min) is accepted', 'Abcdefg1', 200], ['72 characters (max) is accepted', pwOf(72), 200], ['73 characters (max +1) is rejected', pwOf(73), 400],
  ['no number is rejected', 'Abcdefgh', 400], ['a common password is rejected', 'password123', 400],];
for (const [label, next, status] of NEW_CASES) test(`change password: new password ${label}`, async () => { const { jar } = await fresh(); assert.equal((await change(jar, GOOD_PW, next)).status, status); });
test('change password: a new password containing the email name is rejected', async () => {
  const { email, jar } = await fresh(); assert.equal((await change(jar, GOOD_PW, 'x' + email.split('@')[0] + '9')).status, 400);
});
test('change password: after a change the old password stops working and the new one works', async () => {
  const { email, jar } = await fresh(); assert.equal((await change(jar, GOOD_PW, 'Brand-New-77')).status, 200);
  assert.equal((await login(email, GOOD_PW)).r.status, 401); assert.equal((await login(email, 'Brand-New-77')).r.status, 200);
});
test('change password: the stored hash changes', async () => {
  const { email, jar } = await fresh(); const before = row('SELECT PasswordHash h FROM Users WHERE Email=?', email).h; await change(jar, GOOD_PW, 'Brand-New-77');
  assert.notEqual(row('SELECT PasswordHash h FROM Users WHERE Email=?', email).h, before);
});
test('change password: this session stays signed in, other sessions are signed out', async () => {
  const { email, jar } = await fresh(); const other = (await login(email, GOOD_PW)).jar; await change(jar, GOOD_PW, 'Brand-New-77');
  assert.ok((await call('GET', '/api/auth/me', undefined, jar)).body.user); assert.equal((await call('GET', '/api/auth/me', undefined, other)).body.user, null);
});
test('change password: 5 wrong current passwords lock the account', async () => {
  const { jar } = await fresh(); for (let i = 0; i < 5; i++) await change(jar, 'wrong-pass-' + i, 'Brand-New-77'); assert.equal((await change(jar, GOOD_PW, 'Brand-New-77')).status, 429);
});

// ---------- 7. Admin: approving, rejecting and resetting accounts ----------
test('admin: the pending count goes up after a registration', async () => {
  const a = (await call('GET', '/api/admin/summary', undefined, admin)).body.pendingUsers; await reg(); assert.equal((await call('GET', '/api/admin/summary', undefined, admin)).body.pendingUsers, a + 1);
});
test('admin: the pending list shows a new registration without a password hash', async () => {
  const email = nextEmail(); await reg({ email }); const list = (await call('GET', '/api/admin/users', undefined, admin)).body; const u = list.find(x => x.Email === email);
  assert.ok(u); assert.equal(u.Approval, 'Pending'); assert.ok(!('PasswordHash' in u));
});
test('admin: the approved list contains the demo users', async () => { assert.ok((await call('GET', '/api/admin/users?status=Approved', undefined, admin)).body.some(u => u.Email === 'maya' + DOM)); });
test('admin: the admin account is not in the user lists', async () => { for (const s of ['Pending', 'Approved', 'Rejected']) assert.ok(!(await call('GET', `/api/admin/users?status=${s}`, undefined, admin)).body.some(u => u.Email === 'admin' + DOM)); });
test('admin: an invalid status filter is a 400 error', async () => { assert.equal((await call('GET', '/api/admin/users?status=Banana', undefined, admin)).status, 400); });
test('admin: anonymous visitors get 401', async () => { assert.equal((await call('GET', '/api/admin/users')).status, 401); });
test('admin: normal users get 403', async () => { const { jar } = await fresh(); assert.equal((await call('GET', '/api/admin/users', undefined, jar)).status, 403); });
test('admin: a normal user cannot approve an account', async () => { const { jar } = await fresh(); const email = nextEmail(); await reg({ email }); assert.equal((await call('POST', `/api/admin/users/${idOf(email)}/approve`, undefined, jar)).status, 403); });
test('admin: approving moves an account from Pending to Approved and is logged', async () => {
  const email = nextEmail(); await reg({ email }); const id = idOf(email); assert.equal((await call('POST', `/api/admin/users/${id}/approve`, undefined, admin)).status, 200);
  assert.equal(row('SELECT Approval a FROM Users WHERE UserID=?', id).a, 'Approved'); assert.ok(row("SELECT 1 x FROM AuditLog WHERE Action='approve_account' AND TargetID=?", id));
});
test('admin: rejecting sets the status to Rejected and is logged', async () => {
  const email = nextEmail(); await reg({ email }); const id = idOf(email); await call('POST', `/api/admin/users/${id}/reject`, undefined, admin);
  assert.equal(row('SELECT Approval a FROM Users WHERE UserID=?', id).a, 'Rejected'); assert.ok(row("SELECT 1 x FROM AuditLog WHERE Action='reject_account' AND TargetID=?", id));
});
test('admin: approving an unknown account is a 404 error', async () => { assert.equal((await call('POST', '/api/admin/users/999999/approve', undefined, admin)).status, 404); });
test('admin: the admin account itself cannot be approved or rejected here (404)', async () => { assert.equal((await call('POST', `/api/admin/users/${idOf('admin' + DOM)}/reject`, undefined, admin)).status, 404); });
test('admin: a rejected account can be approved again and then signs in', async () => {
  const email = await makeUser(); const id = idOf(email); await call('POST', `/api/admin/users/${id}/reject`, undefined, admin); assert.equal((await login(email, GOOD_PW)).r.status, 403);
  await call('POST', `/api/admin/users/${id}/approve`, undefined, admin); assert.equal((await login(email, GOOD_PW)).r.status, 200);
});
test('admin: password reset returns a temporary password that works', async () => {
  const email = await makeUser(); const r = await call('POST', `/api/admin/users/${idOf(email)}/reset-password`, undefined, admin);
  assert.equal(r.status, 200); assert.match(r.body.tempPassword, /^Tmp-/); assert.equal((await login(email, r.body.tempPassword)).r.status, 200); assert.equal((await login(email, GOOD_PW)).r.status, 401);
});
test('admin: password reset of an unknown account is a 404 error', async () => { assert.equal((await call('POST', '/api/admin/users/999999/reset-password', undefined, admin)).status, 404); });
test('admin: a normal user cannot reset a password', async () => { const { jar, email } = await fresh(); assert.equal((await call('POST', `/api/admin/users/${idOf(email)}/reset-password`, undefined, jar)).status, 403); });
test('admin: the audit log lists the newest action first with the admin name', async () => {
  const email = nextEmail(); await reg({ email }); await call('POST', `/api/admin/users/${idOf(email)}/approve`, undefined, admin);
  const log = (await call('GET', '/api/admin/audit', undefined, admin)).body; assert.equal(log[0].Action, 'approve_account'); assert.equal(log[0].AdminName, 'Admin'); assert.equal(log[0].Detail, email);
});

// ---------- 8. Unit tests of the helper modules (no server needed) ----------
process.env.DB_FILE = UNIT_DB; process.env.NODE_ENV = 'test';
const lockout = require('../lib/lockout'), sessions = require('../lib/sessions');
test('unit lockout: the limits are 5 attempts and 15 minutes', () => { assert.equal(lockout.MAX_FAILS, 5); assert.equal(lockout.LOCK_MS, 15 * 60 * 1000); });
test('unit lockout: 4 failures do not lock', () => { const k = 'u1'; for (let i = 0; i < 4; i++) lockout.recordFail(k); assert.equal(lockout.lockedFor(k), 0); lockout.clear(k); });
test('unit lockout: the 5th failure locks for up to 15 minutes', () => { const k = 'u2'; for (let i = 0; i < 5; i++) lockout.recordFail(k); const m = lockout.lockedFor(k); assert.ok(m >= 14 && m <= 15); lockout.clear(k); });
test('unit lockout: clear removes the lock', () => { const k = 'u3'; for (let i = 0; i < 5; i++) lockout.recordFail(k); lockout.clear(k); assert.equal(lockout.lockedFor(k), 0); });
test('unit sessions: a session id is 48 hex characters', () => { const id = sessions.create(1); assert.match(id, /^[0-9a-f]{48}$/); sessions.destroy(id); });
test('unit sessions: get returns the user id and unknown ids return null', () => { const id = sessions.create(42); assert.equal(sessions.get(id).uid, 42); assert.equal(sessions.get('f'.repeat(48)), null); assert.equal(sessions.get(undefined), null); sessions.destroy(id); });
test('unit sessions: destroyUser keeps only the session named', () => { const a = sessions.create(9), b = sessions.create(9); sessions.destroyUser(9, a); assert.ok(sessions.get(a)); assert.equal(sessions.get(b), null); sessions.destroy(a); });
const lib = require('../lib/db');
test('unit password: verify accepts the right password and rejects a wrong one', () => {
  const id = lib.createUser('Unit User', 'Unit.User@nielsbrock.dk', 'Right-Pass-12'); const h = lib.db.prepare('SELECT PasswordHash h FROM Users WHERE UserID=?').get(id).h;
  assert.equal(lib.verifyPw('Right-Pass-12', h), true); assert.equal(lib.verifyPw('Wrong-Pass-12', h), false);
});
test('unit password: verify is false when there is no stored hash', () => { assert.equal(lib.verifyPw('anything1', undefined), false); });
test('unit createUser: the email is saved in lower case and the default status is Pending', () => {
  const id = lib.createUser('Unit Two', 'UNIT.TWO@nielsbrock.dk', 'Right-Pass-12'); const u = lib.db.prepare('SELECT Email, Approval, Role FROM Users WHERE UserID=?').get(id);
  assert.deepEqual({ ...u }, { Email: 'unit.two@nielsbrock.dk', Approval: 'Pending', Role: 'user' });
});
test('unit setPassword: the old password stops working', () => {
  const id = lib.createUser('Unit Three', 'unit.three@nielsbrock.dk', 'Right-Pass-12'); lib.setPassword(id, 'Newer-Pass-34'); const h = lib.db.prepare('SELECT PasswordHash h FROM Users WHERE UserID=?').get(id).h;
  assert.equal(lib.verifyPw('Right-Pass-12', h), false); assert.equal(lib.verifyPw('Newer-Pass-34', h), true);
});
test('unit database: a duplicate email is blocked by the Users table', () => {
  lib.createUser('Unit Four', 'unit.four@nielsbrock.dk', 'Right-Pass-12'); assert.throws(() => lib.createUser('Unit Four', 'unit.four@nielsbrock.dk', 'Right-Pass-12'));
});
