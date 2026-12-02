# TC Ops: worksheet save, invoice forms and Letters plan

Trello 1qiRpPw7. Stacked on PR #70 (TC Voyage Cashflow), which is stacked on PR #69 (TC Contract Finance).
Canonical source: Bainbridge Legacy PHP (`C:\xampp\htdocs\bainbridge`, read with `git show HEAD:` only).
Cohort vessel: FUGA, COMID 318, TC No S260027, on clone DB 127.0.0.1:13337.

The work runs in three steps, in this order. Step 1 comes first because steps 2 and 3 read the data it saves.

## Step 1. Voyage Worksheet save parity (no migration)

### Problem found on prod

Prod `zafira_db` has 4 TC contracts. Contract 4 (SE6106, SEA EAGLE, Dry) is the only one whose worksheet was saved in Zafira's TC Voyage Worksheet, as TCOUTID 12. That copy has:

- NET_HIRE_AMT and TC_FINAL_HIERAGE empty. The TC Voyage Cashflow shows Net Hire 0.00, Total Hire 0.00 and estimated totals 0.00, where it should show 731,662.50 receivable and 723,750.00 payable. TC Contract Finance shows Hire Income 36,337.50, which is only the two commissions.
- No TC-In hire rows, although TOTAL_EXP_EST is 723,750.00. That equals 750,000 hire less 3.5% commission.
- No vendors on any row.

### Cause

Legacy `cost_sheet_tc.php` posts to `insertTCCostSheetDetails` (`includes/functions_internal_user_dryout.inc.php`, lines 24770 to 25141). That function writes:

| Legacy writes | Zafira `tcCostSheetDb.js` writes |
|---|---|
| `chartering_tc_estimate_slave1` with NET_HIRE_AMT, TC_OFF_HIRE, TC_FINAL_HIERAGE, TC_FINAL_HIERAGE_VENDOR, TXT_ILOHC_TC, TC_CP_DATE, delivery and redelivery ports, and the ADD_COMM, BROKER_COMM, TTL_REV and NET_HIR vendors | Hire, commission and revenue totals only (`tripSlave1Fields`). None of the columns on the left |
| `chartering_tc_estimate_slave2` (TC-In hire rows), `_slave3` (TC delivery and redelivery bunkers), `_slave4`, `_slave5` | Nothing |
| `chartering_estimate_tc_slave2` other income and expense rows with their vendors | Rows without vendors |

The Legacy worksheet has 8 vendor pickers: add comm, broker comm, hire income, TC-In add comm, TC-In broker comm, TC final hireage, other income and other expense. Zafira's TC worksheet (`TcCalculatePage`) has only the TC final hireage vendor.

### Fix

1. Make the worksheet save use the same trip writer as the TC estimate save (`tcEstimateDb.js` `dbSaveTcCalculation` and `replaceCalcChildren`). That writer already writes NET_HIRE_AMT, TC_FINAL_HIERAGE, TXT_ILOHC_TC and the TC-In and bunker child tables. This gives one code path for both saves.
2. Add the missing vendor pickers to the TC worksheet. Save them to the Legacy columns.
3. Trace the 5,000 difference on contract 4. The worksheet saved Total Revenue as 731,662.50, but the fixture holds 736,662.50. The difference equals the ILOHC.
4. Evidence: save FUGA's worksheet on the clone with the same inputs as Legacy. Diff the saved rows column by column. Then show Contract Finance and Voyage Cashflow on FUGA.
5. After deploy, someone in ops re-saves contract 4's worksheet once.

All tables and columns already exist on prod, so no migration is needed.

## Step 2. TC invoice and payment forms (no migration)

These forms are opened from TC Contract Finance (`payment_grid_tc.php`). Legacy shows a button only when the worksheet row has a vendor, which is why step 1 comes first.

| Form | Legacy page | Legacy save functions and tables | Legacy PDF | Closest Spot form already in React |
|---|---|---|---|---|
| TC Hire Statement (payable to owner) | `invoice_hiretc.php`, 3,532 lines | `insertInvoiceHireDetailsTC` writes `invoice_hiretc_master`, `_slave1/2/3/5/51/6/7` and `_adj`. Payment entry is `insertHirePaymentReceivedDetailsTC`. Delete is `deleteHireInvoiceRecordsTC` | 70 (statement), 84 (provisional) | Spot Hire Statement, `invoice_hire.php` (76% of lines shared), React `OpsVcHireStatementPage` |
| TC Hire Invoice (receivable from charterer) | `hireinvoicetc.php`, 4,415 lines | `insertTCInvoiceHireDetails` writes `invoice_tchire_master`, `_slave1/2/4/41/5`, `_hire_salve` and `_adj`, and updates `vendor_master`. Receipts go to `_slave8` (`inserttcHirePaymentReceivedDetails`). Delete is `deleteHireInvoiceTcRecords`, which also clears `alert_master` | 67 | Spot Hire Statement (57% shared) |
| TC Payment Advice | `payment_otherstc.php`, 1,878 lines | `insertTCPaymentOthersDetails` writes `payment_tcother_master`, `_slave1` and `_adj`. Paid entry is `inserttcOthersINvPaymentPaidDetails`. Delete is `deleteOtherTCPaymentRecords` | 79 | Spot Request Port Cost, `request_port_cost.php` (53%), React `OpsVcRequestPortCostPage` |
| TC Other Invoice | `otherinvoicetc.php`, 1,582 lines | `insertTCInvoiceOthersDetails` writes `invoice_tcother_master`, `_slave1` and `_adj`, and updates `vendor_master`. Receipts use `inserttcOthersPaymentReceivedDetails`. Delete (`deleteOtherTCInvoiceRecords`) copies the invoice to a new record and marks the original STATUS 8 | 68 | Spot Other Invoice, `invoice_others.php`, React `OpsVcOtherInvoicePage` |

### Schema check

All of these tables exist on prod with the Bainbridge columns. Bainbridge has 6 extra columns: CASHFLOWSTATUS, EXPECTEDPAYMENTDATE and OLD_INVOICE_NO on both `invoice_tchire_master` and `invoice_hiretc_master`. Only Legacy's period cash-flow screens (`cashflow*.php`, `cashflow_expected`) use them, and none of the four forms writes them. So no migration is needed.

### Order

Each form is its own stacked PR:

1. **Hire Statement**, because it overlaps most with a form React already has.
2. **Hire Invoice**, because it reuses the same hire statement engine.
3. **Payment Advice.**
4. **Other Invoice.**

Each PR includes:
- the backend Db, service and PDF;
- the React page;
- the matching Contract Finance button enabled, with `page` passed through `fetchPaymentGridTc` (today the TC route ignores it);
- the approval matrix rights (creator, approver 1, approver 2) as in the Spot forms;
- FUGA evidence side by side with Legacy: the form, the save, a reload, the Contract Finance row and the Voyage Cashflow actuals.

## Step 3. TC Letters on the Spot workflow (migration in this PR)

### How Legacy does it

| | Legacy TC: `agency_letter_inops_tc.php`, 433 lines | Legacy Spot: `agency_letter_generation.php`, 715 lines |
|---|---|---|
| Opened from | TC In Ops, "Generate Agency Letter" (`in_ops_tc.php:354`) | Spot In Ops, Post Ops and History lists |
| Ports | One Port of Call picked by hand, plus a Purpose of Call | One tab per load or discharge port leg of the worksheet |
| Letters | One letter, PDF 66 (`create_agency_letter_InOpsTC_pdf`) | PDA Request (PDF 2), Agency Nomination (65), Bunkers Stemmed to agent (51) and to master (63). The React Spot port adds Voyage Instructions |
| Saved to | `generate_agency_letter_tc`, 14 columns (`insertGenerateAgencyLetterDetailsTC`) | `generate_agency_letter`, 38 columns, plus `_slave1` (entities and emails) and `_slave2` (bunker rows) (`insertGenerateAgencyLetterDetails`) |
| Agent login | Number only (USERNAMEID) | USERNAMEID, USERNAME and PASSWORD |

Bainbridge's own TC letter tables have the same shape as Zafira's. Legacy never gave TC the Spot workflow, so this is new behaviour for TC, as agreed.

### Migration `tc_agency_letter` v1

The migration file is `backend/src/migrations/tcAgencyLetterMigration.js`. It runs on boot after `laytime_negotiation` and is recorded in `zafira_schema_migrations`.

1. `ALTER TABLE generate_agency_letter_tc` adds the 23 columns the Spot letter save writes, with Spot's exact types. All are nullable:

   | Columns | Type |
   |---|---|
   | PORT | VARCHAR(50) |
   | PORTID | INT |
   | KIND_ATTN_TO | VARCHAR(500) |
   | QTY | DECIMAL(16,2) |
   | VSL_CONTACT_DETAILS, VSL_ABOUT, BA_ABOUT, BUNKER_SURVEYORCOM | TEXT |
   | BS_SUPPLIER, BS_PHYSICAL, BS_FUEL_GR_SP, BS_QUANTITY, BS_DOLOR_APP | VARCHAR(500) |
   | BA_HSFO_QTY, BA_SUPPLIER_T_B_AD, BA_NECESSARY_GUID, BS_BUNKERING_PORT, CARGO_PACKING_DESC | VARCHAR(500) |
   | TOLERANCE_PERCENT_SUB, TOLERANCE_PERCENT_ADD | DECIMAL(16,2) |
   | ETA_DATE, ETA_DATE1 | DATETIME |
   | BUNKER_SURVEYOR | VARCHAR(200) |

   The same statement widens VSL_DETAILS from VARCHAR(150) to TEXT, matching Spot. A Spot vessel description is longer than 150 characters.

   The other 12 Spot columns (SHEET_NO, EMAIL_ADDRESS_1/2, EMAIL_CHARTER_1 to 5, PAD_INI/FIN_PAY_PERSENT, TOLERANCE_SUB, TOLERANCE_ADD) are not added, because neither Legacy nor React ever writes them.
2. `CREATE TABLE generate_agency_letter_tc_slave2` mirrors `generate_agency_letter_slave2`:
   - columns TCSLAVE2ID (primary key), GEN_AGENCY_TC_ID, GRADE, SUPPLIER, PHYSICAL, QUANTITY and BUNKERPORT;
   - InnoDB, utf8mb4_unicode_ci. The Spot table is utf8mb3, which MySQL 8 deprecates.

The migration is safe to run more than once:
- **Locking:** it takes `GET_LOCK` so only one boot runs it.
- **Partial tables:** it adds only the columns that are missing.
- **Atomic changes:** the column changes go in one ALTER, which MySQL 8 applies atomically.
- **Verification:** it checks every column and the new table before writing the ledger row.
- **Failure:** on a mismatch it fails closed without writing the ledger. A failure is logged and reported on `/healthz` as `tcAgencyLetter`, but it does not stop boot. This is the same behaviour as `laytime_negotiation`.

### Blast radius on prod (checked read-only on 2026-12-03)

- `generate_agency_letter_tc` and `_tc_slave1` both have 0 rows. `generate_agency_letter_tc_slave2` does not exist.
- The only client connected to `zafira_db` is the `zafira_db` user, which is the v5 app.
- No views, triggers or routines reference the letter tables.
- No PHP app under `/www/wwwroot` connects to `zafira_db`.
- In Zafira, only `agencyLetterTcDb.js` touches the TC letter table. Its INSERT names its columns, so the new nullable columns don't affect it.

### Evidence

- **Unit tests:** `tcAgencyLetterMigration.test.js` has 5 tests:
  - a fresh table with 23 adds and 1 widen in one ALTER;
  - a partially altered table;
  - incompatible columns fail closed;
  - an incompatible bunker table fails closed;
  - a lock held elsewhere.
- **Full backend suite:** 141 tests pass.
- **Copy of prod's table:** prod's exact `generate_agency_letter_tc` DDL loaded into clone schema `prod_letters`. The first run migrated it and the second run changed nothing. A row that existed before kept its values. The current TC letter INSERT still works, now with a 400-character VSL_DETAILS.
- **Clone stack:** clone `zafira` schema migrated, and `/healthz` reports `tcAgencyLetter: ready`.
- **Not run on MySQL 8 yet.** The clone is MariaDB 10.1 and prod is MySQL 8.0.45. The next check is a Razorcrest preview of this branch, which boots on the preview MySQL.

### Rollback

```sql
DROP TABLE generate_agency_letter_tc_slave2;
ALTER TABLE generate_agency_letter_tc DROP COLUMN PORT, DROP COLUMN PORTID, ... (the 23 columns);
DELETE FROM zafira_schema_migrations WHERE id = 'tc_agency_letter';
```

Narrowing VSL_DETAILS back to VARCHAR(150) is safe only if no saved value is longer than 150 characters.

### Letters design, after the migration is certified

- One TC letters page in the Spot layout:
  - the `VoyageOpsHeading` with contract type, TC No and vessel;
  - Back in the header, as on every other page;
  - the five letter types;
  - preview, save, email and download;
  - the Saved Letters popup;
  - entity and bunker rows.
- **Port tabs.** The TC worksheet has no load or discharge legs. Its delivery and redelivery ports are free text, for example "FUJ/OMAN", not port IDs. The proposal keeps Legacy TC's port picker and purpose: each saved port becomes a tab, with PORT holding the purpose and PORTID the port. This needs the owner's decision.
- **Agent.** The TC worksheet has no per-port agent, so the agent stays a vendor picker, as in Legacy TC.
- Fixes the two current TC letter bugs: the PDF link returns 501, and the loading overlay never shows.

## Decisions for the owner

1. Certify migration `tc_agency_letter` v1. This covers the 23 columns, the VSL_DETAILS widen, the new bunker table and its utf8mb4 charset.
2. Choose the TC letter port source: a port picker, the recommendation above, or delivery and redelivery ports.
3. Approve step 1's approach: one trip writer for both saves, plus the 8 Legacy vendor pickers on the TC worksheet.
4. Confirm the form order in step 2.

Still waiting on the owner and not part of this plan: the History worksheet link `view=1` fix, and deleting `OpsTcPostOpsPage.jsx` and `OpsTcHistoryPage.jsx`.
