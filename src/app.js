// Rootwell's HTTP surface: Module API v1 plus the person's own pages and API. There are two ways in below the open routes: the
// platform's signed assertion (KORA or KAIROS), or, on Rootwell's own address, the shared login (login.js). Everything is keyed by the
// person either one names: no other header, query or body field is ever believed about who is asking. Agent tools need the assertion.
import http from 'node:http';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { makeVerifier } from './assertion.js';
import { KINDS, normalize } from './metrics.js';
import { mapCsv } from './csv.js';
import { xlsxToCsv } from './xlsx.js';
import { summarize, DISCLAIMER } from './summary.js';
import { RANK } from './store.js';
import { labCatalog, parseLabText, pdfToText, LAB_TESTS, analyzeLabs, doctorQuestions } from './labs.js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const DAYRE = /^\d{4}-\d{2}-\d{2}$/;
const DAYMS = 86400000, PREVIEW_MS = 15 * 60000, MAX_BODY = 3 * 1024 * 1024;

export const manifestFor = id => ({
  id, name: 'Rootwell', version: '1.2.2-Apple', codename: 'Apple', contract: 'module-api/1',
  switchWords: ['talk about my health', 'review my health data', 'my health data', 'my health', 'health records', 'open my health', 'root well', 'open root well', 'open verdant'],
  description: 'Health and wellness records: weight, body composition, body measurements, sleep, heart rate, activity and lab results. Wellness support, not medicine.',
  scopes: [{ name: 'health:read', description: 'Read your health records and summary' }, { name: 'health:write', description: 'Add health records for you' }, { name: 'suggestions:read', description: 'Read the suggestions saved for you and what you decided' }, { name: 'suggestions:write', description: 'Save suggestions for you to accept, dismiss or snooze' }],
  tools: [
    { name: 'get_summary', description: 'A summary of the person’s recent health records: latest values, 7 and 30 day averages and changes, with estimates labelled. When there are lab results it includes `labs`: which tests are outside the lab’s own range and how they moved since the previous report. Describe and compare; never diagnose.', scopes: ['health:read'], parameters: { type: 'object', properties: {} } },
    { name: 'list_records', description: 'List the person’s records, newest first.', scopes: ['health:read'], parameters: { type: 'object', properties: { kind: { type: 'string', enum: Object.keys(KINDS) }, days: { type: 'integer', minimum: 1, maximum: 365 }, limit: { type: 'integer', minimum: 1, maximum: 100 } } } },
    { name: 'add_record', description: 'Add one record for the person. weight {kg}; measure {waist_cm, hip_cm, chest_cm, neck_cm, thigh_cm, bicep_cm}; body {fat_pct, water_pct, muscle_kg, bone_kg, protein_pct, visceral, bmr_kcal, body_age}; sleep {minutes, deep_minutes, rem_minutes}; heart {bpm} with context resting|active|other; activity {steps, active_minutes, calories}; lab {total_chol, ldl, hdl, triglycerides, glucose, a1c, egfr, creatinine, sodium, potassium, alt, ast, wbc, hemoglobin, platelets, vit_d, tsh, crp and other common blood tests, in the units US labs print} dated by day, with optional ref {test: [low, high, 1 if high is exclusive]} copied from the report. Weights are in kilograms. Only record what the person actually told you.', scopes: ['health:write'], parameters: { type: 'object', required: ['kind', 'values'], properties: { kind: { type: 'string', enum: Object.keys(KINDS) }, values: { type: 'object' }, day: { type: 'string', maxLength: 10 }, context: { type: 'string', enum: ['resting', 'active', 'other'] } } } },
    { name: 'suggest', description: 'Save one wellness suggestion in Rootwell, where the person accepts, dismisses or snoozes it. Use it for a concrete step you just explained and they seemed open to. Never a diagnosis, a medicine or a dose. Look at list_suggestions first and don’t repeat one they dismissed.', scopes: ['suggestions:write'], parameters: { type: 'object', required: ['title', 'why'], properties: { title: { type: 'string', maxLength: 140 }, why: { type: 'string', maxLength: 600 } } } },
    { name: 'list_suggestions', description: 'The suggestions saved for the person and what they decided about each, with their reason.', scopes: ['suggestions:read'], parameters: { type: 'object', properties: {} } },
  ],
  ui: { entry: '/' }, health: '/health',
});

const send = (res, status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(body)); };
const readBody = req => new Promise((resolve, reject) => { let n = 0; const b = []; req.on('data', d => { n += d.length; if (n > MAX_BODY) { reject(new Error('too large')); req.destroy(); } else b.push(d); }); req.on('end', () => resolve(Buffer.concat(b).toString('utf8'))); req.on('error', reject); });
const prefixOf = req => String(req.headers['x-forwarded-prefix'] || '').replace(/[^\w/-]/g, '').replace(/\/+$/, '');
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

const plain = (title, body, action = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/app.css"></head><body><main><section><h2>${title}</h2><p>${body}</p>${action}</section></main></body></html>`;

export function createApp({ id = 'verdant', key = '', keys = [key], login = null, store, now = () => Date.now() }) {
  const checks = keys.filter(Boolean).map(k => makeVerifier({ id, key: k })), verify = (token, t) => { for (const c of checks) { const who = c(token, t); if (who) return who; } return null; }, manifest = manifestFor(id);
  const previews = new Map();   // token -> { sub, items, source, exp }
  const sweep = () => { for (const [t, p] of previews) if (p.exp < now()) previews.delete(t); };
  const files = { '/app.js': ['application/javascript; charset=utf-8', 'app.js'], '/app.css': ['text/css; charset=utf-8', 'app.css'], '/img/male.jpg': ['image/jpeg', 'img/male.jpg'], '/img/female.jpg': ['image/jpeg', 'img/female.jpg'] };
  const readFile = name => readFileSync(join(PUBLIC, name), 'utf8');

  const shape = p => ({ units: p.units || 'kg', system: p.units === 'lb' ? 'imperial' : 'metric', height_cm: p.height_cm ?? null, birth_year: p.birth_year ?? null, sex: p.sex ?? null, goal_kg: p.goal_kg ?? null, goal_start_kg: p.goal_start_kg ?? null, persona: p.persona ?? null, sync_on: p.sync_on === true, sync_checked_at: p.sync_checked_at ?? null, sync_last: p.sync_last ? { at: p.sync_last.at, count: p.sync_last.ids.length, undo_until: p.sync_last.undo_until } : null, cloud_analysis: p.cloud_analysis === true, notice_at: p.notice_at ?? null });
  const view = (sub, kind, days, limit) => store.list(sub, { kind, since: days ? new Date(now() - days * DAYMS).toISOString() : undefined, limit });

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), path = url.pathname;
    try {
      if (req.method === 'GET' && path === '/manifest.json') return send(res, 200, manifest);
      if (req.method === 'GET' && path === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }

      let who = null;
      if (req.headers['x-kora-assertion'] === undefined && login?.isHere(req)) {      // Rootwell's own address
        if (req.method === 'GET' && path === '/app.css') { res.writeHead(200, { 'content-type': files[path][0], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }); return res.end(readFile('app.css')); }
        if (req.method !== 'GET' && req.headers.origin !== login.here.slice(0, -1)) return send(res, 403, { error: 'Do this from Rootwell itself.' });      // another site in the same browser can't act for the person
        const page = (status, title, text, action) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-store' }); res.end(plain(title, text, action)); };
        const { state, person } = await login.who(req), asPage = req.method === 'GET' && !path.startsWith('/api/');
        if (req.method === 'POST' && path === '/logout') { const ok = await login.signOut(req); return send(res, ok ? 200 : 502, ok ? { ok: true, next: login.signIn } : { error: 'Signing out didn’t work. Try again in a minute.' }); }
        if (state === 'out') { if (!asPage) return send(res, 401, { error: 'You’re signed out. Reload to sign in again.' }); res.writeHead(303, { location: login.signIn, 'cache-control': 'no-store' }); return res.end(); }
        if (state === 'refused') return asPage ? page(403, 'Rootwell is off for this account', 'Ask the administrator to turn it on in KAIROS, under Access and accounts.') : send(res, 403, { error: 'Rootwell is off for this account.' });
        if (state !== 'in') return asPage ? page(503, 'The sign-in service isn’t answering', 'It may be restarting. Try again in a minute.', '<p><a href="/">Try again</a></p>') : send(res, 503, { error: 'The sign-in service isn’t answering. Try again in a minute.' });
        who = person;
      } else who = verify(req.headers['x-kora-assertion'], now());
      if (!who) return send(res, 401, { error: 'A valid KORA assertion is required.' });
      const sub = who.sub, by = String(who.agent || '').slice(0, 64) || null;

      if (req.method === 'GET' && path === '/') {
        const html = readFile('index.html').replaceAll('__PREFIX__', prefixOf(req)).replace('__NAME__', '').replace('__DIRECT__', who.direct ? '1' : '');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        return res.end(html);
      }
      if (req.method === 'GET' && files[path]) { res.writeHead(200, { 'content-type': files[path][0], 'content-security-policy': CSP, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }); return res.end(files[path][0].startsWith('image/') ? readFileSync(join(PUBLIC, files[path][1])) : readFile(files[path][1])); }

      // ---- tools: an agent acts for the person in the token, with only the scopes they agreed to ----
      const tool = /^\/tools\/([a-z][a-z0-9_]*)$/.exec(path)?.[1];
      if (req.method === 'POST' && tool) {
        const spec = manifest.tools.find(t => t.name === tool);
        if (!spec) return send(res, 404, { error: 'No such tool.' });
        if (!who.agent || !spec.scopes.every(s => (who.scopes || []).includes(s))) return send(res, 403, { error: 'That scope hasn’t been agreed to.' });
        if (!store.getProfile(sub).notice_at) return send(res, 403, { error: 'The person hasn’t read and accepted Rootwell’s notice about cloud processing yet. Ask them to open Rootwell and accept it; until then, don’t guess at their data.' });
        const args = JSON.parse((await readBody(req)) || '{}').args || {};
        if (tool === 'get_summary') { const s = summarize(view(sub, null, 120, 3000), { now: now(), profile: store.getProfile(sub) }); if (store.counts(sub).lab) s.labs = analyzeLabs(view(sub, 'lab', 3650, 500)); store.audit(sub, 'read', 'summary', null, 'agent', null, by); return send(res, 200, s); }
        if (tool === 'list_records') {
          if (args.kind && !KINDS[args.kind]) return send(res, 400, { error: 'Unknown kind.' });
          const rs = view(sub, args.kind, Math.min(Math.max(args.days | 0 || 30, 1), 365), Math.min(Math.max(args.limit | 0 || 30, 1), 100));
          store.audit(sub, 'read', args.kind || 'all', rs.length, 'agent', null, by);
          return send(res, 200, { records: rs.map(r => ({ kind: r.kind, ts: r.ts, day: r.day, source: r.source, values: r.values })), note: DISCLAIMER });
        }
        if (tool === 'add_record') {
          const out = normalize({ kind: args.kind, day: args.day, context: args.context, values: args.values, ref: args.ref }, now());
          if (!out.ok) return send(res, 400, { error: out.reason });
          const r = store.addMany(sub, [out.item], 'agent', 'agent', by);
          return send(res, 200, { ok: true, added: r.added, duplicate: r.duplicates > 0 });   // an agent never overwrites what the person or their device recorded
        }
        if (tool === 'suggest') {
          const title = String(args.title || '').trim().slice(0, 140), why = String(args.why || '').trim().slice(0, 600);
          if (!title || !why) return send(res, 400, { error: 'Give a title and why it would help.' });
          const r = store.suggest(sub, { title, why }, by, now());
          return r.error ? send(res, 409, { error: r.error }) : send(res, 200, { ok: true, saved: true, note: 'It is on their Overview page in Rootwell. They decide.' });
        }
        if (tool === 'list_suggestions') { const all = store.suggestions(sub, now()); store.audit(sub, 'read', 'suggestions', all.length, 'agent', null, by); return send(res, 200, { suggestions: all.map(({ id, ...s }) => s) }); }
      }

      // ---- the person's own API ----
      if (path.startsWith('/api/')) {
        const json = /^application\/json/i.test(String(req.headers['content-type'] || ''));
        if (req.method !== 'GET' && !json) return send(res, 415, { error: 'Send JSON.' });   // a plain cross-site form can't make this request
        const body = req.method === 'GET' ? {} : JSON.parse((await readBody(req)) || '{}');
        const profile = store.getProfile(sub);

        if (req.method === 'GET' && path === '/api/overview') {
          const s = summarize(view(sub, null, 120, 3000), { now: now(), profile });
          const labs = store.counts(sub).lab ? analyzeLabs(view(sub, 'lab', 3650, 500)) : null; if (labs) s.labs = labs;   // labs are infrequent, so they're read over a longer span
          return send(res, 200, { name: who.name || '', profile: shape(profile), counts: store.counts(sub), summary: s, note: DISCLAIMER });
        }
        if (req.method === 'GET' && path === '/api/records') {
          const kind = url.searchParams.get('kind') || undefined; if (kind && !KINDS[kind]) return send(res, 400, { error: 'Unknown kind.' });
          const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 90, 1), 3650);
          return send(res, 200, { records: view(sub, kind, days, Math.min(Number(url.searchParams.get('limit')) || 1000, 5000)) });
        }
        if (req.method === 'POST' && path === '/api/records') {
          const out = normalize({ kind: body.kind, ts: body.ts, day: body.day, context: body.context, values: body.values, ref: body.ref }, now());
          if (!out.ok) return send(res, 400, { error: out.reason });
          const r = store.addMany(sub, [out.item], 'manual');
          return r.added || r.replaced ? send(res, 201, { ok: true, id: r.ids[0], replaced: r.replaced > 0 }) : send(res, 409, { error: 'You already have a record for that time.' });
        }
        const del = /^\/api\/records\/([\w-]{8,64})$/.exec(path);
        if (req.method === 'DELETE' && del) return store.remove(sub, del[1]) ? send(res, 200, { ok: true }) : send(res, 404, { error: 'No such record.' });

        if (req.method === 'PUT' && path === '/api/profile') {
          const next = { ...profile }, bad = msg => send(res, 400, { error: msg });
          const pick = (k, ok, msg, fix = x => x) => { if (body[k] === undefined) return ''; if (body[k] === null) { delete next[k]; return ''; } if (!ok(body[k])) return msg; next[k] = fix(body[k]); return ''; };
          if (body.system !== undefined) { if (!['metric', 'imperial'].includes(body.system)) return bad('system must be metric or imperial.'); body.units = body.system === 'imperial' ? 'lb' : 'kg'; }
          const err = pick('units', v => ['kg', 'lb'].includes(v), 'units must be kg or lb.')
            || pick('height_cm', v => Number(v) >= 100 && Number(v) <= 250, 'Height should be between 100 and 250 cm.', v => Math.round(Number(v) * 10) / 10)
            || pick('birth_year', v => Number.isInteger(v) && v >= 1900 && v <= new Date(now()).getUTCFullYear(), 'Birth year doesn’t look right.')
            || pick('goal_kg', v => Number(v) >= 30 && Number(v) <= 300, 'Goal weight should be between 30 and 300 kg.', v => Math.round(Number(v) * 10) / 10)
            || pick('sex', v => ['female', 'male', 'other'].includes(v), 'sex must be female, male or other.')
            || pick('persona', v => ['female', 'male'].includes(v), 'persona must be female or male.')
            || pick('sync_on', v => typeof v === 'boolean', 'sync_on must be true or false.')
            || pick('cloud_analysis', v => typeof v === 'boolean', 'cloud_analysis must be true or false.')
            || pick('notice', v => v === true, 'notice can only be accepted.', () => new Date(now()).toISOString());
          if (body.goal_kg !== undefined) { if (next.goal_kg == null) delete next.goal_start_kg; else if (next.goal_kg !== profile.goal_kg) { const last = view(sub, 'weight', 3650, 1)[0]?.values.kg; if (typeof last === 'number') next.goal_start_kg = last; else delete next.goal_start_kg; } }   // the starting point is the weight on the day the goal was set
          if (next.notice !== undefined) { next.notice_at = next.notice; delete next.notice; }
          if (err) return bad(err);
          store.setProfile(sub, next); return send(res, 200, { ok: true, profile: shape(next) });
        }

        // CSV import: preview first, nothing is saved until the person confirms
        if (req.method === 'POST' && path === '/api/import/preview') {
          sweep();
          const mine = [...previews.values()].filter(p => p.sub === sub).length; if (mine >= 5) return send(res, 429, { error: 'Finish or wait out your other previews first.' });
          let csvText = String(body.csv || '');
          if (body.xlsx) { try { csvText = xlsxToCsv(Buffer.from(String(body.xlsx), 'base64')); } catch (e) { return send(res, 400, { error: e.message }); } }
          const m = mapCsv(csvText, { unit: body.unit === 'lb' ? 'lb' : profile.units, dateOrder: ['mdy', 'dmy'].includes(body.dateOrder) ? body.dateOrder : undefined, tzOffsetMin: Number(body.tzOffsetMin), now: now() });
          if (m.error) return send(res, 400, { error: m.error });
          const have = store.existing(sub, m.items.map(i => i.dkey));
          const keep = it => !have.has(it.dkey) || RANK.csv > RANK[have.get(it.dkey)], fresh = m.items.filter(keep), replaces = fresh.filter(i => have.has(i.dkey)).length;
          const token = crypto.randomBytes(16).toString('base64url');
          previews.set(token, { sub, items: fresh, exp: now() + PREVIEW_MS });
          const shown = fresh.slice(0, 15).map(i => ({ kind: i.kind, ts: i.ts, values: i.values }));
          return send(res, 200, { token, expiresInMin: 15, mapping: m.mapping, dateColumn: m.dateColumn, unit: m.unit, dateOrder: m.dateOrder, unmapped: m.unmapped, rows: m.rows,
            totals: { new: fresh.length - replaces, replaces, duplicates: m.items.length - fresh.length, problems: m.problems.length }, problems: m.problems.slice(0, 20), sample: shown });
        }
        // records read from the phone's Health Connect (handed over by the KORA Android app): same preview-then-confirm rules as a file
        if (req.method === 'POST' && path === '/api/import/device') {
          sweep();
          const mine = [...previews.values()].filter(p => p.sub === sub).length; if (mine >= 5) return send(res, 429, { error: 'Finish or wait out your other previews first.' });
          const raw = Array.isArray(body.records) ? body.records : null; if (!raw || !raw.length) return send(res, 400, { error: 'Nothing to import.' });
          if (raw.length > 5000) return send(res, 400, { error: 'That is too many records at once. Try a shorter range.' });
          const items = [], seen = new Set(), problems = [];
          raw.forEach((r, i) => { const o = normalize({ kind: r?.kind, ts: r?.ts, day: r?.day, context: r?.context, values: r?.values }, now()); if (!o.ok) { problems.push({ line: i + 1, reason: o.reason }); return; } if (!seen.has(o.item.dkey)) { seen.add(o.item.dkey); items.push(o.item); } });
          const have = store.existing(sub, items.map(i => i.dkey));
          const fresh = items.filter(it => !have.has(it.dkey) || RANK.health_connect > RANK[have.get(it.dkey)]), replaces = fresh.filter(i => have.has(i.dkey)).length;
          const token = crypto.randomBytes(16).toString('base64url');
          previews.set(token, { sub, items: fresh, source: 'health_connect', exp: now() + PREVIEW_MS });
          return send(res, 200, { token, expiresInMin: 15, rows: raw.length, totals: { new: fresh.length - replaces, replaces, duplicates: items.length - fresh.length, problems: problems.length }, problems: problems.slice(0, 20), sample: fresh.slice(0, 15).map(i => ({ kind: i.kind, ts: i.ts, values: i.values })) });
        }
        // Scheduled sync from the phone (KORA Android app). Off unless the person switched it on. No preview: it only ever ADDS readings that are not
        // already held (never replaces), so "undo the last sync" can put things back exactly, for 24 hours.
        if (req.method === 'POST' && path === '/api/sync/device') {
          if (profile.sync_on !== true) return send(res, 403, { error: 'Sync is off. Switch it on in Rootwell, on the Profile page.', off: true });
          const raw = Array.isArray(body.records) ? body.records : null; if (!raw) return send(res, 400, { error: 'No records.' });
          if (raw.length > 5000) return send(res, 400, { error: 'Too many records at once.' });
          const items = [], seen = new Set();
          for (const r of raw) { const o = normalize({ kind: r?.kind, ts: r?.ts, day: r?.day, context: r?.context, values: r?.values }, now()); if (o.ok && !seen.has(o.item.dkey)) { seen.add(o.item.dkey); items.push(o.item); } }
          const have = store.existing(sub, items.map(i => i.dkey)), fresh = items.filter(it => !have.has(it.dkey));
          const r = fresh.length ? store.addMany(sub, fresh, 'health_connect', 'sync') : { added: 0, ids: [] };
          const at = new Date(now()).toISOString(), next = { ...profile, sync_checked_at: at };
          if (r.added) next.sync_last = { at, ids: r.ids, undo_until: new Date(now() + 24 * 3600e3).toISOString() };
          store.setProfile(sub, next);
          return send(res, 200, { ok: true, added: r.added, checked: items.length });
        }
        if (req.method === 'GET' && path === '/api/sync') { const l = profile.sync_last, live = l && Date.parse(l.undo_until) > now(); return send(res, 200, { on: profile.sync_on === true, checked_at: profile.sync_checked_at ?? null, last: l ? { at: l.at, count: l.ids.length, undo_until: l.undo_until, can_undo: !!live, records: store.byIds(sub, l.ids).slice(0, 200) } : null }); }
        if (req.method === 'POST' && path === '/api/sync/undo') {
          const l = profile.sync_last; if (!l) return send(res, 404, { error: 'There is no sync to undo.' });
          if (Date.parse(l.undo_until) <= now()) return send(res, 410, { error: 'That sync is more than 24 hours old, so it can’t be undone. You can still delete records one by one on the Records page.' });
          let n = 0; for (const id of l.ids) if (store.remove(sub, id, 'sync-undo')) n++;
          const next = { ...profile }; delete next.sync_last; store.setProfile(sub, next);
          return send(res, 200, { ok: true, removed: n });
        }
        if (req.method === 'GET' && path === '/api/labs/analysis') { const a = analyzeLabs(view(sub, 'lab', 3650, 500)); return send(res, 200, { analysis: a, questions: doctorQuestions(a), note: DISCLAIMER }); }
        if (req.method === 'GET' && path === '/api/labs/catalog') return send(res, 200, { tests: labCatalog() });
        // a lab report saved as a PDF: read the text, keep only test names, numbers, the lab's own ranges and the collection date; preview first
        if (req.method === 'POST' && path === '/api/import/lab-pdf') {
          sweep();
          const mine = [...previews.values()].filter(p => p.sub === sub).length; if (mine >= 5) return send(res, 429, { error: 'Finish or wait out your other previews first.' });
          const bytes = Buffer.from(String(body.pdf || ''), 'base64');
          if (bytes.length < 200 || bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return send(res, 400, { error: 'That doesn’t look like a PDF file.' });
          let text; try { text = await pdfToText(bytes); } catch (e) { return send(res, 422, { error: e.message }); }
          const r = parseLabText(text);
          if (!r.results.length) return send(res, 422, { error: 'I couldn’t find any lab results in that PDF. It works with reports that have the tests listed as text, such as Quest. A photo or scan won’t work.' });
          const day = DAYRE.test(body.day || '') ? body.day : r.day;
          if (!day) return send(res, 422, { error: 'I couldn’t find the collection date. Pick the date and try again.', needDate: true, found: r.results.length });
          const values = {}, ref = {}; for (const x of r.results) { values[x.key] = x.value; if (x.ref) ref[x.key] = x.ref; }
          const o = normalize({ kind: 'lab', day, values, ref }, now());
          if (!o.ok) return send(res, 400, { error: o.reason });
          const have = store.existing(sub, [o.item.dkey]), dup = have.has(o.item.dkey);
          const token = crypto.randomBytes(16).toString('base64url');
          previews.set(token, { sub, items: dup ? [] : [o.item], source: 'pdf', exp: now() + PREVIEW_MS });
          const label = Object.fromEntries(LAB_TESTS.map(t => [t.key, t]));
          return send(res, 200, { token, expiresInMin: 15, day, fasting: r.fasting, duplicate: dup,
            results: r.results.map(x => ({ key: x.key, label: label[x.key].label, unit: label[x.key].unit, value: x.value, ref: x.ref, flag: x.flag })), skipped: r.skipped.slice(0, 20) });
        }
        if (req.method === 'POST' && path === '/api/import/confirm') {
          sweep(); const p = previews.get(String(body.token || ''));
          if (!p || p.sub !== sub) return send(res, 404, { error: 'That preview has expired. Choose the file again.' });   // a preview belongs to the person who made it
          previews.delete(body.token);
          const r = store.addMany(sub, p.items, p.source || 'csv');
          return send(res, 200, { ok: true, added: r.added, replaced: r.replaced, duplicates: r.duplicates });
        }

        if (req.method === 'GET' && path === '/api/export') return send(res, 200, { exportedAt: new Date(now()).toISOString(), app: 'verdant', ...store.exportAll(sub) }, { 'content-disposition': 'attachment; filename="verdant-export.json"' });
        if (req.method === 'GET' && path === '/api/suggestions') return send(res, 200, { suggestions: store.suggestions(sub, now()) });
        const sug = /^\/api\/suggestions\/([\w-]{8,64})$/.exec(path);
        if (req.method === 'PUT' && sug) {
          if (!['accepted', 'dismissed', 'snoozed'].includes(body.status)) return send(res, 400, { error: 'Accept, dismiss or snooze it.' });
          const days = Math.min(Math.max(body.days | 0 || 7, 1), 90);
          return store.decide(sub, sug[1], { status: body.status, reason: String(body.reason || '').trim().slice(0, 300), until: body.status === 'snoozed' ? new Date(now() + days * DAYMS).toISOString() : null }, now()) ? send(res, 200, { ok: true }) : send(res, 404, { error: 'No such suggestion.' });
        }
        if (req.method === 'GET' && path === '/api/audit') return send(res, 200, { entries: store.auditFor(sub) });
        if (req.method === 'DELETE' && path === '/api/me') {
          if (body.confirm !== 'delete my data') return send(res, 400, { error: 'Type “delete my data” to confirm.' });
          for (const [t, p] of previews) if (p.sub === sub) previews.delete(t);
          return send(res, 200, { ok: true, deleted: store.wipe(sub) });
        }
      }
      return send(res, 404, { error: 'Not found.' });
    } catch { return send(res, 400, { error: 'Bad request.' }); }
  });
}
