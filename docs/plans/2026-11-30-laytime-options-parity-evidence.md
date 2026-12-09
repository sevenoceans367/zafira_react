# Laytime options review evidence

This document records the PR #28 review. The follow-up enables the previously gated cases under the [Detention and Reversible rules](../OWNER_DECISIONS.md#detention-and-reversible).

## Scope and outcome

- Dry and Tanker use a single mode per port. Both switches off is standard. Historical conflicts keep their saved values and must be resolved explicitly before recalculation or save.
- In Dry, editable allowance is calculated from this call's quantity, rate and turn time plus its saved predecessor, if reversible. The database verifies this calculation within the nomination lock. A changed predecessor invalidates an open draft. A conflicted or stale reversible predecessor blocks a downstream draft. Closed snapshots retain their saved values.
- Close contributing reversible Dry ports in voyage order. With a closed dependent downstream, reopen it before editing or reopening the predecessor. The write guard uses the ordered worksheet calls under the same nomination lock. It conservatively treats a closed adjacent successor as dependent because stored snapshots do not identify their carry inputs.
- Dry Detention is available for a stand-alone port with known allowance, a daily rate and no weighted deduction. Clear any manual despatch override explicitly before saving Detention. The invoice uses the existing closed-record amount source.
- Tanker Detention and Reversible remain unavailable for new saves. Existing nonstandard rows can be reviewed and the flags can be turned off. The editor and server both enforce the hold.
- Classic Gas uses its earlier option and calculation path. Invoice and SOA selection rules were kept in place.

## Calculation comparison

Hours shown below are normalized for comparison. Dry stores days.

| Case | Active Legacy handlers | Modern on the review stack |
|---|---|---|
| Dry reversible, A allowed 72 h/used 48 h, B own allowed 24 h/used 30 h | 96 h allowed, 78 h used and 18 h spare | Authenticated Save, reload and PDF matched. USD 450 despatch at USD 600/day. |
| Same case at Close | Compared the pooled time calculation above | The prior API allowed B to Close early, then allowed A to switch to Standard and Close. The freight invoice credited USD 1,050 (USD 600 from A and USD 450 from B). The patched API rejects early Close and upstream changes against an already closed dependent. Closing A then B produces one USD 450 credit on B. |
| Same case after A switches to Standard | B uses its own 24 h allowance and 30 h usage | Stale save rejected with 409. Reload and save gave 6 h over and USD 300 at USD 1,200/day. |
| Dry Detention, 48 h used at USD 1,200/day | Toggle gives USD 2,400. The generic Legacy recalc can overwrite the toggle amount. | USD 2,400 persisted through draft and Close, printed on the PDF, and was returned by the actual freight invoice form. |
| Standard Tanker, 72 h allowed, 100 h counted, 4 h deduction at USD 20,000/day | SOPF gives 24 chargeable hours and USD 20,000. The shared route can display 96 h actual. | 100 h displayed actual, 24 h chargeable and USD 20,000, as recorded in OWNER_DECISIONS. Save, reload and PDF passed. |
| Tanker Reversible, 72/48 → 24/30 | Shared tab click gives 48/78 h. SOPF tab click gives 72/78 h. | Save and Close reject provisional mode instead of publishing one of the two answers. |
| Tanker Detention, 48 h entered at 1,200 | Toggle raw multiplication gives USD 57,600. The PDF labels the rate USD/day. | Save and Close reject provisional mode. No new calculated or billable candidate is persisted. |

The Legacy side was rerun in Chromium with the PHP-rendered Dry Out and SOPF calculation functions and their original jQuery, iCheck and sum code. This was a local form fixture, separate from the signed-in modern exercise. Both Legacy flags can be submitted together. Modern rejects both flags on save and shows stored figures and an explicit warning for a historical conflict in port and consolidated PDFs.

## Modern environment and execution

- UI `127.0.0.1:5199`, API `127.0.0.1:3199`, MariaDB `127.0.0.1:3306`, review clone `zafira_laytime_review_20261130`. Both migrations checked ready. An isolated test user was granted Laytime authority only in this clone.
- `backend/scripts/laytime-options-clone-evidence.mjs` runs authenticated HTTP Save, reload, Close, both report modes, freight invoice and rejection checks against fixed fixtures in that clone. It verifies the database identity and the review actor before exercising writes. Run from `backend` with `LAYTIME_REVIEW_AUTH` supplied as the temporary account JSON and `pdftotext` on PATH.
- The browser was signed in through the application login. Dry's switches locked each other. A real editor Save exposed an unresolved duration helper reference that the API tests did not exercise. After fixing it, both the Dry and Tanker editor Saves succeeded. A fresh API read confirmed both manual port names and the unchanged USD 2,400 and USD 20,000 amounts. The Tanker editor showed 72 h allowed, 100 h actual and 24 h on demurrage, with both provisional switches disabled.
- After the latest review fix, 118 backend and 134 frontend suite tests passed. The separate Tanker validation and helper run passed 26 tests, including the new closed-conflict case for Dry and Tanker. The frontend production build passed.
- The restarted review API passed the authenticated evidence script, including rejected early Close, protection of an existing early-closed snapshot, version invalidation when an upstream port closes, one freight invoice credit, and locked historical amounts on GET and PDF. The closed editor state was verified by the frontend test. The earlier signed-in browser Save evidence covers the editable path.
- The authenticated SOA read returned HTTP 200. Posted ledger balance reconciliation remains open.

## Remaining commercial decisions

1. Choose the Tanker allowance carry and charge rate unit.
2. Specify where the preceding reversible port settles when the next port switches to Detention.
3. Specify how weighted deductions affect a Detention bill. Standard Dry/Tanker deductions continue to follow OWNER_DECISIONS.
4. The freight invoice amount was reconciled on the review clone. The SOA's posted ledger balance requires finance-side evidence. Preserve the existing report selection rules until there is a confirmed change.
