# Laytime Options parity — implementation evidence

**Base:** `origin/main` @ `381411e5d32b7d867ce1000c0579a797ae64260e`  
**Branch:** `t3/laytime-options-parity`  
**Legacy (read-only):** `D:/Codeit/Zafira_legacy` dryout + sopf `laytime_calculation.php` / `allPdf.php?id=85`

## Implemented (verified)

| Area | Result |
|---|---|
| One mode per port (Standard / Reversible / Detention) | Editor disables the other option while one is active; hints explain switching |
| Server reject both-true | `validateLaytimeModeFlags` on save (editor + classic) and `calculateLaytimeForSave` |
| Historical both-true | Stored financials preserved; recalc/save blocked until explicit choice |
| Dry reversible carry | Existing `previousDryWorksheetCall` / `dryCarryFromRecord`; fixtures for 72/48→24/30 (96/78, 18h spare), chain break, third/repeated port |
| Dry Detention | Actual days × USD/day → **2400** for 2.0d @ 1200; despatch suppressed |
| Tanker Detention (provisional) | Hours ÷ 24 × rate → **2400** (PDF USD/day). Legacy toggle **57600** recorded as alternate |
| PDF | Detention amount can render when demurrage time is 0; manual override retained; reversible summary still suppressed |
| Invoice / SOA | Existing reversible exclusions unchanged |

## Commands

```text
cd backend
node --test src/services/laytimeOptions.test.js src/services/laytimeTankerValidation.test.js src/services/laytimeDb.test.js src/services/laytimePdfService.test.js
# 56 pass

cd frontend
node --test pages/internal-user/ops/laytimeDryCalculations.test.js pages/internal-user/ops/laytimeTankerValidation.test.js
# 27 pass

cd backend
# Disposable clone (not shared zafira):
#   zafira_laytime_options_parity_20261130 from zafira_qa_stack_20261126
#   @@port=3306  @@datadir=C:\xampp\mysql\data\
node scripts/laytime-options-clone-evidence.mjs
# 12/12 PASS
```

## Unavailable / NOT RUN

| Check | Reason |
|---|---|
| Signed-in Dry/Tanker editor save → reload → single-port + consolidated PDF in browser | No agent-owned signed-in stack started (would risk the user's running stack). Unit + clone evidence cover calc/validation/PDF draft math. |
| Invoice/SOA amount reconciliation against live closed voyages | Read-only SQL contract confirmed; no shared-data mutation. Billable amounts for open Tanker gates intentionally unchanged pending owner decision. |

## Open commercial gates (draft PR blockers for full billing parity)

1. **Tanker reversible pooling** — Legacy dryout tab-click uses predecessor *actual* as allowance; sopf uses predecessor *allowance*; Dry-style pools both. Modern Tanker still has no predecessor carry resolver (billing preserved).
2. **Tanker Detention rate unit** — Modern/PDF-aligned USD/day (**2400**) vs Legacy hour-display toggle raw × rate (**57600**).
3. **Detention port ending a reversible chain** — Current Dry carry still follows predecessor `REVERSIBLE` only; whether Detention on B should ignore A's carry is unresolved.
4. **Dry deduction placement** — Legacy shared dryout subtracts deductions in actual; modern + OWNER_DECISIONS apply at demurrage. Left unchanged.
