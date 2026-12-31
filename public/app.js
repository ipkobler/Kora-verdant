// Follow KORA's theme: ?theme= on the frame address, and a message when the person switches it (same origin only).
(() => { const set = t => { if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; };
  set(new URLSearchParams(location.search).get('theme'));
  addEventListener('message', e => { if (e.origin === location.origin && e.data && e.data.type === 'kora-theme') set(e.data.theme); }); })();
// Rootwell's page. Everything is built with the DOM and textContent: nothing from a file, a record or the server is ever put in as HTML.
const DIRECT = document.querySelector('meta[name=direct]').content === '1';      // opened at Rootwell's own address, not inside KORA or KAIROS
const P = document.querySelector('meta[name=prefix]').content, view = document.getElementById('view'), tabs = document.getElementById('tabs');
const LB = 2.2046226218, IN = 2.54;
const KIND = { weight: 'Weight', measure: 'Body measurements', body: 'Body composition', sleep: 'Sleep', heart: 'Heart rate', activity: 'Activity', lab: 'Lab results' };
const DAILY = new Set(['sleep', 'activity', 'lab']);
const FIELDS = {
  weight: [['kg', 'Weight', 'kg', 0.1]],
  measure: [['waist_cm', 'Waist', 'len', 0.1], ['hip_cm', 'Hips', 'len', 0.1], ['chest_cm', 'Chest', 'len', 0.1], ['neck_cm', 'Neck', 'len', 0.1], ['thigh_cm', 'Thigh', 'len', 0.1], ['bicep_cm', 'Upper arm', 'len', 0.1]],
  body: [['fat_pct', 'Body fat %', '%', 0.1], ['water_pct', 'Body water %', '%', 0.1], ['muscle_kg', 'Muscle mass (kg)', 'kg', 0.1], ['bone_kg', 'Bone mass (kg)', 'kg', 0.1], ['protein_pct', 'Protein %', '%', 0.1], ['visceral', 'Visceral fat level', '', 1], ['bmr_kcal', 'BMR (kcal)', '', 1], ['body_age', 'Body age', '', 1]],
  sleep: [['hours', 'Hours slept', 'h', 0.1], ['deep_hours', 'Deep sleep (hours)', 'h', 0.1], ['rem_hours', 'REM sleep (hours)', 'h', 0.1]],
  heart: [['bpm', 'Beats per minute', 'bpm', 1]],
  lab: [['total_chol', 'Total cholesterol (mg/dL)', '', 1], ['ldl', 'LDL cholesterol (mg/dL)', '', 1], ['hdl', 'HDL cholesterol (mg/dL)', '', 1], ['triglycerides', 'Triglycerides (mg/dL)', '', 1], ['a1c', 'A1C (%)', '', 0.1], ['glucose', 'Fasting glucose (mg/dL)', '', 1], ['vit_d', 'Vitamin D (ng/mL)', '', 0.1], ['tsh', 'TSH (mIU/L)', '', 0.01], ['egfr', 'eGFR (mL/min)', '', 1], ['crp', 'hs-CRP (mg/L)', '', 0.1]],
  activity: [['steps', 'Steps', '', 1], ['active_minutes', 'Active minutes', 'min', 1], ['calories', 'Calories burned', 'kcal', 1]],
};
const LABS = [
  ['total_chol', 'Total cholesterol', 'mg/dL', { min: 100, max: 300, b: [[200, 'ok', 'Desirable'], [240, 'warn', 'Borderline high'], [Infinity, 'high', 'High']] }],
  ['ldl', 'LDL cholesterol', 'mg/dL', { min: 40, max: 220, b: [[100, 'ok', 'Optimal'], [130, 'ok', 'Near optimal'], [160, 'warn', 'Borderline high'], [190, 'high', 'High'], [Infinity, 'high', 'Very high']] }],
  ['hdl', 'HDL cholesterol', 'mg/dL', { min: 20, max: 100, b: [[40, 'high', 'Low'], [50, 'warn', 'A little low'], [Infinity, 'ok', 'Good']] }],
  ['triglycerides', 'Triglycerides', 'mg/dL', { min: 40, max: 600, b: [[150, 'ok', 'Normal'], [200, 'warn', 'Borderline high'], [500, 'high', 'High'], [Infinity, 'high', 'Very high']] }],
  ['a1c', 'A1C', '%', { min: 4, max: 10, b: [[5.7, 'ok', 'Normal'], [6.5, 'warn', 'Prediabetes range'], [Infinity, 'high', 'Diabetes range']] }],
  ['glucose', 'Fasting glucose', 'mg/dL', { min: 60, max: 200, b: [[70, 'low', 'Low'], [100, 'ok', 'Normal'], [126, 'warn', 'Prediabetes range'], [Infinity, 'high', 'Diabetes range']] }],
  ['vit_d', 'Vitamin D', 'ng/mL', { min: 0, max: 80, b: [[12, 'high', 'Deficient'], [20, 'warn', 'Low'], [100, 'ok', 'Adequate'], [Infinity, 'high', 'Too high']] }],
  ['tsh', 'TSH (thyroid)', 'mIU/L', { min: 0, max: 10, b: [[0.4, 'warn', 'Low'], [4.5, 'ok', 'Typical'], [10, 'warn', 'Raised'], [Infinity, 'high', 'High']] }],
  ['egfr', 'eGFR (kidney)', 'mL/min', { min: 30, max: 120, b: [[60, 'high', 'Reduced'], [90, 'warn', 'Slightly lower'], [Infinity, 'ok', 'Normal']] }],
  ['crp', 'hs-CRP (inflammation)', 'mg/L', { min: 0, max: 6, b: [[1, 'ok', 'Low'], [3, 'warn', 'Average'], [Infinity, 'high', 'Raised']] }],
];
const SERIES = [['weight', 'kg', 'Weight'], ['measure', 'waist_cm', 'Waist'], ['body', 'fat_pct', 'Body fat %'], ['body', 'water_pct', 'Body water %'], ['body', 'muscle_kg', 'Muscle (kg)'], ['sleep', 'minutes', 'Sleep (hours)'], ['heart', 'bpm', 'Heart rate (bpm)'], ['activity', 'steps', 'Steps']];
let state = { tab: 'overview', profile: { units: 'kg' }, focus: null };

const h = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v;   // set through the style object: the page's policy blocks style attributes
          else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(String(c))); return e; };
const api = async (path, method = 'GET', body) => { const r = await fetch(P + path, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({})); if (r.status === 401 && DIRECT) location.reload(); if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; };
const note = (text, err) => h('div', { class: 'msg' + (err ? ' err' : ''), role: err ? 'alert' : 'status' }, text);
const showUnit = kg => state.profile.units === 'lb' ? `${(kg * LB).toFixed(1)} lb` : `${kg} kg`;
const imperial = () => state.profile.units === 'lb';
const lenUnit = () => imperial() ? 'in' : 'cm';
const showLen = cm => imperial() ? `${(cm / IN).toFixed(1)} in` : `${cm} cm`;
const showHeight = cm => { if (!imperial()) return `${cm} cm`; const t = Math.round(cm / IN); return `${Math.floor(t / 12)} ft ${t % 12} in`; };
const fmtDate = ts => new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const fmtDay = d => new Date(`${d}T12:00:00`).toLocaleDateString([], { dateStyle: 'medium' });
let CAT = null;
const loadCat = async () => CAT || (CAT = (await api('/api/labs/catalog')).tests);
const labTitle = t => t.unit ? `${t.label} (${t.unit})` : t.label;
const describe = r => r.kind === 'lab' ? (() => { const e = Object.entries(r.values).filter(([k]) => k !== 'ref'), t = Object.fromEntries((CAT || []).map(x => [x.key, x.label])); return `${e.length} result${e.length === 1 ? '' : 's'}: ${e.slice(0, 4).map(([k, v]) => `${t[k] || k.replaceAll('_', ' ')} ${v}`).join(', ')}${e.length > 4 ? `, and ${e.length - 4} more` : ''}`; })() : Object.entries(r.values).map(([k, v]) => k === 'kg' ? showUnit(v) : k.endsWith('_cm') ? `${k.slice(0, -3).replaceAll('_', ' ')} ${showLen(v)}` : k === 'minutes' ? `${(v / 60).toFixed(1)} h sleep` : `${k.replaceAll('_', ' ')} ${v}`).join(', ');
const localInput = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

function renderTabs() {
  tabs.replaceChildren(...[['overview', 'Overview'], ['body', 'Body'], ['labs', 'Labs'], ['add', 'Add'], ['import', 'Import'], ['records', 'Records'], ['profile', 'Profile'], ['privacy', 'You & privacy']].map(([id, label]) =>
    h('button', { role: 'tab', 'aria-selected': String(state.tab === id), onclick: () => go(id) }, label)));
}
let cleanup = null;
async function go(tab) { if (cleanup) { cleanup(); cleanup = null; } state.tab = tab; renderTabs(); view.replaceChildren(h('p', { class: 'dim' }, 'Loading…')); try { await ({ overview, body: bodyTab, labs: labsTab, add, import: importTab, records, profile: profileTab, privacy })[tab](); } catch (e) { view.replaceChildren(note(e.message, true)); } }


// ---- zones: rough screening ranges, shown as colour AND words so colour alone never carries the meaning ----
// Each band is [upper limit, key, words]; the last limit is Infinity. These are population screening ranges, not a diagnosis.
const ZW = { low: 'Low', ok: 'In range', warn: 'Watch', high: 'High' };
const BANDS = {
  bmi: { min: 15, max: 40, b: [[18.5, 'low', 'Under range'], [25, 'ok', 'Healthy range'], [30, 'warn', 'Over range'], [Infinity, 'high', 'Well over range']] },
  whtr: { min: 0.3, max: 0.7, b: [[0.4, 'low', 'Low'], [0.5, 'ok', 'Healthy range'], [0.6, 'warn', 'Raised'], [Infinity, 'high', 'High']] },
  waist: { female: { min: 60, max: 130, b: [[80, 'ok', 'Lower risk'], [88, 'warn', 'Raised risk'], [Infinity, 'high', 'High risk']] }, male: { min: 60, max: 140, b: [[94, 'ok', 'Lower risk'], [102, 'warn', 'Raised risk'], [Infinity, 'high', 'High risk']] } },
  whr: { female: { min: 0.6, max: 1.1, b: [[0.85, 'ok', 'Lower risk'], [0.9, 'warn', 'Raised risk'], [Infinity, 'high', 'High risk']] }, male: { min: 0.6, max: 1.2, b: [[0.9, 'ok', 'Lower risk'], [1.0, 'warn', 'Raised risk'], [Infinity, 'high', 'High risk']] } },
  fat: { female: { min: 0, max: 50, b: [[14, 'low', 'Low'], [31, 'ok', 'Healthy range'], [36, 'warn', 'Higher'], [Infinity, 'high', 'High']] }, male: { min: 0, max: 45, b: [[8, 'low', 'Low'], [20, 'ok', 'Healthy range'], [25, 'warn', 'Higher'], [Infinity, 'high', 'High']] } },
  rhr: { min: 35, max: 120, b: [[60, 'low', 'Low (common in fit people)'], [80, 'ok', 'Typical'], [100, 'warn', 'Higher'], [Infinity, 'high', 'High']] },
  sleep: { min: 3, max: 12, b: [[6, 'high', 'Short'], [7, 'warn', 'A little short'], [9.01, 'ok', 'Good'], [Infinity, 'warn', 'Long']] },
  steps: { min: 0, max: 12000, b: [[5000, 'high', 'Low'], [8000, 'warn', 'Moderate'], [Infinity, 'ok', 'Active']] },
};
const bandOf = (def, v) => { const i = def.b.findIndex(([m]) => v < m); const [, key, words] = def.b[i < 0 ? def.b.length - 1 : i]; return { key, words }; };
const sexBands = (tbl, sex) => (sex === 'female' || sex === 'male') ? tbl[sex] : null;
function zoneBar(title, valueText, v, def, hint) {
  const span = def.max - def.min, pct = x => Math.max(0, Math.min(100, ((x - def.min) / span) * 100));
  let from = def.min; const segs = def.b.map(([m, key]) => { const to = Math.min(m, def.max), w = Math.max(0, pct(to) - pct(from)); from = to; return h('span', { class: 'seg z-' + key, style: `width:${w}%` }); });
  const b = bandOf(def, v);
  return h('div', { class: 'zbar' }, h('div', { class: 'ztop' }, h('span', {}, title), h('strong', {}, valueText)), h('div', { class: 'ztrack', role: 'img', 'aria-label': `${title}: ${valueText}, ${b.words}` }, ...segs, h('i', { class: 'zmark', style: `left:${pct(v)}%` })), h('div', { class: 'zfoot' }, h('span', { class: 'zpill zt-' + b.key }, b.words), hint ? h('span', { class: 'dim' }, hint) : null));
}
function goalBar(profile, kg) {
  const goal = profile.goal_kg, start = profile.goal_start_kg; if (!goal || kg == null) return null;
  const remaining = Math.round((goal - kg) * 10) / 10, reached = Math.abs(remaining) < 0.05;
  let pct = null; if (start != null && start !== goal) pct = Math.round(((kg - start) / (goal - start)) * 100);
  const key = reached ? 'ok' : pct == null ? 'warn' : pct < 0 ? 'high' : pct < 50 ? 'warn' : 'ok';
  const words = reached ? 'Goal reached' : pct == null ? `${showUnit(Math.abs(remaining))} to go` : pct < 0 ? 'Moving away from your goal' : pct < 50 ? 'Getting started' : 'Past halfway';
  const fill = reached ? 100 : pct == null ? 0 : Math.max(0, Math.min(100, pct));
  return h('div', { class: 'zbar' }, h('div', { class: 'ztop' }, h('span', {}, 'Goal weight'), h('strong', {}, `${showUnit(kg)} → ${showUnit(goal)}`)),
    h('div', { class: 'ztrack goal', role: 'img', 'aria-label': `Goal progress: ${reached ? 'reached' : pct == null ? 'no starting point' : pct + ' percent'}` }, h('span', { class: 'seg z-' + key + ' solid', style: `width:${fill}%` })),
    h('div', { class: 'zfoot' }, h('span', { class: 'zpill zt-' + key }, words), h('span', { class: 'dim' }, reached ? '' : `${showUnit(Math.abs(remaining))} ${remaining < 0 ? 'to lose' : 'to gain'}${pct != null && pct >= 0 ? ` · ${pct}% there` : ''}`)));
}
// Every number the bars and the body page need, from the overview.
function figures(o) {
  const k = o.summary.kinds, m = (kind, f) => k[kind]?.metrics[f], p = o.profile, e = o.summary.estimates;
  return { p, kg: m('weight', 'kg')?.latest ?? null, bmi: e.bmi?.value ?? null, whtr: e.waist_to_height?.value ?? null, whr: e.waist_to_hip?.value ?? null,
    waist: m('measure', 'waist_cm')?.latest ?? null, fat: m('body', 'fat_pct')?.latest ?? null, rhr: m('heart', 'bpm')?.avg7 ?? m('heart', 'bpm')?.latest ?? null,
    sleep: (m('sleep', 'minutes')?.avg7 ?? m('sleep', 'minutes')?.latest) != null ? (m('sleep', 'minutes').avg7 ?? m('sleep', 'minutes').latest) / 60 : null, steps: m('activity', 'steps')?.avg7 ?? m('activity', 'steps')?.latest ?? null };
}
function bars(o) {
  const f = figures(o), sex = f.p.sex, out = [];
  const g = goalBar(f.p, f.kg); if (g) out.push(g);
  if (f.bmi != null) out.push(zoneBar('BMI (estimate)', String(f.bmi), f.bmi, BANDS.bmi));
  if (f.whtr != null) out.push(zoneBar('Waist-to-height (estimate)', String(f.whtr), f.whtr, BANDS.whtr, 'Keep your waist under half your height'));
  const wd = sexBands(BANDS.waist, sex); if (f.waist != null && wd) out.push(zoneBar('Waist', showLen(f.waist), f.waist, wd));
  const rd = sexBands(BANDS.whr, sex); if (f.whr != null && rd) out.push(zoneBar('Waist-to-hip (estimate)', String(f.whr), f.whr, rd));
  const fd = sexBands(BANDS.fat, sex); if (f.fat != null && fd) out.push(zoneBar('Body fat', `${f.fat}%`, f.fat, fd));
  if (!out.length) return null;
  const needSex = !sex && (f.waist != null || f.fat != null);
  return h('section', {}, h('h2', {}, 'Where you are'), ...out, needSex ? h('p', { class: 'dim' }, 'Set your sex on the Profile page to see waist and body-fat ranges.') : null,
    h('p', { class: 'dim' }, 'Rough screening ranges for adults, shown in colour and in words. They are not a diagnosis and don’t fit everyone.'));
}

// ---- overview + chart ----
function chart(points, label) {
  const NS = 'http://www.w3.org/2000/svg', W = 640, H = 220, m = { l: 44, r: 12, t: 12, b: 26 };
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'chart'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `${label} over time`);
  const el = (n, a, t) => { const e = document.createElementNS(NS, n); for (const [k, v] of Object.entries(a)) { if (/^var\(/.test(v)) e.style.setProperty(k, v); else e.setAttribute(k, v); } if (t) e.textContent = t; svg.append(e); return e; };
  if (points.length < 2) { el('text', { x: W / 2, y: H / 2, fill: 'var(--dim)', 'text-anchor': 'middle' }, 'Add at least two records to see a trend.'); return svg; }
  const xs = points.map(p => p.t), ys = points.map(p => p.v), x0 = Math.min(...xs), x1 = Math.max(...xs);
  let y0 = Math.min(...ys), y1 = Math.max(...ys); if (y0 === y1) { y0 -= 1; y1 += 1; } const pad = (y1 - y0) * 0.1; y0 -= pad; y1 += pad;
  const X = t => m.l + (x1 === x0 ? 0 : (t - x0) / (x1 - x0)) * (W - m.l - m.r), Y = v => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  for (let i = 0; i <= 3; i++) { const v = y0 + ((y1 - y0) * i) / 3, y = Y(v); el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, stroke: 'var(--line)' }); el('text', { x: m.l - 6, y: y + 4, fill: 'var(--dim)', 'font-size': 11, 'text-anchor': 'end' }, v.toFixed(v > 100 ? 0 : 1)); }
  for (const t of [x0, x1]) el('text', { x: X(t), y: H - 6, fill: 'var(--dim)', 'font-size': 11, 'text-anchor': t === x0 ? 'start' : 'end' }, new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }));
  const step = Math.ceil(points.length / 300); if (step > 1) points = points.filter((_, i) => i % step === 0 || i === points.length - 1);   // a phone doesn't need thousands of points to draw one line
  el('polyline', { points: points.map(p => `${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' '), fill: 'none', stroke: 'var(--ok)', 'stroke-width': 2 });
  if (points.length <= 120) for (const p of points) el('circle', { cx: X(p.t), cy: Y(p.v), r: 3, fill: 'var(--ok)' });
  return svg;
}
// ---- suggestions: what an agent proposed, for the person to decide on ----
async function suggestionBox(root = h('section')) {
  const { suggestions } = await api('/api/suggestions'), open = suggestions.filter(s => s.status === 'open'), past = suggestions.filter(s => s.status !== 'open'); if (!suggestions.length) return null;
  const from = s => `${s.agent ? `From ${s.agent[0].toUpperCase()}${s.agent.slice(1)}, ` : ''}${fmtDate(s.at)}`, msg = h('div');
  const decide = async (s, status, reason, days) => { try { await api(`/api/suggestions/${s.id}`, 'PUT', { status, reason, days }); await suggestionBox(root); } catch (e) { msg.replaceChildren(note(e.message, true)); } };
  const one = s => {
    const reason = h('input', { placeholder: 'Reason (optional)', maxlength: 300, 'aria-label': `Reason: ${s.title}` }), days = h('select', { 'aria-label': 'Snooze for' }, [[1, '1 day'], [7, '1 week'], [30, '1 month']].map(([v, l]) => h('option', { value: v, selected: v === 7 }, l)));
    return h('div', { class: 'sugg' }, h('strong', {}, s.title), h('p', {}, s.why), h('div', { class: 'dim' }, from(s)), reason,
      h('div', { class: 'acts' }, h('button', { class: 'act', onclick: () => decide(s, 'accepted', reason.value) }, 'Accept'), h('button', { class: 'ghost', onclick: () => decide(s, 'dismissed', reason.value) }, 'Dismiss'), h('button', { class: 'ghost', onclick: () => decide(s, 'snoozed', reason.value, Number(days.value)) }, 'Snooze'), days)); };
  const said = s => `${s.status === 'accepted' ? 'Accepted' : s.status === 'dismissed' ? 'Dismissed' : `Snoozed until ${fmtDate(s.until)}`}${s.reason ? `: ${s.reason}` : ''}`;
  root.replaceChildren(h('h2', {}, 'Suggestions'), h('p', { class: 'dim' }, 'Ideas from your health companion, not medical advice. You decide.'), msg, ...(open.length ? open.map(one) : [h('p', { class: 'dim' }, 'Nothing waiting for you.')]),
    past.length ? h('details', {}, h('summary', {}, `Decided (${past.length})`), ...past.slice(0, 30).map(s => h('div', { class: 'sugg' }, h('strong', {}, s.title), h('div', { class: 'dim' }, said(s))))) : '');
  return root;
}
async function overview() {
  const o = await api('/api/overview'); state.profile = o.profile; const cat = await loadCat(), sugg = await suggestionBox();
  const total = Object.values(o.counts).reduce((a, b) => a + b, 0);
  const box = h('div');
  if (!total) { view.replaceChildren(h('section', {}, h('h2', {}, o.name ? `Welcome, ${o.name}` : 'Welcome'), h('p', {}, 'Nothing recorded yet. Add a record by hand or import your scale’s CSV file, and your trends and summary will appear here.'), h('button', { class: 'act', onclick: () => go('add') }, 'Add a record'), h('button', { class: 'ghost', onclick: () => go('import') }, 'Import a file')), ...(sugg ? [sugg] : [])); return; }
  const cards = h('div', { class: 'grid' });
  for (const [kind, k] of Object.entries(o.summary.kinds)) {
    if (kind === 'lab') continue;   // labs have their own page
    const main = Object.entries(k.metrics)[0]; if (!main) continue;
    const [f, m] = main; const val = f === 'kg' ? showUnit(m.latest) : f.endsWith('_cm') ? showLen(m.latest) : f === 'minutes' ? `${(m.latest / 60).toFixed(1)} h` : `${m.latest}${f === 'bpm' ? ' bpm' : f.endsWith('_pct') ? '%' : ''}`;
    const ch = m.change30 == null ? '' : `${m.change30 > 0 ? '+' : ''}${f === 'kg' && imperial() ? (m.change30 * LB).toFixed(1) + ' lb' : f.endsWith('_cm') && imperial() ? (m.change30 / IN).toFixed(1) + ' in' : m.change30} over 30 days`;
    cards.append(h('div', { class: 'card' }, h('div', { class: 'dim' }, KIND[kind]), h('div', { class: 'big' }, val), h('div', { class: 'dim' }, ch || `${k.count} record${k.count === 1 ? '' : 's'}`), k.latest.source ? h('div', { class: 'dim' }, `${fmtDate(k.latest.ts)} · ${k.latest.source}`) : null));
  }
  if (o.summary.estimates.bmi) cards.append(h('div', { class: 'card' }, h('div', { class: 'dim' }, 'BMI (estimate)'), h('div', { class: 'big' }, o.summary.estimates.bmi.value), h('div', { class: 'dim' }, o.summary.estimates.bmi.note)));
  if (o.summary.estimates.waist_to_height) cards.append(h('div', { class: 'card' }, h('div', { class: 'dim' }, 'Waist-to-height (estimate)'), h('div', { class: 'big' }, o.summary.estimates.waist_to_height.value), h('div', { class: 'dim' }, o.summary.estimates.waist_to_height.note)));
  const avail = [...SERIES, ...cat.map(t => ['lab', t.key, labTitle(t)])].filter(([k, f]) => o.summary.kinds[k]?.metrics[f]);
  const zb = bars(o);
  const sel = h('select', { 'aria-label': 'Metric' }, avail.map(([k, f, l], i) => h('option', { value: i }, l))), rng = h('select', { 'aria-label': 'Range' }, [[30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last year']].map(([v, l]) => h('option', { value: v }, l)));
  const holder = h('div');
  const draw = async () => { const [k, f, l] = avail[sel.value]; const { records } = await api(`/api/records?kind=${k}&days=${rng.value}&limit=2000`);
    const pts = records.filter(r => typeof r.values[f] === 'number' && (k !== 'heart' || r.values.context === 'resting' || records.every(x => x.values.context !== 'resting'))).map(r => ({ t: Date.parse(r.ts), v: f === 'kg' && imperial() ? r.values[f] * LB : f.endsWith('_cm') && imperial() ? r.values[f] / IN : f === 'minutes' ? r.values[f] / 60 : r.values[f] })).sort((a, b) => a.t - b.t);
    holder.replaceChildren(chart(pts, l)); };
  sel.addEventListener('change', draw); rng.addEventListener('change', draw);
  const fi = state.focus ? avail.findIndex(([k, f]) => k === state.focus[0] && f === state.focus[1]) : -1; state.focus = null; if (fi >= 0) sel.value = String(fi);
  view.replaceChildren(...(sugg ? [sugg] : []), ...(zb ? [zb] : []), cards, h('section', {}, h('h2', {}, 'Trend'), h('div', { class: 'row' }, sel, rng), holder));
  if (avail.length) draw();
}


// ---- body: a front-view picture (woman or man) with a coloured band and a label for each region ----
// Band positions are measured on the pictures themselves: y, left and right edge in the cropped 504 x 530 image, and which side the label sits on.
const FIG = {
  male: { head: [36, 230, 274, 'R'], chest: [138, 202, 302, 'R'], torso: [174, 208, 295, 'L'], waist: [200, 212, 291, 'R'], hips: [254, 203, 300, 'L'], arms: [183, 172, 198, 'L'], legs: [313, 268, 304, 'R'] },
  female: { head: [36, 229, 275, 'R'], chest: [143, 206, 298, 'R'], torso: [173, 212, 291, 'L'], waist: [200, 217, 287, 'R'], hips: [263, 199, 304, 'L'], arms: [183, 179, 202, 'L'], legs: [313, 267, 305, 'R'] },
};
async function bodyTab() {
  const o = await api('/api/overview'); state.profile = o.profile;
  const f = figures(o), sex = f.p.sex, css = getComputedStyle(document.documentElement), col = k => css.getPropertyValue('--z-' + k).trim() || '#6c7a88';
  const none = { key: 'none', words: 'No data yet' };
  const R = (id, label, value, band, hint, focus, short) => ({ id, label, short: short || label, value, band: band || none, hint, focus });
  const wd = sexBands(BANDS.waist, sex), rd = sexBands(BANDS.whr, sex), fd = sexBands(BANDS.fat, sex);
  const regions = [
    R('head', 'Sleep', f.sleep != null ? `${f.sleep.toFixed(1)} h a night (7-day average)` : '—', f.sleep != null ? bandOf(BANDS.sleep, f.sleep) : null, 'Most adults do best on about 7 to 9 hours.', ['sleep', 'minutes']),
    R('chest', 'Heart', f.rhr != null ? `${Math.round(f.rhr)} bpm resting` : '—', f.rhr != null ? bandOf(BANDS.rhr, f.rhr) : null, 'Resting heart rate. A lower number is common in people who are fit.', ['heart', 'bpm']),
    R('arms', 'Body fat', f.fat != null ? `${f.fat}%` : '—', f.fat != null && fd ? bandOf(fd, f.fat) : (f.fat != null ? { key: 'none', words: 'Set your sex on the Profile page for a range' } : null), 'Body fat from your scale. Ranges depend on sex and age.', ['body', 'fat_pct']),
    R('torso', 'Weight', f.kg != null ? showUnit(f.kg) + (f.bmi != null ? ` · BMI ${f.bmi}` : '') : '—', f.bmi != null ? bandOf(BANDS.bmi, f.bmi) : null, f.p.goal_kg ? `Your goal is ${showUnit(f.p.goal_kg)}.` : 'BMI is a rough screening number. Set a goal on the Profile page.', ['weight', 'kg']),
    R('waist', 'Waist', f.waist != null ? `${showLen(f.waist)}${f.whtr != null ? ` · ${f.whtr} of your height` : ''}` : '—', f.whtr != null ? bandOf(BANDS.whtr, f.whtr) : (f.waist != null && wd ? bandOf(wd, f.waist) : null), 'Waist compared with height. Under half your height is the usual aim.', ['measure', 'waist_cm']),
    R('hips', 'Waist-to-hip', f.whr != null ? String(f.whr) : '—', f.whr != null && rd ? bandOf(rd, f.whr) : (f.whr != null ? { key: 'none', words: 'Set your sex on the Profile page for a range' } : null), 'Needs both a waist and a hip measurement.', ['measure', 'waist_cm'], 'Hips'),
    R('legs', 'Activity', f.steps != null ? `${Math.round(f.steps).toLocaleString()} steps a day` : '—', f.steps != null ? bandOf(BANDS.steps, f.steps) : null, 'Daily steps, 7-day average.', ['activity', 'steps']),
  ];
  const by = Object.fromEntries(regions.map(r => [r.id, r]));
  let who = sex === 'male' ? 'male' : 'female', current = 'torso';
  const panel = h('div', { class: 'rpanel', 'aria-live': 'polite' }), stage = h('div', { class: 'bodystage' }), list = h('div', { class: 'rlist' });
  const pick = h('div', { class: 'row', role: 'group', 'aria-label': 'Figure' }, ['female', 'male'].map(w => h('button', { class: 'ghost', 'aria-pressed': String(w === who), onclick: () => { who = w; for (const b of pick.children) b.setAttribute('aria-pressed', String(b.dataset.w === who)); draw(); } }, w === 'female' ? 'Woman' : 'Man')));
  for (const b of pick.children) b.dataset.w = b.textContent === 'Woman' ? 'female' : 'male';
  const NS = 'http://www.w3.org/2000/svg', IW = 504, IH = 530;
  const pills = {}, lines = {}, bandEls = {}; let svg, img;
  const layout = () => {
    const w = stage.clientWidth || 300, k = w / IW, hgt = stage.clientHeight || IH * k, PW = Math.max(74, Math.round(w * 0.235)), PH = 34, side = { L: [], R: [] };
    for (const r of regions) { const [y, x1, x2, sd] = FIG[who][r.id]; side[sd].push({ id: r.id, ay: y * k, ax: (sd === 'L' ? x1 : x2) * k }); }
    for (const sd of ['L', 'R']) { const arr = side[sd].sort((a, b) => a.ay - b.ay); let last = -1e9; for (const it of arr) { it.ty = Math.max(it.ay, last + PH + 4); last = it.ty; } const over = last + PH / 2 - hgt; if (over > 0) for (const it of arr) it.ty -= over;
      for (const it of arr) { const x = sd === 'L' ? 3 : w - PW - 3, top = Math.max(2, it.ty - PH / 2), p = pills[it.id]; p.style.left = x + 'px'; p.style.top = top + 'px'; p.style.width = PW + 'px';
        const ln = lines[it.id]; ln.setAttribute('x1', (it.ax / k).toFixed(1)); ln.setAttribute('y1', (it.ay / k).toFixed(1)); ln.setAttribute('x2', ((sd === 'L' ? x + PW : x) / k).toFixed(1)); ln.setAttribute('y2', ((top + PH / 2) / k).toFixed(1)); } }
  };
  const paint = () => { for (const r of regions) { const on = r.id === current; bandEls[r.id].setAttribute('stroke-width', on ? '7' : '3.6'); pills[r.id]?.classList.toggle('on', on); lines[r.id].setAttribute('opacity', on ? '1' : '0.65'); } };
  const draw = () => {
    img = h('img', { src: `${P}/img/${who}.jpg`, alt: who === 'male' ? 'Front view of a male figure' : 'Front view of a female figure', draggable: 'false' });
    svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${IW} ${IH}`); svg.setAttribute('class', 'lead'); svg.setAttribute('aria-hidden', 'true');
    const mkEl = (t, a) => { const e = document.createElementNS(NS, t); for (const [k2, v] of Object.entries(a)) e.setAttribute(k2, v); return e; };
    for (const r of regions) { const [y, x1, x2] = FIG[who][r.id], c = col(r.band.key);
      const ln = mkEl('line', { stroke: c, 'stroke-width': 1.6, 'stroke-linecap': 'round' }); lines[r.id] = ln; svg.append(ln);
      const bd = mkEl('path', { d: `M${x1},${y}Q${(x1 + x2) / 2},${y + 6} ${x2},${y}`, fill: 'none', stroke: c, 'stroke-linecap': 'round', class: 'band' }); bandEls[r.id] = bd; svg.append(bd); }
    stage.replaceChildren(img, svg);
    for (const r of regions) { const pl = h('button', { type: 'button', class: 'pill', onclick: () => select(r.id) }, h('strong', { style: `color:${col(r.band.key)}` }, r.short), h('span', {}, r.band.words)); pills[r.id] = pl; stage.append(pl); }
    layout(); paint();
    stage.onclick = e => { if (e.target !== img) return; const bb = img.getBoundingClientRect(), k = IW / bb.width, x = (e.clientX - bb.left) * k, y = (e.clientY - bb.top) * k; let best = null, bd = 1e9;   // tap near a band to pick it
      for (const r of regions) { const [by0, x1, x2] = FIG[who][r.id], dy = Math.abs(y - by0), inX = x >= x1 - 20 && x <= x2 + 20; if (inX && dy < bd) { bd = dy; best = r.id; } } if (best && bd < 40) select(best); };
  };
  const select = id => {
    current = id; const r = by[id];
    panel.replaceChildren(h('div', { class: 'dim' }, r.label), h('div', { class: 'big' }, r.value), h('div', {}, h('span', { class: 'zpill zt-' + r.band.key }, r.band.words)), h('p', { class: 'dim' }, r.hint),
      h('div', {}, r.value === '—' ? h('button', { class: 'act', onclick: () => go('add') }, 'Add a record') : h('button', { class: 'act', onclick: () => { state.focus = r.focus; go('overview'); } }, 'See the trend'), h('button', { class: 'ghost', style: 'margin-left:6px', onclick: () => go('add') }, 'Add a record')));
    for (const b of list.children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
    if (svg) paint();
  };
  for (const r of regions) list.append(h('button', { class: 'ghost rbtn', 'data-id': r.id, 'aria-pressed': 'false', onclick: () => select(r.id) }, h('i', { class: 'dot z-' + r.band.key }), `${r.label}: `, h('span', { class: 'dim' }, r.band.words)));
  const fixed = sex === 'male' || sex === 'female';
  view.replaceChildren(h('section', {}, h('h2', {}, 'Your body'), h('p', { class: 'dim' }, 'Tap a label or a band to see the numbers behind its colour. The figure is a picture, not your real shape.' + (fixed ? ' The figure follows the sex set on your Profile page.' : ' Set your sex on the Profile page to choose the figure automatically.')), fixed ? null : pick, stage, list, panel,
    h('p', { class: 'dim' }, 'Colours are rough screening ranges for adults and are always shown in words too. They are not a diagnosis.')));
  draw(); select('torso');
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => layout()) : null; ro?.observe(stage); cleanup = () => ro?.disconnect();
}


// ---- labs: the latest result for each test, grouped, as a bar against the lab's own range (or a general adult range when the lab's isn't known) ----
const refDef = ([lo, hi, hx]) => {
  const below = 'Below the lab’s range', within = 'Within the lab’s range', above = 'Above the lab’s range', top = hx ? hi : hi + 1e-9;
  if (lo != null && hi != null) { const sp = hi - lo || 1; return { min: Math.max(0, lo - sp * 0.6), max: hi + sp * 0.6, b: [[lo, 'warn', below], [top, 'ok', within], [Infinity, 'high', above]] }; }
  if (hi != null) return { min: 0, max: hi * 1.6, b: [[top, 'ok', within], [Infinity, 'high', above]] };
  return { min: lo * 0.4, max: lo * 2, b: [[lo, 'warn', below], [Infinity, 'ok', within]] };
};
const refText = ([lo, hi, hx]) => lo != null && hi != null ? `${lo} to ${hi}` : hi != null ? `${hx ? 'under' : 'up to'} ${hi}` : `${lo} or more`;
async function labsTab() {
  const o = await api('/api/overview'); state.profile = o.profile;
  const cat = await loadCat(), { records } = await api('/api/records?kind=lab&days=3650&limit=2000');
  const latest = {};   // newest result for each test, with the lab's range from the same report
  for (const r of records) for (const [k, v] of Object.entries(r.values)) if (k !== 'ref' && typeof v === 'number' && !latest[k]) latest[k] = { v, day: r.day, ref: r.values.ref?.[k] || null };
  const generic = Object.fromEntries(LABS.map(([f, , , d]) => [f, d]));
  const groups = [...new Set(cat.map(t => t.group))].map(g => {
    const rows = cat.filter(t => t.group === g && latest[t.key]).map(t => {
      const x = latest[t.key], def = x.ref ? refDef(x.ref) : generic[t.key] || null, unit = t.unit ? ` ${t.unit}` : '';
      const trend = h('button', { class: 'ghost', onclick: () => { state.focus = ['lab', t.key]; go('overview'); } }, 'See the trend');
      if (!def) return { out: false, el: h('div', { class: 'zbar' }, h('div', { class: 'ztop' }, h('span', {}, t.label), h('strong', {}, `${x.v}${unit}`)), h('div', { class: 'zfoot' }, h('span', { class: 'dim' }, `No range reported · ${fmtDay(x.day)}`)), trend) };
      const band = bandOf(def, x.v);
      return { out: band.key !== 'ok', el: h('div', {}, zoneBar(t.label, `${x.v}${unit}`, x.v, def, `${x.ref ? `Lab range ${refText(x.ref)} · ` : ''}${fmtDay(x.day)}`), trend) };
    });
    if (!rows.length) return null;
    const outside = rows.filter(r => r.out).length;
    return h('details', { class: 'lgroup', open: outside > 0 }, h('summary', {}, `${g} · ${rows.length} test${rows.length === 1 ? '' : 's'}${outside ? ` · ${outside} outside range` : ''}`), ...rows.map(r => r.el));
  }).filter(Boolean);
  const an = groups.length ? await api('/api/labs/analysis') : null;
  const sum = an && h('div', { class: 'lsum' }, h('h3', {}, 'At a glance'),
    h('p', {}, `${an.analysis.withinRange} of ${an.analysis.withRange} tests with a range are within it${an.analysis.outside.length ? `. Outside the range: ${an.analysis.outside.map(t => `${t.label} ${t.value} (${t.status})`).join(', ')}.` : '.'}`),
    an.analysis.moved.length ? h('ul', {}, ...an.analysis.moved.slice(0, 8).map(t => h('li', {}, `${t.label}: ${t.change > 0 ? 'up' : 'down'} ${Math.abs(t.change)}${t.unit ? ' ' + t.unit : ''} since ${fmtDay(t.previous.day)}, ${t.toward}`))) : h('p', { class: 'dim' }, 'Add a second report to see what has changed.'),
    an.questions.length ? h('details', { class: 'lgroup' }, h('summary', {}, 'Questions to bring to your doctor'), h('ul', {}, ...an.questions.map(x => h('li', {}, x))),
      h('button', { class: 'ghost', onclick: async e => { try { await navigator.clipboard.writeText(an.questions.map(x => `- ${x}`).join('\n')); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Copy not available here'; } } }, 'Copy the list')) : null);
  view.replaceChildren(h('section', {}, h('h2', {}, 'Lab results'), sum,
    groups.length ? groups : [h('p', {}, 'No lab results yet. Import a lab report PDF, add results by hand, or import a spreadsheet with columns such as LDL, HDL, A1C and Glucose.'), h('button', { class: 'act', onclick: () => go('import') }, 'Import a lab report'), h('button', { class: 'ghost', onclick: () => go('add') }, 'Add by hand')],
    h('p', { class: 'dim' }, 'Colour and words show where each result falls against the range your lab printed on the report. Where a report gave none, a general adult range is used. Ranges differ between labs, ages and health conditions, and a result outside a range is not a diagnosis. Your clinician’s reading comes first.')));
}

// ---- add by hand ----
async function add() {
  const { profile } = await api('/api/overview'); state.profile = profile; const cat = await loadCat();
  FIELDS.lab = cat.map(t => [t.key, labTitle(t), '', 'any']);
  const kindSel = h('select', { id: 'kind' }, Object.entries(KIND).map(([k, l]) => h('option', { value: k }, l)));
  const fields = h('div'), when = h('div'), ctx = h('div'), out = h('div');
  const build = () => {
    const k = kindSel.value, daily = DAILY.has(k);
    when.replaceChildren(h('label', { for: 'when' }, daily ? 'Date' : 'Date and time'), h('input', { id: 'when', type: daily ? 'date' : 'datetime-local', value: daily ? localInput().slice(0, 10) : localInput() }));
    const one = ([f, l, u, step]) => [h('label', { for: 'f-' + f }, f === 'kg' ? `Weight (${profile.units})` : u === 'len' ? `${l} (${profile.units === 'lb' ? 'in' : 'cm'})` : l), h('input', { id: 'f-' + f, type: 'number', step, min: 0, inputmode: 'decimal' })];
    if (k === 'lab') { const com = new Set(cat.filter(t => t.common).map(t => t.key)); fields.replaceChildren(...FIELDS.lab.filter(x => com.has(x[0])).map(one).flat(), h('details', { class: 'lgroup' }, h('summary', {}, 'More tests (blood count, liver, electrolytes…)'), ...FIELDS.lab.filter(x => !com.has(x[0])).map(one).flat())); }
    else fields.replaceChildren(...FIELDS[k].map(one).flat());
    ctx.replaceChildren(...(k === 'heart' ? [h('label', { for: 'ctx' }, 'When'), h('select', { id: 'ctx' }, ['resting', 'active', 'other'].map(x => h('option', { value: x }, x)))] : []));
  };
  kindSel.addEventListener('change', build); build();
  const save = async () => {
    const k = kindSel.value, values = {}, daily = DAILY.has(k), w = document.getElementById('when').value;
    for (const [f] of FIELDS[k]) { const v = document.getElementById('f-' + f).value; if (v === '') continue; let n = Number(v);
      if (f === 'kg' && profile.units === 'lb') n /= LB; if (f.endsWith('_cm') && profile.units === 'lb') n *= IN; if (f.endsWith('hours') || f === 'hours') { values[f === 'hours' ? 'minutes' : f.replace('hours', 'minutes')] = Math.round(n * 60); continue; } values[f] = n; }
    const body = { kind: k, values }; if (daily) body.day = w; else { body.ts = new Date(w).toISOString(); body.day = w.slice(0, 10); } if (k === 'heart') body.context = document.getElementById('ctx').value;
    try { await api('/api/records', 'POST', body); out.replaceChildren(note('Saved.')); for (const [f] of FIELDS[k]) document.getElementById('f-' + f).value = ''; } catch (e) { out.replaceChildren(note(e.message, true)); }
  };
  view.replaceChildren(h('section', {}, h('h2', {}, 'Add a record'), h('label', { for: 'kind' }, 'What are you recording?'), kindSel, when, fields, ctx, h('button', { class: 'act', onclick: save }, 'Save'), out));
}

// ---- phone: Health Connect, when this page runs inside the KORA Android app ----
// The app exposes window.KoraAndroid { healthStatus(), healthRequest(), healthRead(days) } (each returns JSON text). Nothing is saved until the person confirms the preview.
function phoneSection() {
  const bridge = window.KoraAndroid; if (!bridge || typeof bridge.healthStatus !== 'function') return null;
  const call = (fn, ...a) => { try { return JSON.parse(bridge[fn](...a) || '{}'); } catch { return { error: 'The phone didn’t answer.' }; } };
  const out = h('div'), box = h('section', {}, h('h2', {}, 'From your phone'), out);
  const days = h('select', { id: 'hcdays', 'aria-label': 'How far back' }, [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']].map(([v, l]) => h('option', { value: v, selected: v === 30 }, l)));
  const draw = () => { const st = call('healthStatus');
    if (!st.available) { out.replaceChildren(h('p', { class: 'dim' }, 'Health Connect isn’t available on this phone. Install or update it from the Play Store, then come back.')); return; }
    if (!st.granted) { out.replaceChildren(h('p', {}, 'Let Rootwell read your weight, body fat, resting heart rate, steps and sleep from Health Connect. Android asks you first, and you can switch any of them off later.'), h('button', { class: 'act', onclick: () => { bridge.healthRequest(); setTimeout(draw, 1500); } }, 'Connect Health Connect'), h('button', { class: 'ghost', onclick: draw }, 'I’ve allowed it')); return; }
    out.replaceChildren(h('p', { class: 'dim' }, 'You’ll see what was found before anything is saved.'), days, h('button', { class: 'act', onclick: sync }, 'Read from Health Connect'), h('div', { id: 'hcout' })); };
  const sync = async () => { const res = document.getElementById('hcout'); res.replaceChildren(h('p', { class: 'dim' }, 'Reading…'));
    try { const r = call('healthRead', Number(days.value)); if (r.error) throw new Error(r.error); if (!r.records?.length) throw new Error('Health Connect had nothing new in that range.');
      const p = await api('/api/import/device', 'POST', { records: r.records });
      res.replaceChildren(h('p', {}, `${p.totals.new} new record${p.totals.new === 1 ? '' : 's'}${p.totals.replaces ? `, ${p.totals.replaces} that replace an agent’s entry` : ''}. ${p.totals.duplicates} already saved, ${p.totals.problems} skipped.`),
        h('table', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Record')), ...p.sample.map(x => h('tr', {}, h('td', {}, fmtDate(x.ts)), h('td', {}, `${KIND[x.kind]}: ${describe(x)}`)))),
        h('button', { class: 'act', disabled: p.totals.new + p.totals.replaces === 0, onclick: async () => { try { const c = await api('/api/import/confirm', 'POST', { token: p.token }); res.replaceChildren(note(`Saved ${c.added} record${c.added === 1 ? '' : 's'}.`)); } catch (e) { res.replaceChildren(note(e.message, true)); } } }, 'Save these'),
        h('button', { class: 'ghost', onclick: () => res.replaceChildren() }, 'Cancel'));
    } catch (e) { res.replaceChildren(note(e.message, true)); } };
  draw(); return box;
}

// ---- CSV import with preview and confirm ----
async function importTab() {
  const { profile } = await api('/api/overview'); state.profile = profile;
  const file = h('input', { type: 'file', accept: '.csv,.xlsx,.pdf,application/pdf,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', id: 'file' }), area = h('textarea', { id: 'csv', placeholder: 'Or paste the file’s contents here', 'aria-label': 'CSV text' });
  const unit = h('select', { id: 'unit' }, [['', 'Weight unit: from the file'], ['kg', 'Weights are kg'], ['lb', 'Weights are lb']].map(([v, l]) => h('option', { value: v }, l)));
  const order = h('select', { id: 'order' }, [['', 'Date order: guess'], ['mdy', 'Month/day/year'], ['dmy', 'Day/month/year']].map(([v, l]) => h('option', { value: v }, l)));
  const out = h('div');
  let xlsx = '', pdf = '';
  const labday = h('input', { id: 'labday', type: 'date', 'aria-label': 'Report date' });
  const b64 = async f => { const b = new Uint8Array(await f.arrayBuffer()); let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(t); };
  const labPreview = async () => {
    const cat = await loadCat(), p = await api('/api/import/lab-pdf', 'POST', { pdf, day: labday.value || undefined }), L = Object.fromEntries(cat.map(t => [t.key, t]));
    const flag = x => x.flag === 'H' ? 'High' : x.flag === 'L' ? 'Low' : '';
    const box = h('section', {}, h('h2', {}, 'Check before saving'), h('p', {}, `${p.results.length} result${p.results.length === 1 ? '' : 's'} from a report collected ${fmtDay(p.day)}.${p.fasting === true ? ' Marked fasting.' : p.fasting === false ? ' Marked not fasting.' : ''}`),
      p.duplicate ? h('p', { class: 'dim' }, 'You already saved this report, so there is nothing new to add.') : null,
      h('table', {}, h('tr', {}, h('th', {}, 'Test'), h('th', {}, 'Result'), h('th', {}, 'Lab range')), ...p.results.map(x => h('tr', {}, h('td', {}, x.label), h('td', {}, `${x.value}${x.unit ? ' ' + x.unit : ''}${flag(x) ? ' · ' + flag(x) : ''}`), h('td', { class: 'dim' }, x.ref ? refText(x.ref) : '—')))),
      p.skipped.length ? h('p', { class: 'dim' }, `Not saved (not on Rootwell’s list yet): ${p.skipped.join(', ')}.`) : null,
      h('p', { class: 'dim' }, 'Only test names, results, the lab’s ranges and the collection date are kept. Your name, birth date, ids, doctor and the PDF itself are not.'),
      h('button', { class: 'act', disabled: p.duplicate, onclick: async () => { try { const c = await api('/api/import/confirm', 'POST', { token: p.token }); out.replaceChildren(note(`Saved ${p.results.length} lab results.`), h('button', { class: 'act', onclick: () => go('labs') }, 'See my labs')); } catch (e) { out.replaceChildren(note(e.message, true)); } } }, 'Save these'),
      h('button', { class: 'ghost', onclick: () => out.replaceChildren() }, 'Cancel'));
    out.replaceChildren(box);
  };
  file.addEventListener('change', async () => { const f = file.files[0]; xlsx = ''; pdf = ''; if (!f) return;
    if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') { if (f.size > 2 * 1024 * 1024) { out.replaceChildren(note('That PDF is over 2 MB. Lab reports are usually much smaller.', true)); return; } pdf = await b64(f); area.value = ''; area.placeholder = `Lab report ready: ${f.name}`; return; }
    if (/\.xlsx$/i.test(f.name)) { const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); xlsx = btoa(s); area.value = ''; area.placeholder = `Excel file ready: ${f.name}`; } else area.value = await f.text(); });
  const preview = async () => {
    try {
      if (pdf) return await labPreview();
      const p = await api('/api/import/preview', 'POST', { csv: xlsx ? undefined : area.value, xlsx: xlsx || undefined, unit: unit.value || undefined, dateOrder: order.value || undefined, tzOffsetMin: new Date().getTimezoneOffset() });
      const map = h('table', {}, h('tr', {}, h('th', {}, 'Your column'), h('th', {}, 'Becomes')), h('tr', {}, h('td', {}, p.dateColumn), h('td', {}, 'Date and time')), ...Object.entries(p.mapping).map(([k, col]) => h('tr', {}, h('td', {}, col), h('td', {}, k.replace('.', ': ').replaceAll('_', ' ')))));
      const rows = h('table', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Record')), ...p.sample.map(r => h('tr', {}, h('td', {}, fmtDate(r.ts)), h('td', {}, `${KIND[r.kind]}: ${describe(r)}`))));
      const box = h('section', {}, h('h2', {}, 'Check before saving'),
        h('p', {}, `${p.totals.new} new record${p.totals.new === 1 ? '' : 's'} from ${p.rows} rows${p.totals.replaces ? `, and ${p.totals.replaces} that would replace an entry an agent made` : ''}. ${p.totals.duplicates} already saved, ${p.totals.problems} skipped. Dates read as ${p.dateOrder === 'dmy' ? 'day/month/year' : 'month/day/year'}; weights as ${p.unit}.`),
        map, p.unmapped.length ? h('p', { class: 'dim' }, `Not imported: ${p.unmapped.join(', ')}.`) : null, h('h3', {}, 'First records'), rows,
        p.problems.length ? [h('h3', {}, 'Skipped'), h('ul', {}, p.problems.map(x => h('li', {}, `Line ${x.line}: ${x.reason}`)))] : null,
        h('button', { class: 'act', disabled: p.totals.new === 0, onclick: async () => { try { const r = await api('/api/import/confirm', 'POST', { token: p.token }); out.replaceChildren(note(`Saved ${r.added} record${r.added === 1 ? '' : 's'}.`)); area.value = ''; } catch (e) { out.replaceChildren(note(e.message, true)); } } }, 'Save these'),
        h('button', { class: 'ghost', onclick: () => out.replaceChildren() }, 'Cancel'));
      out.replaceChildren(box);
    } catch (e) { out.replaceChildren(note(e.message, true)); }
  };
  view.replaceChildren(h('section', {}, h('h2', {}, 'Import a file'), h('p', { class: 'dim' }, 'A CSV or Excel (.xlsx) file, for example the export from your Arboleaf scale, or a lab report saved as a PDF (such as Quest). You’ll see exactly what will be saved before anything is.'), h('label', { for: 'file' }, 'Choose a file'), file, area, h('label', { for: 'labday' }, 'Lab report date (only if the report’s date can’t be found)'), labday, h('div', { class: 'row' }, unit, order), h('button', { class: 'act', onclick: preview }, 'Preview'), out), phoneSection());
}

// ---- records ----
async function records() {
  const sel = h('select', { 'aria-label': 'Kind' }, [h('option', { value: '' }, 'Everything'), ...Object.entries(KIND).map(([k, l]) => h('option', { value: k }, l))]), list = h('div');
  const load = async () => { const { records } = await api(`/api/records?days=3650&limit=300${sel.value ? `&kind=${sel.value}` : ''}`);
    list.replaceChildren(records.length ? h('table', {}, ...records.map(r => h('tr', {}, h('td', {}, DAILY.has(r.kind) ? fmtDay(r.day) : fmtDate(r.ts)), h('td', {}, `${KIND[r.kind]}: ${describe(r)}`), h('td', { class: 'dim' }, r.source), h('td', {}, h('button', { class: 'ghost', 'aria-label': 'Delete this record', onclick: async () => { if (confirm('Delete this record?')) { await api(`/api/records/${r.id}`, 'DELETE', {}); load(); } } }, 'Delete'))))) : h('p', { class: 'dim' }, 'No records.')); };
  sel.addEventListener('change', load); view.replaceChildren(h('section', {}, h('h2', {}, 'Records'), sel, list)); await load();
}

// ---- profile: who you are, and how you want numbers shown ----
async function profileTab() {
  const o = await api('/api/overview'); state.profile = o.profile;
  const p = o.profile, opt = (v, l, cur) => h('option', { value: v, selected: cur === v }, l);
  const system = h('select', { id: 'system' }, opt('metric', 'Metric (kg, cm)', p.system), opt('imperial', 'Imperial (lb, ft and in)', p.system));
  const cm = h('input', { id: 'height', type: 'number', min: 100, max: 250, step: 0.1, value: p.height_cm ?? '', inputmode: 'decimal' });
  const totalIn = p.height_cm ? Math.round(p.height_cm / IN) : null;
  const ft = h('input', { id: 'ft', type: 'number', min: 3, max: 8, step: 1, value: totalIn ? Math.floor(totalIn / 12) : '', inputmode: 'numeric', 'aria-label': 'Feet' }), inch = h('input', { id: 'inch', type: 'number', min: 0, max: 11.9, step: 0.5, value: totalIn ? totalIn % 12 : '', inputmode: 'decimal', 'aria-label': 'Inches' });
  const heightRow = h('div'), setHeightRow = () => heightRow.replaceChildren(...(system.value === 'imperial' ? [h('label', { for: 'ft' }, 'Height (ft and in)'), h('div', { class: 'row' }, ft, inch)] : [h('label', { for: 'height' }, 'Height (cm)'), cm]));
  system.addEventListener('change', () => { // keep what was typed: convert between the two height boxes
    if (system.value === 'imperial' && cm.value !== '') { const t = Math.round(Number(cm.value) / IN); ft.value = Math.floor(t / 12); inch.value = t % 12; }
    if (system.value === 'metric' && ft.value !== '') cm.value = (((Number(ft.value) * 12) + Number(inch.value || 0)) * IN).toFixed(1);
    if (goalIn.value !== '') { const g = Number(goalIn.value); goalIn.value = (system.value === 'imperial' ? g * LB : g / LB).toFixed(1); }
    goalStart = goalIn.value; goalLabel.textContent = `Goal weight (${system.value === 'imperial' ? 'lb' : 'kg'}, optional)`;
    setHeightRow(); }); setHeightRow();
  const goalIn = h('input', { id: 'goal', type: 'number', min: 20, max: 700, step: 0.1, inputmode: 'decimal', value: p.goal_kg != null ? (p.units === 'lb' ? (p.goal_kg * LB).toFixed(1) : p.goal_kg) : '' });
  let goalStart = goalIn.value; const goalLabel = h('label', { for: 'goal' }, `Goal weight (${p.units === 'lb' ? 'lb' : 'kg'}, optional)`);
  const born = h('input', { id: 'born', type: 'number', min: 1900, max: new Date().getFullYear(), value: p.birth_year ?? '' });
  const sex = h('select', { id: 'sex' }, opt('', 'Prefer not to say', p.sex ?? ''), opt('female', 'Female', p.sex), opt('male', 'Male', p.sex), opt('other', 'Other', p.sex));
  const persona = h('select', { id: 'persona' }, opt('', 'No preference', p.persona ?? ''), opt('female', 'Female', p.persona), opt('male', 'Male', p.persona));
  const msg = h('div');
  const save = async () => { try {
    const imp = system.value === 'imperial', hv = imp ? (ft.value === '' && inch.value === '' ? null : ((Number(ft.value || 0) * 12) + Number(inch.value || 0)) * IN) : (cm.value === '' ? null : Number(cm.value));
    const gv = goalIn.value === '' ? null : (system.value === 'imperial' ? Number(goalIn.value) / LB : Number(goalIn.value)), goalPart = goalIn.value === goalStart ? {} : { goal_kg: gv };   // only send the goal if it was touched, so rounding can't quietly restart its progress
    const r = await api('/api/profile', 'PUT', { system: system.value, height_cm: hv, ...goalPart, birth_year: born.value === '' ? null : Number(born.value), sex: sex.value || null, persona: persona.value || null });
    state.profile = r.profile; goalStart = goalIn.value; msg.replaceChildren(note('Saved.')); setHeightRow();
  } catch (e) { msg.replaceChildren(note(e.message, true)); } };
  view.replaceChildren(h('section', {}, h('h2', {}, 'Your profile'), h('p', { class: 'dim' }, 'All optional. Height, birth year and sex are used for estimates and, later, for reference ranges. They are never used to label you.'),
    h('label', { for: 'system' }, 'Units'), system, heightRow, goalLabel, goalIn, p.goal_start_kg != null && p.goal_kg != null ? h('p', { class: 'dim' }, `Started at ${showUnit(p.goal_start_kg)} when you set this goal. Clear the box and save to remove it.`) : null, h('label', { for: 'born' }, 'Birth year'), born, h('label', { for: 'sex' }, 'Sex'), sex,
    h('label', { for: 'persona' }, 'Preferred health companion'), persona, h('p', { class: 'dim' }, 'A comfort choice only: both companions read the same records and follow the same rules. Pick the companion in the chat’s agent list; this remembers which you prefer.'),
    h('p', { class: 'dim' }, 'Records are always stored in kg and cm; units only change how they are shown and typed.'),
    h('button', { class: 'act', onclick: save }, 'Save'), msg),
    await syncSection(),
    h('section', {}, h('h2', {}, 'Right now'), h('p', {}, p.height_cm ? `Height ${showHeight(p.height_cm)}.` : 'No height saved yet.'), h('button', { class: 'ghost', onclick: () => go('add') }, 'Add a measurement')));
}

// ---- automatic sync from the phone (KORA Android app): off until switched on; only ever adds; the last sync can be undone for 24 hours ----
async function syncSection() {
  const bridge = window.KoraAndroid, hasBridge = !!bridge && typeof bridge.healthRead === 'function';
  const call = (fn, ...a) => { try { return JSON.parse(bridge[fn](...a) || '{}'); } catch { return { error: 'The phone didn’t answer.' }; } };
  const box = h('section', {}), out = h('div');
  const when = iso => iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const draw = async () => {
    const st = await api('/api/sync'), on = h('input', { id: 'syncon', type: 'checkbox', checked: st.on });
    on.addEventListener('change', async () => { try { await api('/api/profile', 'PUT', { sync_on: on.checked }); if (hasBridge && typeof bridge.setHealthSync === 'function') bridge.setHealthSync(on.checked); if (on.checked && hasBridge) (bridge.healthRequestSync || bridge.healthRequest).call(bridge); setTimeout(draw, on.checked ? 1500 : 0); } catch (e) { on.checked = !on.checked; out.replaceChildren(note(e.message, true)); } });
    const parts = [h('h2', {}, 'Automatic sync'),
      h('p', { class: 'dim' }, 'Lets the KORA Android app copy new weight, body fat, resting heart rate, steps and sleep from Health Connect into Rootwell about every 6 hours, and whenever you open the app. It only adds readings you don’t already have. It never replaces anything.'),
      h('label', { for: 'syncon', class: 'row' }, on, ' Sync from Health Connect automatically'),
      !hasBridge ? h('p', { class: 'dim' }, 'The switch is saved here, but syncing runs in the KORA Android app. Open Rootwell inside the app to use it.') : null,
      st.on && hasBridge && typeof bridge.healthSyncStatus === 'function' ? (() => { const b = call('healthSyncStatus'); return !b.backgroundGranted ? h('p', { class: 'dim' }, 'Android hasn’t allowed Rootwell to read in the background yet, so it will only sync while the app is open.', h('button', { class: 'ghost', onclick: () => { bridge.healthRequestSync(); setTimeout(draw, 1500); } }, 'Allow background sync')) : null; })() : null,
      st.on ? h('p', {}, st.checked_at ? `Last checked ${when(st.checked_at)}.` : 'Waiting for the first sync.') : h('p', { class: 'dim' }, 'Off.')];
    if (st.on && hasBridge) parts.push(h('button', { class: 'ghost', onclick: async () => { const r = call('healthRead', 3); if (r.error) { out.replaceChildren(note(r.error, true)); return; } try { const x = await api('/api/sync/device', 'POST', { records: r.records || [] }); out.replaceChildren(note(x.added ? `Added ${x.added} new record${x.added === 1 ? '' : 's'}.` : 'Nothing new.')); draw(); } catch (e) { out.replaceChildren(note(e.message, true)); } } }, 'Sync now'));
    if (st.last) {
      const l = st.last, cat = CAT || [];
      parts.push(h('p', {}, `Last sync added ${l.count} record${l.count === 1 ? '' : 's'} on ${when(l.at)}.`),
        h('details', { class: 'lgroup' }, h('summary', {}, 'Review what it added'), h('ul', {}, ...l.records.map(r => h('li', {}, `${KIND[r.kind] || r.kind}, ${fmtDay(r.day)}: ${describe(r)}`)))),
        l.can_undo ? h('button', { class: 'ghost', onclick: async e => { if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = `Tap again to remove those ${l.count} records`; return; } try { const x = await api('/api/sync/undo', 'POST', {}); out.replaceChildren(note(`Removed ${x.removed} record${x.removed === 1 ? '' : 's'}.`)); draw(); } catch (er) { out.replaceChildren(note(er.message, true)); } } }, `Undo last sync (until ${when(l.undo_until)})`) : h('p', { class: 'dim' }, 'It’s more than 24 hours old, so it can’t be undone in one step. You can still delete records on the Records page.'));
    }
    box.replaceChildren(...parts.filter(Boolean), out);
  };
  await draw(); return box;
}

// ---- you & privacy ----
async function privacy() {
  const o = await api('/api/overview'), { entries } = await api('/api/audit'); state.profile = o.profile;
  const p = o.profile, opt = (v, l, cur) => h('option', { value: v, selected: cur === v }, l);
  const cloud = h('input', { id: 'cloud', type: 'checkbox', checked: p.cloud_analysis });
  const msg = h('div'), confirmBox = h('input', { id: 'del', placeholder: 'delete my data', 'aria-label': 'Type delete my data to confirm' });
  const saveProfile = async () => { try { const r = await api('/api/profile', 'PUT', { cloud_analysis: cloud.checked }); state.profile = r.profile; msg.replaceChildren(note('Saved.')); } catch (e) { msg.replaceChildren(note(e.message, true)); } };
  view.replaceChildren(
    h('section', {}, h('h2', {}, 'Cloud analysis'),
      h('label', { class: 'row', for: 'cloud', style: 'align-items:center' }, cloud, h('span', {}, 'Allow my data to be analysed by cloud AI providers')), h('p', { class: 'dim' }, 'Off means nothing leaves your network. Rootwell doesn’t send anything anywhere yet; this setting is kept for when analysis arrives, and it will always show you what is sent first.'),
      h('button', { class: 'act', onclick: saveProfile }, 'Save'), msg),
    h('section', {}, h('h2', {}, 'Your data'), h('p', { class: 'dim' }, 'Only you can see your records here. The administrator can’t read them, and an agent only sees what you’ve allowed under Settings → Modules in KORA or KAIROS.'),
      h('button', { class: 'ghost', onclick: async () => { const r = await fetch(P + '/api/export'); const url = URL.createObjectURL(await r.blob()); const a = h('a', { href: url, download: 'rootwell-export.json' }); document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url); } }, 'Download everything'),
      h('h3', {}, 'Delete all my data'), h('p', { class: 'dim' }, 'Removes every record and your settings from Rootwell. This can’t be undone.'), confirmBox,
      h('button', { class: 'danger', onclick: async () => { try { const r = await api('/api/me', 'DELETE', { confirm: confirmBox.value }); confirmBox.value = ''; msg.replaceChildren(note(`Deleted ${r.deleted} record${r.deleted === 1 ? '' : 's'}.`)); } catch (e) { msg.replaceChildren(note(e.message, true)); } } }, 'Delete everything')),
    h('section', {}, h('h2', {}, 'Recent activity'), h('p', { class: 'dim' }, 'Counts only. This log never holds your values.'), entries.length ? h('table', {}, ...entries.slice(0, 25).map(e => h('tr', {}, h('td', {}, fmtDate(e.at)), h('td', {}, `${e.action}${e.kind ? ' ' + e.kind : ''}${e.n != null ? ' ×' + e.n : ''}`), h('td', { class: 'dim' }, e.agent ? `${e.agent} (agent)` : e.via)))) : h('p', { class: 'dim' }, 'Nothing yet.')));
}
// First use: the person reads how their data is handled, and accepts, before anything else. Agent tools stay shut until then (the server enforces it).
async function start() {
  try {
    const o = await api('/api/overview'); state.profile = o.profile;
    if (!o.profile.notice_at) { tabs.replaceChildren(); const msg = h('div');
      view.replaceChildren(h('section', {}, h('h2', {}, 'Before you start: how your health data is handled'),
        h('p', {}, 'Rootwell keeps your records encrypted on your own server, and only you can read them here.'),
        h('p', {}, 'When you chat with your health assistant, some of your health data (weights, body measurements, trends) is processed by the AI service the assistant runs on. That is usually a cloud provider such as OpenAI, Google or Anthropic, depending on how your administrator set it up.'),
        h('p', {}, 'KORA removes obvious personal details (names, addresses, phone numbers, emails, ID and card numbers) from what you type before it goes to a cloud service. This is a safety net and can miss things, so please don’t type identifying details yourself. Your records hold measurements, not your name or address.'),
        h('p', { class: 'dim' }, 'Rootwell is wellness support, not medicine. You can export or delete everything at any time under “You & privacy”.'),
        h('button', { class: 'act', onclick: async () => { try { await api('/api/profile', 'PUT', { notice: true }); go('overview'); } catch (e) { msg.replaceChildren(note(e.message, true)); } } }, 'I understand, continue'), msg));
      return; }
  } catch { /* fall through: the tabs show their own errors */ }
  go('overview');
}
start();

{ const out = document.getElementById('signout'); if (DIRECT && out) { out.hidden = false; out.addEventListener('click', async () => { out.disabled = true; try { const r = await api('/logout', 'POST', {}); location.href = r.next; } catch (e) { out.disabled = false; alert(e.message); } }); } }
