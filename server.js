// Verdant entry point. Env: PORT (3000), MODULE_ID (verdant), MODULE_KEY (kmk_..., from KORA), KORA_URL (to pair at start),
// DATA_DIR (/data), VERDANT_DATA_KEY (32 bytes, hex or base64; keep it apart from the database and back it up separately).
import { Store } from './src/store.js';
import { loadMasterKey } from './src/crypto.js';
import { createApp } from './src/app.js';

const ID = process.env.MODULE_ID || 'verdant', KEY = process.env.MODULE_KEY || '', PORT = Number(process.env.PORT || 3000);
const KORA_URL = (process.env.KORA_URL || '').replace(/\/+$/, ''), DIR = process.env.DATA_DIR || './data';

const { key: master, where } = loadMasterKey({ dir: DIR });
if (where === 'file') console.warn(`[${ID}] VERDANT_DATA_KEY isn’t set, so the encryption key is in ${DIR}/data.key next to the database. Set it in the environment to keep them apart.`);
const store = new Store({ dir: DIR, master });
const server = createApp({ id: ID, key: KEY, store });

async function pair() {   // tell KORA this module is here; KORA then reads /manifest.json. Retries quietly until KORA answers.
  for (let n = 0; n < 30; n++) {
    try { const r = await fetch(`${KORA_URL}/api/modules/register`, { method: 'POST', headers: { authorization: `Bearer ${KEY}` } }); console.log(`[${ID}] pairing: ${r.status}`); if (r.status < 500 && r.status !== 429) return; } catch { /* KORA not up yet */ }
    await new Promise(r => setTimeout(r, 2000));
  }
}
server.listen(PORT, '0.0.0.0', () => { console.log(`[${ID}] Verdant 1.0.0-Apple on ${PORT}`); if (KORA_URL && KEY) pair(); });
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(); store.close(); process.exit(0); });
