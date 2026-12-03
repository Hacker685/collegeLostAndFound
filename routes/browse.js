// PAGE 1 - Browse items. Owner: Member 1. Reads Items, creates Messages.
module.exports = (app, { db, fail, EMOJI }) => {
  // list + find + filter, one page at a time:
  // GET /api/items?search=&filter=All|Lost|Found|Returned&category=All|<category>&page=1&pageSize=12  ->  { items, total, page, pages }
  // Every parameter is validated: a wrong value is answered with 400 and a clear message instead of being ignored.
  const FILTERS = ['All', 'Lost', 'Found', 'Returned'], CATEGORIES = Object.keys(EMOJI);
  app.get('/api/items', ctx => {
    const text = (ctx.query.get('search') || '').trim();
    if (text.length > 60) fail(400, 'Search is limited to 60 characters.');
    const f = ctx.query.get('filter') || 'All', cat = ctx.query.get('category') || 'All';
    if (!FILTERS.includes(f)) fail(400, 'Unknown filter. Choose All, Lost, Found or Returned.');
    if (cat !== 'All' && !CATEGORIES.includes(cat)) fail(400, 'Unknown category.');
    const whole = (name, def, min, max) => {                      // optional whole number, kept within min..max
      const v = ctx.query.get(name); if (v === null || v === '') return def;
      if (!/^\d{1,9}$/.test(v)) fail(400, `${name} must be a whole number.`);
      return Math.min(max, Math.max(min, parseInt(v, 10)));
    };
    const page = whole('page', 1, 1, 1000000), pageSize = whole('pageSize', 12, 1, 50);
    const like = '%' + text.replace(/[\\%_]/g, '\\$&') + '%';     // % and _ typed by the user are plain text, not wildcards
    let where = `i.Approval = 'Approved' AND (i.Title LIKE ? ESCAPE '\\' OR i.Description LIKE ? ESCAPE '\\' OR i.Location LIKE ? ESCAPE '\\' OR i.Category LIKE ? ESCAPE '\\')`;
    const args = [like, like, like, like];
    if (f === 'Lost' || f === 'Found') { where += ' AND i.Type = ?'; args.push(f); }
    if (f === 'Returned') where += " AND i.Status = 'Returned'";
    if (cat !== 'All') { where += ' AND i.Category = ?'; args.push(cat); }
    const total = db.prepare('SELECT COUNT(*) c FROM Items i WHERE ' + where).get(...args).c;
    const items = db.prepare(`SELECT i.*, u.FullName AS Owner, (SELECT Tag FROM ItemImages m WHERE m.ItemID = i.ItemID) AS ImageTag FROM Items i JOIN Users u ON u.UserID = i.UserID WHERE ${where}
                              ORDER BY i.DateReported DESC, i.ItemID DESC LIMIT ? OFFSET ?`).all(...args, pageSize, (page - 1) * pageSize);
    return { items, total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  });

  app.get('/api/stats', () => ({
    open: db.prepare("SELECT COUNT(*) c FROM Items WHERE Approval='Approved' AND Status='Open'").get().c,
    found: db.prepare("SELECT COUNT(*) c FROM Items WHERE Approval='Approved' AND Type='Found'").get().c,
    returned: db.prepare("SELECT COUNT(*) c FROM Items WHERE Approval='Approved' AND Status='Returned'").get().c }));

  app.post('/api/items/:id/contact', ctx => {                      // "Ask about item" / "I found this"
    const item = db.prepare('SELECT * FROM Items WHERE ItemID=?').get(Number(ctx.params.id));
    if (!item || item.Approval !== 'Approved') fail(404, 'Item not found.');
    if (item.Status !== 'Open') fail(400, 'This item has already been returned.');
    if (item.UserID === ctx.user.UserID) fail(400, 'This is your own report.');
    const msg = String(ctx.body.message || '').trim();
    if (msg.length < 5 || msg.length > 300) fail(400, 'Message must be 5 to 300 characters.');
    db.prepare('INSERT INTO Messages (ItemID,FromUserID,Body,DateSent) VALUES (?,?,?,?)').run(item.ItemID, ctx.user.UserID, msg, new Date().toISOString());
    ctx.status = 201;
  }, { auth: true, limit: [30, 60 * 60 * 1000] });
};
