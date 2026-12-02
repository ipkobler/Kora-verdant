// Health values are sealed with AES-256-GCM. Every person gets their own key, derived from one master key, and the
// ciphertext is bound to that person and record type, so a row copied to another person (or another kind) won't open.
import crypto from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export function parseKey(text) {
  const s = String(text || '').trim();
  const k = /^[0-9a-f]{64}$/i.test(s) ? Buffer.from(s, 'hex') : Buffer.from(s, 'base64');
  if (k.length !== 32) throw new Error('VERDANT_DATA_KEY must be 32 bytes: 64 hex characters or 44 base64 characters.');
  return k;
}

/** The master key: VERDANT_DATA_KEY if set, otherwise a key file made on first run. `where` says which, for the log. */
export function loadMasterKey({ env = process.env, dir } = {}) {
  if (env.VERDANT_DATA_KEY) return { key: parseKey(env.VERDANT_DATA_KEY), where: 'env' };
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'data.key');
  if (existsSync(file)) return { key: parseKey(readFileSync(file, 'utf8')), where: 'file' };
  const key = crypto.randomBytes(32);
  writeFileSync(file, key.toString('hex'), { mode: 0o600 });
  return { key, where: 'file' };
}

export const personKey = (master, sub) => Buffer.from(crypto.hkdfSync('sha256', master, 'verdant-v1', `person:${sub}`, 32));

export function seal(key, value, aad) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url')}`;
}

export function open(key, sealed, aad) {
  const [v, b] = String(sealed).split('.');
  if (v !== 'v1' || !b) throw new Error('unreadable');
  const raw = Buffer.from(b, 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  d.setAAD(Buffer.from(aad)); d.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'));
}
