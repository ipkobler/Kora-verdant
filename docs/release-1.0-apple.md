# Verdant 1.0 "Apple"

Status: built as 1.0.0-Apple on `release/1.0-Apple`. Release notes: [release-1.0-notes.md](release-1.0-notes.md). All nine stories are covered; the code was written together and committed as one change, so the story branches were not used. Foundation release. Depends on KORA 8.0 stories 3 to 5 (registry, SSO and proxy, module mode)
for pairing; stories 1 to 4 below can start against a local stub of the KORA contract.

Release branch: `release/1.0-Apple`. Work branches are cut from it and merged back in this order:

| # | Branch | Contents |
|---|---|---|
| 1 | `story/1.0-01-scaffold` | Node app, SQLite on a volume, compose service on the internal network, health check, test runner, CI |
| 2 | `story/1.0-02-kora-pairing` | Manifest, pairing with the module key, signed assertion verification, honouring KORA's on/off state |
| 3 | `story/1.0-03-data-model-privacy` | Per-person ownership, encryption at rest, audit log (ids and counts only), single write path with de-duplication |
| 4 | `story/1.0-04-records-manual-entry` | Weight, body composition, sleep, heart rate and activity, with source labels and manual entry |
| 5 | `story/1.0-05-arboleaf-csv` | Arboleaf CSV import with preview and confirm, source priority |
| 6 | `story/1.0-06-trends-summary` | Trend charts and the scope-gated summary the health agent can read |
| 7 | `story/1.0-07-profile-personas` | Person profile (age, sex, height), male and female persona choice, shared instruction set, cloud-analysis opt-in setting |
| 8 | `story/1.0-08-export-delete` | Export and delete-my-data |
| 9 | `story/1.0-09-release-docs` | Release notes, install and pairing steps, version 1.0.0-Apple |

## Release plan for Apple 1.0

 — foundation
- Pairs with KORA using the module key, SSO, on/off, per-person data.
- Records: weight, body composition, sleep, heart rate, activity, with source labels and de-duplication.
- Manual entry and Arboleaf CSV import with preview and confirm.
- Trend charts and a summary the agent can read (scope-gated).
- Audit log, export and delete-my-data.


## Product context

## 4. Verdant (health and wellness module) — separate project

**Stack.** Node, to match KORA, with SQLite on its own volume. This is household scale, and SQLite is easy to back up. Health fields are encrypted at rest with a module key. Tests use the Node test runner.

**What it keeps from Wellnest.** Owner-only records, audit by ids and counts only, scoped tokens, a single write path (manual, CSV, Google Health and Android all validate and de-duplicate the same way), review gates for anything parsed from a file, "wellness support, not medicine" wording, and estimates labelled as estimates.

**Naming.** Alphabetical, alternating fruit and vegetable, so each major release has a name:

| Release | Name | Theme |
|---|---|---|
| 1.0 | Apple | Foundation (current) |
| 1.1 | Apple | Connections |
| 1.2 | Apple | Labs and analysis (done: lab report PDFs, 45 tests, lab ranges, at-a-glance summary, changes since the last report, questions for your doctor) |
| 1.3 | Apple | Medications and alerts (needs KORA 8.3 hooks) |
| 1.4 | Apple | (open) |
| 2.0 | Beet | Food: barcode scan, label photo, meal log and daily zones (moved from 1.3) |

Names go with major releases only: all of 1.x is Apple, and the next major (2.0) would be Beet, then Cherry, Daikon and so on, alphabetically with fruit and vegetable alternating. Release 1 runs 1.0 through 1.4; 2.0 Beet is the food release. Fixes between steps are 1.0.1, 1.1.1 and so on.

### Verdant 1.0 Apple — foundation
- Pairs with KORA using the module key, SSO, on/off, per-person data.
- Records: weight, body composition, sleep, heart rate, activity, with source labels and de-duplication.
- Manual entry and Arboleaf CSV import with preview and confirm.
- Trend charts and a summary the agent can read (scope-gated).
- Audit log, export and delete-my-data.

### Verdant 1.1 — connections and the body
- Google Health API sync (needs a Google Cloud project and OAuth client; a gating item, see §6).
- Health Connect ingest from the KORA Android app.
- **Done (1.2.0):** the 3D body dashboard: a rotatable human model with regions mapped to metrics (weight/composition, heart rate, sleep, activity) and a tap-through to the data behind each region.
- **Done (1.1.0):** a fuller profile page: height, weight, waist, hip, neck and other body measurements, (a goal weight moved to 1.2). (Apple 1.0 stores height, birth year, sex and kg or lb; 1.1 adds the page and the measurements.)
- **Done (1.1.0):** a units choice for the whole module: Metric (kg, cm) or Imperial (lb, feet and inches). Data is always stored in metric; only entry and display change, including CSV import and the charts.

### Verdant 1.2 — labs and analysis
- Lab report entry: manual first, then PDF text extraction with mandatory review before anything is saved.
- Scale and lab analysis through the fast lane on the approved cloud providers.
- Questions such as supplements or low-impact exercise are handed to OpenClaw, with the safety rules above and clear "talk to your clinician" boundaries.

### Verdant 1.3 — food
- Diet and meal planning, eating styles, grocery lists.
- Barcode scan through the Android app, with USDA first and Open Food Facts as a fallback, always showing the source and asking for confirmation.
- Optional symptom diary, private by default.

### Verdant 1.4 — medications and alerts
- Medication and supplement organizer with a review gate, refills, adherence history and "not recorded" rather than "missed".
- Reminders through KORA push and calls; morning and evening briefings through the briefing hook.


- **Done (1.2.0):** goal weight on the Profile page (progress runs from the weight on the day the goal was set), and colour-coded bars for weight, BMI, waist, waist-to-height, waist-to-hip and body fat (always shown with words as well as colour). The body pictures are `public/img/male.jpg` and `female.jpg`, made by Ian with an AI image tool.
