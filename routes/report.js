// PAGE 2 - Report an item (create + edit). Owner: Member 2. Table: Items.
const CATEGORIES = ['Accessories', 'Electronics', 'Books & Notes', 'Stationery', 'Keys', 'Clothing', 'Other'];
module.exports = (app, { db, fail, today, EMOJI }) => {
  function clean(b) {                                              // validation: returns a safe item or throws 400
    const t = v => String(v ?? '').trim(), item = { type: t(b.type), title: t(b.title), category: t(b.category), description: t(b.description), location: t(b.location), date: t(b.date) };
    if (!['Lost', 'Found'].includes(item.type)) fail(400, 'Choose Lost or Found.');
    if (item.title.length < 2 || item.title.length > 60) fail(400, 'Item name must be 2 to 60 characters.');
    if (!CATEGORIES.includes(item.category)) fail(400, 'Choose a category.');
    if (item.description.length < 10 || item.description.length > 300) fail(400, 'Description must be 10 to 300 characters.');
    if (item.location.length < 2 || item.location.length > 60) fail(400, 'Location must be 2 to 60 characters.');
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(item.date) && new Date(item.date + 'T00:00:00Z').toISOString().slice(0, 10) === item.date;
    if (!ok || item.date < '2000-01-01') fail(400, 'Enter a valid date.');
    if (item.date > today()) fail(400, 'Date cannot be in the future.');
    return item;
  }
  function owned(ctx) {
    const it = db.prepare('SELECT * FROM Items WHERE ItemID=?').get(Number(ctx.params.id));
    if (!it) fail(404, 'Report not found.');
    if (it.UserID !== ctx.user.UserID) fail(403, 'You can only change your own reports.');
    return it;
  }

  // New and edited reports wait for an admin ('Pending'); admins' own reports are approved straight away.
  const approvalFor = ctx => (ctx.user.Role === 'admin' ? 'Approved' : 'Pending');

  app.post('/api/items', ctx => {
    const i = clean(ctx.body), approval = approvalFor(ctx);
    const r = db.prepare('INSERT INTO Items (UserID,Title,Type,Category,Description,Location,DateReported,Emoji,Approval) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(ctx.user.UserID, i.title, i.type, i.category, i.description, i.location, i.date, EMOJI[i.category], approval);
    ctx.status = 201;
    return { approval, id: Number(r.lastInsertRowid) };       // the page then uploads the photo to /api/items/:id/image
  }, { auth: true, limit: [20, 60 * 60 * 1000] });

  app.get('/api/items/:id', ctx => {                              // used to pre-fill the edit form
    const it = owned(ctx), m = db.prepare('SELECT Tag FROM ItemImages WHERE ItemID=?').get(it.ItemID);
    return { ...it, ImageTag: m ? m.Tag : null };
  }, { auth: true });

  app.put('/api/items/:id', ctx => {
    const it = owned(ctx), i = clean(ctx.body), approval = approvalFor(ctx);   // editing sends the report back for review
    db.prepare('UPDATE Items SET Title=?,Type=?,Category=?,Description=?,Location=?,DateReported=?,Emoji=?,Approval=? WHERE ItemID=?')
      .run(i.title, i.type, i.category, i.description, i.location, i.date, EMOJI[i.category], approval, it.ItemID);
    return { approval };
  }, { auth: true });
};
