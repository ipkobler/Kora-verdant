// Reads the first sheet of an .xlsx file (a zip of XML) with Node's own zlib: no packages. The person's file is untrusted:
// sizes are capped before anything is inflated, and nothing in it is executed or fetched. Output is plain CSV text,
// which the existing CSV preview then maps and checks, so an .xlsx import is previewed exactly like a .csv one.
import zlib from 'node:zlib';

export const MAX_XLSX = 2 * 1024 * 1024, MAX_INFLATED = 12 * 1024 * 1024, MAX_ENTRIES = 200;

function entries(buf) {
  let e = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('That doesn’t look like an Excel (.xlsx) file.');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const out = new Map();
  if (n > MAX_ENTRIES) throw new Error('That Excel file has too many parts.');
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('That Excel file is damaged.');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    out.set(buf.toString('utf8', p + 46, p + 46 + nl), { method, csize, usize, off });
    p += 46 + nl + xl + cl;
  }
  return out;
}
function read(buf, ent) {
  if (!ent) return null;
  if (ent.usize > MAX_INFLATED) throw new Error('That Excel file is too large.');
  const o = ent.off, start = o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28), raw = buf.subarray(start, start + ent.csize);
  if (ent.method === 0) return raw.toString('utf8');
  if (ent.method === 8) return zlib.inflateRawSync(raw, { maxOutputLength: MAX_INFLATED }).toString('utf8');
  throw new Error('That Excel file uses a compression I can’t read.');
}
const unesc = s => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, t) => t[0] === '#' ? String.fromCodePoint(t[1].toLowerCase() === 'x' ? parseInt(t.slice(2), 16) : +t.slice(1)) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[t.toLowerCase()]);
const textOf = x => [...x.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unesc(m[1])).join('');
const colIndex = ref => { let n = 0; for (const c of /^[A-Z]+/.exec(ref)?.[0] || 'A') n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
const serial = n => new Date(Math.round((n - 25569) * 86400000)).toISOString().replace('T', ' ').slice(0, 19);

/** -> rows (arrays of strings) of the first sheet. */
export function readXlsx(buf) {
  if (!Buffer.isBuffer(buf) || buf.length > MAX_XLSX) throw new Error('That file is too large (2 MB at most).');
  const zip = entries(buf);
  const shared = [...(read(buf, zip.get('xl/sharedStrings.xml')) || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1]));
  const name = [...zip.keys()].filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]))[0];
  const xml = read(buf, zip.get(name));
  if (!xml) throw new Error('I couldn’t find a sheet in that Excel file.');
  const rows = [];
  for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], body = cm[2] || '', ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1], t = /\bt="(\w+)"/.exec(attrs)?.[1], i = ref ? colIndex(ref) : row.length;
      if (i > 200) continue;
      let v = '';
      if (t === 'inlineStr') v = textOf(body); else { const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]; if (raw !== undefined) v = t === 's' ? (shared[+raw] ?? '') : unesc(raw); }
      row[i] = v;
    }
    for (let k = 0; k < row.length; k++) row[k] ??= '';
    rows.push(row);
    if (rows.length > 5002) break;
  }
  return rows;
}

const q = s => /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
/** An .xlsx buffer as CSV text. A date column stored as an Excel serial number is written out as a date and time. */
export function xlsxToCsv(buf) {
  const rows = readXlsx(buf); if (!rows.length) throw new Error('That Excel sheet is empty.');
  const dateCols = rows[0].map((h, i) => /date|time/i.test(h) ? i : -1).filter(i => i >= 0);
  return rows.map((r, ri) => r.map((c, i) => (ri > 0 && dateCols.includes(i) && /^\d{5}(\.\d+)?$/.test(c)) ? serial(+c) : c).map(q).join(',')).join('\n');
}
