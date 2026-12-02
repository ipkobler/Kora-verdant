// Follow KORA's theme: ?theme= on the frame address, and a message when the person switches it (same origin only).
(() => { const set = t => { if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; };
  set(new URLSearchParams(location.search).get('theme'));
  addEventListener('message', e => { if (e.origin === location.origin && e.data && e.data.type === 'kora-theme') set(e.data.theme); }); })();
// Verdant's page. Everything is built with the DOM and textContent: nothing from a file, a record or the server is ever put in as HTML.
const P = document.querySelector('meta[name=prefix]').content, view = document.getElementById('view'), tabs = document.getElementById('tabs');
const LB = 2.2046226218, IN = 2.54;
const KIND = { weight: 'Weight', measure: 'Body measurements', body: 'Body composition', sleep: 'Sleep', heart: 'Heart rate', activity: 'Activity' };
const FIELDS = {
  weight: [['kg', 'Weight', 'kg', 0.1]],
  measure: [['waist_cm', 'Waist', 'len', 0.1], ['hip_cm', 'Hips', 'len', 0.1], ['chest_cm', 'Chest', 'len', 0.1], ['neck_cm', 'Neck', 'len', 0.1], ['thigh_cm', 'Thigh', 'len', 0.1], ['bicep_cm', 'Upper arm', 'len', 0.1]],
  body: [['fat_pct', 'Body fat %', '%', 0.1], ['water_pct', 'Body water %', '%', 0.1], ['muscle_kg', 'Muscle mass (kg)', 'kg', 0.1], ['bone_kg', 'Bone mass (kg)', 'kg', 0.1], ['protein_pct', 'Protein %', '%', 0.1], ['visceral', 'Visceral fat level', '', 1], ['bmr_kcal', 'BMR (kcal)', '', 1], ['body_age', 'Body age', '', 1]],
  sleep: [['hours', 'Hours slept', 'h', 0.1], ['deep_hours', 'Deep sleep (hours)', 'h', 0.1], ['rem_hours', 'REM sleep (hours)', 'h', 0.1]],
  heart: [['bpm', 'Beats per minute', 'bpm', 1]],
  activity: [['steps', 'Steps', '', 1], ['active_minutes', 'Active minutes', 'min', 1], ['calories', 'Calories burned', 'kcal', 1]],
};
const SERIES = [['weight', 'kg', 'Weight'], ['measure', 'waist_cm', 'Waist'], ['body', 'fat_pct', 'Body fat %'], ['body', 'water_pct', 'Body water %'], ['body', 'muscle_kg', 'Muscle (kg)'], ['sleep', 'minutes', 'Sleep (hours)'], ['heart', 'bpm', 'Heart rate (bpm)'], ['activity', 'steps', 'Steps']];
let state = { tab: 'overview', profile: { units: 'kg' } };

const h = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(String(c))); return e; };
const api = async (path, method = 'GET', body) => { const r = await fetch(P + path, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; };
const note = (text, err) => h('div', { class: 'msg' + (err ? ' err' : ''), role: err ? 'alert' : 'status' }, text);
const showUnit = kg => state.profile.units === 'lb' ? `${(kg * LB).toFixed(1)} lb` : `${kg} kg`;
const imperial = () => state.profile.units === 'lb';
const lenUnit = () => imperial() ? 'in' : 'cm';
const showLen = cm => imperial() ? `${(cm / IN).toFixed(1)} in` : `${cm} cm`;
const showHeight = cm => { if (!imperial()) return `${cm} cm`; const t = Math.round(cm / IN); return `${Math.floor(t / 12)} ft ${t % 12} in`; };
const fmtDate = ts => new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const fmtDay = d => new Date(`${d}T12:00:00`).toLocaleDateString([], { dateStyle: 'medium' });
const describe = r => Object.entries(r.values).map(([k, v]) => k === 'kg' ? showUnit(v) : k.endsWith('_cm') ? `${k.slice(0, -3).replaceAll('_', ' ')} ${showLen(v)}` : k === 'minutes' ? `${(v / 60).toFixed(1)} h sleep` : `${k.replaceAll('_', ' ')} ${v}`).join(', ');
const localInput = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

function renderTabs() {
  tabs.replaceChildren(...[['overview', 'Overview'], ['add', 'Add'], ['import', 'Import'], ['records', 'Records'], ['profile', 'Profile'], ['privacy', 'You & privacy']].map(([id, label]) =>
    h('button', { role: 'tab', 'aria-selected': String(state.tab === id), onclick: () => go(id) }, label)));
}
async function go(tab) { state.tab = tab; renderTabs(); view.replaceChildren(h('p', { class: 'dim' }, 'Loading…')); try { await ({ overview, add, import: importTab, records, profile: profileTab, privacy })[tab](); } catch (e) { view.replaceChildren(note(e.message, true)); } }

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
async function overview() {
  const o = await api('/api/overview'); state.profile = o.profile;
  const total = Object.values(o.counts).reduce((a, b) => a + b, 0);
  const box = h('div');
  if (!total) { view.replaceChildren(h('section', {}, h('h2', {}, o.name ? `Welcome, ${o.name}` : 'Welcome'), h('p', {}, 'Nothing recorded yet. Add a record by hand or import your scale’s CSV file, and your trends and summary will appear here.'), h('button', { class: 'act', onclick: () => go('add') }, 'Add a record'), h('button', { class: 'ghost', onclick: () => go('import') }, 'Import a file'))); return; }
  const cards = h('div', { class: 'grid' });
  for (const [kind, k] of Object.entries(o.summary.kinds)) {
    const main = Object.entries(k.metrics)[0]; if (!main) continue;
    const [f, m] = main; const val = f === 'kg' ? showUnit(m.latest) : f.endsWith('_cm') ? showLen(m.latest) : f === 'minutes' ? `${(m.latest / 60).toFixed(1)} h` : `${m.latest}${f === 'bpm' ? ' bpm' : f.endsWith('_pct') ? '%' : ''}`;
    const ch = m.change30 == null ? '' : `${m.change30 > 0 ? '+' : ''}${f === 'kg' && imperial() ? (m.change30 * LB).toFixed(1) + ' lb' : f.endsWith('_cm') && imperial() ? (m.change30 / IN).toFixed(1) + ' in' : m.change30} over 30 days`;
    cards.append(h('div', { class: 'card' }, h('div', { class: 'dim' }, KIND[kind]), h('div', { class: 'big' }, val), h('div', { class: 'dim' }, ch || `${k.count} record${k.count === 1 ? '' : 's'}`), k.latest.source ? h('div', { class: 'dim' }, `${fmtDate(k.latest.ts)} · ${k.latest.source}`) : null));
  }
  if (o.summary.estimates.bmi) cards.append(h('div', { class: 'card' }, h('div', { class: 'dim' }, 'BMI (estimate)'), h('div', { class: 'big' }, o.summary.estimates.bmi.value), h('div', { class: 'dim' }, o.summary.estimates.bmi.note)));
  if (o.summary.estimates.waist_to_height) cards.append(h('div', { class: 'card' }, h('div', { class: 'dim' }, 'Waist-to-height (estimate)'), h('div', { class: 'big' }, o.summary.estimates.waist_to_height.value), h('div', { class: 'dim' }, o.summary.estimates.waist_to_height.note)));
  const avail = SERIES.filter(([k, f]) => o.summary.kinds[k]?.metrics[f]);
  const sel = h('select', { 'aria-label': 'Metric' }, avail.map(([k, f, l], i) => h('option', { value: i }, l))), rng = h('select', { 'aria-label': 'Range' }, [[30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last year']].map(([v, l]) => h('option', { value: v }, l)));
  const holder = h('div');
  const draw = async () => { const [k, f, l] = avail[sel.value]; const { records } = await api(`/api/records?kind=${k}&days=${rng.value}&limit=2000`);
    const pts = records.filter(r => typeof r.values[f] === 'number' && (k !== 'heart' || r.values.context === 'resting' || records.every(x => x.values.context !== 'resting'))).map(r => ({ t: Date.parse(r.ts), v: f === 'kg' && imperial() ? r.values[f] * LB : f.endsWith('_cm') && imperial() ? r.values[f] / IN : f === 'minutes' ? r.values[f] / 60 : r.values[f] })).sort((a, b) => a.t - b.t);
    holder.replaceChildren(chart(pts, l)); };
  sel.addEventListener('change', draw); rng.addEventListener('change', draw);
  view.replaceChildren(cards, h('section', {}, h('h2', {}, 'Trend'), h('div', { class: 'row' }, sel, rng), holder));
  if (avail.length) draw();
}

// ---- add by hand ----
async function add() {
  const { profile } = await api('/api/overview'); state.profile = profile;
  const kindSel = h('select', { id: 'kind' }, Object.entries(KIND).map(([k, l]) => h('option', { value: k }, l)));
  const fields = h('div'), when = h('div'), ctx = h('div'), out = h('div');
  const build = () => {
    const k = kindSel.value, daily = k === 'sleep' || k === 'activity';
    when.replaceChildren(h('label', { for: 'when' }, daily ? 'Date' : 'Date and time'), h('input', { id: 'when', type: daily ? 'date' : 'datetime-local', value: daily ? localInput().slice(0, 10) : localInput() }));
    fields.replaceChildren(...FIELDS[k].map(([f, l, u, step]) => [h('label', { for: 'f-' + f }, f === 'kg' ? `Weight (${profile.units})` : u === 'len' ? `${l} (${profile.units === 'lb' ? 'in' : 'cm'})` : l), h('input', { id: 'f-' + f, type: 'number', step, min: 0, inputmode: 'decimal' })]).flat());
    ctx.replaceChildren(...(k === 'heart' ? [h('label', { for: 'ctx' }, 'When'), h('select', { id: 'ctx' }, ['resting', 'active', 'other'].map(x => h('option', { value: x }, x)))] : []));
  };
  kindSel.addEventListener('change', build); build();
  const save = async () => {
    const k = kindSel.value, values = {}, daily = k === 'sleep' || k === 'activity', w = document.getElementById('when').value;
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
    if (!st.granted) { out.replaceChildren(h('p', {}, 'Let Verdant read your weight, body fat, resting heart rate, steps and sleep from Health Connect. Android asks you first, and you can switch any of them off later.'), h('button', { class: 'act', onclick: () => { bridge.healthRequest(); setTimeout(draw, 1500); } }, 'Connect Health Connect'), h('button', { class: 'ghost', onclick: draw }, 'I’ve allowed it')); return; }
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
  const file = h('input', { type: 'file', accept: '.csv,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', id: 'file' }), area = h('textarea', { id: 'csv', placeholder: 'Or paste the file’s contents here', 'aria-label': 'CSV text' });
  const unit = h('select', { id: 'unit' }, [['', 'Weight unit: from the file'], ['kg', 'Weights are kg'], ['lb', 'Weights are lb']].map(([v, l]) => h('option', { value: v }, l)));
  const order = h('select', { id: 'order' }, [['', 'Date order: guess'], ['mdy', 'Month/day/year'], ['dmy', 'Day/month/year']].map(([v, l]) => h('option', { value: v }, l)));
  const out = h('div');
  let xlsx = '';
  file.addEventListener('change', async () => { const f = file.files[0]; xlsx = ''; if (!f) return;
    if (/\.xlsx$/i.test(f.name)) { const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); xlsx = btoa(s); area.value = ''; area.placeholder = `Excel file ready: ${f.name}`; } else area.value = await f.text(); });
  const preview = async () => {
    try {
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
  view.replaceChildren(h('section', {}, h('h2', {}, 'Import a file'), h('p', { class: 'dim' }, 'A CSV or Excel (.xlsx) file, for example the export from your Arboleaf scale. You’ll see exactly what will be saved before anything is.'), h('label', { for: 'file' }, 'Choose a file'), file, area, h('div', { class: 'row' }, unit, order), h('button', { class: 'act', onclick: preview }, 'Preview'), out), phoneSection());
}

// ---- records ----
async function records() {
  const sel = h('select', { 'aria-label': 'Kind' }, [h('option', { value: '' }, 'Everything'), ...Object.entries(KIND).map(([k, l]) => h('option', { value: k }, l))]), list = h('div');
  const load = async () => { const { records } = await api(`/api/records?days=3650&limit=300${sel.value ? `&kind=${sel.value}` : ''}`);
    list.replaceChildren(records.length ? h('table', {}, ...records.map(r => h('tr', {}, h('td', {}, (r.kind === 'sleep' || r.kind === 'activity') ? fmtDay(r.day) : fmtDate(r.ts)), h('td', {}, `${KIND[r.kind]}: ${describe(r)}`), h('td', { class: 'dim' }, r.source), h('td', {}, h('button', { class: 'ghost', 'aria-label': 'Delete this record', onclick: async () => { if (confirm('Delete this record?')) { await api(`/api/records/${r.id}`, 'DELETE', {}); load(); } } }, 'Delete'))))) : h('p', { class: 'dim' }, 'No records.')); };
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
    setHeightRow(); }); setHeightRow();
  const born = h('input', { id: 'born', type: 'number', min: 1900, max: new Date().getFullYear(), value: p.birth_year ?? '' });
  const sex = h('select', { id: 'sex' }, opt('', 'Prefer not to say', p.sex ?? ''), opt('female', 'Female', p.sex), opt('male', 'Male', p.sex), opt('other', 'Other', p.sex));
  const persona = h('select', { id: 'persona' }, opt('', 'No preference', p.persona ?? ''), opt('female', 'Female', p.persona), opt('male', 'Male', p.persona));
  const msg = h('div');
  const save = async () => { try {
    const imp = system.value === 'imperial', hv = imp ? (ft.value === '' && inch.value === '' ? null : ((Number(ft.value || 0) * 12) + Number(inch.value || 0)) * IN) : (cm.value === '' ? null : Number(cm.value));
    const r = await api('/api/profile', 'PUT', { system: system.value, height_cm: hv, birth_year: born.value === '' ? null : Number(born.value), sex: sex.value || null, persona: persona.value || null });
    state.profile = r.profile; msg.replaceChildren(note('Saved.')); setHeightRow();
  } catch (e) { msg.replaceChildren(note(e.message, true)); } };
  view.replaceChildren(h('section', {}, h('h2', {}, 'Your profile'), h('p', { class: 'dim' }, 'All optional. Height, birth year and sex are used for estimates and, later, for reference ranges. They are never used to label you.'),
    h('label', { for: 'system' }, 'Units'), system, heightRow, h('label', { for: 'born' }, 'Birth year'), born, h('label', { for: 'sex' }, 'Sex'), sex,
    h('label', { for: 'persona' }, 'Preferred health companion'), persona, h('p', { class: 'dim' }, 'A comfort choice only: both companions read the same records and follow the same rules. Pick the companion in the chat’s agent list; this remembers which you prefer.'),
    h('p', { class: 'dim' }, 'Records are always stored in kg and cm; units only change how they are shown and typed.'),
    h('button', { class: 'act', onclick: save }, 'Save'), msg),
    h('section', {}, h('h2', {}, 'Right now'), h('p', {}, p.height_cm ? `Height ${showHeight(p.height_cm)}.` : 'No height saved yet.'), h('button', { class: 'ghost', onclick: () => go('add') }, 'Add a measurement')));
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
      h('label', { class: 'row', for: 'cloud', style: 'align-items:center' }, cloud, h('span', {}, 'Allow my data to be analysed by cloud AI providers')), h('p', { class: 'dim' }, 'Off means nothing leaves your network. Verdant doesn’t send anything anywhere yet; this setting is kept for when analysis arrives, and it will always show you what is sent first.'),
      h('button', { class: 'act', onclick: saveProfile }, 'Save'), msg),
    h('section', {}, h('h2', {}, 'Your data'), h('p', { class: 'dim' }, 'Only you can see your records here. Your KORA administrator can’t read them, and the agent you chat with only sees what you’ve allowed in Settings → Modules.'),
      h('button', { class: 'ghost', onclick: async () => { const r = await fetch(P + '/api/export'); const url = URL.createObjectURL(await r.blob()); const a = h('a', { href: url, download: 'verdant-export.json' }); document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url); } }, 'Download everything'),
      h('h3', {}, 'Delete all my data'), h('p', { class: 'dim' }, 'Removes every record and your settings from Verdant. This can’t be undone.'), confirmBox,
      h('button', { class: 'danger', onclick: async () => { try { const r = await api('/api/me', 'DELETE', { confirm: confirmBox.value }); confirmBox.value = ''; msg.replaceChildren(note(`Deleted ${r.deleted} record${r.deleted === 1 ? '' : 's'}.`)); } catch (e) { msg.replaceChildren(note(e.message, true)); } } }, 'Delete everything')),
    h('section', {}, h('h2', {}, 'Recent activity'), h('p', { class: 'dim' }, 'Counts only. This log never holds your values.'), entries.length ? h('table', {}, ...entries.slice(0, 25).map(e => h('tr', {}, h('td', {}, fmtDate(e.at)), h('td', {}, `${e.action}${e.kind ? ' ' + e.kind : ''}${e.n != null ? ' ×' + e.n : ''}`), h('td', { class: 'dim' }, e.via)))) : h('p', { class: 'dim' }, 'Nothing yet.')));
}
// First use: the person reads how their data is handled, and accepts, before anything else. Agent tools stay shut until then (the server enforces it).
async function start() {
  try {
    const o = await api('/api/overview'); state.profile = o.profile;
    if (!o.profile.notice_at) { tabs.replaceChildren(); const msg = h('div');
      view.replaceChildren(h('section', {}, h('h2', {}, 'Before you start: how your health data is handled'),
        h('p', {}, 'Verdant keeps your records encrypted on your own server, and only you can read them here.'),
        h('p', {}, 'When you chat with your health assistant, some of your health data (weights, body measurements, trends) is processed by the AI service the assistant runs on. That is usually a cloud provider such as OpenAI, Google or Anthropic, depending on how your administrator set it up.'),
        h('p', {}, 'KORA removes obvious personal details (names, addresses, phone numbers, emails, ID and card numbers) from what you type before it goes to a cloud service. This is a safety net and can miss things, so please don’t type identifying details yourself. Your records hold measurements, not your name or address.'),
        h('p', { class: 'dim' }, 'Verdant is wellness support, not medicine. You can export or delete everything at any time under “You & privacy”.'),
        h('button', { class: 'act', onclick: async () => { try { await api('/api/profile', 'PUT', { notice: true }); go('overview'); } catch (e) { msg.replaceChildren(note(e.message, true)); } } }, 'I understand, continue'), msg));
      return; }
  } catch { /* fall through: the tabs show their own errors */ }
  go('overview');
}
start();
