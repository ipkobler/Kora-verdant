// The one write path's rules: what each kind of record may hold, and how a raw entry becomes a clean one.
// Weights are kept in kilograms; screens convert to the person's units. Lab values are kept in the units US labs print:
// cholesterol, LDL, HDL, triglycerides and glucose in mg/dL; A1C in %; vitamin D in ng/mL; TSH in mIU/L; eGFR in mL/min; hs-CRP in mg/L.
export const LB_PER_KG = 2.2046226218;
export const CM_PER_IN = 2.54;
import { LAB_FIELDS } from './labs.js';
const FUTURE_MS = 36 * 3600 * 1000, FLOOR = Date.UTC(2000, 0, 1);

export const KINDS = {
  weight:   { label: 'Weight', fields: { kg: [20, 400, 2] }, required: ['kg'], daily: false },
  body:     { label: 'Body composition', daily: false, fields: { fat_pct: [2, 70, 1], water_pct: [20, 80, 1], muscle_kg: [5, 150, 2], bone_kg: [0.5, 10, 2], protein_pct: [5, 40, 1], visceral: [1, 60, 0], bmr_kcal: [500, 5000, 0], body_age: [5, 120, 0] } },
  measure:  { label: 'Body measurements', daily: false, fields: { waist_cm: [30, 250, 1], hip_cm: [40, 250, 1], chest_cm: [40, 250, 1], neck_cm: [15, 80, 1], thigh_cm: [20, 150, 1], bicep_cm: [10, 80, 1] } },
  sleep:    { label: 'Sleep', daily: true, fields: { minutes: [0, 1440, 0], deep_minutes: [0, 1440, 0], rem_minutes: [0, 1440, 0] }, required: ['minutes'] },
  heart:    { label: 'Heart rate', daily: false, fields: { bpm: [25, 250, 0] }, required: ['bpm'], contexts: ['resting', 'active', 'other'] },
  lab:      { label: 'Lab results', daily: true, fields: LAB_FIELDS },
  activity: { label: 'Activity', daily: true, fields: { steps: [0, 100000, 0], active_minutes: [0, 1440, 0], calories: [0, 20000, 0] } },
};
export const SOURCES = ['manual', 'csv', 'pdf', 'health_connect', 'agent'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

/** raw: { kind, ts?, day?, values } -> { ok, item } or { ok:false, reason }. `now` is injectable for tests. */
export function normalize(raw, now = Date.now()) {
  const spec = KINDS[raw?.kind];
  if (!spec) return { ok: false, reason: 'Unknown kind of record.' };
  let t;
  if (raw.ts !== undefined && raw.ts !== null && raw.ts !== '') t = typeof raw.ts === 'number' ? raw.ts : Date.parse(raw.ts);
  else if (DAY.test(raw.day || '')) t = Date.parse(`${raw.day}T12:00:00Z`);
  else t = now;
  if (!Number.isFinite(t)) return { ok: false, reason: 'That date or time isn’t valid.' };
  if (t > now + FUTURE_MS) return { ok: false, reason: 'That date is in the future.' };
  if (t < FLOOR) return { ok: false, reason: 'That date is too long ago.' };
  const ts = new Date(t).toISOString();
  const day = DAY.test(raw.day || '') && !Number.isNaN(Date.parse(`${raw.day}T00:00:00Z`)) ? raw.day : ts.slice(0, 10);
  const values = {}, src = raw.values && typeof raw.values === 'object' ? raw.values : {};
  for (const k of Object.keys(src)) if (!(k in spec.fields)) return { ok: false, reason: `“${k}” isn’t a ${spec.label.toLowerCase()} field.` };
  for (const [k, [lo, hi, dp]] of Object.entries(spec.fields)) {
    if (src[k] === undefined || src[k] === null || src[k] === '') continue;
    const n = typeof src[k] === 'number' ? src[k] : Number(String(src[k]).trim());
    if (!Number.isFinite(n)) return { ok: false, reason: `${k} must be a number.` };
    if (n < lo || n > hi) return { ok: false, reason: `${k} should be between ${lo} and ${hi}.` };
    values[k] = round(n, dp);
  }
  for (const k of spec.required || []) if (!(k in values)) return { ok: false, reason: `${k} is required.` };
  if (!Object.keys(values).length) return { ok: false, reason: 'There is nothing to record.' };
  if (spec.fields.deep_minutes && (values.deep_minutes || 0) + (values.rem_minutes || 0) > values.minutes) return { ok: false, reason: 'Deep and REM sleep can’t add up to more than the night.' };
  let context;
  if (spec.contexts) { context = raw.context || 'other'; if (!spec.contexts.includes(context)) return { ok: false, reason: 'context must be resting, active or other.' }; }
  let ref;   // a lab result may carry the lab's own reference range: { test: [low, high, highIsExclusive] }
  if (raw.kind === 'lab' && raw.ref && typeof raw.ref === 'object') {
    ref = {};
    for (const [k, r] of Object.entries(raw.ref)) {
      if (!(k in values)) continue;
      if (!Array.isArray(r) || r.length !== 3 || !(r[0] === null || Number.isFinite(r[0])) || !(r[1] === null || Number.isFinite(r[1])) || (r[0] === null && r[1] === null)) return { ok: false, reason: `The range for ${k} isn’t valid.` };
      ref[k] = [r[0], r[1], r[2] ? 1 : 0];
    }
    if (!Object.keys(ref).length) ref = undefined;
  }
  const dkey = raw.kind === 'lab' ? `lab|${day}|${Object.keys(values).sort().join(',')}` : spec.daily ? `${raw.kind}|${day}` : raw.kind === 'heart' ? `heart|${context}|${ts.slice(0, 16)}` : `${raw.kind}|${ts.slice(0, 16)}`;
  return { ok: true, item: { kind: raw.kind, ts, day, values: context ? { ...values, context } : ref ? { ...values, ref } : values, dkey } };
}
