# Rootwell

The family's health and wellness app. It opens at its own address with the shared login, and inside KORA and KAIROS (`/m/verdant/`), where agents can use its tools for the person they are talking to. It keeps working when KORA and KAIROS are off.

Rootwell was called Verdant until 1.2.2. Only the name people see and the web address changed: the module id is still `verdant`, and so are the repository, the container, the `VERDANT_…` settings and the database file, so records, keys, permissions and phone sync carry on as they were.

**Wellness support, not medicine.** Nothing in Rootwell is a diagnosis, and estimates are labelled as estimates.

## 1.0.0-Apple

- Records weight, body composition, sleep, heart rate and activity, each labelled with its source (manual, CSV, agent) and de-duplicated by time.
- A profile (height, birth year, sex, units), a preferred health companion, and a cloud-analysis setting that is off and sends nothing yet.
- When two sources hold the same reading, what you typed beats your device’s file, which beats what an agent relayed.
- Manual entry, and CSV import (for example an Arboleaf scale export) with a preview: you see the column mapping, what is new, what is already saved and what is skipped, and nothing is saved until you confirm.
- Trend charts, 7 and 30 day averages and changes, and a BMI estimate if you give a height.
- A summary the agent can read, and tools to list and add records, each gated by scope (`health:read`, `health:write`).
- An audit log of counts only, a full JSON export, and delete-my-data.

## How your data is protected

- **Per person.** Everything is keyed by one account id: the `sub` in the platform's signed 60-second assertion, or, at Rootwell's own address, the person the shared login names. No other header, query or body field is ever believed about who is asking. KORA's administrator gets the same access as anyone else: their own records.
- **Encrypted at rest.** Every health value is sealed with AES-256-GCM using a key derived for that person from one master key, and bound to the person and kind of record, so a row copied to another person won't open. Day, kind and source stay readable so records can be found and de-duplicated.
- **Audit by counts only.** The log holds actions and counts, never values.
- **Imports are reviewed.** CSV rows go through the same validation as manual entry, and the preview expires after 15 minutes and belongs to the person who made it.
- **No cloud.** Apple sends nothing anywhere. Analysis on cloud models arrives in 1.2, per person, opt-in.

- **Agents have no other way in.** They use a few tools over the platform's signed connection, never the database, with the scopes the person agreed to. The shared login doesn't open the tools.

## 1.2.2-Apple: a standalone app

- **Its own address** with the shared login (the same accounts as KAIROS). The person's records are the same ones they see from KORA and KAIROS.
- **Suggestions.** An agent can save a suggestion; the person accepts, dismisses or snoozes it, with a reason the agent can read. This needs two new permissions, `suggestions:read` and `suggestions:write`: the administrator approves it under Modules, then each person agrees to it.
- **The log names the agent** and lists what it read, suggested and added.
- KORA and KAIROS can both be connected at the same time, each with its own key.

## Run it

Rootwell needs Node 22.13 or newer (it uses the built-in `node:sqlite`).

| Variable | Meaning |
|---|---|
| `MODULE_KEY` | The one-time key KORA shows when you add the module |
| `MODULE_ID` | Defaults to `verdant` |
| `KORA_URL` | KORA's internal address, for example `http://kira-orb:8080`. Rootwell pairs itself at start |
| `KAIROS_MODULE_KEY`, `KAIROS_URL` | The same two for KAIROS, for example `http://kairos:8080` |
| `VERDANT_HOST` | Rootwell's own address, for example `rootwell.bigsixtech.tech`. Without it, only KORA and KAIROS can open Rootwell |
| `LOGIN_URL`, `LOGIN_CHECK_URL` | The shared login: its public address, and `http://kairos-login:9091` |
| `OWNER_EMAIL` | The administrator's email. Their records are kept under `main-admin`, as in KORA |
| `DATA_DIR` | Where the database lives. `/data` in the container; give it its own volume |
| `VERDANT_DATA_KEY` | The master encryption key, 64 hex characters (`openssl rand -hex 32`). Keep it apart from the database and back it up separately: **without it the data cannot be read** |
| `PORT` | Defaults to 3000 |

If `VERDANT_DATA_KEY` is not set, a key file is created in `DATA_DIR`, which works but keeps the key next to the data. Set it for real use.

Add it to KORA as described in KORA's `docs/modules.md`: run the container on `agentnet` with **no published ports**, then Settings → Modules → Add a module (id `verdant`, address `http://verdant:3000`), start Rootwell with the key it shows once, set the grant (the health agent, both scopes, all three tools, instructions), approve, and switch on. Adults start on; a child stays off until the administrator turns it on.


The agent instructions (one set for both personas) are in [docs/agent-instructions.md](docs/agent-instructions.md). A ready compose entry is in [deploy/compose.verdant.yml](deploy/compose.verdant.yml).

## Tests

`npm test`. The suite includes `test/kora-contract.test.js`, which starts a real KORA (from `KORA_DIR`, default `../kora`) and pairs Rootwell with it. It is skipped if no KORA checkout is found.

## Releases

| Release | Name | Theme |
|---|---|---|
| 1.0 | Apple | Foundation (this release) |
| 1.1 | Apple | Google Health sync, Health Connect from Android, the 3D body, profile page, metric or imperial |
| 1.2 | Apple | Labs and analysis |
| 1.3 | Apple | Food and meals |
| 1.4 | Apple | Medications and alerts |
| 1.5 | Apple | (open) |

The whole plan is release 1, 1.0 through 1.5. Names go with major releases only: all of 1.x is Apple, and a 2.0 would be Beet.
