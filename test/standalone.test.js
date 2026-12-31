// Rootwell on its own address with the shared login (KAIROS Story 8), suggestions, and the log that names the agent.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boot, token } from './helpers.js';
import { SharedLogin, accountId, personOf } from '../src/login.js';
import { Store } from '../src/store.js';

const HOST = 'verdant.x', ORIGIN = `https://${HOST}`;
// answers the way Authelia 4.39 does
async function fakeLogin(people) {
  const s = http.createServer((q, r) => {
    const who = people[/kairos_login=(\w+)/.exec(q.headers.cookie || '')?.[1]];
    if (q.url === '/api/logout') { for (const k of Object.keys(people)) if ((q.headers.cookie || '').includes(k)) delete people[k]; return r.end('{}'); }
    if (q.headers['x-original-url'] !== `${ORIGIN}/`) { r.writeHead(400); return r.end(); }
    if (!who) { r.writeHead(401); return r.end(); } if (who.off) { r.writeHead(403); return r.end(); }
    r.writeHead(200, { 'remote-email': who.email, 'remote-name': who.name || '', 'remote-groups': (who.groups || []).join(',') }); r.end();
  });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); return { url: `http://127.0.0.1:${s.address().port}`, close: () => new Promise(r => { s.closeAllConnections(); s.close(r); }) };
}
async function standalone(people) {
  let at = Date.now(); const auth = await fakeLogin(people), login = new SharedLogin({ loginUrl: 'https://login.x/', checkUrl: auth.url, host: HOST, owner: 'Ian@b.co', now: () => at });
  const v = await boot({ login }), port = v.server.address().port;
  // fetch won't send another Host header, so this uses http directly
  const go = (path, { as, method = 'GET', body, headers = {}, host = HOST } = {}) => new Promise((ok, no) => { const r = http.request({ port, path, method, headers: { host, ...(as ? { cookie: `kairos_login=${as}` } : {}), ...(method === 'GET' ? {} : { origin: ORIGIN, 'content-type': 'application/json' }), ...headers } }, s => { let t = ''; s.on('data', d => { t += d; }); s.on('end', () => { let j = {}; try { j = JSON.parse(t); } catch {} ok({ status: s.statusCode, text: t, json: j, headers: s.headers }); }); }); r.on('error', no); r.end(body && JSON.stringify(body)); });
  return { ...v, go, auth, later: ms => { at += ms; }, close: async () => { v.close(); await auth.close(); } };
}

test('the same records from KORA, KAIROS and Rootwell’s own address', async t => {
  const people = { ian: { email: 'ian@b.co', groups: ['admins'] }, dana: { email: 'dana@b.co', name: 'Dana', groups: ['app-verdant'] }, moved: { email: 'new@b.co', groups: ['app-verdant', `id-${accountId('old@b.co')}`] } }, v = await standalone(people); t.after(v.close);
  await v.call('/api/records', { as: token({ sub: 'main-admin' }), method: 'POST', body: { kind: 'weight', values: { kg: 80 } } });
  await v.call('/api/records', { as: token({ sub: accountId('dana@b.co') }), method: 'POST', body: { kind: 'weight', values: { kg: 60 } } });
  await v.call('/api/records', { as: token({ sub: accountId('old@b.co') }), method: 'POST', body: { kind: 'weight', values: { kg: 70 } } });
  const kg = async as => (await v.go('/api/records', { as })).json.records.map(r => r.values.kg);
  assert.deepEqual([await kg('ian'), await kg('dana'), await kg('moved')], [[80], [60], [70]], 'a new email address keeps the old records');
  assert.equal(personOf({ email: 'x@b.co', groups: ['id-main-admin'] }, 'ian@b.co').sub, accountId('x@b.co'), 'a group can’t make anyone the owner');
  const page = await v.go('/', { as: 'dana' }); assert.equal(page.status, 200); assert.match(page.text, /name="direct" content="1"/); assert.match((await v.call('/')).text, /name="direct" content=""/);
});

test('the door: signed out, turned off, another site, and the login service down', async t => {
  const people = { dana: { email: 'dana@b.co' }, off: { email: 'off@b.co', off: true } }, v = await standalone(people); t.after(v.close);
  const out = await v.go('/'); assert.equal(out.status, 303); assert.equal(out.headers.location, `https://login.x/?rd=${encodeURIComponent(ORIGIN + '/')}`); assert.equal((await v.go('/api/overview')).status, 401);
  assert.equal((await v.go('/', { as: 'off' })).status, 403); assert.equal((await v.go('/api/overview', { as: 'off' })).status, 403);
  assert.equal((await v.go('/api/profile', { as: 'dana', method: 'PUT', body: { units: 'lb' }, headers: { origin: 'https://evil.x' } })).status, 403);
  assert.equal((await v.go('/api/overview', { as: 'dana', host: 'verdant:3000' })).status, 401, 'the login opens only the app’s own address');
  assert.equal((await v.go('/api/overview', { as: 'dana', headers: { 'x-kora-assertion': 'x.y.z' } })).status, 401, 'a bad key is never helped by a login');
  assert.equal((await v.go('/api/overview', { as: 'dana', headers: { 'remote-email': 'ian@b.co', 'remote-groups': 'admins' } })).json.counts.weight, undefined);
  for (const tool of ['get_summary', 'suggest']) assert.equal((await v.go(`/tools/${tool}`, { as: 'dana', method: 'POST', body: { args: {} } })).status, 403, 'the login never opens the agent tools');
  await v.auth.close(); v.later(5000); assert.equal((await v.go('/api/overview', { as: 'dana' })).status, 200, 'let in a moment ago'); assert.equal((await v.go('/', { as: 'someone' })).status, 503); v.later(700000); assert.equal((await v.go('/api/overview', { as: 'dana' })).status, 503);
});

test('signing out, and turning the app off, count at once', async t => {
  const people = { dana: { email: 'dana@b.co' } }, v = await standalone(people); t.after(v.close);
  assert.equal((await v.go('/api/overview', { as: 'dana' })).status, 200); people.dana.off = true; v.later(3100); assert.equal((await v.go('/api/overview', { as: 'dana' })).status, 403);
  people.dana.off = false; assert.equal((await v.go('/api/overview', { as: 'dana' })).status, 200); const bye = await v.go('/logout', { as: 'dana', method: 'POST', body: {} }); assert.match(bye.json.next, /^https:\/\/login\.x/); assert.equal((await v.go('/api/overview', { as: 'dana' })).status, 401);
});

test('suggestions: the agent proposes, only the person decides, and the log names the agent', async t => {
  const v = await boot(); t.after(v.close); const rowan = (scopes, sub = 'dana') => token({ sub, agent: 'rowan', scopes }), args = { title: 'A walk after dinner', why: 'Your steps are lower on weekdays.' };
  const tool = (name, as, a = {}) => v.call(`/tools/${name}`, { as, method: 'POST', body: { args: a } });
  assert.equal((await tool('suggest', rowan(['health:read', 'health:write']), args)).status, 403, 'it needs its own permission');
  const S = rowan(['suggestions:read', 'suggestions:write']); assert.equal((await tool('suggest', S, args)).status, 200); assert.equal((await tool('suggest', S, args)).status, 409, 'not twice'); assert.equal((await tool('suggest', S, { title: 'x' })).status, 400);
  const mine = (await v.call('/api/suggestions')).json.suggestions; assert.deepEqual([mine.length, mine[0].status, mine[0].agent], [1, 'open', 'rowan']); assert.equal((await v.call('/api/suggestions', { as: token({ sub: 'blake' }) })).json.suggestions.length, 0);
  assert.equal((await v.call(`/api/suggestions/${mine[0].id}`, { as: token({ sub: 'blake' }), method: 'PUT', body: { status: 'accepted' } })).status, 404); assert.equal((await v.call(`/api/suggestions/${mine[0].id}`, { method: 'PUT', body: { status: 'open' } })).status, 400);
  assert.equal((await v.call(`/api/suggestions/${mine[0].id}`, { method: 'PUT', body: { status: 'dismissed', reason: 'Knee hurts' } })).status, 200);
  const told = await tool('list_suggestions', S); assert.deepEqual([told.json.suggestions[0].status, told.json.suggestions[0].reason, 'id' in told.json.suggestions[0]], ['dismissed', 'Knee hurts', false]);
  await tool('get_summary', rowan(['health:read'])); await tool('add_record', rowan(['health:write']), { kind: 'weight', values: { kg: 60 } });
  const log = (await v.call('/api/audit')).json.entries; assert.deepEqual(log.filter(e => e.agent === 'rowan').map(e => e.action).sort(), ['add', 'read', 'read', 'suggest']); assert.ok(log.some(e => e.action === 'dismissed' && e.via === 'person'));
  assert.equal((await v.call('/api/export')).json.suggestions.length, 1); await v.call('/api/me', { method: 'DELETE', body: { confirm: 'delete my data' } }); assert.equal((await v.call('/api/suggestions')).json.suggestions.length, 0);
  const s = v.store.suggest('z', { title: 'Later', why: 'w' }, 'rowan'), id = v.store.suggestions('z')[0].id; assert.ok(s.ok); v.store.decide('z', id, { status: 'snoozed', reason: '', until: new Date(Date.now() + 1000).toISOString() }); assert.equal(v.store.suggestions('z')[0].status, 'snoozed'); assert.equal(v.store.suggestions('z', Date.now() + 2000)[0].status, 'open', 'it comes back');
});

test('a database from 1.2.1 opens as it is, with everything in it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'verdant-old-')), master = crypto.randomBytes(32), old = new DatabaseSync(join(dir, 'verdant.db'));
  old.exec("CREATE TABLE audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, sub TEXT NOT NULL, action TEXT NOT NULL, kind TEXT, n INTEGER, via TEXT); INSERT INTO audit (at, sub, action, kind, n, via) VALUES ('2026-12-01T00:00:00Z', 'dana', 'add', 'csv', 4, 'person')"); old.close();
  for (let i = 0; i < 2; i++) { const s = new Store({ dir, master }); assert.deepEqual({ ...s.auditFor('dana')[0] }, { at: '2026-12-01T00:00:00Z', action: 'add', kind: 'csv', n: 4, via: 'person', agent: null }); s.close(); }
});

test('two platforms at once, each with its own key', async t => {
  const v = await boot({ keys: ['kmk_kora', 'kmk_kairos'] }); t.after(v.close);
  for (const key of ['kmk_kora', 'kmk_kairos']) assert.equal((await v.call('/api/overview', { as: token({ key }) })).status, 200); assert.equal((await v.call('/api/overview', { as: token({ key: 'kmk_other' }) })).status, 401);
});
