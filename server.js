// Rootwell entry point. Env: PORT (3000), MODULE_ID (verdant), MODULE_KEY (kmk_..., from KORA), KORA_URL (to pair at start),
// KAIROS_MODULE_KEY and KAIROS_URL (the same for KAIROS; both can be paired at once), LOGIN_URL, LOGIN_CHECK_URL, VERDANT_HOST and
// OWNER_EMAIL (Rootwell's own address and the shared login; see README),
// DATA_DIR (/data), VERDANT_DATA_KEY (32 bytes, hex or base64; keep it apart from the database and back it up separately).
import { Store } from './src/store.js';
import { loadMasterKey } from './src/crypto.js';
import { createApp } from './src/app.js';
import { SharedLogin } from './src/login.js';

const ID = process.env.MODULE_ID || 'verdant', KEY = process.env.MODULE_KEY || '', PORT = Number(process.env.PORT || 3000);
const trim = v => (v || '').replace(/\/+$/, ''), PLATFORMS = [{ name: 'KORA', url: trim(process.env.KORA_URL), key: KEY }, { name: 'KAIROS', url: trim(process.env.KAIROS_URL), key: process.env.KAIROS_MODULE_KEY || '' }].filter(p => p.key), DIR = process.env.DATA_DIR || './data';

const { key: master, where } = loadMasterKey({ dir: DIR });
if (where === 'file') console.warn(`[${ID}] VERDANT_DATA_KEY isn’t set, so the encryption key is in ${DIR}/data.key next to the database. Set it in the environment to keep them apart.`);
const store = new Store({ dir: DIR, master });
const login = new SharedLogin({ loginUrl: process.env.LOGIN_URL, checkUrl: process.env.LOGIN_CHECK_URL, host: process.env.VERDANT_HOST, owner: process.env.OWNER_EMAIL });
const server = createApp({ id: ID, keys: PLATFORMS.map(p => p.key), login, store });

async function pair({ name, url, key }) {   // tell the platform this module is here; it then reads /manifest.json. Retries quietly until it answers.
  for (let n = 0; n < 30; n++) {
    try { const r = await fetch(`${url}/api/modules/register`, { method: 'POST', headers: { authorization: `Bearer ${key}` } }); console.log(`[${ID}] pairing with ${name}: ${r.status}`); if (r.status < 500 && r.status !== 429) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 2000));
  }
}
server.listen(PORT, '0.0.0.0', () => { console.log(`[${ID}] Rootwell 1.2.2-Apple on ${PORT}${login.on ? `, at ${login.here}` : ''}`); for (const p of PLATFORMS) if (p.url) pair(p); });
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(); store.close(); process.exit(0); });
