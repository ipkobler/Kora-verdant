import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { personKey, seal, open, parseKey, loadMasterKey } from '../src/crypto.js';
import { normalize } from '../src/metrics.js';
import { mapCsv } from '../src/csv.js';
import { summarize } from '../src/summary.js';
import { Store } from '../src/store.js';

const NOW = Date.parse('2026-12-02T12:00:00Z');

test('sealed values open only for the same person and kind', () => {
  const m = crypto.randomBytes(32), a = personKey(m, 'dana'), b = personKey(m, 'blake');
  const s = seal(a, { kg: 80 }, 'dana|weight');
  assert.deepEqual(open(a, s, 'dana|weight'), { kg: 80 });
  assert.throws(() => open(b, s, 'dana|weight'), 'another person’s key');
  assert.throws(() => open(a, s, 'dana|body'), 'another kind');
  assert.throws(() => open(a, s.slice(0, -3) + 'AAA', 'dana|weight'), 'tampered');
  assert.doesNotMatch(s, /80/);
});
test('keys: env wins, a file key is made once and kept, bad lengths are refused', () => {
  const k = crypto.randomBytes(32);
  assert.deepEqual(loadMasterKey({ env: { VERDANT_DATA_KEY: k.toString('hex') }, dir: '/nonexistent' }).key, k);
  assert.deepEqual(parseKey(k.toString('base64')), k);
  assert.throws(() => parseKey('abcd'));
  const dir = mkdtempSync(join(tmpdir(), 'vk-')), one = loadMasterKey({ env: {}, dir }), two = loadMasterKey({ env: {}, dir });
  assert.equal(one.where, 'file'); assert.deepEqual(one.key, two.key);
});

test('metrics: ranges, units, future dates, daily and timed keys', () => {
  const ok = normalize({ kind: 'weight', ts: '2026-12-01T07:10:00Z', values: { kg: '82.456' } }, NOW);
  assert.equal(ok.item.values.kg, 82.46); assert.equal(ok.item.dkey, 'weight|2026-12-01T07:10');
  assert.equal(normalize({ kind: 'weight', values: { kg: 5 } }, NOW).ok, false);
  assert.equal(normalize({ kind: 'weight', values: { kg: 'abc' } }, NOW).ok, false);
  assert.equal(normalize({ kind: 'weight', values: { kg: 80, bogus: 1 } }, NOW).ok, false);
  assert.equal(normalize({ kind: 'weight', ts: '2030-01-01', values: { kg: 80 } }, NOW).ok, false, 'future');
  assert.equal(normalize({ kind: 'nope', values: { kg: 80 } }, NOW).ok, false);
  assert.equal(normalize({ kind: 'sleep', day: '2026-12-01', values: { minutes: 450, deep_minutes: 300, rem_minutes: 200 } }, NOW).ok, false, 'stages exceed the night');
  assert.equal(normalize({ kind: 'sleep', day: '2026-12-01', values: { minutes: 450 } }, NOW).item.dkey, 'sleep|2026-12-01');
  assert.equal(normalize({ kind: 'heart', values: { bpm: 60 }, context: 'bad' }, NOW).ok, false);
  assert.equal(normalize({ kind: 'body', values: {} }, NOW).ok, false, 'nothing to record');
});

test('csv: columns guessed, units and date order handled, bad rows reported', () => {
  const m = mapCsv('Time,Weight(kg),Body Fat(%),Muscle(kg),BMI\n2026-11-30 07:10,82.4,21.3,35.1,24\n2026-11-29 07:00,82.9,x,,\nnot a date,80,20,,\n', { now: NOW });
  assert.equal(m.items.length, 3); assert.deepEqual(m.unmapped, ['BMI']);
  assert.equal(m.problems.length, 2);
  const lb = mapCsv('Date;Weight (lb);Body fat\n29/11/2026 07:00;180,5;22\n', { now: NOW });
  assert.equal(lb.dateOrder, 'dmy'); assert.equal(lb.items[0].values.kg, 81.87); assert.equal(lb.items[0].day, '2026-11-29');
  assert.match(mapCsv('Date,Weight(kg)\n2026-11-30,80\n2026-11-30,80\n', { now: NOW }).problems[0].reason, /Repeats/, 'a repeated row in one file is reported, not saved twice');
  assert.match(mapCsv('a,b\n1,2\n').error, /date column/);
  assert.match(mapCsv('Date,Colour\n2026-01-01,red\n').error, /weight or body/);
  const tz = mapCsv('Time,Weight(kg)\n2026-11-30 07:00,80\n', { now: NOW, tzOffsetMin: 300 });
  assert.equal(tz.items[0].ts, '2026-11-30T12:00:00.000Z', 'local 07:00 at UTC-5');
});

test('store: values are not readable in the database file, duplicates are skipped, people are apart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vs-')), s = new Store({ dir, master: crypto.randomBytes(32) });
  const it = normalize({ kind: 'weight', ts: '2026-12-01T07:10:00Z', values: { kg: 81.234 } }, NOW).item;
  assert.deepEqual([s.addMany('dana', [it], 'manual').added, s.addMany('dana', [it], 'csv').duplicates], [1, 1]);
  assert.equal(s.addMany('blake', [it], 'manual').added, 1, 'same time, different person, no clash');
  assert.equal(s.list('dana').length, 1); assert.equal(s.list('dana')[0].values.kg, 81.23);
  s.close();
  assert.doesNotMatch(readFileSync(join(dir, 'verdant.db')).toString('latin1') + (() => { try { return readFileSync(join(dir, 'verdant.db-wal')).toString('latin1'); } catch { return ''; } })(), /81\.23/, 'sealed on disk');
});

test('summary: averages, change, resting-only heart rate, labelled BMI estimate', () => {
  const recs = [];
  for (let i = 0; i < 10; i++) recs.push({ kind: 'weight', ts: new Date(NOW - i * 86400000).toISOString(), source: 'manual', values: { kg: 80 + i * 0.1 } });
  recs.push({ kind: 'heart', ts: new Date(NOW).toISOString(), source: 'manual', values: { bpm: 150, context: 'active' } }, { kind: 'heart', ts: new Date(NOW - 1000).toISOString(), source: 'manual', values: { bpm: 58, context: 'resting' } });
  const s = summarize(recs, { now: NOW, profile: { height_cm: 180 } });
  assert.equal(s.kinds.weight.metrics.kg.latest, 80); assert.equal(s.kinds.weight.metrics.kg.change30, -0.9);
  assert.equal(s.kinds.heart.metrics.bpm.avg30, 58);
  assert.equal(s.estimates.bmi.value, 24.7); assert.match(s.estimates.bmi.note, /Estimate/);
  assert.match(s.note, /not medicine/);
});

import { readFileSync as _rf } from 'node:fs';
import { xlsxToCsv } from '../src/xlsx.js';
import { mapCsv as _map } from '../src/csv.js';
test('an Arboleaf .xlsx export is read like a CSV, with "- -" placeholders skipped', () => {
  const csv = xlsxToCsv(_rf(new URL('./fixtures/arboleaf-sample.xlsx', import.meta.url)));
  const m = _map(csv, { tzOffsetMin: 300, now: Date.parse('2026-12-02') });
  assert.equal(m.unit, 'lb'); assert.equal(m.rows, 3); assert.deepEqual(m.problems.map(x => x.reason), ['Repeats an earlier row in this file.']);   // the second weighing a few seconds apart
  assert.ok(m.items.some(i => i.kind === 'weight') && m.items.some(i => i.kind === 'body'));
  assert.deepEqual(Object.keys(m.mapping).sort(), ['body.bmr_kcal', 'body.body_age', 'body.bone_kg', 'body.fat_pct', 'body.muscle_kg', 'body.protein_pct', 'body.visceral', 'body.water_pct', 'weight.kg']);
});
test('a file that is not an .xlsx is refused without crashing', () => {
  assert.throws(() => xlsxToCsv(Buffer.from('not a zip at all')), /Excel/);
});
