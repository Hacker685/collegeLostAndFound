// PAGE 4 - Sign in / register / change password. Owner: Member 4. Table: Users.
const COMMON = new Set(['password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwertyuiop', 'qwerty123', 'iloveyou1', 'letmein123', 'welcome123', 'campus123', 'admin12345']);
// Only college emails may register. Default: nielsbrock.dk (override with ALLOWED_EMAIL_DOMAIN; set it to an empty value to allow any email).
const ALLOWED_DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN === undefined ? 'nielsbrock.dk' : process.env.ALLOWED_EMAIL_DOMAIN).trim().toLowerCase().replace(/^@/, '');

module.exports = (app, { db, fail, createUser, verifyPw, setPassword, sessions, lockout }) => {
  const pub = u => ({ name: u.FullName, email: u.Email, role: u.Role });

  // Server-side password rules (the strength meter on the page is only advice).
  function checkPassword(pw, email = '') {
    if (pw.length < 8 || pw.length > 72) fail(400, 'Password must be 8 to 72 characters.');
    if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) fail(400, 'Password must contain at least one letter and one number.');
    if (COMMON.has(pw.toLowerCase())) fail(400, 'That password is too common. Please choose another one.');
    const local = email.split('@')[0];
    if (local.length >= 4 && pw.toLowerCase().includes(local)) fail(400, 'Password must not contain your email name.');
  }

  app.get('/api/auth/me', ctx => ({ user: ctx.user ? pub(ctx.user) : null }));

  app.post('/api/auth/register', ctx => {
    if ([ctx.body.name, ctx.body.email, ctx.body.password].some(v => v !== undefined && typeof v !== 'string')) fail(400, 'Name, email and password must be text.');   // a number, list or object would otherwise be turned into text by String()
    const name = String(ctx.body.name || '').trim(), email = String(ctx.body.email || '').trim().toLowerCase(), pw = String(ctx.body.password || '');
    if (name.length < 2 || name.length > 50) fail(400, 'Name must be 2 to 50 characters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 80) fail(400, 'Enter a valid email address.');
    if (ALLOWED_DOMAIN && !email.endsWith('@' + ALLOWED_DOMAIN)) fail(400, `Only college emails ending in @${ALLOWED_DOMAIN} can register.`);
    checkPassword(pw, email);
    if (db.prepare('SELECT 1 FROM Users WHERE Email=?').get(email)) fail(409, 'An account with this email already exists.');
    createUser(name, email, pw);                      // saved as 'Pending' - no sign-in until an admin approves it
    ctx.status = 201;
    return { pending: true, message: 'Account request sent. You can sign in as soon as an admin approves it.' };
  }, { limit: [10, 60 * 60 * 1000] });

  app.post('/api/auth/login', ctx => {
    const email = String(ctx.body.email || '').trim().toLowerCase().slice(0, 80), pw = String(ctx.body.password || '').slice(0, 200);
    const mins = lockout.lockedFor(email);
    if (mins) fail(429, `Too many failed attempts. Try again in about ${mins} minute${mins === 1 ? '' : 's'}.`);
    const u = db.prepare('SELECT * FROM Users WHERE Email=?').get(email);
    if (verifyPw(pw, u && u.PasswordHash)) {          // same work whether or not the email exists
      lockout.clear(email);
      if (u.Approval === 'Pending') fail(403, 'Your account is still waiting for admin approval.');
      if (u.Approval === 'Rejected') fail(403, 'Your account request was not approved. Please contact an administrator.');
      ctx.login(u.UserID); return { user: pub(u) };
    }
    lockout.recordFail(email);
    fail(401, 'Invalid email or password.');
  }, { limit: [30, 15 * 60 * 1000] });

  app.post('/api/auth/logout', ctx => { ctx.logout(); });

  // Change your own password. Every other device/session of this account is signed out.
  app.post('/api/auth/password', ctx => {
    const current = String(ctx.body.current || ''), next = String(ctx.body.next || '');
    const mins = lockout.lockedFor(ctx.user.Email); if (mins) fail(429, `Too many failed attempts. Try again in about ${mins} minute${mins === 1 ? '' : 's'}.`);
    const row = db.prepare('SELECT PasswordHash FROM Users WHERE UserID=?').get(ctx.user.UserID);
    if (!verifyPw(current, row.PasswordHash)) { lockout.recordFail(ctx.user.Email); fail(400, 'Your current password is not correct.'); }
    if (next === current) fail(400, 'Choose a new password that is different from the current one.');
    checkPassword(next, ctx.user.Email);
    setPassword(ctx.user.UserID, next);
    sessions.destroyUser(ctx.user.UserID, ctx.sid);
    lockout.clear(ctx.user.Email);
  }, { auth: true, limit: [20, 60 * 60 * 1000] });
};
