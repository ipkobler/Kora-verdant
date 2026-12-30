// SQLite on its own volume. Day, kind, source and the de-duplication key stay readable so records can be found and
// de-duplicated; every health value is sealed per person (see crypto.js). The audit log holds ids, actions and counts only.
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { personKey, seal, open } from './crypto.js';

// When two sources hold the same reading, the one the person is most sure of wins: they typed it > their device's file > the agent relayed it.
export const RANK = { agent: 1, csv: 2, pdf: 2, health_connect: 2, manual: 3 };

export class Store {
  #db; #master; #keys = new Map();
  constructor({ dir, master }) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, 'verdant.db');
    this.#db = new DatabaseSync(file);
    try { chmodSync(file, 0o600); } catch { /* best effort */ }
    this.#master = master;
    this.#db.exec(`
      PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, sub TEXT NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL, ts TEXT NOT NULL,
        source TEXT NOT NULL, dkey TEXT NOT NULL, data TEXT NOT NULL, created TEXT NOT NULL, UNIQUE (sub, dkey));
      CREATE INDEX IF NOT EXISTS records_by_person ON records (sub, kind, ts);
      CREATE TABLE IF NOT EXISTS profile (sub TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, sub TEXT NOT NULL, action TEXT NOT NULL, kind TEXT, n INTEGER, via TEXT);
      CREATE INDEX IF NOT EXISTS audit_by_person ON audit (sub, id);
      CREATE TABLE IF NOT EXISTS suggestions (id TEXT PRIMARY KEY, sub TEXT NOT NULL, at TEXT NOT NULL, status TEXT NOT NULL, until TEXT, changed TEXT, agent TEXT, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS suggestions_by_person ON suggestions (sub, at);
    `);
    // 1.2.2: which agent it was. Older databases get the column; nothing else in them changes.
    if (!this.#db.prepare('PRAGMA table_info(audit)').all().some(c => c.name === 'agent')) this.#db.exec('ALTER TABLE audit ADD COLUMN agent TEXT');
  }
  #key(sub) { let k = this.#keys.get(sub); if (!k) { k = personKey(this.#master, sub); this.#keys.set(sub, k); } return k; }
  #aad = (sub, kind) => `${sub}|${kind}`;
  #row(sub, r) { return { id: r.id, kind: r.kind, ts: r.ts, day: r.day, source: r.source, values: open(this.#key(sub), r.data, this.#aad(sub, r.kind)) }; }

  /** The single write path. items come from metrics.normalize. A reading already held is kept unless the new source outranks it. */
  addMany(sub, items, source, via = 'person', agent = null) {
    const ins = this.#db.prepare('INSERT INTO records (id, sub, kind, day, ts, source, dkey, data, created) VALUES (?,?,?,?,?,?,?,?,?)');
    const sel = this.#db.prepare('SELECT id, source FROM records WHERE sub = ? AND dkey = ?');
    const upd = this.#db.prepare('UPDATE records SET source = ?, ts = ?, day = ?, data = ?, created = ? WHERE id = ? AND sub = ?');
    const now = new Date().toISOString(), ids = []; let added = 0, replaced = 0, duplicates = 0;
    this.#db.exec('BEGIN');
    try {
      for (const it of items) {
        const sealed = seal(this.#key(sub), it.values, this.#aad(sub, it.kind)), have = sel.get(sub, it.dkey);
        if (!have) { const id = crypto.randomUUID(); ins.run(id, sub, it.kind, it.day, it.ts, source, it.dkey, sealed, now); ids.push(id); added++; }
        else if ((RANK[source] || 0) > (RANK[have.source] || 0)) { upd.run(source, it.ts, it.day, sealed, now, have.id, sub); ids.push(have.id); replaced++; }
        else duplicates++;
      }
      this.#db.exec('COMMIT');
    } catch (e) { this.#db.exec('ROLLBACK'); throw e; }
    if (added + replaced) this.audit(sub, replaced ? 'add/replace' : 'add', null, added + replaced, via, source, agent);
    return { added, replaced, duplicates, ids };
  }
  /** dkey -> source for readings already held, so a preview can say what is new, what would replace and what is a repeat. */
  existing(sub, keys) {
    const have = new Map(), q = this.#db.prepare('SELECT source FROM records WHERE sub = ? AND dkey = ?');
    for (const k of keys) { const r = q.get(sub, k); if (r) have.set(k, r.source); }
    return have;
  }
  list(sub, { kind, since, limit = 500 } = {}) {
    const where = ['sub = ?'], args = [sub];
    if (kind) { where.push('kind = ?'); args.push(kind); }
    if (since) { where.push('ts >= ?'); args.push(since); }
    return this.#db.prepare(`SELECT * FROM records WHERE ${where.join(' AND ')} ORDER BY ts DESC LIMIT ?`).all(...args, Math.min(Math.max(limit | 0, 1), 5000)).map(r => this.#row(sub, r));
  }
  remove(sub, id, via = 'person') {
    const r = this.#db.prepare('DELETE FROM records WHERE sub = ? AND id = ?').run(sub, id);
    if (r.changes) this.audit(sub, 'delete', null, 1, via);
    return r.changes > 0;
  }
  /** Records by id, newest first (for "review the last sync"). */
  byIds(sub, ids) { const q = this.#db.prepare('SELECT * FROM records WHERE sub = ? AND id = ?'); return ids.map(id => q.get(sub, id)).filter(Boolean).map(r => this.#row(sub, r)).sort((a, b) => b.ts < a.ts ? -1 : 1); }
  counts(sub) { const o = {}; for (const r of this.#db.prepare('SELECT kind, COUNT(*) n FROM records WHERE sub = ? GROUP BY kind').all(sub)) o[r.kind] = r.n; return o; }
  getProfile(sub) { const r = this.#db.prepare('SELECT data FROM profile WHERE sub = ?').get(sub); return r ? open(this.#key(sub), r.data, `${sub}|profile`) : {}; }
  setProfile(sub, p) { this.#db.prepare('INSERT INTO profile (sub, data) VALUES (?, ?) ON CONFLICT(sub) DO UPDATE SET data = excluded.data').run(sub, seal(this.#key(sub), p, `${sub}|profile`)); this.audit(sub, 'profile', null, 1); }
  exportAll(sub) { this.audit(sub, 'export', null, null); return { profile: this.getProfile(sub), records: this.list(sub, { limit: 5000 }).reverse(), suggestions: this.suggestions(sub) }; }
  /** Delete-my-data: every record and the profile. The audit trail keeps one line saying it happened, with a count. */
  wipe(sub) {
    const n = this.#db.prepare('DELETE FROM records WHERE sub = ?').run(sub).changes;
    this.#db.prepare('DELETE FROM profile WHERE sub = ?').run(sub);
    this.#db.prepare('DELETE FROM suggestions WHERE sub = ?').run(sub);
    this.#db.prepare('DELETE FROM audit WHERE sub = ?').run(sub);
    this.audit(sub, 'wipe', null, Number(n));
    return Number(n);
  }
  // ---- suggestions: the agent proposes, the person decides. The words are sealed like every other health value. ----
  #sug(sub, r, now) { const d = open(this.#key(sub), r.data, `${sub}|suggestion`), back = r.status === 'snoozed' && Date.parse(r.until) <= now; return { id: r.id, at: r.at, title: d.title, why: d.why, reason: d.reason || '', status: back ? 'open' : r.status, until: back ? null : r.until, changed: r.changed, agent: r.agent }; }
  suggestions(sub, now = Date.now()) { return this.#db.prepare('SELECT * FROM suggestions WHERE sub = ? ORDER BY at DESC LIMIT 200').all(sub).map(r => this.#sug(sub, r, now)); }
  suggest(sub, { title, why }, agent, now = Date.now()) {
    const have = this.suggestions(sub, now), same = have.find(s => s.title.toLowerCase() === title.toLowerCase());
    if (same) return { error: `That suggestion is already there (${same.status}${same.reason ? `: ${same.reason}` : ''}).` };
    if (have.filter(s => s.status === 'open').length >= 10) return { error: 'There are already 10 open suggestions. Let the person decide on those first.' };
    this.#db.prepare('INSERT INTO suggestions (id, sub, at, status, agent, data) VALUES (?,?,?,?,?,?)').run(crypto.randomUUID(), sub, new Date(now).toISOString(), 'open', agent, seal(this.#key(sub), { title, why }, `${sub}|suggestion`));
    this.audit(sub, 'suggest', 'suggestions', 1, 'agent', null, agent); return { ok: true };
  }
  decide(sub, id, { status, reason, until }, now = Date.now()) {
    const r = this.#db.prepare('SELECT * FROM suggestions WHERE sub = ? AND id = ?').get(sub, id); if (!r) return false;
    const d = open(this.#key(sub), r.data, `${sub}|suggestion`);
    this.#db.prepare('UPDATE suggestions SET status = ?, until = ?, changed = ?, data = ? WHERE sub = ? AND id = ?').run(status, until, new Date(now).toISOString(), seal(this.#key(sub), { ...d, reason }, `${sub}|suggestion`), sub, id);
    this.audit(sub, status, 'suggestions', 1); return true;
  }
  audit(sub, action, kind, n, via = 'person', source = null, agent = null) { this.#db.prepare('INSERT INTO audit (at, sub, action, kind, n, via, agent) VALUES (?,?,?,?,?,?,?)').run(new Date().toISOString(), sub, action, source || kind, n ?? null, via, agent); }
  auditFor(sub, limit = 100) { return this.#db.prepare('SELECT at, action, kind, n, via, agent FROM audit WHERE sub = ? ORDER BY id DESC LIMIT ?').all(sub, limit); }
  close() { this.#db.close(); }
}
