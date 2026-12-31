// Rootwell paired with a real KORA (module API v1), end to end: pairing, SSO through the proxy, the page and its assets,
// per-person isolation, consent-gated agent tools, off-switch and revoke. Skipped when no KORA checkout is found.
// KORA_DIR points at it (default ../kora).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const KORA_DIR = resolve(process.env.KORA_DIR || '../kora');
const have = existsSync(join(KORA_DIR, 'server.js'));
const wait = ms => new Promise(r => setTimeout(r, ms));

test('Rootwell with real KORA', { skip: have ? false : `no KORA checkout at ${KORA_DIR}`, timeout: 90000 }, async () => {
  const sse = (res, objs) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const o of objs) res.write(`data: ${JSON.stringify(o)}\n\n`); res.write('data: [DONE]\n\n'); res.end(); };
  const seen = [];
  const claw = http.createServer(async (req, res) => {   // a stand-in agent engine that uses Rootwell's tools when asked
    let body = ''; for await (const c of req) body += c;
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'openclaw/main' }, { id: 'openclaw/health' }] })); }
    const j = JSON.parse(body || '{}'); seen.push(j); const last = j.messages.at(-1);
    if (last.role === 'tool') return sse(res, [{ choices: [{ delta: { content: `Tool said ${last.content}` } }] }]);
    const call = (name, args) => sse(res, [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name, arguments: JSON.stringify(args) } }] } }] }]);
    if (/log my weight/.test(last.content) && j.tools?.length) return call('verdant__add_record', { kind: 'weight', day: '2026-12-01', values: { kg: 81.5 } });
    if (/my summary/.test(last.content) && j.tools?.length) return call('verdant__get_summary', {});
    return sse(res, [{ choices: [{ delta: { content: 'ok' } }] }]);
  });
  await new Promise(r => claw.listen(0, '127.0.0.1', r));
  const KORA = 8156, MOD = 3156, kbase = `http://127.0.0.1:${KORA}`, mbase = `http://127.0.0.1:${MOD}`;
  const kora = spawn(process.execPath, ['server.js'], { cwd: KORA_DIR, stdio: 'ignore', env: { ...process.env, PORT: String(KORA), STATE_DIR: mkdtempSync(join(tmpdir(), 'kora-state-')), ORB_EMAIL: 'admin@example.com', ORB_PASSWORD: 'admin-password', SESSION_SECRET: 's', AGENTS: 'main,health', OPENCLAW_URL: `http://127.0.0.1:${claw.address().port}`, OPENCLAW_TOKEN: 't', TRANSPORT: 'http' } });
  let mod = null;
  const until = async (fn, ms = 20000) => { for (let t = 0; t < ms; t += 100) { try { const v = await fn(); if (v) return v; } catch { /* retry */ } await wait(100); } throw new Error('timed out'); };
  const login = async (email, password) => (await fetch(`${kbase}/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ email, password }), headers: { 'content-type': 'application/x-www-form-urlencoded' } })).headers.get('set-cookie').split(';', 1)[0];
  const call = async (cookie, p, body, method = body ? 'POST' : 'GET', headers = {}) => { const r = await fetch(kbase + p, { method, redirect: 'manual', headers: { cookie, origin: kbase, ...headers, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); const text = await r.text(); return { status: r.status, text, body: (() => { try { return JSON.parse(text); } catch { return {}; } })() }; };
  try {
    await until(async () => (await fetch(`${kbase}/healthz`)).ok);
    const admin = await login('admin@example.com', 'admin-password');
    for (const email of ['dana@example.com', 'blake@example.com']) assert.equal((await call(admin, '/api/accounts', { email, password: 'long-password-1', agents: ['main', 'health'] })).status, 201);
    const dana = await login('dana@example.com', 'long-password-1'), blake = await login('blake@example.com', 'long-password-1');

    // pairing: KORA gives a one-time key, Rootwell pairs with it and KORA reads the manifest
    const KEY = (await call(admin, '/api/admin/modules', { id: 'verdant', name: 'Rootwell', address: mbase })).body.key;
    assert.match(KEY, /^kmk_/);
    mod = spawn(process.execPath, ['server.js'], { stdio: 'ignore', env: { ...process.env, PORT: String(MOD), MODULE_ID: 'verdant', MODULE_KEY: KEY, KORA_URL: kbase, DATA_DIR: mkdtempSync(join(tmpdir(), 'verdant-data-')), VERDANT_DATA_KEY: 'a'.repeat(64) } });
    const m = await until(async () => { const x = (await call(admin, '/api/admin/modules/verdant')).body.module; return x?.status === 'pending' && x; });
    assert.equal(m.manifest.codename, 'Apple'); assert.deepEqual(m.manifest.tools.map(t => t.name), ['get_summary', 'list_records', 'add_record', 'suggest', 'list_suggestions']);
    assert.equal((await call(admin, '/api/admin/modules/verdant/approve', { grant: { agents: ['health'], scopes: ['health:read', 'health:write'], tools: ['get_summary', 'list_records', 'add_record'], instructions: 'Wellness support, not medicine.' } })).status, 200);
    assert.equal((await call(admin, '/api/admin/modules/verdant', { enabled: true }, 'PATCH')).status, 200);
    assert.equal((await call(admin, '/api/admin/modules/verdant/check', {})).body.health.ok, true);

    // the page and its assets arrive through KORA's sign-in, under /m/verdant/
    const page = await call(dana, '/m/verdant/');
    assert.equal(page.status, 200); assert.match(page.text, /\/m\/verdant\/app\.js/);
    assert.equal((await call(dana, '/m/verdant/api/profile', { notice: true }, 'PUT')).status, 200); assert.equal((await call(blake, '/m/verdant/api/profile', { notice: true }, 'PUT')).status, 200);   // the first-use notice
    assert.equal((await call(dana, '/m/verdant/app.js')).status, 200); assert.equal((await call(dana, '/m/verdant/app.css')).status, 200);
    assert.notEqual((await call(null, '/m/verdant/')).status, 200, 'no KORA sign-in, no Rootwell');
    assert.equal((await fetch(`${mbase}/api/overview`)).status, 401, 'straight to the module with no assertion');

    // per-person data through the proxy, including CSV preview and confirm
    const csv = 'Time,Weight(kg),Body Fat(%)\n2026-11-30 07:10,82.4,21.3\n2026-11-29 07:10,82.9,21.5\n';
    const pv = await call(dana, '/m/verdant/api/import/preview', { csv, tzOffsetMin: 0 });
    assert.equal(pv.body.totals.new, 4);
    assert.equal((await call(dana, '/m/verdant/api/import/confirm', { token: pv.body.token })).body.added, 4);
    assert.equal((await call(dana, '/m/verdant/api/records')).body.records.length, 4);
    assert.equal((await call(blake, '/m/verdant/api/records')).body.records.length, 0, 'Blake never sees Dana’s records');

    // agent tools: none until the person agrees, then only what they agreed to
    const chat = (cookie, session, text, agent = 'health') => call(cookie, '/api/chat', { agent, session, text, module: 'verdant', fast: false });
    await chat(dana, 'v-chat-0', 'hello'); assert.equal(seen.at(-1).tools, undefined, 'no consent yet: no tools');
    assert.equal((await call(dana, '/api/modules/verdant/consent', { scopes: ['health:read'] }, 'PUT')).status, 200);
    const sum = await chat(dana, 'v-chat-1', 'my summary'); assert.match(sum.text, /82\.4/); assert.match(sum.text, /not medicine/);
    assert.deepEqual(seen.at(-2).tools.map(t => t.function.name).sort(), ['verdant__get_summary', 'verdant__list_records'], 'read only: no add_record');
    const w = await chat(dana, 'v-chat-2', 'log my weight'); assert.doesNotMatch((await call(dana, '/m/verdant/api/records?kind=weight')).text, /81\.5/, 'no write scope: nothing written');
    assert.equal((await call(dana, '/api/modules/verdant/consent', { scopes: ['health:read', 'health:write'] }, 'PUT')).status, 200);
    await chat(dana, 'v-chat-3', 'log my weight');
    const agentRec = (await call(dana, '/m/verdant/api/records?kind=weight')).body.records.find(r => r.source === 'agent');
    assert.equal(agentRec.values.kg, 81.5, 'the agent wrote it, labelled as the agent’s');
    assert.equal((await call(blake, '/m/verdant/api/records?kind=weight')).body.records.length, 0, 'and only for Dana');
    assert.equal((await chat(dana, 'v-chat-4', 'hi', 'main')).status, 403, 'an agent the grant doesn’t bind gets nothing');

    // off-switch, then revoke
    assert.equal((await call(admin, '/api/admin/modules/verdant', { enabled: false }, 'PATCH')).status, 200);
    assert.notEqual((await call(dana, '/m/verdant/')).status, 200); assert.equal((await chat(dana, 'v-chat-5', 'my summary')).status, 403);
    assert.equal((await call(admin, '/api/admin/modules/verdant', { enabled: true }, 'PATCH')).status, 200);
    assert.equal((await call(dana, '/m/verdant/api/records')).body.records.length >= 4, true, 'switching off never deletes anything');
    assert.equal((await call(admin, '/api/admin/modules/verdant/revoke', {})).status, 200);
    assert.notEqual((await call(dana, '/m/verdant/')).status, 200, 'cut off at once');
    // the administrator has no way in: KORA's admin gets the same proxy as everyone, keyed to their own sub
    assert.equal((await call(admin, '/m/verdant/api/records')).body.records?.length ?? 0, 0);
  } finally { kora.kill(); mod?.kill(); claw.close(); }
});
