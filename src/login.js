// Rootwell's own address uses the shared login (Authelia, KAIROS Story 6): Rootwell asks it who the person is, for every
// request, and never checks a password itself. It doesn't need KAIROS or KORA to be running.
//
// Records are kept under the person's KORA/KAIROS account id. The login service passes it on as a group (id-…), so a changed
// email address doesn't lose anyone's records. The owner, who has no such group, is known by email.
import crypto from 'node:crypto';
const COOKIE = 'kairos_login', FRESH_MS = 3000, GRACE_MS = 600000, OWNER = 'main-admin';
const trim = v => String(v || '').trim().replace(/\/+$/, ''), low = v => String(v || '').trim().toLowerCase();

/** The account id KORA and KAIROS give an email address when the account is made. */
export const accountId = email => `sub-${crypto.createHash('sha256').update(low(email)).digest('base64url').slice(0, 16)}`;
export function personOf({ email, groups = [], name = '' }, ownerEmail) {
  const id = groups.find(g => /^id-sub-[\w-]{4,64}$/.test(g))?.slice(3);
  return { sub: low(email) === low(ownerEmail) && ownerEmail ? OWNER : id || accountId(email), name: name || low(email).split('@')[0], direct: true };
}

export class SharedLogin {
  constructor({ loginUrl, checkUrl, host, owner, now = Date.now, fetch: request = globalThis.fetch } = {}) {
    this.loginUrl = trim(loginUrl); this.checkUrl = trim(checkUrl); this.host = low(host); this.owner = low(owner); this.now = now; this.request = request;
    this.known = new Map();      // cookie -> { at, answer, asking }
  }
  get on() { return !!(this.loginUrl && this.checkUrl && this.host && this.owner); }
  get here() { return `https://${this.host}/`; }
  get signIn() { return `${this.loginUrl}/?rd=${encodeURIComponent(this.here)}`; }
  /** Only the app's own address takes this door; on the internal network the platform's signed key is the only way in. */
  isHere(req) { return this.on && low(req.headers['x-forwarded-host'] || req.headers.host).replace(/:\d+$/, '') === this.host; }
  cookieOf(req) { return new RegExp(`(?:^|;\\s*)${COOKIE}=([^;\\s]+)`).exec(req.headers.cookie || '')?.[1] || ''; }

  /** { state: 'in', person } | 'out' | 'refused' (signed in, but Rootwell is off for them) | 'down' */
  async who(req) {
    const cookie = this.cookieOf(req); if (!cookie) return { state: 'out' };
    const now = this.now(), had = this.known.get(cookie);
    if (had?.asking) return had.asking;
    if (had && now - had.at < FRESH_MS) return had.answer;
    const asking = this.#ask(cookie, req).then(answer => {
      // a short outage of the login service doesn't throw out someone who was let in a moment ago
      if (answer.state === 'down' && had?.answer.state === 'in' && now - had.at < GRACE_MS) { this.known.set(cookie, { at: had.at, answer: had.answer }); return had.answer; }
      if (answer.state === 'in') this.known.set(cookie, { at: this.now(), answer }); else this.known.delete(cookie);
      if (this.known.size > 500) for (const [k, v] of this.known) if (this.now() - v.at > GRACE_MS) this.known.delete(k);
      return answer;
    });
    this.known.set(cookie, { at: had?.at ?? -Infinity, answer: had?.answer ?? { state: 'out' }, asking });
    return asking;
  }
  async #ask(cookie, req) {
    try {
      const r = await this.request(`${this.checkUrl}/api/authz/auth-request`, { redirect: 'manual', signal: AbortSignal.timeout(4000),
        headers: { cookie: `${COOKIE}=${cookie}`, 'x-original-method': 'GET', 'x-original-url': this.here, 'x-forwarded-for': String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || '127.0.0.1' } });
      await r.arrayBuffer?.();
      if (r.status >= 500) return { state: 'down' };
      const email = low(r.headers.get('remote-email'));
      if (r.status === 200 && email) return { state: 'in', person: personOf({ email, groups: String(r.headers.get('remote-groups') || '').split(',').map(g => g.trim()), name: r.headers.get('remote-name') || '' }, this.owner) };
      return { state: r.status === 403 ? 'refused' : 'out' };
    } catch { return { state: 'down' }; }
  }
  /** Signs this device out of every app that uses the shared login. */
  async signOut(req) {
    const cookie = this.cookieOf(req); this.known.delete(cookie); if (!cookie) return true;
    try { return (await this.request(`${this.checkUrl}/api/logout`, { method: 'POST', body: '{}', signal: AbortSignal.timeout(4000), headers: { cookie: `${COOKIE}=${cookie}`, 'content-type': 'application/json', 'x-forwarded-proto': 'https', 'x-forwarded-host': new URL(this.loginUrl).host } })).ok; } catch { return false; }
  }
}
