// A small, dependency-free PDF writer plus the "items report" layout. Text uses the built-in Helvetica fonts (Windows-1252, so æ ø å work),
// photos are embedded as JPEG. Letters outside Windows-1252 (e.g. Chinese) are printed as "?".
const zlib = require('zlib');
const FONT_WIDTHS = require('./pdf-fonts');

const PAGE_W = 595.28, PAGE_H = 841.89, MARGIN = 40;
const EXTRA = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B,
  0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99,
  0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };

// string -> array of Windows-1252 byte codes (emoji and invisible characters are dropped, other unknown letters become "?")
function toCodes(str) {
  const out = [];
  for (const ch of String(str ?? '')) {
    let c = ch.codePointAt(0);
    if (c === 9 || c === 10 || c === 13 || c === 0xA0) c = 32;
    if ((c >= 32 && c < 127) || (c >= 161 && c <= 255) || c === 32) out.push(c);
    else if (EXTRA[c]) out.push(EXTRA[c]);
    else if (c > 0xFFFF || c === 0x200D || (c >= 0xFE00 && c <= 0xFE0F) || (c >= 0x200B && c <= 0x200F) || c < 32 || (c >= 0x7F && c < 0xA0)) continue;
    else out.push(63);
  }
  return out;
}
const widthOf = (codes, bold, size) => codes.reduce((s, c) => s + (bold ? FONT_WIDTHS.BOLD : FONT_WIDTHS.REGULAR)[c - 32], 0) * size / 1000;
const hex = codes => '<' + Buffer.from(codes).toString('hex') + '>';
const num = n => (Math.round(n * 100) / 100).toString();

// Splits text into lines that fit maxWidth (breaks very long words too).
function wrap(text, bold, size, maxWidth) {
  const lines = []; let line = [];
  for (const word of toCodes(text).reduce((acc, c) => { if (c === 32) acc.push([]); else acc[acc.length - 1].push(c); return acc; }, [[]])) {
    let w = word;
    while (widthOf(w, bold, size) > maxWidth) {                      // a single word wider than the line
      let n = w.length; while (n > 1 && widthOf(w.slice(0, n), bold, size) > maxWidth) n--;
      if (line.length) { lines.push(line); line = []; }
      lines.push(w.slice(0, n)); w = w.slice(n);
    }
    const attempt = line.length ? [...line, 32, ...w] : w;
    if (line.length && widthOf(attempt, bold, size) > maxWidth) { lines.push(line); line = w; } else line = attempt;
  }
  if (line.length || !lines.length) lines.push(line);
  return lines;
}

class Page {
  constructor() { this.ops = []; this.images = new Set(); }
  color(c) { return c.map(num).join(' '); }
  rect(x, y, w, h, { fill, stroke, lineWidth = 0.6 } = {}) {
    if (fill) this.ops.push(`${this.color(fill)} rg`);
    if (stroke) this.ops.push(`${this.color(stroke)} RG ${num(lineWidth)} w`);
    this.ops.push(`${num(x)} ${num(y)} ${num(w)} ${num(h)} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
  }
  line(x1, y1, x2, y2, color = [0.85, 0.89, 0.86], lineWidth = 0.6) { this.ops.push(`${this.color(color)} RG ${num(lineWidth)} w ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`); }
  text(x, y, str, { size = 10, bold = false, color = [0.1, 0.1, 0.1], align = 'left' } = {}) {
    const codes = Array.isArray(str) ? str : toCodes(str);
    if (align === 'right') x -= widthOf(codes, bold, size);
    if (align === 'center') x -= widthOf(codes, bold, size) / 2;
    this.ops.push(`BT ${this.color(color)} rg /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${num(x)} ${num(y)} Td ${hex(codes)} Tj ET`);
  }
  image(name, x, y, w, h) { this.images.add(name); this.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(y)} cm /${name} Do Q`); }
}

class Pdf {
  constructor(title) { this.title = title; this.pages = []; this.images = []; }
  addPage() { const p = new Page(); this.pages.push(p); return p; }
  addImage(jpeg) { this.images.push(jpeg); return 'Im' + this.images.length; }
  build() {
    const chunks = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')], offsets = [];
    let size = chunks[0].length;
    const obj = (id, body) => { offsets[id] = size; const b = Buffer.concat([Buffer.from(`${id} 0 obj\n`, 'latin1'), Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'), Buffer.from('\nendobj\n', 'latin1')]); chunks.push(b); size += b.length; };
    const stream = (dict, data) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]);
    const firstImage = 5, firstPage = firstImage + this.images.length;       // 1 catalog, 2 pages, 3-4 fonts, then images, then (page, content) pairs
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${firstPage + i * 2} 0 R`).join(' ')}] >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    this.images.forEach((im, i) => obj(firstImage + i, stream(`/Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /${im.components === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode`, im.data)));
    this.pages.forEach((p, i) => {
      const xobjects = [...p.images].map(n => `/${n} ${firstImage + Number(n.slice(2)) - 1} 0 R`).join(' ');
      obj(firstPage + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${xobjects} >> >> /Contents ${firstPage + i * 2 + 1} 0 R >>`);
      obj(firstPage + i * 2 + 1, stream('/Filter /FlateDecode', zlib.deflateSync(Buffer.from(p.ops.join('\n'), 'latin1'))));
    });
    const infoId = firstPage + this.pages.length * 2, d = new Date();
    const stamp = `D:${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}00Z`;
    obj(infoId, `<< /Title ${hex(toCodes(this.title))} /Producer ${hex(toCodes('CampusFind'))} /CreationDate (${stamp}) >>`);
    const xref = size;
    let table = `xref\n0 ${infoId + 1}\n0000000000 65535 f \n`;
    for (let id = 1; id <= infoId; id++) table += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
    chunks.push(Buffer.from(`${table}trailer\n<< /Size ${infoId + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1'));
    return Buffer.concat(chunks);
  }
}

// ---------------- The items report ----------------
const GREEN = [0.133, 0.357, 0.298], INK = [0.12, 0.15, 0.13], MUTED = [0.4, 0.45, 0.42], BORDER = [0.85, 0.89, 0.86];
const CHIP = { Lost: [0.76, 0.48, 0.07], Found: [0.18, 0.54, 0.37], Returned: [0.42, 0.45, 0.5], Open: [0.2, 0.4, 0.62] };

// items: rows from the Items table (+ Owner); photos: Map(itemId -> { data, width, height, components }); info: { subtitle, filterText, truncated }
function buildItemsPdf(items, photos, info) {
  const pdf = new Pdf('CampusFind items report');
  const CW = PAGE_W - 2 * MARGIN, BOTTOM = 52, IMG_W = 112, IMG_H = 84, PAD = 10;
  let page = pdf.addPage(), y = PAGE_H;

  // header band
  page.rect(0, PAGE_H - 74, PAGE_W, 74, { fill: GREEN });
  page.text(MARGIN, PAGE_H - 37, 'College Lost & Found', { size: 22, bold: true, color: [1, 1, 1] });
  page.text(MARGIN, PAGE_H - 57, info.subtitle, { size: 10, color: [0.86, 0.93, 0.89] });
  y = PAGE_H - 74 - 24;
  page.text(MARGIN, y, info.filterText, { size: 10.5, bold: true, color: INK });
  const lost = items.filter(i => i.Type === 'Lost').length, found = items.filter(i => i.Type === 'Found').length, returned = items.filter(i => i.Status === 'Returned').length;
  y -= 15;
  page.text(MARGIN, y, `${items.length} item${items.length === 1 ? '' : 's'}   ·   ${lost} lost   ·   ${found} found   ·   ${returned} returned to owner`, { size: 9.5, color: MUTED });
  if (info.truncated) { y -= 13; page.text(MARGIN, y, `Only the ${items.length} most recent items are shown. Use the filters to narrow the list.`, { size: 9, color: CHIP.Lost }); }
  y -= 18;

  if (!items.length) page.text(MARGIN, y - 10, 'No items match these filters.', { size: 12, color: MUTED });

  for (const it of items) {
    const photo = photos.get(it.ItemID), textX = MARGIN + PAD + (photo ? IMG_W + 12 : 0), textW = CW - 2 * PAD - (photo ? IMG_W + 12 : 0);
    const chipsW = 118;                                                         // room kept free for the two status chips
    const titleLines = wrap(it.Title, true, 12.5, textW - chipsW).slice(0, 2);
    const meta = wrap(`${it.Category}  ·  ${it.Location}  ·  ${it.DateReported}`, false, 9, textW).slice(0, 2);
    const desc = wrap(it.Description, false, 10, textW).slice(0, 7);
    const textH = titleLines.length * 15 + 4 + meta.length * 12 + 4 + desc.length * 13 + 6 + 11;
    const cardH = Math.max(textH, photo ? IMG_H : 0) + 2 * PAD;
    if (y - cardH < BOTTOM) { page = pdf.addPage(); y = PAGE_H - MARGIN; }
    const top = y;
    page.rect(MARGIN, top - cardH, CW, cardH, { fill: [1, 1, 1], stroke: BORDER });
    if (photo) {
      const s = Math.min(IMG_W / photo.width, IMG_H / photo.height), w = photo.width * s, h = photo.height * s;
      page.rect(MARGIN + PAD, top - PAD - IMG_H, IMG_W, IMG_H, { fill: [0.95, 0.97, 0.95] });
      if (!photo.__id) photo.__id = pdf.addImage(photo);
      page.image(photo.__id, MARGIN + PAD + (IMG_W - w) / 2, top - PAD - IMG_H + (IMG_H - h) / 2, w, h);
    }
    let ty = top - PAD - 11;
    // chips (top right): Lost/Found + Open/Returned
    const chip = (label, color, right) => { const c = toCodes(label.toUpperCase()), w = widthOf(c, true, 7.5) + 12; page.rect(right - w, ty - 4, w, 14, { fill: color }); page.text(right - w / 2, ty, c, { size: 7.5, bold: true, color: [1, 1, 1], align: 'center' }); return w; };
    const right = MARGIN + CW - PAD, w1 = chip(it.Status === 'Returned' ? 'Returned' : 'Still open', it.Status === 'Returned' ? CHIP.Returned : CHIP.Open, right);
    chip(it.Type, CHIP[it.Type] || CHIP.Open, right - w1 - 6);
    for (const l of titleLines) { page.text(textX, ty, l, { size: 12.5, bold: true, color: INK }); ty -= 15; }
    ty -= 4 - 2;
    for (const l of meta) { page.text(textX, ty, l, { size: 9, color: MUTED }); ty -= 12; }
    ty -= 4;
    for (const l of desc) { page.text(textX, ty, l, { size: 10, color: INK }); ty -= 13; }
    page.text(textX, top - cardH + PAD + 2, `Posted by ${it.Owner}   ·   Report #${it.ItemID}`, { size: 8, color: MUTED });
    y = top - cardH - 10;
  }
  // footers
  pdf.pages.forEach((p, i) => {
    p.line(MARGIN, 38, PAGE_W - MARGIN, 38);
    p.text(MARGIN, 26, 'CampusFind · College Lost & Found', { size: 8, color: MUTED });
    p.text(PAGE_W - MARGIN, 26, `Page ${i + 1} of ${pdf.pages.length}`, { size: 8, color: MUTED, align: 'right' });
  });
  return pdf.build();
}
module.exports = { buildItemsPdf, Pdf, wrap, toCodes, widthOf };
