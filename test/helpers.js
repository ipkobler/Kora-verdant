import crypto from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.js';
import { createApp } from '../src/app.js';

export const KEY = 'kmk_test-key-for-verdant';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
export function token({ sub = 'dana', name = 'Dana', agent, scopes, aud = 'verdant', key = KEY, now = Date.now(), ttl = 60 } = {}) {
  const secret = crypto.createHmac('sha256', key).update('kora-module-assertion-v1').digest(), iat = Math.floor(now / 1000);
  const p = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'kora', aud, sub, name, iat, exp: iat + ttl, ...(agent ? { agent, scopes } : {}) })}`;
  return `${p}.${crypto.createHmac('sha256', secret).update(p).digest('base64url')}`;
}
export async function boot(opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'verdant-')), master = crypto.randomBytes(32);
  const store = new Store({ dir, master });
  if (!opts.requireNotice) { const get = store.getProfile.bind(store); store.getProfile = sub => ({ notice_at: '2026-01-01T00:00:00.000Z', ...get(sub) }); }   // most tests aren't about the first-use notice
  const server = createApp({ id: 'verdant', key: KEY, store, ...Object.fromEntries(Object.entries(opts).filter(([k]) => k !== 'requireNotice')) });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, { as = token(), method = 'GET', body, headers = {} } = {}) => {
    const r = await fetch(base + path, { method, headers: { ...(as ? { 'x-kora-assertion': as } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, text, json, headers: r.headers };
  };
  return { store, server, base, dir, master, call, close: () => { server.close(); store.close(); } };
}
