# Group Payments (Combined SOA Payable) — full build plan

Owner: naki. Coordinator: main Claude thread. Date: 2026-12-04.
Canonical behaviour: **Bainbridge Legacy PHP** at `C:\xampp\htdocs\bainbridge` (STRICTLY READ-ONLY: never run git writes there, never edit files there).
Goal: make SOC > Group Payments in Zafira v5 work end to end (list, add, open/edit, approval workflow, re-open, PDF) for Spot and TC, keeping the existing v5 redesign look.

## Workspace (shared by all build agents)

| What | Value |
|---|---|
| Worktree | `D:\Codeit\Worktrees\zafira_react\audit-group-payments` (branch `feat/group-payments`, from origin/main 064ae10) |
| Clone DB | MariaDB 10.1 on `127.0.0.1:13357`, schema `zafira`, user root, no password. Copy of local 3306 `zafira` taken 2026-12-04, includes 5 Spot + 2 TC seeded SOAs (REMARKS start `[SEED-GP-20261204]`). sql_mode is STRICT like 3306 (no zero dates). |
| Running stack | API `http://127.0.0.1:3103` (node --watch-path=src, reloads on save), UI `http://127.0.0.1:5303` (Vite HMR). Already running on the clone. Do NOT start or stop stacks; do NOT touch port 3306 or XAMPP. |
| DB access | `mysql-cli --host 127.0.0.1 --port 13357 --user root --password "" --db zafira -f table query "..."` (add `--write` for DML). Before any write check `SELECT @@port` = 13357. **Never write to 3306.** |
| Login | QA users on the clone are listed in `D:\Codeit\audits\group-payments-2026-12-04\plan\qa-logins.md` (created by the coordinator). Plain-text passwords in `login.PASSWORD` (clone only). |
| Git | **Agents do not commit, push, stash, reset or checkout.** The coordinator commits in logical groups. Stay inside your file ownership list. |

## Legacy map (read these, they are the spec)

| Area | Legacy source |
|---|---|
| List Spot | `internal-user/dryout/combined_payable_soa.php` (query lines ~103-150; mgmt "Open" lines 12-21, 147-150) |
| List TC | `internal-user/dryout/combined_payable_soa_tc.php` (ORDER BY SOAID ASC; voyage = latest `chartering_estimate_tc_master.TC_NO` per request row) |
| Add Spot | `internal-user/dryout/addcombinedpayablesoa.php` — the **inline PHP** cost-line queries (lines ~220-530) are the active path (not options.php 111). JS: `getExchangeAmountCal`, `setamtinActAmt`, `setValinRemarks`, `getSelect` validation. |
| Add TC | `internal-user/dryout/addcombinedpayablesoa_tc.php` + `options.php` `getCombinedSOAPayableDataTC()` (line ~40332, case 114) |
| Save | `includes/functions_internal_user_dryout.inc.php`: `createCombinedSOAPayable()` 40202, `getMessageNumberForCombinedSOAPayable()`, `createCombinedSOAPayableTC()` 43901, `getMessageNumberForCombinedSOAPayableTC()` ~43877 |
| Update / workflow | `internal-user/dryout/updatecombinedpayablesoa.php` (+ `_tc.php`), `updateCombinedSOAPayable()` 44257, `updateCombinedSOAPayableTC()` 44489 |
| PDF | `internal-user/dryout/allPdf.php` `id=90&csp=SOAID` (Spot), `id=91&csp=SOAID` (TC) |
| Helpers | `getVendorListNewUpdate`, `getYearList`, `getCurrencyList`, `getApproverListBasedOnApprovalMatrix`, `getBankingDetailsDataWithJsonVendor`, `getUsersWithAuthority`, `getUserAuthority`, `saveUserAlerts`, `inactiveUserAlerts`, `getCompareEstimateData`, `getVendorListNewData` in the same functions file |

Existing v5 code to reuse as the pattern: `backend/src/services/requestPortCostDb.js` (request_master writes, approval matrix helpers, `allowedSaveStatuses`, alerts, recent_work, reopen, PDF data), `requestPortCostPdfService.js` (pdfkit PDF with logo), `backend/src/utils/ticketAttachments.js` (multer disk storage + `mapUploadedFiles`), `frontend/pages/internal-user/ops/OpsVcRequestPortCostPage.jsx` (approver multi-select, attachments, action buttons in the v5 style), shared-ui `AttachmentDropzone`, `StatusBadge`, `CardSelect`, `DmyDateInput`.

## Status workflow (port exactly)

Statuses: 0 Submit to Edit · 1 Level 1 Approval Pending · 2 Sent for Review To Creator · 3 Level 2 Approval Pending · 4 Sent for Review To Approver 1 · 5 Pending for Payment · 6 Paid.
Authorities (table `approval_matrix`, per LOGINID): `SOA_CHK_CRETR` creator, `SOA_CHK_APP_1` L1, `SOA_CHK_APP_2` L2, `SOA_CHK_ACC` accounts. `app1Users` / `app2Users` = whether ANY user holds that authority.

Actions shown on the open page (first matching branch wins, exactly like Legacy):
1. status ∈ {0,2} and user is creator → **Submit to edit** (→0) and **Send for Approval** (→ 5 if no app1 and no app2 users; 4 if no app1 but app2 users; else 1). Send for Approval to 1 requires at least one Level 1 approver selected.
2. status ∈ {1,4} and user is L1 → **Send for Review** (→2) and **Submit & Approve** (→ 5 if no app2 users else 3).
3. status = 3 and user is L2 → **Send for Review** (→ 2 if no app1 users else 4) and **Submit & Approve** (→5).
4. status = 5 and user is accounts → **Approve** (→6, Paid).
5. otherwise no actions: page is read-only.
The server recomputes this list and rejects (409) any target status not in it (fail closed). Management user (`login.USER_TYPE = 'mgmt_user'`, check how requestPortCostDb derives `mgmt`) gets **Open** on the list for any status ≠ 0 → sets master STATUS = 0 (Legacy touches only the master row).

Update side effects (`updateCombinedSOAPayable`): master REMARKS, UPLOAD/UPLOAD_NAME (kept + new), APPROVERS (only when target status is 0 or 1, else keep), STATUS, ACC_USER (= current user when target is 5, else keep), EXCHANGE_CURRENCY/DATE/RATE, BANKING_ID, PAYMENT_STATUS. Each request row: PAYMENT_NO, DATE (= SOA date), REMARKS, TTL_OUTSTANDINGS/BAL_OUTSTANDINGS/REQ_TO_PAY/NET_AMT (= actual), STATUS (= target; if target is 6 then STATUS 5 + P_AMT = actual, P_DATE = today, P_REMARKS 'Paid'), INVOICE_AMT, INVOICE_DATE, UPLOAD/UPLOAD_NAME (= master upload), APPROVERS, EXCHANGE_*, VENDOR_SLAVEID (= banking RANDOMID), ATTACHMENTS/ATTACHMENTS_NAME (kept + new), ACC_USER, PAYMENT_STATUS, COST_DESC. Then `inactiveUserAlerts('COMBINED SOA PAYABLE'|'COMBINED SOA PAYABLE TC', id)`, alerts per Legacy (1 → selected L1 approvers, or app2 users if none; 2 → creator; 4 → selected L1 approvers; 3 → app2 users; 5 → accounts users, "Approved"), recent_work "Combined SOA Payable (SOA_NO) Updated Successfully.". Read the TC function for its differences.

Legacy defects NOT to port (decided; reported to naki at the end):
- Update recomputes CP_DATE / VESSELID from an undefined `$comid` and BANKING_DETAILS from an undefined `$selVendor`, blanking them. v5 keeps the create-time values.
- Update never saves the edited Payment/SOA Date on the master. v5 saves master SOA_DATE too (the field is editable on the page).
- Brokerage lines on the Spot add grid show "Bunkers Nett Supply" as their visible Cost Type although they are stored as "Operational Costs (Others)". v5 shows the stored NAME, like the Legacy update page.
- Empty invoice dates become 1970-01-01 in Legacy; v5 stores NULL.

Kept v5 redesign choices (owner can veto): header attachment dropzone on Add also saves to master UPLOAD (Legacy update page has header attachments; Legacy create ignores them). No "Add Cost Line" / free-text rows (Legacy has none). Approval email / auto PDF email on status 5 is dropped (precedent: Operational Costs Payment, owner decision 2026-12-03).

## API contract (base `/api/internal-user/combined-soa-payable`; `{v}` = `spot` | `tc`)

Keep the existing list routes working (`GET /` = Spot, `GET /tc` = TC) and add:

| Method | Path | Purpose |
|---|---|---|
| GET | `/all?search&year&page&pageSize` | Spot + TC in one server-paged list (UNION ALL), each row tagged `variant`. Spot DESC by SOAID first then TC? → order by SOA_DATE DESC, SOAID DESC for the merged view; single-variant lists keep Legacy order (Spot SOAID DESC, TC SOAID ASC). `year` filters YEAR(SOA_DATE) server-side on every list route. |
| GET | `/lookups?contractType={v}` | `{ vendors:[{id: vendor CODE, name}], currencies:[{id,name}], years:[...], businessTypes:[...] (tc), canCreate }` from DB (Legacy helpers). No hardcoded lists. |
| GET | `/cost-lines?contractType={v}&selVendor=CODE&selYear=YYYY&businessType=` | `{ records:[line], banking:[bank] }`. `line` = `{ key, comId, voyageNo, vessel, costDesc, costType (NAME), nameId, gradeId, accountType, port, vendor, estimated, tcSlave, mainTcSlave, descId }`. `bank` = `{ id: RANDOMID, label: "NAME - ACCOUNTNO - IBAN_NO", name, address, accountNo, ibanNo, ibanRemarks, bankName, bankAddress, swiftCode, usCorresBank }`. Exact Legacy queries, including the "already requested" exclusions and latest-FCAID-per-COMID + year filter. |
| POST | `/` (spot), `/tc` | multipart. Fields: `selVendor, selYear (spot), businessType (tc), txtPaymentDate (dd-mm-yyyy), selExchangeCurrency, txtExchangeDate, txtExchangeRate, selBankingDetails (RANDOMID), txtRemarks, lines` (JSON array of selected lines: the `line` keys above + `invoiceAmount, invoiceDate, paymentNo, actual, remarks, fileField`). Files: header `attach_file`, per line the field named in `fileField` (e.g. `attach_file_3`). Returns `201 { soaId, soaNo, variant }`. Requires SOA_CHK_CRETR (403 otherwise). One DB transaction. |
| GET | `/{v}/:soaId` | Detail: `{ variant, soaId, soaNo, soaDate, vendor:{code,name}, status, statusLabel, statusTone, paymentStatus, exchangeCurrency, exchangeDate, exchangeRate, bankingId, banking:[bank], remarks, attachments:[{file,name,url}], approvers:[loginId], approverOptions:[{id,name}], currencies, lines:[{reqId, comId, voyageNo, vessel, costDesc, costType, invoiceAmount, invoiceDate, paymentNo, estimated, actual, remarks, attachments:[{file,name,url}]}], totals:{estimated, actual, exchange}, actions:[{status, label, tone}], canEdit (actions.length>0), canReopen, pdfUrl }` |
| PUT | `/{v}/:soaId` | multipart. Fields: `status` (target), `txtPaymentDate, selExchangeCurrency, txtExchangeDate, txtExchangeRate, selBankingDetails, txtRemarks, paymentStatus (payment_hold|payment_payable), approvers` (JSON array of LOGINIDs), `keepAttachments` (JSON array of stored file names to keep on the master), `lines` (JSON `[{reqId, invoiceAmount, invoiceDate, paymentNo, actual, remarks, keepAttachments:[file], fileField}]`). Files: `attach_file` header, per-line `fileField`. 409 if status not allowed, 400 on validation. Returns detail. |
| POST | `/{v}/:soaId/reopen` | mgmt only (403 otherwise). STATUS → 0. |
| GET | `/{v}/:soaId/pdf` | `application/pdf`, allPdf id 90 (spot) / 91 (tc) layout. |

List row shape (all list routes): existing fields + `variant`, `voyageNumbers`, `soaAmount` ("0" when no lines, Legacy), `canReopen`, `detailPath` (React path `/internal-user/vc/group-payments/{v}/:soaId`). Remove `editHref` (Legacy PHP link).

## Work packages and owners (disjoint files)

| WP | Owner | Files (only these) |
|---|---|---|
| WP-B Backend: lists, lookups, cost lines, create, detail, update/workflow, reopen, routes, unit tests | **Opus** | `backend/src/routes/combinedSoaPayable.js`, `backend/src/services/combinedSoaPayableService.js`, `backend/src/services/combinedSoaPayableDb.js`, new `backend/src/services/combinedSoaPayableDb.test.js`, `backend/package.json` (test script line only), `backend/src/services/todoListDb.js` / `userAlertsDb.js` only if alert links need the React path |
| WP-P PDF (allPdf 90/91) | **Sol #2** | new `backend/src/services/combinedSoaPayablePdfService.js` exporting `async generateCombinedSoaPayablePdf({ variant, soaId })` → `{ buffer, filename }` (does its own read queries); new `...PdfService.test.js` if useful. Opus wires the GET route to it. |
| WP-F Frontend: list, add, open/edit page, routes, header, service, dead code | **Sol #1** | `frontend/pages/internal-user/combined-soa-payable/*`, `frontend/services/combinedSoaPayable.js`, `frontend/constants/combinedSoaPayablePageHeaders.js`, `frontend/src/App.jsx` (Group Payments routes only), `frontend/components/InternalUserSidebar.jsx` (only if needed) |
| WP-Q QA plan (+ later QA lead) | **Sol #3** | `D:\Codeit\audits\group-payments-2026-12-04\qa\` only |
| WP-X QA execution | Sonnet (1-3) | QA folder + clone DB 13357 only |
| WP-R Final review | **Sol #4** | read-only review of `origin/main...feat/group-payments` |

## Done means

- Every API route above works on the clone with real data; unit tests pass (`npm test` in backend and frontend); `npm run build` in frontend passes.
- Browser: create a Spot and a TC group payment from real cost lines, open it, run it through 0 → 1 → 3 → 5 → 6 with the right users, Send for Review paths, re-open, PDF downloads; list shows Voyage Numbers, statuses coloured like Legacy, year filter pages correctly.
- Saved rows match what Legacy writes (column-by-column check on the clone).
- Evidence on orphan branch `pr-assets/group-payments`; PR body per house rules; preview on Razorcrest.
