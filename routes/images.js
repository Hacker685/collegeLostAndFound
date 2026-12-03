// Photos of lost/found items. Owner: Member 2 (with the Report page). Table: ItemImages.
// Browsers send a JPEG (the Report page shrinks the photo first); the server checks it again and removes EXIF/GPS data.
const crypto = require('crypto');
const { sanitizeJpeg } = require('../lib/jpeg');

module.exports = (app, { db, fail, binary }) => {
  // Show a photo. Photos of approved reports are public; pending/rejected ones only for the owner and admins.
  app.get('/api/items/:id/image', ctx => {
    const row = db.prepare('SELECT i.UserID, i.Approval, m.Data, m.Tag FROM Items i JOIN ItemImages m ON m.ItemID = i.ItemID WHERE i.ItemID = ?').get(Number(ctx.params.id));
    const u = ctx.user, allowed = row && (row.Approval === 'Approved' || (u && (u.Role === 'admin' || u.UserID === row.UserID)));
    if (!allowed) fail(404, 'No photo.');
    const etag = `"${row.Tag}"`, headers = { ETag: etag, 'Cache-Control': (row.Approval === 'Approved' ? 'public' : 'private') + ', no-cache', 'Content-Disposition': 'inline' };
    if (ctx.headers['if-none-match'] === etag) return binary('image/jpeg', Buffer.alloc(0), headers, 304);
    return binary('image/jpeg', Buffer.from(row.Data), headers);
  }, { cheap: true, limit: [600, 60 * 1000] });

  // Add or replace the photo of your own report (a changed photo sends the report back for admin approval).
  app.put('/api/items/:id/image', ctx => {
    const it = db.prepare('SELECT ItemID, UserID FROM Items WHERE ItemID = ?').get(Number(ctx.params.id));
    if (!it) fail(404, 'Report not found.');
    if (it.UserID !== ctx.user.UserID) fail(403, 'You can only change your own reports.');
    const img = sanitizeJpeg(ctx.raw), tag = crypto.createHash('sha1').update(img.data).digest('hex').slice(0, 16);
    db.prepare(`INSERT INTO ItemImages (ItemID,Data,Width,Height,Components,Tag,Updated) VALUES (?,?,?,?,?,?,?)
                ON CONFLICT(ItemID) DO UPDATE SET Data=excluded.Data, Width=excluded.Width, Height=excluded.Height, Components=excluded.Components, Tag=excluded.Tag, Updated=excluded.Updated`)
      .run(it.ItemID, img.data, img.width, img.height, img.components, tag, new Date().toISOString());
    if (ctx.user.Role !== 'admin') db.prepare("UPDATE Items SET Approval='Pending' WHERE ItemID=?").run(it.ItemID);
    return { tag };
  }, { auth: true, raw: 1_000_000, limit: [40, 60 * 60 * 1000] });

  app.delete('/api/items/:id/image', ctx => {
    const it = db.prepare('SELECT ItemID, UserID FROM Items WHERE ItemID = ?').get(Number(ctx.params.id));
    if (!it) fail(404, 'Report not found.');
    if (it.UserID !== ctx.user.UserID) fail(403, 'You can only change your own reports.');
    db.prepare('DELETE FROM ItemImages WHERE ItemID = ?').run(it.ItemID);
  }, { auth: true });
};
