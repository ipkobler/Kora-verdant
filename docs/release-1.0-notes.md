# Verdant 1.0 "Apple" — notes

Built to the Apple spec in KORA's `docs/release-8.0.md` §4. Tested against a real KORA (see `test/kora-contract.test.js`) and in headless Chrome. Not yet tested against a real OpenClaw agent, a real Arboleaf export, or a phone.

## Things to check on the server

1. **Arboleaf CSV.** The column mapper is built from common scale-export headers (date or time, weight with kg or lb, body fat, water, muscle, bone, visceral fat, protein, BMR, body age), and the preview shows exactly how each column was read. I haven't seen a real Arboleaf file. Import one: if a column is misread or left out, send me the header row and I'll add it. BMI is deliberately not imported; it is worked out from weight and height as an estimate.
2. **Dates.** Day-first or month-first dates are guessed from the file; the preview states which it used and you can override it. Times in the file are read as your device’s local time.
3. **Agent tools.** The engine must pass `verdant__get_summary`, `verdant__list_records` and `verdant__add_record` through OpenClaw. This is the same open check as KORA's module tools.
4. **The encryption key.** Put `VERDANT_DATA_KEY` in the environment and back it up separately from the database volume.

## Not in Apple

Google Health and Health Connect sync, the 3D body, labs and PDF reading, food, medications and alerts, and cloud analysis itself (the opt-in setting exists and is off; nothing is sent anywhere). KORA does not tell Verdant when an account is deleted: Verdant's "Delete all my data" is the person's own control for now.

## Persona choice

The two health agents are OpenClaw agents, so the persona is picked in KORA’s chat agent list. Verdant stores the person’s preferred companion, but KORA doesn’t read it yet, so it doesn’t switch the agent for them. Letting a module suggest the default agent is a candidate for KORA 8.2.

## Known limits

- Source priority: typed beats file beats agent. A file or agent entry never overwrites something you typed.
- One record per kind per time: two weigh-ins in the same minute count as one. Sleep and activity are one record per day.
- Heart-rate averages use resting readings only; active readings are kept but not averaged.
- SQLite is an experimental module in Node 22 and prints a warning; the container hides it.
- Imports are limited to 2 MB and 5,000 rows.
