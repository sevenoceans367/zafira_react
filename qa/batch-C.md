# Batch C results — Group Payments QA (negative, regression, performance, mobile)

Run 2026-12-04 17:37–18:08 +05:30 by the Batch C executor. Candidate: `D:/Codeit/Worktrees/zafira_react/audit-group-payments`, HEAD `e35b3950dc8bbe14bab9b8b4e61e505453ba0159` at start and end. `git status --short` showed only untracked `backend/attachment/*` files at start and end (no tracked edits). Clone DB 127.0.0.1:13357 schema zafira, strict SQL mode (`STRICT_TRANS_TABLES,STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,...`). Port 3306 never touched. `qa/MATRIX_CHANGED` was absent at start and at the end, so no result depended on a changed approval matrix. Evidence: `qa/results/C/` (copy of `qa/evidence/C/`). Runner scripts: `qa/c-*.mjs`.

## Tally

| Verdict | Count | Cases |
| --- | ---: | --- |
| PASS | 8 | C-02, C-03, C-04, C-05, C-07, C-08, C-09, C-10 (commands only, see its row) |
| FAIL | 2 | C-01, C-06 |
| NOT RUN | 0 cases | NOT RUN sub-checks are named in the rows (old-code timing, C-10 cross-batch tally and common cleanup) |

## Results

| Case | Title | Verdict | Expected | Actual | Evidence (under results/C/) |
| --- | --- | --- | --- | --- | --- |
| C-01 | No-rights create and workflow denial | **FAIL** | All unauthorized creates 403, draft writes at a disallowed stage 409, C rows and side effects unchanged, none/acc detail read-only at stage 0, creator gets draft actions | HTTP and DB parts PASS: none, mgmt, acc POST `/` and `/tc` all 403 (6 of 6), C census hash identical before and after (`e90f4b430dfaf492`); none PUT target 0 and 1 on the stage-0 draft: 409 each; acc PUT targets 0 and 6 at state 6: 409 each, rows unchanged; none/acc/mgmt detail: actions empty, canEdit false; creator: Submit to edit (0) and Send for Approval (1). UI: none sees no Add New and both Add routes show "You do not have permission to create group payments." with no form. **Side-effect subcheck FAIL:** the 6 rejected 403 POSTs each left 2 uploaded files on disk (12 files). | C-01/api-results.json, ui-results.json, census-*.json, screenshots *.png, upload-manifest-wpq-c.txt |
| C-02 | Required fields, single invalid row, atomicity | PASS | Specific message per missing required field, no 5xx, no master/line/activity writes on invalid input, unknown or stale lines rejected, rejected two-line POST persists nothing, foreign reqId rejected | UI Add: no vendor "Please select a vendor.", no date "Please enter Payment/SOA Date.", no bank "Please select Banking Details.", no line "Please select at least one cost line.", selected line with blank fields "Selected cost lines need Payment No, Actual Amount, and Remarks."; 0 POST/PUT fired. API create (400): omit/blank selVendor, txtPaymentDate, selBankingDetails, lines (omitted or []), blank paymentNo, actual, remarks each with a field-specific message; non-numeric rate 400 "Exchange Rate must be a number."; stale already-requested line 409; two-line request (valid 95.00 first, nonexistent key second) 409 "Line 2 ... no longer available", census unchanged. PUT on draft: foreign real reqId (2) and nonexistent reqId both 400 "Line N does not belong to this group payment.", foreign seed request rows byte-identical, omitted/blank date or bank 400, bad paymentStatus 400. No 5xx. See notes N1, N2, N3. | C-02/api-results.json, api-results-rerun.json, ui-results.json, accidental-create-*.json |
| C-03 | No banking, invalid bank, no lines | PASS | QGPC02 60.00 + banking [], blocks save; QGPC03 records [] + bank 991023, empty state, blocks save; wrong-vendor bank rejected; prior vendor's line/bank cleared | cost-lines: QGPC01 one 95.00 line + [991021]; QGPC02 one 60.00 line + []; QGPC03 [] + [991023]. UI: switching vendor clears bank selection and lines; QGPC02 line selected + date, Save gives "Please select Banking Details."; QGPC03 shows "No unpaid cost lines for the selected vendor and filters." and Save gives "Please select at least one cost line."; 0 POSTs. API POST: QGPC02 no bank 400 "Banking Details are required."; QGPC02 with 991021, QGPC02 with 991023, QGPC01 with 991023, QGPC01 with 555555 all 400 "Banking Details do not belong to this vendor."; QGPC03 empty lines 400; forged line from another vendor 409 (x2). Census unchanged. QGPC02 shows an empty bank dropdown with no explanation (N5). | C-03/api-results.json, ui-results.json, ui-qgpc0*.png |
| C-04 | Blank/zero amounts and rate | PASS (decisions pending, N3) | Display: blank/0 amount 0.00, zero rate 0.00, blank rate = 1, 1.25 gives 62.50, no NaN, no stale Actual; PUT: rejected with 400 and unchanged, or accepted with UI and DB agreeing | UI Add (no submit): invoice 50 copies to Actual 50, clearing invoice clears Actual, rate blank 50.00, rate 0 0.00, rate 1.25 62.50, actual 0 or blank 0.00, no NaN/Infinity, 0 POSTs. PUT matrix below: every case accepted (200), draft restored byte-identical after each and at the end. | C-04/ui-results.json, api-results.json, ui-*.png |
| C-05 | Rapid repeat and stale workflow submit | PASS | One committed transition, others 409, one active alert to 202, one recent entry | 2 concurrent PUT target 1: 200 and 409 (start offset 8 ms, end 191/196 ms). 6 concurrent on a cloned draft: one 200, five 409. Sequential repeat 409; stale creator target 0 at status 1: 409. Draft 8: status 1, APPROVERS '202', exactly 1 active alert (to 202, by 201), recent entries 26 -> 27 (+1, "Combined SOA Payable (QGPC-EDGE) Updated Successfully."), clone also +1 alert +1 recent. Creator detail at 1: actions [] and canEdit false; l1 sees Send for Review (2) and Submit & Approve (3). Browser: double-click on the confirm button of a fresh stage-0 draft sent exactly 1 PUT; DB: status 1, 1 alert, 1 recent. | C-05/api-results.json, api-results-race.json, ui-dblclick.json, counts-*.json, ui-dblclick-*.png |
| C-06 | Strict-mode date boundaries and optional-date round trip | **FAIL** | Invalid dates and a blank required date give actionable UI/API validation and 400 with state unchanged, never 0000-00-00 or 1970-01-01; blank invoice date NULL; leap day persists and reloads as 29-02-2024; optional-date choice recorded | API PASS: 15 invalid combos (31-02-2025, 00-00-0000, abc, 2025-13-45, 1-1-1 on payment, exchange and invoice date) all 400 with "must be dd-mm-yyyy", 0 state change, 0 recent rows, no bad dates stored; blank Payment/SOA Date 400; non-leap 29-02-2025 400; blank invoice date stored NULL; leap 29-02-2024 stored 2024-02-29 on all three fields and reloads as 29-02-2024; blank exchange date stored NULL (v5's choice for the optional date, recorded). **UI FAIL:** typing 31-02-2025 into Payment/SOA Date on the detail page is silently turned into 03-03-2025 and saved (PUT 200). Blank date in the UI is blocked with "Please enter Payment/SOA Date." | C-06/api-results.json, ui-results.json, ui-silent-rollover-stored.json, sqlmode.json |
| C-07 | Spot request-port-cost and both payment grids regression | PASS | No exceptions, 500s or endless loaders; Spot seed 409850.25 shows SOA-0002-2026 and hold; TC paid 3980.50 shows SOA-TC-0002-2026; grids load fixture refs and keep actions | As gp_mgmt. 4 routes loaded, 0 HTTP >= 400, 0 pageerrors, 0 console errors, no loader left. Spot request-port-cost: Total payable 409,850.25, Paid Payment row `BNK-INV-88213`, SOA ID `SOA-0002-2026`, date 18-11-2026, plus the notice "An approved accrual already exists for this cost, so no further payment can be raised here." (this is the hold state; DB: STATUS 5, payment_hold). TC payment advice: Saved Payments row "Final OSB TC25002 OCT (SOA-TC-0002-2026) 3980.50 Payment Actioned" (DB: P_AMT 3980.50, P_DATE 2026-10-22). Spot grid VOY 26001-10 shows Create/Edit invoice and expense actions (VLSFO Net SENTOSA SHIP BROKERS Create $410,111.51). TC grid shows Invoice and Payment actions. The grid pages themselves do not print the SOA number. Back navigation was not exercised separately. These pages are not in the feature diff. | C-07/results.json, grid-actions*.json, tc-advice-detail.json, *.png |
| C-08 | Large list performance, bounded paging, 500-row regression | PASS | 1600/1600/3200 QA-scoped, 25 per full page, no dup or missing, bounded responses, timings reported | SQL: 1600 Spot + 1600 TC in 2017 (QGPC-PAGE-). API pageSize=25, search=QGPC-PAGE, year=2017: Spot 64 pages, TC 64, All 128, 0 duplicates, all pages full, order correct (Spot id desc, TC id asc, All date desc then id desc), page 65 / 129 / 9999 return 200 with 0 rows and the unchanged total (no clamp). Every response <= 25 records (<= 8979 bytes). Browser (All, 2017, QGPC-PAGE): 65 list requests, all 200 to `/all?...&pageSize=50`, max 50 records / 17,746 bytes, page 2, page 22 and last page 64 reached via Next (the pager has no random access). Timings below. | C-08-before.jsonl, C-08-after.jsonl, C-08-paging.json, C-08-sql-counts.txt, C-08/ui-results.json |
| C-09 | 390 px list, add and detail usability | PASS | No document-wide horizontal overflow, wide grids scroll in their region, controls reachable | creator and mgmt at 390x844: 10 views, `documentElement.scrollWidth` 390 on all, no elements overflowing outside a scroller, 0 pageerrors, 0 5xx. List table scrolls inside its own region (scrollWidth 1122 vs 340); mgmt Open button (x=1052 before scrolling) is reachable and topmost after scrolling that region; Add New, Contract type, Year, search, Next, Details icon, Save, Cancel, Submit to edit, Send for Approval, Attach and TC Business Type dropdown (Tanker selected) all inside the viewport and not covered. Contract, year and calendar popups stay inside the viewport. The Add cost grid reflows to stacked cards (no inner scroll needed). mgmt: Open on the four status-1 rows, none on the status-0 row, detail read-only (no action buttons, rate read-only). Editable portion captured on a stage-0 clone of the C draft because C-05 had already moved the original (see N6). Small tap targets in N7. | C-09/results.json, results-reach.json, 01..17 *.png |
| C-10 | Release checks | PASS (commands only) | backend tests, frontend tests and frontend build exit 0; all cases have results; no residue | `npm test` backend: exit 0, 261 pass / 0 fail / 0 skipped (11.4 s, DB env vars unset so no DB connection). `npm test` frontend: exit 0, 233 pass / 0 fail (1.7 s). `npm run build` frontend: exit 0 in 43 s, run with `--outDir` pointed at scratch so nothing was written into the served worktree. Batch C cleanup verified (below). **NOT RUN:** the A/B/C combined tally, other batches' residue, common cleanup, and the A-06 dead-export check (not mine). | C-10-backend-test.log, C-10-frontend-test.log, C-10-frontend-build.log, post-cleanup-verify.json |

## FAIL details

### C-01 FAIL — rejected requests leave uploaded files on disk
- **Repro:** log in as gp_none (or gp_mgmt, gp_acc). `POST http://127.0.0.1:3103/api/internal-user/combined-soa-payable/` (or `/tc`) as multipart with any `attach_file` and `attach_file_1` file plus the normal fields. Response is 403 "You do not have rights to create Group Payments." Then list `backend/attachment/`.
- **Observed:** 2 new files per rejected request (`<ts>_<rand>_wpq-c-c01-header.txt`, `..._line.txt`): 6 requests, 12 files, none referenced by any DB row. The same happens on every 400/409 with files: 21 more files from C-02 (2 of them belong to the two undone accidental creates, N4) and 8 from C-03. 41 unreferenced files total, all removed at cleanup.
- **Expected:** no side effects from a rejected request (C-01 "unchanged C rows/side effects"); at least no files left in the upload directory.
- **Best guess at fault:** `backend/src/routes/combinedSoaPayable.js:20-44` (`withUpload` runs multer `diskStorage` before any rights or validation check) and `:46-56` (`handle` never unlinks `req.files` on error); the checks live later in `combinedSoaPayableService.js` `createGroupPayment`/`updateGroupPayment`. Fix: check rights first, or delete `req.files` in the error path.
- Impact: a no-rights user can fill the upload directory (25 MB x 50 files per request, no auth gate before write).

### C-06 FAIL — UI silently rolls an impossible date over and saves it
- **Repro:** gp_creator, open `/internal-user/vc/group-payments/spot/8` (stage 0 draft). Click Payment/SOA Date, type `31-02-2025`, press Enter. The field now shows `03-03-2025`. Click Submit to edit, confirm. PUT returns 200.
- **Observed:** `combined_soa_payable_master.SOA_DATE` became `2025-03-03` (before: 2024-12-04), one recent_work row written. The UI shows no error. (I restored the draft by API afterwards and verified it matches the original row.)
- **Expected:** actionable validation, stored state unchanged. The API gives this for the same text (400 "Payment/SOA Date must be dd-mm-yyyy.", C-06 API rows below), so the server is correct and only the browser path is wrong.
- **Best guess at fault:** the shared date control: `frontend/packages/shared-ui/src/components/DmyDateInput.jsx` with `dmyDateInputController.js` (`parseFlexibleDate` result committed at lines ~91, 151, 218), a rolled-over JS Date. This component is not in the feature diff (`git diff --name-only origin/main..HEAD` has no shared-ui files), so it is pre-existing, but Group Payments exposes it on three date fields. I tested the UI only on Payment/SOA Date; Exchange Date and Invoice Date use the same component and were not typed into.

## Observations and decisions needed (not counted as FAIL)

- **N1** Omitting `selYear` on Spot create returns 201: the server defaults to the current year (`combinedSoaPayableDb.js:1096`). Decide whether it should be required.
- **N2** Omitting `selExchangeCurrency` on Spot create returns 201 and stores EXCHANGE_CURRENCY = '' on master and request. The UI always sends USD, so only direct API callers hit this. Decide whether currency is required.
- **N3** (C-04) Blank `txtExchangeRate` on PUT is stored as `0.00000`, so the reloaded detail shows rate 0 and converted 0.00. The Add form preview treats blank as 1 (50.00) and the UI save path sends `'1'` for a blank rate (`groupPaymentForm.js:39`), so UI users are not affected; API callers are. Rate `-1` is accepted and stored (converted -75.00); the Add form preview also shows -50.00. Zero rate is stored and shows 0.00 (matches the plan's Legacy note). Blank invoice amount stores 0.00 (not NULL); actual blank or 0 stores 0.00. Decision needed: reject blank/zero/negative rate and blank/zero actual with 400, or accept. The Add form's preview of a non-numeric rate ("abc") shows 50.00 (as 1); the server rejects it with 400 on create.
- **N4** Accidental creates, both undone: two probes that I expected to fail were accepted (N1 and N2) and created Spot SOAs numbered `SOA-0007-2026` (soaId 1671 at ~17:44:40, soaId 1672 at ~17:46) for vendor QGPC01 with payment date 2024-12-04. Each took the next 2026 Spot serial and consumed the 95.00 brokerage line, which masked three later probes until I re-ran them. I recorded the rows (`C-02/accidental-create-rows.json`, `accidental-create-2-omit-currency.json`) and deleted the master, request and recent_work rows within minutes (guards matched vendor, remarks and one recent row each). The 2026 next serial was 7 before and after. If Batch A snapshotted "next Spot serial" in that window it may have seen 8. The SOAID auto-increment moved (1671, 1672 unused). Also noted, not tested: serial is chosen from the current year while SOA_DATE is the back-dated payment date, so a 2024-dated SOA-0007-2026 is outside the `YEAR(SOA_DATE)=YEAR(CURRENT_DATE)` MAX and a later create could reuse 0007.
- **N5** QGPC02 (no bank) shows an empty Banking Details dropdown with no explanation; save is blocked by the generic "Please select Banking Details." message.
- **N6** C-05 ran before C-09 and the C-04/C-06 restore PUTs each add a recent_work row, so the C-05 "existing edit entries" baseline was 26 (all earlier C writes on that draft). The editable C-09 view used `QGPC-EDGE5`, a stage-0 clone of the same fixture draft; the management view used the original draft at status 1.
- **N7** At 390 px several tap targets are small: pager arrows 24x24, Details icon 26x26, line Attach 60x22, header search input 20 px high. Nothing was clipped or unreachable.
- **N8** The API server restarted once at about 17:37 (connection refused for a few seconds, then healthy) before my benchmark, and the helper `scripts/probes.mjs` `readList()` does not accept the live envelope (`recordsTotal`), so `probes.mjs bench` aborts with "List envelope changed". I used `qa/c-bench.mjs`, an unchanged copy of the benchmark with only that envelope fix. A QA-script defect, not an app defect.
- **N9** TC create under no rights was probed with the real seed TC line identity (COMID 1, TC_SLAVE/MAIN_TC_SLAVE/DESCID from `request_mastertc` SOAID 1); the rights check answered 403 before any data validation, as required.

## C-08 timings (creator, pageSize=25, 11 samples after 2 warm-ups, ms)

Same machine, same role, same query strings. "Before" = after C setup, before bulk (2017 empty, other years as listed); "after" = 1600 Spot + 1600 TC added in 2017. Other batches were sending traffic to the same API during both runs, and the API had restarted just before "before", so treat the numbers as indicative. No latency threshold exists (open question 5), so none is applied. Old-code (origin/main) timing: **NOT RUN**, I do not run other revisions in this worktree. Reading origin/main source (`git show`): its list SQL already used `LIMIT ? OFFSET ?` for Spot and TC, with no year filter and no `/all`; I could not confirm the plan's "500-per-trade cap" in that file, so the "past the old 500 cap" comparison is source-read only.

| Route | Before: rows/total | Before median / p95 | After: rows/total | After median / p95 | Median ratio | Bytes (before -> after) |
| --- | --- | --- | --- | --- | --- | --- |
| `/ (spot)` | 25/69 | 86.5 / 136.0 | 25/1669 | 100.2 / 172.7 | 1.2x | 8831 -> 8944 |
| `/tc` | 25/65 | 26.5 / 32.0 | 25/1665 | 21.2 / 29.2 | 0.8x | 8734 -> 8741 |
| `/all` | 25/134 | 115.6 / 133.0 | 25/3334 | 367.2 / 427.2 | 3.2x | 8952 -> 8958 |
| `?year=2017` | 0/0 | 14.3 / 17.6 | 25/1600 | 93.7 / 111.9 | 6.6x | 137 -> 8944 |
| `/tc?year=2017` | 0/0 | 13.3 / 20.7 | 25/1600 | 25.8 / 33.0 | 1.9x | 135 -> 8742 |
| `/all?year=2017` | 0/0 | 76.6 / 96.2 | 25/3200 | 536.3 / 708.3 | 7.0x | 136 -> 8856 |
| `?year=2017&page=22` | 0/0 | 22.2 / 81.0 | 25/1600 | 71.1 / 113.2 | 3.2x | 138 -> 8979 |
| `/tc?year=2017&page=22` | 0/0 | 18.8 / 49.4 | 25/1600 | 41.4 / 91.3 | 2.2x | 136 -> 8827 |
| `/all?year=2017&page=22` | 0/0 | 121.0 / 245.9 | 25/3200 | 375.0 / 705.6 | 3.1x | 137 -> 8835 |

The merged `/all` route is the slowest and grows with the total (about 0.54 s median at 3200 rows for year 2017, up to 1.2 s for one deep page in the 128-page sweep). Single-variant pages: Spot p95 up to 173 ms (no year filter, 1669 rows) and 113 ms on 2017 pages; TC p95 up to 91 ms.

### C-08 paging sweep (search=QGPC-PAGE, year=2017, pageSize=25)

| Variant | Total | Pages | Unique keys | Dups | Page sizes | Order OK | Page beyond last | Page 9999 | Max ms |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: |
| spot | 1600 | 64 | 1600 | 0 | 64/64 full, last 25 | true | 200, 0 rows, total 1600 | 200, 0 rows | 149.4 |
| tc | 1600 | 64 | 1600 | 0 | 64/64 full, last 25 | true | 200, 0 rows, total 1600 | 200, 0 rows | 140.3 |
| all | 3200 | 128 | 3200 | 0 | 128/128 full, last 25 | true | 200, 0 rows, total 3200 | 200, 0 rows | 1219.2 |

## C-04 PUT matrix (draft 8, target 0, one change per request; restored after each)

| Case | Sent | HTTP | Stored | Detail exchange amount |
| --- | --- | --- | --- | --- |
| invoice_blank_actual_75 | {"rate":"1","invoiceAmount":"","actual":"75.00"} | 200 | inv 0.00 / actual 75.00 / rate 1.00000 | 75.00 |
| actual_blank_invoice_75 | {"rate":"1","invoiceAmount":"75.00","actual":""} | 200 | inv 75.00 / actual 0.00 / rate 1.00000 | 0.00 |
| actual_zero_invoice_75 | {"rate":"1","invoiceAmount":"75.00","actual":"0"} | 200 | inv 75.00 / actual 0.00 / rate 1.00000 | 0.00 |
| rate_blank | {"rate":"","invoiceAmount":"75.00","actual":"75.00"} | 200 | inv 75.00 / actual 75.00 / rate 0.00000 | 0.00 |
| rate_zero | {"rate":"0","invoiceAmount":"75.00","actual":"75.00"} | 200 | inv 75.00 / actual 75.00 / rate 0.00000 | 0.00 |
| rate_negative | {"rate":"-1","invoiceAmount":"75.00","actual":"75.00"} | 200 | inv 75.00 / actual 75.00 / rate -1.00000 | -75.00 |
| rate_1.25_control | {"rate":"1.25","invoiceAmount":"75.00","actual":"75.00"} | 200 | inv 75.00 / actual 75.00 / rate 1.25000 | 93.75 |

## C-06 API matrix (draft 8, target 0, one change per request)

| Case | HTTP | Message | Stored SOA / exchange / invoice dates | Recent rows added | 0000/1970 stored |
| --- | --- | --- | --- | ---: | --- |
| payment_date_31-02-2025 | 400 | Payment/SOA Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| exchange_date_31-02-2025 | 400 | Exchange Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| invoice_date_31-02-2025 | 400 | Line 1: Vendor Invoice Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| payment_date_00-00-0000 | 400 | Payment/SOA Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| exchange_date_00-00-0000 | 400 | Exchange Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| invoice_date_00-00-0000 | 400 | Line 1: Vendor Invoice Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| payment_date_abc | 400 | Payment/SOA Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| exchange_date_abc | 400 | Exchange Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| invoice_date_abc | 400 | Line 1: Vendor Invoice Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| payment_date_2025-13-45 | 400 | Payment/SOA Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| exchange_date_2025-13-45 | 400 | Exchange Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| invoice_date_2025-13-45 | 400 | Line 1: Vendor Invoice Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| payment_date_1-1-1 | 400 | Payment/SOA Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| exchange_date_1-1-1 | 400 | Exchange Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| invoice_date_1-1-1 | 400 | Line 1: Vendor Invoice Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| payment_date_blank | 400 | Payment/SOA Date is required. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |
| invoice_date_blank | 200 | ok | 2024-12-04 / 2024-12-04 / null | 1 | false |
| exchange_date_blank | 200 | ok | 2024-12-04 / null / 2024-12-04 | 1 | false |
| payment_date_leap_29-02-2024 | 200 | ok | 2024-02-29 / 2024-12-04 / 2024-12-04 | 1 | false |
| exchange_date_leap_29-02-2024 | 200 | ok | 2024-12-04 / 2024-02-29 / 2024-12-04 | 1 | false |
| invoice_date_leap_29-02-2024 | 200 | ok | 2024-12-04 / 2024-12-04 / 2024-02-29 | 1 | false |
| payment_date_nonleap_29-02-2025 | 400 | Payment/SOA Date must be dd-mm-yyyy. | 2024-12-04 / 2024-12-04 / 2024-12-04 | 0 | false |

## Fixtures and cleanup

Setup `fixtures.mjs C setup`: soaId 8, reqId 11, fca 5175/5176 (`C/setup-output.txt`). Bulk `fixtures.mjs C bulk`: 1600 Spot + 1600 TC in 2017. Extra C-owned fixtures I added (all QGPC01): clone drafts `QGPC-EDGE2` (1673), `QGPC-EDGE3` (1674), `QGPC-EDGE4` (1675), `QGPC-EDGE5` (1676) copied from the C draft with SQL.

Cleanup `fixtures.mjs C cleanup --write` ran at 18:07 (`C/cleanup-output.txt`). Then I deleted exactly the 41 `wpq-c-c0[123]-*.txt` files listed in `C/upload-manifest-wpq-c.txt` from `backend/attachment/` (none referenced by any row; names matched a strict pattern; paths resolved inside the upload dir). Verification (`C/post-cleanup-verify.json`): 0 QGPC vendors, 0 banks 991021/991023, 0 QGPC Spot or TC masters, 0 requests, 0 estimate headers (700301/700302) and slave rows, 0 recent_work rows, 0 alerts for the removed SOAIDs, 0 masters dated 2017 (API year=2017 total 0), 0 remaining `wpq-c-` files. Baseline seeds unchanged versus the plan: Spot 1..5 statuses 1/5/6/0/2 with request sums 71000.00 / 409850.25 / 720.00 / 17500.00 / 9500.00; TC 1..2 statuses 3/6. Batch A (62 QGPA spot masters) and Batch B (1 QGPB spot master) rows were still present and untouched by me.
