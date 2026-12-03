// HOME PAGE - "Download as PDF" of the listed items, filtered by month and kind. Owner: Member 1 (with the Browse page). Signed-in users only.
const { buildItemsPdf } = require('../lib/pdf');
const FILTERS = {                                       // what the "Items" drop-down means
  all: { sql: '', label: 'All items' },
  lost: { sql: " AND i.Type = 'Lost'", label: 'Lost items' },
  found: { sql: " AND i.Type = 'Found'", label: 'Found items' },
  yet_to_be_found: { sql: " AND i.Type = 'Lost' AND i.Status = 'Open'", label: 'Yet to be found (lost, not returned)' } };
const MAX_ITEMS = 200;
const monthLabel = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

module.exports = (app, { db, fail, binary }) => {
  function parse(ctx) {
    const month = ctx.query.get('month') || '', filter = ctx.query.get('filter') || 'all';
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail(400, 'Month must look like 2026-10.');
    if (!FILTERS[filter]) fail(400, 'Unknown filter.');
    return { month, filter, where: "i.Approval = 'Approved'" + (month ? ' AND substr(i.DateReported,1,7) = ?' : '') + FILTERS[filter].sql, args: month ? [month] : [] };
  }

  // Months that have listed items (newest first), for the drop-down.
  app.get('/api/export/months', () => ({ months: db.prepare("SELECT DISTINCT substr(DateReported,1,7) m FROM Items WHERE Approval='Approved' ORDER BY m DESC").all().map(r => ({ value: r.m, label: monthLabel(r.m) })) }), { auth: true });

  app.get('/api/export/count', ctx => { const q = parse(ctx); return { count: db.prepare(`SELECT COUNT(*) c FROM Items i WHERE ${q.where}`).get(...q.args).c }; }, { auth: true });

  app.get('/api/export/items.pdf', ctx => {
    const q = parse(ctx);
    const rows = db.prepare(`SELECT i.*, u.FullName AS Owner FROM Items i JOIN Users u ON u.UserID = i.UserID WHERE ${q.where} ORDER BY i.DateReported DESC, i.ItemID DESC LIMIT ?`).all(...q.args, MAX_ITEMS + 1);
    const truncated = rows.length > MAX_ITEMS; if (truncated) rows.length = MAX_ITEMS;
    const photos = new Map();
    if (rows.length) for (const m of db.prepare(`SELECT ItemID, Data, Width, Height, Components FROM ItemImages WHERE ItemID IN (${rows.map(() => '?').join(',')})`).all(...rows.map(r => r.ItemID)))
      photos.set(m.ItemID, { data: Buffer.from(m.Data), width: m.Width, height: m.Height, components: m.Components });
    const now = new Date();
    const pdf = buildItemsPdf(rows, photos, {
      subtitle: `Items report · generated ${now.toISOString().slice(0, 10)} ${now.toISOString().slice(11, 16)} UTC`,
      filterText: `Month: ${q.month ? monthLabel(q.month) : 'All months'}   ·   Showing: ${FILTERS[q.filter].label}`, truncated });
    const name = `campusfind-items${q.month ? '-' + q.month : ''}${q.filter === 'all' ? '' : '-' + q.filter.replace(/_/g, '-')}.pdf`;
    return binary('application/pdf', pdf, { 'Content-Disposition': `attachment; filename="${name}"` });
  }, { auth: true, limit: [60, 60 * 60 * 1000] });
};
