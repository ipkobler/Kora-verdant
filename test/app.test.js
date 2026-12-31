import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, token } from './helpers.js';
import { mapCsv } from '../src/csv.js';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const W = (kg, day) => ({ kind: 'weight', ts: `${day}T07:00:00Z`, day, values: { kg } });

test('identity: no token, wrong audience, wrong key, expired and forged tokens are all refused', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const at = { now: NOW };
  assert.equal((await a.call('/api/overview', { as: null })).status, 401);
  assert.equal((await a.call('/api/overview', { as: token({ ...at, aud: 'other' }) })).status, 401);
  assert.equal((await a.call('/api/overview', { as: token({ ...at, key: 'kmk_other' }) })).status, 401);
  assert.equal((await a.call('/api/overview', { as: token({ now: NOW - 300000 }) })).status, 401, 'expired');
  const p = token(at).split('.'), body = JSON.parse(Buffer.from(p[1], 'base64url')); body.sub = 'blake';
  assert.equal((await a.call('/api/overview', { as: `${p[0]}.${Buffer.from(JSON.stringify(body)).toString('base64url')}.${p[2]}` })).status, 401, 'tampered sub');
  assert.equal((await a.call('/api/overview', { as: token(at) })).status, 200);
  assert.equal((await a.call('/manifest.json', { as: null })).json.codename, 'Apple', 'manifest is open to KORA inside the network');
});

test('people are kept apart, and a forged header or query changes nothing', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const dana = token({ sub: 'dana', now: NOW }), blake = token({ sub: 'blake', now: NOW });
  assert.equal((await a.call('/api/records', { as: dana, method: 'POST', body: W(82, '2026-12-01') })).status, 201);
  assert.equal((await a.call('/api/records?sub=dana', { as: blake, headers: { 'x-user': 'dana', 'x-kora-sub': 'dana' } })).json.records.length, 0);
  assert.equal((await a.call('/api/records', { as: dana })).json.records.length, 1);
  const id = (await a.call('/api/records', { as: dana })).json.records[0].id;
  assert.equal((await a.call(`/api/records/${id}`, { as: blake, method: 'DELETE', body: {} })).status, 404, 'Blake can’t delete Dana’s record');
  assert.equal((await a.call(`/api/records/${id}`, { as: dana, method: 'DELETE', body: {} })).status, 200);
});

test('manual entry validates, de-duplicates and shows up in the overview', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const as = token({ now: NOW });
  assert.equal((await a.call('/api/records', { as, method: 'POST', body: { kind: 'weight', values: { kg: 5 } } })).status, 400);
  assert.equal((await a.call('/api/records', { as, method: 'POST', body: W(82, '2026-12-01') })).status, 201);
  assert.equal((await a.call('/api/records', { as, method: 'POST', body: W(82.5, '2026-12-01') })).status, 409, 'same time');
  await a.call('/api/profile', { as, method: 'PUT', body: { units: 'lb', height_cm: 180 } });
  const o = (await a.call('/api/overview', { as })).json;
  assert.equal(o.summary.kinds.weight.latest.values.kg, 82); assert.equal(o.profile.units, 'lb'); assert.ok(o.summary.estimates.bmi);
  assert.equal((await a.call('/api/profile', { as, method: 'PUT', body: { units: 'stone' } })).status, 400);
  assert.equal((await a.call('/api/profile', { as, method: 'PUT', body: { height_cm: 20 } })).status, 400);
});

test('API changes need JSON, so a cross-site form can’t make them', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const r = await fetch(`${a.base}/api/records`, { method: 'POST', headers: { 'x-kora-assertion': token({ now: NOW }), 'content-type': 'application/x-www-form-urlencoded' }, body: 'kind=weight' });
  assert.equal(r.status, 415);
});

test('csv import: nothing saved until confirm, repeats skipped, a preview belongs to its owner', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const dana = token({ sub: 'dana', now: NOW }), blake = token({ sub: 'blake', now: NOW });
  const csv = 'Time,Weight(kg),Body Fat(%)\n2026-11-30 07:10,82.4,21.3\n2026-11-29 07:10,82.9,21.5\nbad,1,2\n';
  const pv = (await a.call('/api/import/preview', { as: dana, method: 'POST', body: { csv, tzOffsetMin: 0 } })).json;
  assert.equal(pv.totals.new, 4); assert.equal(pv.totals.problems, 1); assert.equal(pv.sample.length, 4);
  assert.equal((await a.call('/api/records', { as: dana })).json.records.length, 0, 'preview saves nothing');
  assert.equal((await a.call('/api/import/confirm', { as: blake, method: 'POST', body: { token: pv.token } })).status, 404, 'Blake can’t confirm Dana’s preview');
  assert.equal((await a.call('/api/import/confirm', { as: dana, method: 'POST', body: { token: pv.token } })).json.added, 4);
  assert.equal((await a.call('/api/import/confirm', { as: dana, method: 'POST', body: { token: pv.token } })).status, 404, 'a preview can be used once');
  const again = (await a.call('/api/import/preview', { as: dana, method: 'POST', body: { csv, tzOffsetMin: 0 } })).json;
  assert.equal(again.totals.new, 0); assert.equal(again.totals.duplicates, 4, 're-importing the same file adds nothing');
  assert.equal((await a.call('/api/import/preview', { as: dana, method: 'POST', body: { csv: 'nothing useful' } })).status, 400);
});

test('csv preview expires', async t => {
  let clock = NOW; const a = await boot({ now: () => clock }); t.after(a.close);
  const as = () => token({ now: clock });
  const pv = (await a.call('/api/import/preview', { as: as(), method: 'POST', body: { csv: 'Date,Weight(kg)\n2026-11-30,80\n' } })).json;
  clock += 16 * 60000;
  assert.equal((await a.call('/api/import/confirm', { as: as(), method: 'POST', body: { token: pv.token } })).status, 404);
});

test('tools: scope and agent are required, the agent sees only the token’s person', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const ag = (sub, scopes) => token({ sub, now: NOW, agent: 'verdant-agent', scopes });
  const run = (tok, tool, args = {}) => a.call(`/tools/${tool}`, { as: tok, method: 'POST', body: { args } });
  assert.equal((await run(token({ now: NOW }), 'get_summary')).status, 403, 'no agent in the token');
  assert.equal((await run(ag('dana', []), 'get_summary')).status, 403, 'no scope agreed');
  assert.equal((await run(ag('dana', ['health:read']), 'add_record', { kind: 'weight', values: { kg: 80 } })).status, 403, 'read scope can’t write');
  assert.equal((await run(ag('dana', ['health:write']), 'add_record', { kind: 'weight', day: '2026-12-01', values: { kg: 80 } })).json.added, 1);
  assert.equal((await run(ag('dana', ['health:write']), 'add_record', { kind: 'weight', values: { kg: 900 } })).status, 400);
  const mine = (await run(ag('dana', ['health:read']), 'get_summary')).json;
  assert.equal(mine.kinds.weight.latest.values.kg, 80); assert.match(mine.note, /not medicine/);
  assert.deepEqual((await run(ag('blake', ['health:read']), 'get_summary')).json.kinds, {}, 'Blake’s agent sees nothing of Dana’s');
  assert.equal((await run(ag('dana', ['health:read']), 'list_records', { days: 30 })).json.records[0].source, 'agent');
  assert.equal((await run(ag('dana', ['health:read']), 'nope')).status, 404);
});

test('export, audit and delete-my-data', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const dana = token({ sub: 'dana', now: NOW }), blake = token({ sub: 'blake', now: NOW });
  await a.call('/api/records', { as: dana, method: 'POST', body: W(82, '2026-12-01') });
  await a.call('/api/records', { as: blake, method: 'POST', body: W(70, '2026-12-01') });
  const ex = await a.call('/api/export', { as: dana });
  assert.match(ex.headers.get('content-disposition'), /attachment/); assert.equal(ex.json.records.length, 1); assert.doesNotMatch(ex.text, /\b70\b/);
  assert.equal((await a.call('/api/me', { as: dana, method: 'DELETE', body: {} })).status, 400, 'needs the typed confirmation');
  assert.equal((await a.call('/api/me', { as: dana, method: 'DELETE', body: { confirm: 'delete my data' } })).json.deleted, 1);
  assert.equal((await a.call('/api/records', { as: dana })).json.records.length, 0);
  assert.equal((await a.call('/api/records', { as: blake })).json.records.length, 1, 'Blake’s data is untouched');
  const log = (await a.call('/api/audit', { as: dana })).json.entries;
  assert.deepEqual(log.map(e => e.action), ['wipe']);
  assert.ok(log.every(e => !/82/.test(JSON.stringify(e))), 'the audit log never holds values');
});

test('the page: served with its prefix, a strict policy, and nothing without a token', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const page = await a.call('/', { as: token({ now: NOW }), headers: { 'x-forwarded-prefix': '/m/verdant' } });
  assert.match(page.text, /href="\/m\/verdant\/app\.css"/); assert.match(page.text, /not medicine/);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  const evil = await a.call('/', { as: token({ now: NOW }), headers: { 'x-forwarded-prefix': '"><script>x</script>' } });
  assert.doesNotMatch(evil.text, /<script>x/, 'the prefix is cleaned');
  assert.equal((await a.call('/', { as: null })).status, 401); assert.equal((await a.call('/app.js', { as: null })).status, 401);
  assert.equal((await a.call('/app.js', { as: token({ now: NOW }) })).status, 200);
});

test('source priority: what you typed beats your file, which beats what an agent relayed', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const as = token({ now: NOW }), ag = token({ now: NOW, agent: 'h', scopes: ['health:write', 'health:read'] });
  const agentAdd = kg => a.call('/tools/add_record', { as: ag, method: 'POST', body: { args: { kind: 'weight', day: '2026-12-01', values: { kg } } } });
  const csv = 'Date,Weight(kg)\n2026-12-01,81\n', day = '2026-12-01';
  // the agent relays 80 for the day; a file with 81 would replace it
  assert.equal((await a.call('/api/records', { as, method: 'POST', body: { kind: 'weight', ts: `${day}T12:00:00Z`, values: { kg: 80 } } })).status, 201);
  await a.call('/api/me', { as, method: 'DELETE', body: { confirm: 'delete my data' } });
  assert.equal((await agentAdd(80)).json.added, 1);
  const pv = (await a.call('/api/import/preview', { as, method: 'POST', body: { csv, tzOffsetMin: 0 } })).json;
  assert.equal(pv.totals.replaces, 1); assert.equal(pv.totals.new, 0);
  assert.equal((await a.call('/api/import/confirm', { as, method: 'POST', body: { token: pv.token } })).json.replaced, 1);
  let recs = (await a.call('/api/records', { as })).json.records; assert.deepEqual([recs.length, recs[0].source, recs[0].values.kg], [1, 'csv', 81]);
  assert.equal((await agentAdd(79)).json.duplicate, true, 'an agent never overwrites'); // same minute as the file's noon reading
  const typed = await a.call('/api/records', { as, method: 'POST', body: { kind: 'weight', ts: '2026-12-01T12:00:00Z', values: { kg: 82 } } });
  assert.equal(typed.status, 201); assert.equal(typed.json.replaced, true);
  const again = (await a.call('/api/import/preview', { as, method: 'POST', body: { csv, tzOffsetMin: 0 } })).json;
  assert.equal(again.totals.duplicates, 1, 'a file can’t overwrite what you typed'); recs = (await a.call('/api/records', { as })).json.records; assert.equal(recs[0].values.kg, 82);
});

test('profile: validated fields, cleared with null, and only the summary’s person block reaches the agent', async t => {
  const a = await boot({ now: () => NOW, requireNotice: true }); t.after(a.close);
  const as = token({ now: NOW }), put = body => a.call('/api/profile', { as, method: 'PUT', body });
  assert.equal((await put({ notice: false })).status, 400, 'the notice can only be accepted, not un-accepted');
  assert.equal((await a.call('/tools/get_summary', { as: token({ now: NOW, agent: 'h', scopes: ['health:read'] }), method: 'POST', body: { args: {} } })).status, 403, 'agent tools stay shut until the notice is accepted');
  assert.equal((await put({ notice: true })).json.profile.notice_at, new Date(NOW).toISOString());
  assert.equal((await put({ birth_year: 1850 })).status, 400); assert.equal((await put({ birth_year: 1985.5 })).status, 400);
  assert.equal((await put({ sex: 'robot' })).status, 400); assert.equal((await put({ persona: 'both' })).status, 400); assert.equal((await put({ cloud_analysis: 'yes' })).status, 400);
  const ok = (await put({ birth_year: 1985, sex: 'male', persona: 'female', height_cm: 180, cloud_analysis: true })).json.profile;
  assert.deepEqual(ok, { units: 'kg', system: 'metric', height_cm: 180, birth_year: 1985, sex: 'male', goal_kg: null, goal_start_kg: null, persona: 'female', sync_on: false, sync_checked_at: null, sync_last: null, cloud_analysis: true, notice_at: new Date(NOW).toISOString() });
  const sum = (await a.call('/tools/get_summary', { as: token({ now: NOW, agent: 'h', scopes: ['health:read'] }), method: 'POST', body: { args: {} } })).json;
  assert.deepEqual(sum.person, { units: 'kg', height_cm: 180, age: 41, sex: 'male' }, 'no persona or cloud setting in what the agent reads');
  assert.equal((await put({ sex: null, birth_year: null })).json.profile.sex, null);
  assert.equal((await put({})).json.profile.height_cm, 180, 'unmentioned fields are left alone');
});

test('the manifest offers switch words KORA can use to open Rootwell by voice', async () => {
  const { manifestFor } = await import('../src/app.js');
  const m = manifestFor('verdant');
  assert.ok(m.switchWords.includes('talk about my health') && m.switchWords.includes('review my health data'));
  assert.ok(m.switchWords.length <= 12 && m.switchWords.every(w => /^[\p{L}\p{N}][\p{L}\p{N} '\-]{1,58}$/u.test(w)));
});

test('1.1: body measurements are validated and summarised, and the unit system switches weight units', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const as = token({ now: NOW }), post = body => a.call('/api/records', { as, method: 'POST', body });
  assert.equal((await post({ kind: 'measure', values: { waist_cm: 5 } })).status, 400, 'out-of-range waist is refused');
  assert.equal((await post({ kind: 'measure', values: { belly: 90 } })).status, 400, 'unknown field is refused');
  assert.equal((await post({ kind: 'measure', ts: new Date(NOW - 1000).toISOString(), values: { waist_cm: 101.5, hip_cm: 110 } })).status, 201);
  const put = body => a.call('/api/profile', { as, method: 'PUT', body });
  assert.equal((await put({ system: 'nope' })).status, 400);
  assert.equal((await put({ system: 'imperial', height_cm: 180 })).json.profile.units, 'lb');
  assert.equal((await put({ system: 'metric' })).json.profile.system, 'metric');
  const o = (await a.call('/api/overview', { as })).json;
  assert.equal(o.summary.kinds.measure.metrics.waist_cm.latest, 101.5);
  assert.equal(o.summary.estimates.waist_to_height.value, 0.56);
});

test('1.1: records from the phone preview first, are validated, and rank like a file import', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const as = token({ now: NOW }), post = (p, body) => a.call(p, { as, method: 'POST', body });
  const iso = NOW - 3600000;
  assert.equal((await post('/api/import/device', { records: [] })).status, 400);
  const pv = await post('/api/import/device', { records: [{ kind: 'weight', ts: iso, values: { kg: 90.2 } }, { kind: 'weight', ts: iso, values: { kg: 90.2 } }, { kind: 'weight', ts: iso + 1, values: { kg: 5 } }, { kind: 'activity', day: '2026-12-01', values: { steps: 8123 } }] });
  assert.equal(pv.status, 200); assert.equal(pv.json.totals.new, 2); assert.equal(pv.json.totals.problems, 1);
  assert.equal((await a.call('/api/records?kind=weight', { as })).json.records.length, 0, 'nothing is saved until confirmed');
  assert.equal((await post('/api/import/confirm', { token: pv.json.token })).json.added, 2);
  const rec = (await a.call('/api/records?kind=weight', { as })).json.records;
  assert.equal(rec[0].source, 'health_connect');
  await post('/api/records', { kind: 'weight', ts: iso, values: { kg: 91 } });   // a typed entry outranks the phone
  const again = await post('/api/import/device', { records: [{ kind: 'weight', ts: iso, values: { kg: 90.2 } }] });
  assert.equal(again.json.totals.new + again.json.totals.replaces, 0);
});

test('1.2: goal weight is validated, starts from the weight on the day it is set, and shows in the summary', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const as = token({ now: NOW }), put = body => a.call('/api/profile', { as, method: 'PUT', body }), post = body => a.call('/api/records', { as, method: 'POST', body });
  assert.equal((await put({ goal_kg: 10 })).status, 400); assert.equal((await put({ goal_kg: 400 })).status, 400); assert.equal((await put({ goal_kg: 'x' })).status, 400);
  assert.equal((await post({ kind: 'weight', ts: new Date(NOW - 86400000).toISOString(), values: { kg: 100 } })).status, 201);
  const set = (await put({ goal_kg: 90, height_cm: 180 })).json.profile;
  assert.equal(set.goal_kg, 90); assert.equal(set.goal_start_kg, 100, 'starting point is the latest weight when the goal was set');
  assert.equal((await post({ kind: 'weight', ts: new Date(NOW - 1000).toISOString(), values: { kg: 95 } })).status, 201);
  assert.equal((await put({ goal_kg: 90 })).json.profile.goal_start_kg, 100, 'saving the same goal again keeps the start');
  const sum = (await a.call('/tools/get_summary', { as: token({ now: NOW, agent: 'h', scopes: ['health:read'] }), method: 'POST', body: { args: {} } })).json;
  assert.deepEqual({ ...sum.estimates.goal, note: undefined }, { goal_kg: 90, start_kg: 100, remaining_kg: -5, direction: 'lose', percent: 50, note: undefined });
  assert.equal((await put({ goal_kg: null })).json.profile.goal_start_kg, null, 'clearing the goal clears its start');
});

test('1.2: waist-to-hip is estimated when both are measured', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const as = token({ now: NOW });
  await a.call('/api/records', { as, method: 'POST', body: { kind: 'measure', ts: new Date(NOW - 1000).toISOString(), values: { waist_cm: 90, hip_cm: 100 } } });
  const o = (await a.call('/api/overview', { as })).json;
  assert.equal(o.summary.estimates.waist_to_hip.value, 0.9);
});

test('1.2: lab results are validated, kept in US units, one set per day, and summarised', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const as = token({ now: NOW });
  const post = body => a.call('/api/records', { as, method: 'POST', body });
  assert.equal((await post({ kind: 'lab', day: '2026-11-20', values: { ldl: 112, hdl: 55, a1c: 5.4, glucose: 92 } })).status, 201);
  assert.equal((await post({ kind: 'lab', day: '2026-11-20', values: { ldl: 100, hdl: 50, a1c: 5.5, glucose: 90 } })).status, 409, 'the same tests on the same day are not saved twice');
  assert.equal((await post({ kind: 'lab', day: '2026-11-20', values: { tsh: 2.1 } })).status, 201, 'another panel the same day is kept');
  assert.equal((await post({ kind: 'lab', day: '2026-12-01', values: { a1c: 25 } })).status, 400, 'out of range is refused');
  assert.equal((await post({ kind: 'lab', day: '2026-12-01', values: { weight: 80 } })).status, 400, 'not a lab field');
  assert.equal((await post({ kind: 'lab', day: '2026-12-01', values: { ldl: 95, a1c: 5.3 } })).status, 201);
  const s = (await a.call('/api/overview', { as })).json.summary.kinds.lab;
  assert.equal(s.metrics.ldl.latest, 95); assert.equal(s.metrics.a1c.latest, 5.3); assert.equal(s.metrics.hdl.latest, 55, 'each test keeps its own latest');
});

test('1.2: lab columns are recognised in a file, and mmol/L is converted to mg/dL', async () => {
  const m = mapCsv('Date,LDL Cholesterol (mmol/L),HDL (mg/dL),Triglycerides,HbA1c,Fasting Glucose (mmol/L),Vitamin D (nmol/L),TSH\n2026-11-20,3.0,55,140,5.6,5.0,75,2.1\n', { now: NOW });
  assert.equal(m.problems.length, 0); assert.equal(m.items.length, 1);
  const v = m.items[0].values; assert.equal(m.items[0].kind, 'lab');
  assert.equal(v.ldl, 116); assert.equal(v.hdl, 55); assert.equal(v.triglycerides, 140); assert.equal(v.a1c, 5.6);
  assert.equal(v.glucose, 90); assert.equal(v.vit_d, 30); assert.equal(v.tsh, 2.1);
});

test('1.2: a lab report PDF is previewed, keeps only results, ranges and the date, and a repeat adds nothing', async t => {
  const { readFileSync } = await import('node:fs');
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const as = token({ now: NOW }), pdf = readFileSync(new URL('./fixtures/lab-sample.pdf', import.meta.url)).toString('base64');
  const pv = (await a.call('/api/import/lab-pdf', { as, method: 'POST', body: { pdf } })).json;
  assert.equal(pv.day, '2026-03-05'); assert.equal(pv.fasting, true); assert.equal(pv.results.length, 5); assert.deepEqual(pv.skipped, ['SOMETHING ODD']);
  const ldl = pv.results.find(r => r.key === 'ldl'); assert.equal(ldl.value, 128); assert.deepEqual(ldl.ref, [null, 100, 1]); assert.equal(ldl.flag, 'H');
  assert.equal((await a.call('/api/records?kind=lab', { as })).json.records.length, 0, 'nothing saved until confirmed');
  assert.equal((await a.call('/api/import/confirm', { as, method: 'POST', body: { token: pv.token } })).json.added, 1);
  const rec = (await a.call('/api/records?kind=lab&days=3650', { as })).json.records[0];
  assert.equal(rec.source, 'pdf'); assert.equal(rec.values.hdl, 62); assert.deepEqual(rec.values.ref.hdl, [50, null, 0]);
  assert.ok(!JSON.stringify(rec).includes('TEST,PERSON') && !JSON.stringify(rec).includes('1980'), 'no identity from the report is kept');
  const again = (await a.call('/api/import/lab-pdf', { as, method: 'POST', body: { pdf } })).json; assert.equal(again.duplicate, true);
  assert.equal((await a.call('/api/import/lab-pdf', { as, method: 'POST', body: { pdf: Buffer.from('not a pdf at all'.repeat(20)).toString('base64') } })).status, 400);
  assert.equal((await a.call('/api/labs/catalog', { as })).json.tests.find(x => x.key === 'alt').unit, 'U/L');
});

test('1.2: lab analysis compares each test with the lab’s own range and with the report before it', async t => {
  const a = await boot({ now: () => NOW }); t.after(a.close);
  const as = token({ now: NOW }), post = body => a.call('/api/records', { as, method: 'POST', body });
  await post({ kind: 'lab', day: '2026-05-01', values: { ldl: 150, hdl: 45, a1c: 6.2 }, ref: { ldl: [null, 100, 1], hdl: [40, null, 0], a1c: [null, 5.7, 1] } });
  await post({ kind: 'lab', day: '2026-11-13', values: { ldl: 120, hdl: 39, a1c: 5.6, tsh: 2 }, ref: { ldl: [null, 100, 1], hdl: [40, null, 0], a1c: [null, 5.7, 1] } });
  const { analysis, questions } = (await a.call('/api/labs/analysis', { as })).json, by = k => analysis.outside.find(x => x.key === k);
  assert.deepEqual(analysis.outside.map(x => x.key).sort(), ['hdl', 'ldl']); assert.equal(by('ldl').status, 'above'); assert.equal(by('hdl').status, 'below');
  assert.equal(by('ldl').change, -30); assert.equal(by('ldl').toward, 'toward the range'); assert.equal(by('hdl').toward, 'away from the range');
  assert.equal(analysis.moved.find(x => x.key === 'a1c').toward, 'back into the range'); assert.equal(analysis.withRange, 3); assert.equal(analysis.tested, 4);
  assert.ok(questions.some(q => /HDL cholesterol was 39/.test(q))); assert.ok(!questions.some(q => /diagnos/i.test(q)));
  const ov = (await a.call('/api/overview', { as })).json; assert.equal(ov.summary.labs.outside.length, 2);
});

test('1.2.1: scheduled sync is off until switched on, only adds, and the last sync can be undone for 24 hours', async t => {
  let clock = NOW; const a = await boot({ now: () => clock }); t.after(a.close);
  const call = (path, body, method = 'POST') => { const as = token({ now: clock }); return a.call(path, method === 'GET' ? { as } : { as, method, body }); };
  const recs = [{ kind: 'weight', ts: '2026-12-01T12:00:00Z', values: { kg: 80 } }, { kind: 'activity', day: '2026-12-01', values: { steps: 5000 } }];
  assert.equal((await call('/api/sync/device', { records: recs })).status, 403, 'off by default');
  assert.equal((await call('/api/profile', { sync_on: true }, 'PUT')).status, 200);
  assert.equal((await call('/api/sync/device', { records: recs })).json.added, 2);
  assert.equal((await call('/api/sync/device', { records: recs })).json.added, 0, 'a repeat adds nothing');
  await call('/api/records', { kind: 'weight', ts: '2026-12-02T12:00:00Z', values: { kg: 79 } });
  assert.equal((await call('/api/sync/device', { records: [{ kind: 'weight', ts: '2026-12-02T12:00:00Z', values: { kg: 90 } }] })).json.added, 0, 'never replaces what is already held');
  const st = (await call('/api/sync', null, 'GET')).json; assert.equal(st.on, true); assert.equal(st.last.count, 2); assert.equal(st.last.can_undo, true); assert.equal(st.last.records.length, 2);
  assert.equal((await call('/api/sync/undo', {})).json.removed, 2);
  assert.equal((await call('/api/records?kind=weight&days=30', null, 'GET')).json.records.length, 1, 'only the hand-typed weight is left');
  assert.equal((await call('/api/sync/undo', {})).status, 404);
  await call('/api/sync/device', { records: recs }); clock += 25 * 3600e3;
  assert.equal((await call('/api/sync/undo', {})).status, 410, 'too late after 24 hours');
  assert.equal((await call('/api/profile', { sync_on: false }, 'PUT')).status, 200); assert.equal((await call('/api/sync/device', { records: recs })).status, 403);
});

test('people see Rootwell, and everything stored or connected keeps the id verdant', async () => {
  const { manifestFor } = await import('../src/app.js'), { readFileSync } = await import('node:fs');
  const m = manifestFor('verdant'); assert.equal(m.name, 'Rootwell'); assert.equal(m.id, 'verdant');
  for (const w of ['open root well', 'open verdant']) assert.ok(m.switchWords.includes(w), w);      // two words is how speech is often heard; the old name still works
  assert.doesNotMatch(JSON.stringify({ ...m, id: '', switchWords: [] }), /verdant/i);
  for (const f of ['index.html', 'app.js']) assert.doesNotMatch(readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8'), /verdant/i, f);
});
