// CSV import: guess the columns, parse every row into the same records the manual form makes, and report what would
// happen. Nothing is saved here; the person reviews the preview and confirms (see app.js).
import { normalize, LB_PER_KG } from './metrics.js';

export const MAX_CSV = 2 * 1024 * 1024, MAX_ROWS = 5000;

export function parseCsv(text) {
  let s = String(text).replace(/^﻿/, '');
  const first = s.split(/\r?\n/, 1)[0] || '';
  const delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; continue; }
    if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some(x => x.trim())) rows.push(row);
  return { delim, rows };
}

const norm = h => String(h).toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, m => ` ${m} `).replace(/[^a-z0-9%]+/g, '');
const DATE = ['date', 'datetime', 'time', 'timestamp', 'measuredat', 'measurementtime', 'measuretime', 'recordtime', 'recordedat', 'measurementdate', 'day'];
// header (cleaned) -> [kind, field]. Percent columns for muscle and bone are left alone: they are not the kilogram fields.
const FIELD = [
  [/^weight/, 'weight', 'kg'], [/^bodyfat|^fat(rate|percent|pct)?(%)?$/, 'body', 'fat_pct'], [/^(body)?water/, 'body', 'water_pct'],
  [/^(skeletal)?muscle(mass)?(?!.*%)/, 'body', 'muscle_kg'], [/^bone(mass)?(?!.*%)/, 'body', 'bone_kg'], [/^protein/, 'body', 'protein_pct'],
  [/^(total)?cholesterol/, 'lab', 'total_chol'], [/^ldl/, 'lab', 'ldl'], [/^hdl/, 'lab', 'hdl'], [/^trig/, 'lab', 'triglycerides'], [/^(hb)?a1c|^hemoglobina1c|^glycat/, 'lab', 'a1c'],
  [/^(fasting)?(blood)?glucose/, 'lab', 'glucose'], [/^(25(oh)?)?vitamind|^25ohd/, 'lab', 'vit_d'], [/^tsh|^thyroidstim/, 'lab', 'tsh'], [/^egfr/, 'lab', 'egfr'], [/^(hs)?crp|^creactive/, 'lab', 'crp'],
  [/^visceral/, 'body', 'visceral'], [/^bmr|^basalmetabolic/, 'body', 'bmr_kcal'], [/^bodyage|^metabolicage/, 'body', 'body_age'],
];

function dateParts(str, order) {
  const m = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?/i.exec(String(str).trim());
  if (!m) return null;
  let [, a, b, c, hh, mm, , ap] = m; a = +a; b = +b; c = +c;
  let y, mo, d;
  if (String(m[1]).length === 4) [y, mo, d] = [a, b, c];
  else if (order === 'dmy') [d, mo, y] = [a, b, c];
  else [mo, d, y] = [a, b, c];
  if (y < 100) y += 2000;
  let h = hh === undefined ? 12 : +hh; const mi = mm === undefined ? 0 : +mm;
  if (ap) { const pm = ap.toLowerCase() === 'pm'; if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  return { y, mo, d, h, mi, timed: hh !== undefined };
}
// Labs outside the US print mmol/L (or nmol/L, mmol/mol); Rootwell keeps the US units, so convert when the header says so.
const labUnits = (field, header, n) => {
  const h = String(header).toLowerCase(), mm = /mmol\/l|mmol\s*l/.test(h);
  if (/^(total_chol|ldl|hdl)$/.test(field) && mm) return n * 38.67;
  if (field === 'triglycerides' && mm) return n * 88.57;
  if (field === 'glucose' && mm) return n * 18.016;
  if (field === 'a1c' && /mmol\/mol|ifcc/.test(h)) return n / 10.929 + 2.15;
  if (field === 'vit_d' && /nmol/.test(h)) return n / 2.496;
  return n;
};
const numOf = s => { let t = String(s).trim().replace(/[^\d.,-]/g, ''); if (!t) return NaN; if (t.includes(',') && !t.includes('.')) t = t.replace(',', '.'); else t = t.replace(/,/g, ''); return Number(t); };

/**
 * opts: { unit: 'kg'|'lb' (when headers don't say), dateOrder: 'mdy'|'dmy', tzOffsetMin (minutes behind UTC, as Date#getTimezoneOffset), now }
 * -> { mapping, unit, dateOrder, items, problems, unmapped, rows } ; items are normalized, de-duplicated within the file.
 */
export function mapCsv(text, opts = {}) {
  if (String(text).length > MAX_CSV) return { error: 'That file is too large (2 MB at most).' };
  const { rows } = parseCsv(text);
  if (rows.length < 2) return { error: 'The file needs a header row and at least one row of data.' };
  if (rows.length - 1 > MAX_ROWS) return { error: `Too many rows (${MAX_ROWS} at most). Split the file.` };
  const head = rows[0], cleaned = head.map(norm);
  const dateCols = head.map((_, i) => i).filter(i => DATE.includes(cleaned[i].replace(/[()%]/g, '')) || /^date|time$|^time/.test(cleaned[i]));
  const dateCol = dateCols.find(i => /date/.test(cleaned[i])) ?? dateCols[0];
  const timeCol = dateCols.find(i => i !== dateCol && /^time/.test(cleaned[i]));
  if (dateCol === undefined) return { error: 'I couldn’t find a date column. The header row needs something like “Date” or “Time”.' };
  const cols = {}; const unmapped = [];
  head.forEach((h, i) => {
    if (i === dateCol || i === timeCol) return;
    const hit = FIELD.find(([re]) => re.test(cleaned[i]));
    if (hit && !(`${hit[1]}.${hit[2]}` in cols)) cols[`${hit[1]}.${hit[2]}`] = i; else if (String(h).trim()) unmapped.push(String(h).trim());
  });
  if (!Object.keys(cols).length) return { error: 'None of the columns looked like weight or body measurements.' };
  const wh = head[cols['weight.kg']] ?? '';
  const unit = /lb|pound/i.test(wh) ? 'lb' : /kg/i.test(wh) ? 'kg' : opts.unit === 'lb' ? 'lb' : 'kg';
  const sample = rows.slice(1).map(r => String(r[dateCol] || '').split(/[ T,]/)[0].split(/[-/.]/).map(Number));
  let order = opts.dateOrder;
  if (!order) order = sample.some(p => p.length === 3 && p[0] > 12 && p[0] <= 31) ? 'dmy' : 'mdy';   // a first part over 12 can only be a day
  const tz = Number.isFinite(opts.tzOffsetMin) ? opts.tzOffsetMin : 0, now = opts.now ?? Date.now();
  const items = [], problems = [], seen = new Set();
  for (let r = 1; r < rows.length; r++) {
    const line = r + 1, row = rows[r];
    const when = dateParts(timeCol !== undefined ? `${row[dateCol]} ${row[timeCol]}` : row[dateCol], order) || dateParts(row[dateCol], order);
    if (!when) { problems.push({ line, reason: 'The date isn’t one I recognise.' }); continue; }
    const local = Date.UTC(when.y, when.mo - 1, when.d, when.h, when.mi), ts = local + tz * 60000;
    const day = new Date(local).toISOString().slice(0, 10);
    const byKind = {};
    for (const [key, i] of Object.entries(cols)) {
      const raw = row[i]; if (raw === undefined || !String(raw).trim() || /^[-–—\s]+$/.test(String(raw).trim())) continue;
      let n = numOf(raw); if (!Number.isFinite(n)) { problems.push({ line, reason: `“${head[i]}” isn’t a number.` }); continue; }
      const [kind, field] = key.split('.');
      if (/^(kg|muscle_kg|bone_kg)$/.test(field)) { const lb = /lb|pound/i.test(head[i]) || (!/kg/i.test(head[i]) && unit === 'lb'); if (lb) n /= LB_PER_KG; }
      if (kind === 'lab') n = labUnits(field, head[i], n);
      (byKind[kind] ||= {})[field] = n;
    }
    let any = false;
    for (const [kind, values] of Object.entries(byKind)) {
      const out = normalize({ kind, ts, day, values }, now);
      if (!out.ok) { problems.push({ line, reason: out.reason }); continue; }
      if (seen.has(out.item.dkey)) { problems.push({ line, reason: 'Repeats an earlier row in this file.' }); continue; }
      seen.add(out.item.dkey); items.push(out.item); any = true;
    }
    if (!any && !Object.keys(byKind).length) problems.push({ line, reason: 'No measurements on this row.' });
  }
  return { mapping: Object.fromEntries(Object.entries(cols).map(([k, i]) => [k, head[i]])), dateColumn: head[dateCol], unit, dateOrder: order, items, problems, unmapped, rows: rows.length - 1 };
}
