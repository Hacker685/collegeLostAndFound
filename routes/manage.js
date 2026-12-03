// PAGE 3 - My reports. Owner: Member 3. Works on the signed-in user's Items and Messages.
module.exports = (app, { db, fail }) => {
  function owned(ctx) {
    const it = db.prepare('SELECT * FROM Items WHERE ItemID=?').get(Number(ctx.params.id));
    if (!it) fail(404, 'Report not found.');
    if (it.UserID !== ctx.user.UserID) fail(403, 'You can only change your own reports.');
    return it;
  }
  app.get('/api/my/items', ctx => db.prepare('SELECT i.*, (SELECT Tag FROM ItemImages m WHERE m.ItemID = i.ItemID) AS ImageTag FROM Items i WHERE i.UserID=? ORDER BY i.DateReported DESC, i.ItemID DESC').all(ctx.user.UserID), { auth: true });

  app.get('/api/my/messages', ctx => db.prepare(
    `SELECT m.*, i.Title, u.FullName AS SenderName, u.Email AS SenderEmail FROM Messages m
     JOIN Items i ON i.ItemID = m.ItemID JOIN Users u ON u.UserID = m.FromUserID
     WHERE i.UserID = ? ORDER BY m.DateSent DESC`).all(ctx.user.UserID), { auth: true });

  app.post('/api/my/items/:id/returned', ctx => {
    const it = owned(ctx);
    if (it.Approval !== 'Approved') fail(400, 'Only approved reports can be marked as returned.');
    db.prepare("UPDATE Items SET Status='Returned' WHERE ItemID=?").run(it.ItemID);
  }, { auth: true });
  app.delete('/api/my/items/:id', ctx => { db.prepare('DELETE FROM Items WHERE ItemID=?').run(owned(ctx).ItemID); }, { auth: true });
};
