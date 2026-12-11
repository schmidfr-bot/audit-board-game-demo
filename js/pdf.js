// A tiny PDF writer for the end-of-day takeaway: text, wrapped paragraphs, filled boxes and lines.
// Uses the built-in Helvetica fonts, so no font files or libraries are needed.

// Helvetica advance widths (1/1000 em) for ASCII 32..126; other characters use 556.
const W = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
  1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
  333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const WIN = { '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '…': 0x85, '·': 0xb7, '✓': 0x2a, '✗': 0x78, '•': 0x95, 'é': 0xe9 };

function enc(s) {
  let out = '';
  for (const ch of String(s)) {
    let c = ch.charCodeAt(0);
    if (WIN[ch] !== undefined) c = WIN[ch];
    else if (c > 255) c = 0x3f;
    const k = String.fromCharCode(c);
    out += k === '(' || k === ')' || k === '\\' ? '\\' + k : k;
  }
  return out;
}
const width = (s, size, bold) => [...String(s)].reduce((w, ch) => { const c = ch.charCodeAt(0); return w + (c >= 32 && c <= 126 ? W[c - 32] : 556); }, 0) * size / 1000 * (bold ? 1.06 : 1);
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((v) => v.toFixed(3)).join(' '); };

export class Pdf {
  constructor() { this.pages = []; this.W = 612; this.H = 792; this.addPage(); }
  addPage() { this.ops = []; this.pages.push(this.ops); this.y = this.H - 56; }
  text(s, x, y, { size = 11, bold = false, color = '#1d2126', align = 'left' } = {}) {
    let tx = x;
    if (align === 'center') tx = x - width(s, size, bold) / 2;
    if (align === 'right') tx = x - width(s, size, bold);
    this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${tx.toFixed(1)} ${y.toFixed(1)} Td (${enc(s)}) Tj ET`);
  }
  rect(x, y, w, h, color) { this.ops.push(`${rgb(color)} rg ${x} ${y} ${w} ${h} re f`); }
  line(x1, y1, x2, y2, color = '#e3e6ea', lw = 1) { this.ops.push(`${rgb(color)} RG ${lw} w ${x1} ${y1} m ${x2} ${y2} l S`); }
  wrap(s, maxW, size, bold) {
    const lines = []; let cur = '';
    for (const word of String(s).split(/\s+/)) {
      const t = cur ? cur + ' ' + word : word;
      if (width(t, size, bold) > maxW && cur) { lines.push(cur); cur = word; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  // a wrapped paragraph at the cursor; starts a new page when needed
  para(s, { x = 56, w = 500, size = 11, bold = false, color = '#3b434c', lead = 1.4, gap = 6, bullet = '' } = {}) {
    const lines = this.wrap(s, w - (bullet ? 14 : 0), size, bold);
    lines.forEach((l, i) => {
      if (this.y < 60) this.addPage();
      if (bullet && i === 0) this.text(bullet, x, this.y, { size, bold: true, color: '#2e4a3f' });
      this.text(l, x + (bullet ? 14 : 0), this.y, { size, bold, color });
      this.y -= size * lead;
    });
    this.y -= gap;
  }
  bytes() {
    const objs = [];
    const add = (s) => { objs.push(s); return objs.length; };
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const pagesId = objs.length + 1; objs.push(null);
    const kids = [];
    for (const ops of this.pages) {
      const stream = ops.join('\n');
      const c = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${this.W} ${this.H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`));
    }
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    const cat = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
    let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
    const offs = [];
    objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return Uint8Array.from(out, (ch) => ch.charCodeAt(0) & 255);   // every character is already one byte (WinAnsi)
  }
}

// Build the one-page takeaway: completion result, the follow-up, what to revisit, key takeaways.
export function takeawayPdf(r) {
  const p = new Pdf();
  p.rect(0, p.H - 110, p.W, 110, '#2e4a3f');
  p.text('AUDIT BOARD GAME  ·  TRAINING TAKEAWAY', 56, p.H - 44, { size: 10, bold: true, color: '#f2c14e' });
  p.text(r.title, 56, p.H - 72, { size: 22, bold: true, color: '#ffffff' });
  p.text(r.subtitle, 56, p.H - 92, { size: 10, color: '#dfe7ea' });
  p.y = p.H - 150;
  // result strip
  p.rect(56, p.y - 52, 500, 70, '#f6f2ea');
  p.text(`${r.score}%`, 76, p.y - 26, { size: 30, bold: true, color: '#2e4a3f' });
  p.text(r.status, 176, p.y - 4, { size: 13, bold: true });
  p.text(r.grade, 176, p.y - 22, { size: 10, color: '#3b434c' });
  p.text(`Completed ${r.date}   ·   Right first try ${r.first}   ·   Attempts ${r.attempts}   ·   Hours ${r.hours}`, 176, p.y - 40, { size: 9, color: '#6b737c' });
  p.y -= 90;
  const head = (s) => { if (p.y < 110) p.addPage(); p.text(s.toUpperCase(), 56, p.y, { size: 10, bold: true, color: '#2e4a3f' }); p.line(56, p.y - 6, 556, p.y - 6, '#cfd8d3'); p.y -= 24; };
  head(`Note from ${r.seniorName}, your senior`);
  p.para(r.seniorNote, { size: 11 });
  p.y -= 6;
  head('Follow-up with the controller');
  p.para(r.followUp, { size: 11 });
  p.y -= 6;
  if (r.revisit.length) {
    head('Worth another look');
    r.revisit.forEach((s) => p.para(s, { bullet: '•', gap: 2 }));
    p.y -= 8;
  }
  head('Key takeaways');
  r.lessons.forEach((s) => p.para(s, { bullet: '•', gap: 2 }));
  p.y -= 8;
  head('Task results');
  r.tasks.forEach(([name, a, pts]) => {
    if (p.y < 60) p.addPage();
    p.text(name, 56, p.y, { size: 10 });
    p.text(a, 470, p.y, { size: 10, color: '#6b737c', align: 'right' });
    p.text(pts, 556, p.y, { size: 10, bold: true, align: 'right' });
    p.y -= 16;
  });
  p.pages.forEach((ops, i) => { p.ops = ops; p.text(`Draft training content. Review against firm methodology before use.   ·   Page ${i + 1} of ${p.pages.length}`, 306, 30, { size: 8, color: '#8a929b', align: 'center' }); });
  return p.bytes();
}
