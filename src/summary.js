// A summary an agent (or the Overview page) can read. Averages and changes are plain arithmetic over what was recorded;
// anything worked out rather than measured is labelled as an estimate.
import { LB_PER_KG } from './metrics.js';
export const DISCLAIMER = 'Wellness support, not medicine. Nothing here is a diagnosis. Estimates are labelled as estimates.';

const MAIN = { weight: ['kg'], body: ['fat_pct', 'water_pct', 'muscle_kg'], measure: ['waist_cm', 'hip_cm'], sleep: ['minutes'], heart: ['bpm'], activity: ['steps', 'active_minutes'], lab: ['total_chol', 'ldl', 'hdl', 'triglycerides', 'a1c', 'glucose', 'vit_d', 'tsh', 'egfr', 'crp'] };
const avg = a => (a.length ? Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 100) / 100 : null);
const DAYMS = 86400000;

/** records: newest first, from Store.list. */
export function summarize(records, { now = Date.now(), profile = {}, units } = {}) {
  const by = {}; for (const r of records) (by[r.kind] ||= []).push(r);
  const out = {};
  for (const [kind, fields] of Object.entries(MAIN)) {
    const rs = by[kind]; if (!rs?.length) continue;
    const entry = { count: rs.length, latest: { ts: rs[0].ts, source: rs[0].source, values: rs[0].values }, metrics: {} };
    for (const f of fields) {
      const pool = (kind === 'heart' && f === 'bpm' ? rs.filter(r => r.values.context === 'resting') : rs).filter(r => typeof r.values[f] === 'number');
      if (!pool.length) continue;
      const inWin = d => pool.filter(r => Date.parse(r.ts) >= now - d * DAYMS).map(r => r.values[f]);
      const w30 = pool.filter(r => Date.parse(r.ts) >= now - 30 * DAYMS);
      entry.metrics[f] = { latest: pool[0].values[f], avg7: avg(inWin(7)), avg30: avg(inWin(30)), n30: w30.length, change30: w30.length > 1 ? Math.round((w30[0].values[f] - w30.at(-1).values[f]) * 100) / 100 : null };
      if (kind === 'heart') entry.metrics[f].basis = 'resting readings only';
    }
    out[kind] = entry;
  }
  const estimates = {};
  const kg = out.weight?.latest.values.kg;
  if (kg && profile.height_cm > 100 && profile.height_cm < 250) estimates.bmi = { value: Math.round((kg / (profile.height_cm / 100) ** 2) * 10) / 10, note: 'Estimate from your latest weight and height. A rough screening number, not a measure of health.' };
  const waist = out.measure?.metrics.waist_cm?.latest;
  if (waist && profile.height_cm > 100 && profile.height_cm < 250) estimates.waist_to_height = { value: Math.round((waist / profile.height_cm) * 100) / 100, note: 'Estimate: waist divided by height. A rough screening number, not a diagnosis.' };
  const hip = out.measure?.metrics.hip_cm?.latest;
  if (waist && hip) estimates.waist_to_hip = { value: Math.round((waist / hip) * 100) / 100, note: 'Estimate: waist divided by hips. A rough screening number, not a diagnosis.' };
  if (kg && profile.goal_kg) {
    const start = profile.goal_start_kg ?? null, remaining = Math.round((profile.goal_kg - kg) * 10) / 10;
    const total = start != null ? profile.goal_kg - start : null;
    estimates.goal = { goal_kg: profile.goal_kg, start_kg: start, remaining_kg: remaining, direction: remaining === 0 ? 'reached' : remaining < 0 ? 'lose' : 'gain',
      percent: total ? Math.max(0, Math.min(100, Math.round(((kg - start) / total) * 100))) : null, note: 'Your own target. Progress is measured from the weight on the day you set it.' };
  }
  const person = { units: units || profile.units || 'kg', ...(profile.height_cm ? { height_cm: profile.height_cm } : {}), ...(profile.birth_year ? { age: new Date(now).getUTCFullYear() - profile.birth_year } : {}), ...(profile.sex ? { sex: profile.sex } : {}) };
  return { asOf: new Date(now).toISOString(), person, weightLb: kg ? Math.round(kg * LB_PER_KG * 10) / 10 : undefined, kinds: out, estimates, note: DISCLAIMER };
}
