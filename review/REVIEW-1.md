# Group Payments review 1

**Disposition: changes required.** 1 blocker, 5 high, 8 medium, 1 low, 0 nit.

Reviewed `git diff origin/main...feat/group-payments`, base `064ae1015278034ff882698f8bf40f2239d29f91`, head `e35b3950dc8bbe14bab9b8b4e61e505453ba0159`. The reference is the active Bainbridge PHP implementation and the two Group Payments plan documents.

## Blocker

### GP-01 — Financial PDFs are available without a session

**Code.** The shared API auth exemption accepts GET paths containing `/pdf`. The new route renders by SOA ID without authenticating the caller. The PDF includes payment lines and beneficiary bank details. The frontend already downloads through authenticated fetch.  
**Legacy.** `allPdf.php:4,570,578,100984,101878` starts a session and renders these bank details for reports 90 and 91. The implementation plan calls for the PDF within the internal-user feature.  
**Fix.** Require an authenticated internal user for this route and apply the same SOA ownership check as detail. Remove this route from the shared download exemption.  
**Verification.** Static auth-to-query trace. Authenticated Spot and TC PDF requests returned valid PDF headers on the clone.

[API authentication](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/routes/api.js:52) · [PDF route](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/routes/combinedSoaPayable.js:130) · [PDF bank data](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayablePdfService.js:133) · [Authenticated download](D:/Codeit/Worktrees/zafira_react/audit-group-payments/frontend/services/combinedSoaPayable.js:65)

## High

### GP-02 — Company-scoped roles can act on SOAs outside that company

**Code.** Authority is checked against `COMPANY_ID`, but the SOA lock, request-row load, row updates, and management reopen are keyed by SOA ID without matching the company. A posted request ID is checked against the unscoped load. Spot source selections and exclusions use unscoped estimate and request rows, TC latest-estimate lookup drops the company filter, and the bank lookup matches vendor code globally. List, detail, and PDF also read the unscoped records. The masters have no `MCOMPANYID`.  
**Legacy.** `functions_internal_user_dryout.inc.php:36384,40258,43968,44379,44614` scopes authority and writes a company onto requests. Legacy update matches requests by ID only. The review scope expressly requires company scoping where those columns exist.  
**Fix.** Establish master ownership through its child requests or a durable master ownership field where needed. Use that same rule for listing, reading, workflow updates, reopen, and downloads. Scope request-row and estimate lookups plus vendor banking to the configured company and relevant module. Define a fail-closed policy for line-less or mixed-company historical masters.  
**Verification.** Read-only clone schema inspection confirmed the scoped request columns and unscoped masters. Linked Spot and TC clone rows each represented one company. Cross-company behavior was traced in code.

[Authority query](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:635) · [Spot sources](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:964) · [TC sources](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1037) · [Request load](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1381) · [Request update](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1609) · [Reopen](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1663)

### GP-03 — An editable SOA date can cause SOA number reuse

**Code.** The number suffix is the current year, while the maximum serial is drawn from rows whose editable SOA date falls in that year. Creating with a date outside the current year leaves the issued number outside the next allocator scan. Editing a current-year SOA into another year can have the same effect. A transaction lock cannot fix the mismatch, and neither master enforces unique SOA numbers.  
**Legacy.** `functions_internal_user_dryout.inc.php:40269–40290,43874–43895` uses current-year formatting and scans by SOA date. The plan adds master SOA date edits, increasing the ways a serial can disappear from the scan.  
**Fix.** Allocate against an immutable issuance year per variant. Seed the allocator from valid existing numbers, serialize allocation on a dedicated row or lock, and enforce uniqueness at storage after auditing historical data. Preserve the Legacy prefixes and padding.  
**Verification.** Read-only schema queries confirmed InnoDB and no unique SOA number or serial index. The duplicate-number case follows from the code for two sequential creates with backdated payment dates. No creates were executed.

[Number formatting](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:188) · [Allocation](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1160) · [SOA date update](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1560)

### GP-04 — Concurrent creates can group the same cost line twice

**Code.** Create resolves eligibility using the pool before it starts the write transaction. Two submissions can pass the same bunker, brokerage, or ORC exclusion. Serial locking happens later and does not re-check eligibility, so distinct SOAs can contain the same excluded line. For line types Legacy deliberately leaves reusable, a double submit or retry can still create a second copy of the same operation.  
**Legacy.** Active Spot add exclusions are in `addcombinedpayablesoa.php:236–318`. Spot OSB and port rows, and TC rows in `options.php:40352–40455`, have no corresponding exclusion. The contract promises 409 for lines that are no longer available.  
**Fix.** Serialize the eligibility check and insert for the same protected cost identity under one transaction, with a database uniqueness invariant where supported. Add a create idempotency token or equivalent replay protection for reusable lines. Keep Legacy eligibility for legitimate repeat payments.  
**Verification.** Static call-order and SQL review. The concurrent write was not exercised.

[Eligibility check](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1131) · [Create transaction](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1162)

### GP-05 — Failed or unauthorized writes leave publicly served files

**Code.** Multipart middleware writes into the public attachment directory before creator or workflow authorization, ID validation, or database persistence. The handlers never remove staged uploads after a rejection or rollback. Unreferenced fields can also leave files after a successful save. New SOA attachments inherit the unauthenticated static mount and can be served inline. The route accepts arbitrary content.  
**Legacy.** The PHP create and update functions process the header or selected row attachment fields at `functions_internal_user_dryout.inc.php:40252,43962,44272,44342,44504,44577`. The v5 header-on-create addition is approved. Orphan files and public access are outside that decision.  
**Fix.** Stage uploads outside the public directory. Authorize and validate their field bindings before promotion, clean up unused files and failures, and use an authenticated download path with attachment disposition. Tie durable file ownership to the committed SOA.  
**Verification.** Static middleware, storage, and rollback trace. No upload or mutation probe was executed.

[Upload storage](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/routes/combinedSoaPayable.js:19) · [Write middleware](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/routes/combinedSoaPayable.js:127) · [Update middleware](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/routes/combinedSoaPayable.js:164) · [Public mounts](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/index.js:27)

### GP-06 — The specified Level 2-only approval matrix strands the payment

**Code.** With Level 2 users and no Level 1 users, creator submission enters status 4. Status 4 only accepts a Level 1 actor and its alert uses Level 1 recipients. No user can take the next step under that matrix. This is an inherited release risk because the implementation plan explicitly specifies the same transition.  
**Legacy.** `updatecombinedpayablesoa.php:659–675` and `updatecombinedpayablesoa_tc.php:632–648` have the same button branches.  
**Fix.** Have the owner approve a direct handoff to status 3 with Level 2 alerts, or require a working Level 1 stage before that route can be used. Preserve the current implementation until the workflow decision is recorded.  
**Verification.** Ran the pure resolver locally. The creator returned actions `[0,4]` and the Level 2 user had no action at 4.

[Workflow resolver](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:210) · [Alert recipients](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:601)

## Medium

### GP-07 — Omitted or malformed attachment retention can clear existing links

**Code.** Missing header `keepAttachments` becomes an empty list and clears every existing header attachment. An included row with no `keepAttachments` also clears its old links. A non-array object can become an empty list and malformed per-line JSON falls back to empty. The standard UI explicitly sends the arrays, so direct API integrations and partial updates are the primary risk.  
**Legacy.** The update forms post the existing file/name fields, and the PHP update functions merge old and new data at `functions_internal_user_dryout.inc.php:44282–44294,44359–44372,44514–44526,44594–44607`. Contract note 5 calls for existing files to be kept when the line is omitted and describes the header as working the same way.  
**Fix.** Treat omission as retain, an explicit empty array as remove all, and malformed input as 400. Apply the same retention semantics to the header and each line.  
**Verification.** Ran the pure array parser locally and confirmed that a non-array object becomes an empty list. Checked the update call sites for omission behavior.

[Input parser](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:243) · [Header and row merge](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1551)

### GP-08 — Attachment names split on commas, and permitted uploads can exceed the schema

**Code.** Display names are written as unescaped comma-separated text and split on read, so one ordinary comma in a filename can shift all following labels. Both request tables have a 500-character `UPLOAD` field. The route accepts 50 files and never checks the serialized header or line filenames against that limit before persistence.  
**Legacy.** Header and per-row comma lists are stored by `functions_internal_user_dryout.inc.php:40252–40258,43962–43968,44342–44384,44577–44619`. Compatibility with those columns requires a safe encoding or explicit bound.  
**Fix.** Preserve filename delimiters through a compatible encoding or normalize the displayed names before persistence. Validate lengths against destination columns, and reject an oversized upload set before a write with a clear 400.  
**Verification.** Ran the merge/read helpers with two benign filenames. One filename contained a comma and both labels came back wrong. Confirmed the 500-character columns on the strict-mode clone.

[Filename serialization](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:257) · [Upload limits](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/routes/combinedSoaPayable.js:20)

### GP-09 — Malformed write values can surface internal errors instead of 400

**Code.** Array entry shapes are unchecked, the currency code is not checked against the currency list, and finite numbers can exceed the strict SQL column ranges for money and exchange rates. A null line raises a TypeError. Unhandled failures return the exception text to the client, including possible database diagnostics.  
**Legacy.** The Add pages constrain currency via `getCurrencyList()`, and their `getSelect()` handlers validate selected row fields. The v5 contract promises 400 for validation.  
**Fix.** Validate each entry and its required fields, check the currency against the accepted codes, and validate fixed-point ranges against the schema. Return a generic error for unexpected 500s and log details server-side.  
**Verification.** Pure helper execution confirmed the null-line TypeError. Read-only schema inspection confirmed finite decimal ranges and strict SQL mode.

[Create validation](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:510) · [Update validation](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:542) · [Error handler](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/routes/combinedSoaPayable.js:46)

### GP-10 — TC create silently changes CP date and vessel persistence

**Code.** Every TC request writes `CP_DATE = NULL` and `VESSELID = 0` by design in the implementation. Legacy create obtains both from the Spot lookup using the TC COMID, which can resolve to a Spot estimate with the same ID. The plan only authorizes preserving create-time values on update.  
**Legacy.** `functions_internal_user_dryout.inc.php:43957,43968`. The existing implementation comment identifies the collision risk but the plan and contract contain no TC create-time decision.  
**Fix.** Record the agreed rule for TC CP date and vessel. Prefer the actual TC estimate if those fields are meaningful downstream, and explicitly define the default for missing metadata.  
**Verification.** Compared both create statements and checked clone column types. No create was executed.

[TC request values](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1183)

### GP-11 — TC brokerage detail and PDF disagree

**Code.** Add and detail read TC brokerage from `chartering_tc_estimate_slave2`. The PDF reads every line as an other expense from `chartering_estimate_tc_slave2`. This produces a blank estimate and wrong description/type for brokerage without an ID collision, or can assign values from an unrelated expense when there is a collision. The detail correction changes Legacy behavior outside the decided list.  
**Legacy.** `options.php:40420–40450` creates brokerage rows from the brokerage source. The active update page at `updatecombinedpayablesoa_tc.php:243–268` and report 91 at `allPdf.php:101984,102042–102052` both use the other-expense table.  
**Fix.** Record the decision to correct the Legacy lookup and reuse the typed TC line resolution in both detail and PDF, including a parent check on the source row. Update the PDF's estimated total from the resolved amounts.  
**Verification.** On two clone brokerage fixtures, the authenticated detail showed the actual brokerage estimate. A read-only join confirmed a matching brokerage record and no other-expense record for either fixture. The PDF discrepancy follows from its query.

[TC detail](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1359) · [TC PDF SQL](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayablePdfService.js:99)

### GP-12 — TC Add now overwrites actual amounts and remarks when related fields change

**Code.** The shared Add grid copies Vendor Invoice Amount to Actual Amount and Payment No to Remarks in both variants. A TC user who corrects the invoice amount or payment reference after entering actual or remarks loses the independent value.  
**Legacy.** Spot wires the copy handlers in `addcombinedpayablesoa.php:247–249,910–920`. The active TC rows at `options.php:40388–40405,40438–40451` do not wire either handler.  
**Fix.** Limit the copy behavior to Spot Add. Include TC coverage that changes invoice amount and payment reference after entering the independent values.  
**Verification.** Static comparison of the rendered PHP fields and shared React change handler. No browser interaction was run in this review.

[Shared grid change handler](D:/Codeit/Worktrees/zafira_react/audit-group-payments/frontend/pages/internal-user/combined-soa-payable/GroupPaymentFields.jsx:151)

### GP-13 — A committed update can be shown as failed

**Code.** PUT commits and releases the connection, then issues a fresh detail read. Failure in that read yields an error even though the workflow transition and alerts were committed. A concurrent update or reopen in that window can also make the response represent a later action. The UI reports an error and retains its previous actions until reload.  
**Legacy.** `functions_internal_user_dryout.inc.php:44399–44480,44634–44715` completes the update and returns a save result. The v5 contract adds the detail result to PUT.  
**Fix.** Build the response from the transaction's own post-write view and return it only after commit. If refresh is separate, report the committed write first and handle refresh failure independently.  
**Verification.** Static transaction and UI trace. No fault injection or concurrent write was run.

[Commit followed by detail read](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1648) · [Frontend save handling](D:/Codeit/Worktrees/zafira_react/audit-group-payments/frontend/pages/internal-user/combined-soa-payable/GroupPaymentDetailPage.jsx:111)

### GP-14 — Unit suites leave the write and UI contracts untested

**Code.** The new suite meaningfully checks pure status, row mappings, alerts, and validation helpers. It exercises no create, update, reopen, SQL, route authorization, file lifecycle, PDF contents, or frontend Group Payments wiring. A passing suite therefore leaves the approval and payment write paths unverified.  
**Legacy.** Persistence and side effects are defined in `createCombinedSOAPayable(TC)` and `updateCombinedSOAPayable(TC)`. The plan's Done section requires role-by-role workflows and column-level checks.  
**Fix.** Keep the helper tests and add focused regression coverage for allowed and forbidden lifecycle actions, tenant ownership, concurrent create, attachment rollback and retention, and amounts rendered consistently across Add, Detail, and PDF. Check persistence on an isolated database.  
**Verification.** Inspected both test manifests and ran both suites. Backend passed 261 tests and frontend passed 233.

[Feature test file](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.test.js:24) · [Frontend test manifest](D:/Codeit/Worktrees/zafira_react/audit-group-payments/frontend/package.json:14)

## Low

### GP-15 — Spot load-port OPA description changes outside the decided list

**Code.** Detail tries discharge first and falls back to load when resolving an OPA cost description. This improves what users see for load-only rows and changes the `COST_DESC` stored on the next update.  
**Legacy.** `updatecombinedpayablesoa.php:301–318,344` performs the load lookup then overwrites it with the discharge lookup, including when the second lookup finds nothing.  
**Fix.** Document the intended correction and resolve using the persisted `PORT` role, so a row with both matching lookups gets the description for its own role.  
**Verification.** Static PHP and JavaScript comparison. No OPA write was exercised.

[OPA resolution](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1324) · [Cost description update](D:/Codeit/Worktrees/zafira_react/audit-group-payments/backend/src/services/combinedSoaPayableDb.js:1599)

## Additional verification

- `git diff --check origin/main...feat/group-payments` exited 0.
- Authenticated GETs on port 3103 returned 200 for all three list routes, both lookup variants, Spot and TC detail and PDF, and a TC cost-line lookup with a matching brokerage source.
- Clone checks used only read queries on port 13357. The SOA masters, request tables, alert table, and recent work table are InnoDB. No writes, simulated attachment submissions, or browser journeys were run as part of this review.
- The worktree and Legacy PHP were read-only. The review file is the sole output.