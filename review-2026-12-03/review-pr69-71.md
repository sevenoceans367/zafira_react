# Blocker

## 1. #70–#71 · Internal financial reports and TC letter actions bypass session and company checks

- Locations `backend/src/routes/api.js:80`, `backend/src/routes/vc.js:1000`, `backend/src/routes/vc.js:1207`, `backend/src/services/agencyLetterDb.js:1407`, `backend/src/services/agencyLetterDb.js:1630`.
- Express mounts the VC router without an internal-user guard. The new TC SOA JSON/PDF and TC letter PDF/port handlers reach their services without a session check. The letter save uses the configured process user as the author. PDF lookup and deletion select the letter by primary key alone. The finance grid likewise uses the configured process user for its approval matrix, and grants both flags if the matrix query throws (`paymentGridTcDb.js:92`, `:109`).
- Repro state · A request with no app session reaches the new report handlers for an existing contract. A saved TC letter ID reaches PDF generation or deletion without an internal identity or company match. The nomination PDF includes agent login details (`agencyLetterPdfService.js:399`–`:415`). The refactor extends the existing unguarded route pattern to these new reads and preserves it for letter writes.
- Legacy · `internal-user/dryout/agency_letter_inops_tc.php:8`, `:35`, `:223` checks the internal session and letter rights. `internal-user/dryout/payment_grid_tc.php:8`, `:28`–`:35` uses the signed-in user's authority.
- Evidence · Read code. No live route request or change to application data.

# Major

## 2. #71 · The portal rejects the credentials issued by TC letters

- Locations `backend/src/services/agencyLetterDb.js:1179`–`:1183`, `backend/src/services/agencyLetterDb.js:1780`, `backend/src/services/authDb.js:35`–`:47`, `backend/src/services/agentPortalDb.js:140`.
- TC saves the username and password in `generate_agency_letter_tc`. The PDF links to the agent portal, whose login query and dashboard lookup both read the Spot table.
- Repro state · Save a TC nomination letter with a credential pair unique to that letter. The saved record and PDF show the pair. Attempting to sign in with that pair returns invalid credentials because the login query has no TC source.
- Evidence · Read code.

## 3. #71 · A stale letter ID can replace another letter's child rows

- Locations `backend/src/services/agencyLetterDb.js:1310`–`:1369`.
- The untyped update checks that some header matches the submitted port, agent and username, then updates by the separately submitted ID. It ignores whether the scoped header UPDATE matched before deleting and reinserting entities and bunker rows by ID alone. The shared Spot update pattern now applies to TC.
- Repro state · A matching header exists for the current port. The submitted ID refers to a header from a different port. The current header passes the existence check, the scoped UPDATE matches zero rows, and the transaction can still replace the other header's children and return success.
- Evidence · Read code. The normal preview save supplies a letter type and a null ID, which leaves the untyped branch reachable through the service endpoint.

## 4. #71 · Two agents at the same port share a tab, draft and saved-letter lookup

- Locations `backend/src/services/agencyLetterDb.js:584`–`:624`, `:735`–`:764`, `:1030`–`:1051`, `:1267`–`:1298`, `frontend/pages/internal-user/ops/OpsVcAgencyLetterPage.jsx:784`–`:790`.
- The TC adapter groups saved calls by port, random ID and vendor and the add control accepts a port/agent pair. The common tab key, saved-letter query, credential reuse and duplicate-type check all omit the vendor. The frontend reuses the existing tab and draft by that key.
- Repro state · Add port 100 with Agent A, save a nomination, and then add port 100 with Agent B on the same trip. Both calls get `TC-100-200` in the test. The second port response identifies Agent B but returns Agent A's saved letter. The UI selects the existing tab, and the same type is considered already saved.
- Evidence · Ran an in-memory test against the branch's port builder. Read the frontend and save code.

## 5. #71 · Upgrading hides pre-migration TC letters from Saved Letters

- Locations `backend/src/migrations/tcAgencyLetterMigration.js:16`–`:39`, `:169`–`:180`, `backend/src/services/agencyLetterDb.js:1030`–`:1051`.
- The migration adds nullable `PORT` and `PORTID` and leaves existing rows as stored. The old writers populate `PORT_OF_CALL`. The new loader requires `PORT = 'TC'` and uses `PORTID` to open each saved call. The old cargo and main-description values also lack a read fallback.
- Repro state · Upgrade a database with a saved TC letter whose `PORT_OF_CALL` is 100 and whose new `PORT` and `PORTID` are NULL. The row survives the migration and drops out of the UI's saved history. The clone checked in this review had zero rows in that state.
- Legacy · `includes/functions_internal_user_dryout.inc.php:27013`–`:27024` writes `PORT_OF_CALL`. `internal-user/dryout/agency_letter_inops_tc.php:248`–`:268` lists those saved rows. The pre-#71 React loader also joins on `PORT_OF_CALL`.
- Evidence · Read code and ran a read-only clone count.

## 6. #69 · Hire Income includes invoice adjustments in its gross hire figure

- Locations `backend/src/services/paymentGridTcDb.js:31`–`:35`, `:270`–`:277`.
- The row adds commissions back to `NET_HIRE_AMT`, the adjusted net invoice value. The worksheet derives gross hire from the hire periods and derives `NET_HIRE_AMT` after ballast, off hire, CVE, bunker difference and ILOHC. The result is also inconsistent with #70's Daily Hire gross basis, which adds commissions back to `NETT_HIRE_EST`.
- Repro · FUGA, COMID 318, TCOUTID 564. The branch returns USD 3,168,370.69 for Hire Income. Its saved `NETT_HIRE_EST` of USD 3,017,482.55 plus USD 117,564.26 commission gives gross hire of USD 3,135,046.81. The extra USD 33,323.88 is the net-invoice adjustment embedded in the finance figure. The Legacy payment grid has no estimate amount column, so the numeric comparison is to its worksheet.
- Legacy · `internal-user/dryout/cost_sheet_tc.php:1966`–`:1994`, `:2088`–`:2094`.
- Evidence · Ran a read-only clone query and an in-memory test using those fields.

## 7. #69 · Other Income receipts are omitted and Other Expense can show another row's payment

- Locations `backend/src/services/paymentGridTcDb.js:147`–`:169`, `:354`–`:373`, `:488`–`:495`.
- Other Income never receives a payment summary. Other Expense scopes its payment-advice sum to trip and vendor, then repeats it across the vendor's expense rows. Legacy picks the applicable Other Income payment/receipt and matches an expense advice by description and description ID, with a description fallback. These parity gaps also exist in the old TC implementation.
- Repro · A USD 500 Other Income row with USD 300 received stays blank. For two expense rows on the same trip with the same vendor and different descriptions, one USD 100 advice against the first description produces USD 100 paid on each row. Legacy shows the receipt on Other Income and attributes the advice to the first expense.
- Legacy · `internal-user/dryout/payment_grid_tc.php:337`–`:356`, `:379`–`:413`.
- Evidence · Ran an in-memory test for the blank Other Income summary. Read the Other Expense and Legacy queries.

## 8. #69 · MySQL 8 default SQL mode also blanks the payment amounts

- Locations `backend/src/services/paymentGridTcDb.js:69`–`:78`, `:129`–`:165`.
- The aggregate query combines `SUM(P_AMT)` with unaggregated `P_DATE` and an ID sort. With `ONLY_FULL_GROUP_BY`, the database rejects the whole query and the catch returns a blank paid amount. This affects the paid totals themselves across hire, commission and expense rows.
- Repro state · Under MySQL 8's default SQL mode, open TC Contract Finance for a contract with hire receipts. The UI gets an empty paid value after the aggregate query fails. The permitted MariaDB clone independently confirms USD 3,228,607.38 in hire receipts for FUGA, COMID 318.
- Legacy · `internal-user/dryout/payment_grid_tc.php:148`–`:166` displays the aggregated paid amount.
- Evidence · Read code and ran the standalone receipt sum on the clone. The clone runs without `ONLY_FULL_GROUP_BY`. No execution on MySQL 8.

## 9. #70 · A late receipt on an older hire document increases “Invoiced” and leaves the balance unchanged

- Locations `backend/src/services/tcSoaReportDb.js:71`–`:80`, `:117`, `:145`.
- The report adds live payments to the latest document's stored due amount and subtracts only the latest document's payment from that due amount. In Legacy, recording a receipt updates the selected invoice's `P_AMT`. It does not recalculate a later invoice's saved due.
- Repro · Invoice 1 is unpaid when invoice 2 is saved with USD 1,200 due, including the arrears. Record USD 400 against invoice 1 afterward. The report returns Invoiced USD 1,600, Received USD 400, Balance USD 1,200. The billed total should stay USD 1,200 and the balance should fall to USD 800. The payable side uses the same helper.
- Legacy · `internal-user/dryout/cashflowtc.php:611`–`:618` shows prior receipts in the running calculation. `includes/functions_internal_user_dryout.inc.php:25667`, `:33273` update the paid amount of the selected document.
- Evidence · Ran an in-memory test with the two invoice rows and read the Legacy receipt writes.

## 10. #70 · Operational payments and income invoices disappear when there is no matching current worksheet row

- Locations `backend/src/services/tcSoaReportDb.js:97`–`:111`, `:132`–`:138`, `:163`–`:176`, `:205`–`:240`, `:313`–`:330`.
- Finance actuals are loaded from saved documents. The report adds them to section totals only when a current worksheet row consumes the corresponding vendor entry. It never emits a leftover actual. Editing a worksheet can therefore change historical Invoiced/PO Made, Received/Paid and Balance totals without changing an invoice or payment.
- Repro · Save a USD 100 operational payment advice with USD 25 paid for vendor A. Remove the expense estimate row or change its vendor to B. The report shows USD 0.00 for the advice and payment rather than USD 100.00 and USD 25.00. The same matching structure drops other-income invoices when their current trip/vendor match disappears.
- Evidence · Ran an in-memory test with an advice whose vendor had no current worksheet row. Read code for the other-income side.

## 11. #71 · Parallel letter saves can both insert the same letter type

- Locations `backend/src/services/agencyLetterDb.js:466`–`:470`, `:1257`, `:1291`–`:1308`, `backend/src/migrations/tcAgencyLetterMigration.js:109`–`:118`.
- The check for an existing type and the next agency number use ordinary reads. The TC table has no unique key for the letter identity. The write transaction alone does not prevent both sessions from passing the check before either commits.
- Repro state · Open the same unsaved TC nomination letter in two tabs and save concurrently. Both transactions can see an empty type lookup and the same maximum agency number. Both can commit and appear in Saved Letters, despite the sequential duplicate check.
- Evidence · Read code and queried the clone index metadata, which shows only the letter primary key. No concurrent writes.

# Minor

## 12. #71 · Header text still inherits a character set that cannot store common international text

- Locations `backend/src/migrations/tcAgencyLetterMigration.js:16`–`:43`, `:103`–`:125`, `backend/src/services/agencyLetterDb.js:1199`–`:1208`.
- The bunker table explicitly uses Unicode. The added header text fields inherit the header table default, which is `latin1_swedish_ci` on the clone. Verification checks header type, nullability and defaults, and can report ready with this character-set limitation. Names or letter content outside Latin-1 can fail a strict insert or lose characters in permissive mode.
- Repro state · On a migrated Latin-1 schema, type a Greek port instruction in the letter body and save it to `CARGO_PACKING_DESC`. The target cannot represent that text. A read-only clone conversion of an out-of-repertoire UTF-8 character to Latin-1 returned the replacement byte `3F`.
- Evidence · Read code and ran read-only character-set and conversion queries. No INSERT attempted.

# Checked and outstanding

- Reviewed detached `b317b7043f53` with the #69 and #70 heads at `4a9639a773b1` and `4ca07328ea77`. Compared the requested #76 interaction against `da84aef` and its off-hire save change `d2bfa17`. #76 saves `TC_OFF_HIRE` inclusive of off-hire CVE, which #70 displays once. #69 reads the saved `TC_FINAL_HIERAGE` for Hire Expense. No additional CVE deduction was found in those readers. At the last check `origin/main` had advanced to `470ce3c` with #79.
- Spot Contract Finance and Spot SOA · No new functional regression identified in the Spot profile wiring. Reviewed Spot's existing fetch and navigation, the VC-In grouping and the legacy SOA PDF link. The SOA shared money format and collection percentage rounding changed visibly.
- Spot letters · No new Spot-only table routing regression identified. The shared tests exercise Spot header/child tables, LP_DP, and linked load-port-cost deletion. Finding 3 is a shared write defect.
- Migration · The supplied fake-connection tests passed for a first run, a rerun, a partially added header, schema mismatch and lock contention. The MariaDB 10.1 clone on port 13337 had the v1 ledger row and the expected utf8mb4 bunker table. An interrupted run before the ledger write can resume on compatible partial schema by inspection. An incompatible pre-existing table or ledger/schema drift fails verification and reports unhealthy.
- PDFs · Reviewed normalization for nullable worksheet amounts, missing report sections and missing TC vessel/agent lookups. No null crash was identified in those source paths. The real PDFKit renderer was unavailable in this worktree, so PDF rendering and pagination were unverified.
- Tests · 7 frontend tests and 30 backend unit tests passed. The backend tests ran with the DB import disabled and their own mocks. Additional in-memory reproductions and clone SELECTs are identified above.
- Did not check live browser journeys, MySQL 8 boot or DDL, production/reverse-proxy authorization, or #72–#73. No live write, delete, login attempt, GitHub action or Legacy modification was performed.

