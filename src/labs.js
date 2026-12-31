// Lab results: the list of tests Rootwell knows, and a reader for lab-report text (Quest-style layout, one test per line).
// Only test names, numbers, the lab's own reference range and the collection date are ever taken from a report.
// Names, dates of birth, phone numbers, ids and doctors are never read into a record.
import { execFile } from 'node:child_process';

// key, label, unit, group, plausible [min, max, decimals], pattern for the name on a report, and whether it is on the short "add by hand" list
const T = [
  ['total_chol', 'Total cholesterol', 'mg/dL', 'Cholesterol', [50, 600, 0], /^(CHOLESTEROL, TOTAL|TOTAL CHOLESTEROL|CHOLESTEROL)$/, 1],
  ['ldl', 'LDL cholesterol', 'mg/dL', 'Cholesterol', [10, 500, 0], /^LDL/, 1],
  ['hdl', 'HDL cholesterol', 'mg/dL', 'Cholesterol', [10, 200, 0], /^HDL/, 1],
  ['triglycerides', 'Triglycerides', 'mg/dL', 'Cholesterol', [20, 3000, 0], /^TRIGLYCERIDES/, 1],
  ['non_hdl', 'Non-HDL cholesterol', 'mg/dL', 'Cholesterol', [20, 500, 0], /^NON HDL/],
  ['chol_hdl_ratio', 'Cholesterol / HDL ratio', '', 'Cholesterol', [0.5, 20, 1], /^CHOL\/HDLC RATIO/],
  ['glucose', 'Glucose', 'mg/dL', 'Blood sugar', [30, 800, 0], /^(FASTING )?GLUCOSE/, 1],
  ['a1c', 'A1C', '%', 'Blood sugar', [3, 18, 1], /^(HEMOGLOBIN A1C|HBA1C|A1C)/, 1],
  ['bun', 'Urea nitrogen (BUN)', 'mg/dL', 'Kidney', [1, 150, 0], /^(UREA NITROGEN|BUN$)/],
  ['creatinine', 'Creatinine', 'mg/dL', 'Kidney', [0.2, 15, 2], /^CREATININE$/],
  ['egfr', 'eGFR', 'mL/min', 'Kidney', [3, 200, 0], /^EGFR/, 1],
  ['sodium', 'Sodium', 'mmol/L', 'Electrolytes', [100, 180, 0], /^SODIUM/],
  ['potassium', 'Potassium', 'mmol/L', 'Electrolytes', [1.5, 9, 1], /^POTASSIUM/],
  ['chloride', 'Chloride', 'mmol/L', 'Electrolytes', [70, 140, 0], /^CHLORIDE/],
  ['co2', 'Carbon dioxide', 'mmol/L', 'Electrolytes', [5, 50, 0], /^(CARBON DIOXIDE|CO2$)/],
  ['calcium', 'Calcium', 'mg/dL', 'Electrolytes', [4, 20, 1], /^CALCIUM/],
  ['protein_total', 'Total protein', 'g/dL', 'Liver and protein', [2, 14, 1], /^(PROTEIN, TOTAL|TOTAL PROTEIN)/],
  ['albumin', 'Albumin', 'g/dL', 'Liver and protein', [1, 8, 1], /^ALBUMIN$/],
  ['globulin', 'Globulin', 'g/dL', 'Liver and protein', [0.5, 8, 1], /^GLOBULIN$/],
  ['ag_ratio', 'Albumin / globulin ratio', '', 'Liver and protein', [0.2, 6, 1], /^ALBUMIN\/GLOBULIN/],
  ['bilirubin', 'Bilirubin, total', 'mg/dL', 'Liver and protein', [0.1, 30, 1], /^(BILIRUBIN, TOTAL|TOTAL BILIRUBIN)/],
  ['alk_phos', 'Alkaline phosphatase', 'U/L', 'Liver and protein', [10, 1500, 0], /^ALKALINE PHOSPHATASE/],
  ['ast', 'AST', 'U/L', 'Liver and protein', [3, 3000, 0], /^AST/],
  ['alt', 'ALT', 'U/L', 'Liver and protein', [3, 3000, 0], /^ALT/],
  ['wbc', 'White blood cells', 'thousand/µL', 'Blood count', [0.5, 100, 1], /^WHITE BLOOD CELL/],
  ['rbc', 'Red blood cells', 'million/µL', 'Blood count', [1, 9, 2], /^RED BLOOD CELL/],
  ['hemoglobin', 'Hemoglobin', 'g/dL', 'Blood count', [3, 25, 1], /^HEMOGLOBIN$/],
  ['hematocrit', 'Hematocrit', '%', 'Blood count', [10, 70, 1], /^HEMATOCRIT/],
  ['mcv', 'MCV', 'fL', 'Blood count', [50, 140, 1], /^MCV/],
  ['mch', 'MCH', 'pg', 'Blood count', [15, 50, 1], /^MCH$/],
  ['mchc', 'MCHC', 'g/dL', 'Blood count', [20, 45, 1], /^MCHC/],
  ['rdw', 'RDW', '%', 'Blood count', [8, 30, 1], /^RDW/],
  ['platelets', 'Platelets', 'thousand/µL', 'Blood count', [5, 2000, 0], /^PLATELET COUNT/],
  ['mpv', 'MPV', 'fL', 'Blood count', [3, 20, 1], /^MPV/],
  ['neut_abs', 'Neutrophils (absolute)', 'cells/µL', 'White cell types', [0, 50000, 0], /^ABSOLUTE NEUTROPHILS/],
  ['lymph_abs', 'Lymphocytes (absolute)', 'cells/µL', 'White cell types', [0, 50000, 0], /^ABSOLUTE LYMPHOCYTES/],
  ['mono_abs', 'Monocytes (absolute)', 'cells/µL', 'White cell types', [0, 20000, 0], /^ABSOLUTE MONOCYTES/],
  ['eos_abs', 'Eosinophils (absolute)', 'cells/µL', 'White cell types', [0, 20000, 0], /^ABSOLUTE EOSINOPHILS/],
  ['baso_abs', 'Basophils (absolute)', 'cells/µL', 'White cell types', [0, 5000, 0], /^ABSOLUTE BASOPHILS/],
  ['neut_pct', 'Neutrophils', '%', 'White cell types', [0, 100, 1], /^NEUTROPHILS$/],
  ['lymph_pct', 'Lymphocytes', '%', 'White cell types', [0, 100, 1], /^LYMPHOCYTES$/],
  ['mono_pct', 'Monocytes', '%', 'White cell types', [0, 100, 1], /^MONOCYTES$/],
  ['eos_pct', 'Eosinophils', '%', 'White cell types', [0, 100, 1], /^EOSINOPHILS$/],
  ['baso_pct', 'Basophils', '%', 'White cell types', [0, 100, 1], /^BASOPHILS$/],
  ['vit_d', 'Vitamin D', 'ng/mL', 'Other', [1, 200, 1], /^(VITAMIN D|25-?OH)/, 1],
  ['tsh', 'TSH (thyroid)', 'mIU/L', 'Other', [0.01, 100, 2], /^TSH/, 1],
  ['crp', 'hs-CRP (inflammation)', 'mg/L', 'Other', [0.1, 300, 1], /^(HS-?CRP|CRP|C-REACTIVE)/, 1],
];
export const LAB_TESTS = T.map(([key, label, unit, group, range, match, common]) => ({ key, label, unit, group, range, match, common: !!common }));
export const LAB_FIELDS = Object.fromEntries(LAB_TESTS.map(t => [t.key, t.range]));
export const labCatalog = () => LAB_TESTS.map(({ key, label, unit, group, common }) => ({ key, label, unit, group, common }));

const num = s => Number(String(s).replace(/,/g, ''));
/** The lab's own range, as printed: "65-99", "<200", "> OR = 40", "< OR = 5.0". -> [lo, hi, hiExclusive] or null. */
export function parseRef(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  let m = /^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)/.exec(s);
  if (m) return [num(m[1]), num(m[2]), 0];
  m = /^<\s*(OR\s*=\s*)?(-?\d+(?:\.\d+)?)/i.exec(s); if (m) return [null, num(m[2]), m[1] ? 0 : 1];
  m = /^>\s*(OR\s*=\s*)?(-?\d+(?:\.\d+)?)/i.exec(s); if (m) return [num(m[2]), null, 0];
  return null;
}

const LINE = /^\s*([A-Za-z][A-Za-z0-9 ,()/.\-]*?)\s{2,}(-?\d+(?:\.\d+)?)(?:\s+([HL]))?(?:\s+(.*))?$/;
/** text from `pdftotext -layout` -> { day, fasting, results: [{ key, value, ref, flag }], skipped: [names] }. Never throws. */
export function parseLabText(text) {
  const lines = String(text).split(/\r?\n/);
  const d = /Collected:\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text), f = /Fasting:\s*(Y(?:ES)?|N(?:O)?)\b/i.exec(text);
  const day = d ? `${d[3]}-${String(d[1]).padStart(2, '0')}-${String(d[2]).padStart(2, '0')}` : null;
  const results = [], skipped = [], seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    const m = LINE.exec(lines[i]); if (!m) continue;
    const name = m[1].trim().replace(/\s+/g, ' ').toUpperCase(), value = num(m[2]);
    const hit = LAB_TESTS.find(t => t.match.test(name));
    if (!hit) { if (/Reference Range/i.test(lines[i]) && !skipped.includes(name)) skipped.push(name); continue; }
    if (seen.has(hit.key)) continue;
    let ref = null; const rr = /Reference Range:\s*(.*)$/i.exec(m[4] || '');
    if (rr) ref = parseRef(rr[1]);
    else { const nx = lines.slice(i + 1, i + 3).map(l => /^\s*Reference range:\s*(.*)$/i.exec(l)).find(Boolean); if (nx) ref = parseRef(nx[1]); }
    const [lo, hi, dp] = hit.range;
    if (!Number.isFinite(value) || value < lo || value > hi) { skipped.push(name); continue; }
    seen.add(hit.key); results.push({ key: hit.key, value: Math.round(value * 10 ** dp) / 10 ** dp, ref, flag: m[3] || null });
  }
  return { day, fasting: f ? /^Y/i.test(f[1]) : null, results, skipped };
}

/** PDF bytes -> text, by poppler's pdftotext (read from a pipe: the file is never written to disk). */
export const pdfToText = buf => new Promise((resolve, reject) => {
  const p = execFile('pdftotext', ['-layout', '-q', '-', '-'], { timeout: 15000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' }, (err, out) => {
    if (err) return reject(new Error(err.code === 'ENOENT' ? 'Reading PDFs isn’t set up on this server yet.' : 'I couldn’t read that PDF. Is it a lab report saved as a PDF (not a photo)?'));
    resolve(out);
  });
  p.stdin.on('error', () => {}); p.stdin.end(buf);
});

const inRef = (v, r) => (r[0] === null || v >= r[0]) && (r[1] === null || (r[2] ? v < r[1] : v <= r[1]));
const DELTA = 0.0001;
/**
 * records: lab records, newest first. -> what the latest result of each test says against the lab's own range, and how it moved since the
 * result before it. Describes and compares; it never diagnoses or advises treatment.
 */
export function analyzeLabs(records) {
  const label = Object.fromEntries(LAB_TESTS.map(t => [t.key, t])), seen = {}, tests = [];
  for (const r of records) for (const [k, v] of Object.entries(r.values)) {
    if (k === 'ref' || typeof v !== 'number' || !label[k]) continue;
    const e = (seen[k] ||= { key: k, label: label[k].label, unit: label[k].unit, points: [] });
    e.points.push({ day: r.day, value: v, ref: r.values.ref?.[k] || null });
  }
  for (const e of Object.values(seen)) {
    const [now, before] = e.points, status = now.ref ? (inRef(now.value, now.ref) ? 'within' : (now.ref[0] !== null && now.value < now.ref[0]) ? 'below' : 'above') : 'no range';
    const change = before ? Math.round((now.value - before.value) * 100) / 100 : null;
    let toward = null;   // did the move go toward or away from the lab's range?
    if (before && change !== null && Math.abs(change) > DELTA && now.ref && status !== 'within') toward = (status === 'above' ? change < 0 : change > 0) ? 'toward the range' : 'away from the range';
    else if (before && now.ref && status === 'within' && before.ref && !inRef(before.value, before.ref)) toward = 'back into the range';
    tests.push({ key: e.key, label: e.label, unit: e.unit, group: label[e.key].group, value: now.value, day: now.day, ref: now.ref, status, previous: before ? { value: before.value, day: before.day } : null, change, toward, count: e.points.length });
  }
  const outside = tests.filter(t => t.status === 'below' || t.status === 'above'), ranged = tests.filter(t => t.status !== 'no range');
  const moved = tests.filter(t => t.change !== null && t.toward !== null);
  return { asOf: tests.map(t => t.day).sort().at(-1) || null, tested: tests.length, withRange: ranged.length, withinRange: ranged.length - outside.length, outside, moved,
    note: 'Compared with the range printed on each lab report. Not a diagnosis; a result outside a range is something to talk through with a clinician.' };
}

/** Plain questions a person might bring to an appointment, built from what is outside range. */
export function doctorQuestions(a) {
  const q = [];
  for (const t of a.outside.slice(0, 8)) q.push(`My ${t.label} was ${t.value}${t.unit ? ' ' + t.unit : ''}, ${t.status} the lab’s range. Does that need a recheck or any action?`);
  const sugar = a.outside.filter(t => t.key === 'glucose' || t.key === 'a1c');
  if (sugar.length) q.push('Should I repeat my blood sugar tests, and how often?');
  const lipid = a.outside.filter(t => ['total_chol', 'ldl', 'hdl', 'triglycerides', 'non_hdl'].includes(t.key));
  if (lipid.length) q.push('Do my cholesterol and triglyceride results change anything about my heart-health plan?');
  const mv = a.moved.filter(t => t.toward === 'away from the range');
  for (const t of mv.slice(0, 3)) q.push(`My ${t.label} moved further from the range since ${t.previous.day}. Is that worth looking into?`);
  if (q.length) q.push('When should I have these tests done again?');
  return q;
}
