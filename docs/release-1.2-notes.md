# Verdant 1.2.0-Apple

Tag: `v1.2.0-Apple`. Builds on 1.0 (foundation) and 1.1 (profile, body measurements, units, Health Connect import).

## New
- **Goal weight.** Set it on the Profile page. Overview shows how far you are from it and how much of the way you have come.
- **Colour-coded bars.** Weight, waist, body fat, resting heart rate, sleep and steps each show a bar with the zone in words as well as colour, so colour is never the only signal. Ranges are rough adult screening ranges, not a diagnosis.
- **Body tab.** A woman or man picture with coloured bands for sleep, heart, body fat, weight, waist, hips and activity. The figure follows the sex set on your Profile; if that is unset or "Other", a Woman | Man switch appears. Tap a band or label to see the numbers and a trend.
- **Lab results.**
  - Import a lab report saved as a PDF (Quest layout tested). You see every result, its range and any High or Low flag before anything is saved.
  - Only test names, results, the lab's printed ranges and the collection date are kept. Name, birth date, ids, doctor and the PDF itself are not stored.
  - 45 tests: cholesterol, blood sugar, kidney, electrolytes, liver and protein, blood count, white cell types, vitamin D, TSH and hs-CRP.
  - Add results by hand, or import a spreadsheet (mmol/L, nmol/L and mmol/mol are converted to US units).
  - A Labs tab groups the tests and draws each against the lab's own range; groups with a result outside range open by themselves.
- **Lab analysis.** An "At a glance" summary, how each test moved since the previous report (toward, away from or back into range), and a copyable "Questions to bring to your doctor" list. It describes and compares; it never diagnoses.
- **KORA agent.** The health summary now includes labs, and `add_record` accepts lab results with the report's ranges.

## Changed
- Static files are sent with `no-cache`, so updates show up in the app without clearing anything.
- The image now includes poppler (`pdftotext`) to read lab PDFs. The PDF is read from a pipe and never written to disk.

## Fixed
- A stray comment briefly broke the static-file handler on `main` (`1a89e0f`); fixed in `096fc1c`.

## Upgrading
```
cd /docker/agent-stack/verdant && git checkout main && git pull && docker build --no-cache -t kora-verdant . ; cd /docker/agent-stack && docker compose up -d --force-recreate verdant
```
Then fully close and reopen the app. The VPS clone must be on `main`; it was on `release/1.0-Apple`, which never received 1.1 or 1.2. The data key `VERDANT_DATA_KEY` is unchanged; keep a copy off the server.

## Known limits
- PDF import is tested on Quest reports only; other labs may need small fixes. Photos or scans of reports do not work.
- The body pictures are fixed images; they do not change shape with your numbers.
- HDL is not adjusted for sex, and creatinine bars use the lab's range only.

## Next
1.3 medications and alerts (needs KORA 8.3 hooks), 1.4 open, 2.0 Beet food (barcode, label photo, meal log). Google Health sync is undecided.
