# Browser evidence — TC In Hire Recap date seeding

Disposable DB: `zafira_tc_contract_clone` / fixture TCOUTID=2 (KALYMNOS DAWN).

## Steps
1. SOPF > Time Charter > Edit TC Recap (TC In/TC Out).
2. Confirm TC Out Laycan `01-11-2026`–`05-11-2026` and Trip `10-11-2026`–`20-11-2026` @ `21500`.
3. Open **Add TC In Hire Recap** — Laycan + trip dates/days seed; Hire ($/day) stays blank.
4. Enter Hire `19000`, Save modal, Save parent fixture.
5. Reload and reopen — **Edit TC In Hire Recap** keeps dates and `19000`.

## Screenshots
- `01-tc-out-source.png` — TC Out source rows
- `02-add-hire-recap-seeded.png` — first Add seed (blank Hire)
- `03-edit-hire-recap-persisted.png` — reopen after save

Two-leg wipe/populate cases are covered by unit tests in `tcInRecapCalcs.test.js`.
