// Who is asking is the signed token's `sub` and nothing else (Module API v1). HS256, issuer "kora", audience = this module's id.
import crypto from 'node:crypto';
const SKEW_S = 5;
export function makeVerifier({ id, key }) {
  const secret = key ? crypto.createHmac('sha256', key).update('kora-module-assertion-v1').digest() : null;
  return function verify(token, now = Date.now()) {
    if (!secret) return null;
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const want = crypto.createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest(), got = Buffer.from(parts[2], 'base64url');
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
    let head, c; try { head = JSON.parse(Buffer.from(parts[0], 'base64url')); c = JSON.parse(Buffer.from(parts[1], 'base64url')); } catch { return null; }
    const t = Math.floor(now / 1000);
    if (head.alg !== 'HS256' || c.iss !== 'kora' || c.aud !== id || typeof c.sub !== 'string' || !c.sub) return null;
    if (!Number.isInteger(c.exp) || c.exp + SKEW_S < t || !Number.isInteger(c.iat) || c.iat - SKEW_S > t) return null;
    return c;
  };
}
