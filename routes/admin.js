// ADMIN - approve/reject accounts and reports, moderate, reset passwords, audit log. Only Role = 'admin' can call these.
const crypto = require('crypto');
module.exports = (app, { db, fail, audit, setPassword, sessions, lockout }) => {
  const STATES = ['Pending', 'Approved', 'Rejected'];
  const state = ctx => { const s = ctx.query.get('status') || 'Pending'; if (!STATES.includes(s)) fail(400, 'Invalid status.'); return s; };
  const count = sql => db.prepare(sql).get().c;
  const A = { admin: true };

  app.get('/api/admin/summary', () => ({
    pendingUsers: count("SELECT COUNT(*) c FROM Users WHERE Role='user' AND Approval='Pending'"),
    pendingItems: count("SELECT COUNT(*) c FROM Items WHERE Approval='Pending'"),
    totalUsers: count("SELECT COUNT(*) c FROM Users WHERE Role='user' AND Approval='Approved'") }), A);

  app.get('/api/admin/users', ctx => db.prepare(
    "SELECT UserID,FullName,Email,DateRegistered,Approval FROM Users WHERE Role='user' AND Approval=? ORDER BY DateRegistered DESC, UserID DESC LIMIT 200").all(state(ctx)), A);

  app.get('/api/admin/items', ctx => db.prepare(
    `SELECT i.*, u.FullName AS Owner, u.Email AS OwnerEmail, (SELECT Tag FROM ItemImages m WHERE m.ItemID = i.ItemID) AS ImageTag FROM Items i JOIN Users u ON u.UserID = i.UserID
     WHERE i.Approval=? ORDER BY i.ItemID DESC LIMIT 200`).all(state(ctx)), A);

  app.get('/api/admin/audit', () => db.prepare(
    `SELECT l.*, COALESCE(u.FullName,'(deleted admin)') AS AdminName FROM AuditLog l LEFT JOIN Users u ON u.UserID = l.AdminID
     ORDER BY l.LogID DESC LIMIT 30`).all(), A);

  const user = ctx => db.prepare("SELECT UserID,FullName,Email FROM Users WHERE UserID=? AND Role='user'").get(Number(ctx.params.id)) || fail(404, 'Account not found.');
  const item = ctx => db.prepare('SELECT ItemID,Title FROM Items WHERE ItemID=?').get(Number(ctx.params.id)) || fail(404, 'Report not found.');

  function decideUser(ctx, value) {
    const u = user(ctx);
    db.prepare('UPDATE Users SET Approval=? WHERE UserID=?').run(value, u.UserID);
    if (value !== 'Approved') sessions.destroyUser(u.UserID);                       // a rejected account is signed out everywhere
    audit(ctx.user.UserID, value === 'Approved' ? 'approve_account' : 'reject_account', 'user', u.UserID, u.Email);
  }
  function decideItem(ctx, value) {
    const it = item(ctx);
    db.prepare('UPDATE Items SET Approval=? WHERE ItemID=?').run(value, it.ItemID);
    audit(ctx.user.UserID, value === 'Approved' ? 'approve_report' : 'reject_report', 'item', it.ItemID, it.Title);
  }
  app.post('/api/admin/users/:id/approve', ctx => decideUser(ctx, 'Approved'), A);
  app.post('/api/admin/users/:id/reject', ctx => decideUser(ctx, 'Rejected'), A);
  app.post('/api/admin/items/:id/approve', ctx => decideItem(ctx, 'Approved'), A);
  app.post('/api/admin/items/:id/reject', ctx => decideItem(ctx, 'Rejected'), A);

  // Moderation: remove a report completely.
  app.delete('/api/admin/items/:id', ctx => {
    const it = item(ctx);
    db.prepare('DELETE FROM Items WHERE ItemID=?').run(it.ItemID);
    audit(ctx.user.UserID, 'delete_report', 'item', it.ItemID, it.Title);
  }, A);

  // "Forgot password" without email: the admin issues a one-time temporary password and tells the user.
  app.post('/api/admin/users/:id/reset-password', ctx => {
    const u = user(ctx), temp = 'Tmp-' + crypto.randomBytes(6).toString('base64url') + crypto.randomInt(10, 100);
    setPassword(u.UserID, temp);
    sessions.destroyUser(u.UserID);
    lockout.clear(u.Email);                                  // the wrong guesses before the reset must not block the new password
    audit(ctx.user.UserID, 'reset_password', 'user', u.UserID, u.Email);
    return { tempPassword: temp };
  }, { admin: true, limit: [30, 60 * 60 * 1000] });
};
