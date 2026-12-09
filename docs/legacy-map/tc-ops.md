# TC Ops finance pages: Bainbridge Legacy PHP to Zafira v5

Reference map for coding agents who change the TC Ops finance pages. It says where each page reads and writes, which formula it uses, and where v5 differs from Legacy.

## 1. Purpose and how to use it

### What this document reflects

| Item | Value |
|---|---|
| v5 code | `main`, commit `217c120` (7 Dec 2026). Written at `58576ce` (3 Dec) and re-checked against `217c120` on 8 Dec. |
| PR status | Merged 4 Dec: #69 Contract Finance, #70 Voyage Cashflow, #71 Letters, #72 invoice and payment forms, #73 worksheet save. Later merges that changed this map: #82 (rounding), #83 (API login), #86 (off-hire bunkers), #88 (Add Period), #98 (worksheet loads its first trip). |
| Legacy code (canonical) | Bainbridge Legacy PHP, `HEAD` `d4dd2d5` (`C:\xampp\htdocs\bainbridge`), read with `git show HEAD:<path>` only. |
| Database facts | Read on 3 Dec from clone MariaDB 10.1 at 127.0.0.1:13337, schema `zafira`, with SELECT and `information_schema` only. Prod is MySQL 8. Column types here are the clone's. |
| Worked-example vessel | FUGA: COMID 318, TC No S260027, cost sheet 319, TCOUTID 564, trip RANDOMID 93761, slave1 `TC_SLAVE1ID` 652. |

### Reading the citations

| Prefix | Means |
|---|---|
| `be/` | `backend/src/` in the v5 repo. Example: `be/services/tcCostSheetDb.js:536`. |
| `fe/` | `frontend/` in the v5 repo. |
| A bare PHP file name | `internal-user/dryout/<name>` in Legacy. Example: `updatecost_sheet_tc.php:1993`. |
| `F:` | Legacy `includes/functions_internal_user_dryout.inc.php`. Ignore the dated copies such as `…inc07july_22.php`. |
| `U:` | Legacy `updatecost_sheet_tc.php` (short form used in the worksheet sections). |
| "(unverified)" | I did not confirm it in code or in the database. |
| "not ported" | Legacy has it and v5 does not. |

Line numbers drift. When a cited line no longer matches, search for the function or column name next to it.

### Which Legacy copy

`internal-user/sopf/` holds copies of the same page names. By blob hash, 8 of the 11 pages compared differ from `dryout/`: payment_grid_tc, invoice_hiretc, hireinvoicetc, payment_otherstc, cost_sheet_tc, updatecost_sheet_tc, updatetcestimatecal, and `cashflowtc.php` (which does not exist under `sopf/`). Only `agency_letter_inops_tc.php`, `agency_letter_generation.php` and `otherinvoicetc.php` are identical. The v5 code and the existing plan docs follow `dryout/` (Dry). I did not diff the `sopf/` copies. If a change targets Tankers or Gas, read the `sopf/` file first (unverified whether the differences matter).

### How to keep it current

1. After a PR changes TC Ops code, update the SHA and the PR status in the table above.
2. Re-check each cited line: `git -C <worktree> grep -n "<function or column>" -- backend/src frontend`.
3. Re-run the unit tests in section 6 and keep the FUGA worked examples in section 4 true (4.1 and 4.2 were re-run at `217c120`).
4. If Legacy `HEAD` moves, compare with `git -C C:/xampp/htdocs/bainbridge log -1 --format=%H HEAD` against `d4dd2d5`. Read only. Never run `reset`, `checkout` or any write there.
5. Record new owner decisions in `docs/bug-tracker/issues.json` (branch `docs/parity-tracker`) and add the ID to section 5.

---

## 2. Page map

API routes are under `/api/internal-user/vc`. UI routes are under `/internal-user/vc`. Routes are registered in `fe/src/App.jsx:189-250` and `be/routes/vc.js` (line numbers below), `be/routes/tcHireStatement.js`, `be/routes/tcHireInvoice.js`, `be/routes/tcPaymentAdvice.js`. The vc router is mounted at `be/routes/api.js:107`.

| Page | Legacy file(s) and key lines | v5 UI route | React page | API route(s) | Backend service functions | PR |
|---|---|---|---|---|---|---|
| Contract Finance | `payment_grid_tc.php` (486 lines): query `:95`, rows `:128-458`, user rights `:28-35` | `/ops-tc/payment-grid?comid&page` | `fe/pages/internal-user/ops/OpsVcPaymentGridPage.jsx` with `profile="tc"`, `contractFinanceProfiles.js:41-57`, `opsVcPaymentGridModel.js` | `GET /ops-tc/payment-grid` (`vc.js:1234`) | `getPaymentGridTc` (`paymentGridTcService.js:52`) → `dbGetPaymentGridTc` (`paymentGridTcDb.js:618`); rows built by `tripLines` (`:328`) | #69; form links #72 |
| Voyage Cashflow | `cashflowtc.php` (2589 lines). v5 deliberately uses Spot's SOA layout, so only these reads are mapped: slave1 `:36`, hire invoices `:341`, earlier paid `:611-622`, expense payments `:720-738`, last statement balance `:1102-1111` | `/ops-tc/soa-report?comid&page` | `OpsVcSoaReportPage.jsx` with `profile="tc"` | `GET /ops-tc/soa-report`, `GET /ops-tc/soa-report/pdf` (`vc.js:1239,1244`) | `getTcSoaReport` (`tcSoaReportService.js:42`) → `dbGetTcSoaReport` (`tcSoaReportDb.js:334`); PDF `generateTcSoaReportPdf` (`tcSoaReportPdfService.js:179`) | #70 |
| Letters | TC: `agency_letter_inops_tc.php` (433 lines), save `F:26992-27030`. Spot: `agency_letter_generation.php` (715 lines), the workflow v5 now uses for TC | `/ops-tc/agency-letter?comid` | `OpsVcAgencyLetterPage.jsx` with `profile="tc"`, `agencyLetterProfiles.js` | `GET/POST /ops-tc/agency-letter`, `GET /ops-tc/agency-letter/port`, `DELETE /ops-tc/agency-letter/:id`, `GET …/:id/pdf` (`vc.js:1031-1067`) | `dbGetAgencyLetterForm` (`agencyLetterDb.js:1118`), `loadTcVoyage` (`:1015`), `saveAgencyLetterOn` (`:1224`), `be/migrations/tcAgencyLetterMigration.js` | #71 |
| Hire Statement (owner payable) | `invoice_hiretc.php` (3532 lines): calc `:595-1031`, `getTimeDiff` `:506-516`, PDFs 70 and 84 | `/ops-tc/hire-statement?comid&page&randomid&vendor` | `OpsTcHireStatementPage.jsx`, `fe/services/tcHireStatement.js` | `GET/POST /ops-tc/hire-statement`, `GET …/provisional-pdf`, `POST …/:invoiceId/payment`, `…/reopen`, `DELETE …/:invoiceId`, `GET …/:invoiceId/pdf` (`tcHireStatement.js:39-96`) | `loadTcHireForm` (`hireStatementTcDb.js:1294`), `buildTcHireSave` (`:720`), `writeTcHireStatement` (`:911`), `saveTcHireStatement` (`:1523`), `receiveTcHirePayment` (`:1589`), `reopenTcHireStatement` (`:1634`), `deleteTcHireStatement` (`:1697`) | #72 |
| Hire Invoice (charterer receivable) | `hireinvoicetc.php` (4415 lines): calc `getFullClaculation` `:749-1325`, `getTimeDiff` `:658-668`, `roundToTwo` `:1707`, Total TC Hire `:2627`, PDF 67 | `/ops-tc/hire-invoice?comid&page&randomid` | `OpsTcHireInvoicePage.jsx`, `fe/services/tcHireInvoice.js` | `GET/POST /ops-tc/hire-invoice`, `POST …/calc`, `POST …/:invoiceId/payment|reopen|cancel`, `DELETE …/:invoiceId`, `GET …/:invoiceId/pdf` (`tcHireInvoice.js:22-84`) | `dbGetTcHireInvoiceForm` (`hireInvoiceTcDb.js:1102`), `dbCalcTcHireInvoice` (`:1092`), `dbSaveTcHireInvoice` (`:1482`), `dbReceiveTcHireInvoicePayment` (`:1638`), `dbCancelTcHireInvoice` (`:1747`) | #72 |
| Payment Advice | `payment_otherstc.php` (1878 lines): `getAmtForPayment` `:525-595`, PDF 79 | `/ops-tc/payment-advice?comid&page&randomid&vendor&amount&desc&invtype&descId` | `OpsTcPaymentAdvicePage.jsx`, `fe/services/tcPaymentAdvice.js` | `GET/POST /ops-tc/payment-advice`, `POST …/:paymentId/payment|reopen`, `DELETE …/:paymentId`, `GET …/:paymentId/pdf` (`tcPaymentAdvice.js:31-98`) | `dbGetTcPaymentAdviceForm` (`tcPaymentAdviceDb.js:623`), `saveTcPaymentAdviceOn` (`:759`), `receiveTcPaymentAdvicePaymentOn` (`:920`); store `tcPaymentAdviceStore.js:6-21` | #72 |
| Other Invoice | `otherinvoicetc.php` (1582 lines): `getFullClaculation` `:599-640`, PDF 68 | `/ops-tc/other-invoice?comid&page&randomid&vendor&amount&desc&invtype` | `OpsVcOtherInvoicePage.jsx` with `profile="tc"`, `otherInvoiceProfiles.js` | `/ops-tc/other-invoice` GET, banking, POST, `…/:invoiceId/payment|cancel|reopen`, DELETE, `…/pdf` (`vc.js:638-757`, loop over `/ops` and `/ops-tc`) | `dbGetOtherInvoiceForm(…,'tc')` (`otherInvoiceDb.js:1313`), `loadTcContext` (`:1076`), `saveOtherInvoiceOn` (`:1483`), `cancelOtherInvoiceOn` (`:1771`); store `otherInvoiceStores.js:143-217` | #72 |
| TC Voyage Worksheet (new and update) | `cost_sheet_tc.php` (2900 lines, new), `updatecost_sheet_tc.php` (3085 lines, update), save `F:insertTCCostSheetDetails` `24770-25136`, `F:updateTCCostSheetDetails` `25141-~25553`; estimate page `updatetcestimatecal.php` | `/ops-tc/cost-sheet?comid&cost_sheet_id&page` | `OpsTcCostSheetPage.jsx` → `fe/pages/internal-user/tc/TcCalculatePage.jsx` with `worksheetVendors` | `GET/POST /ops-tc/:comId/cost-sheets/:costSheetId` (`vc.js:1195-1201`) | `dbGetTcCostSheet` (`tcCostSheetDb.js:293`), `dbSaveTcCostSheet` (`:737`), `resolveCostSheetTcIn` (`tcEstimateDb.js:1769`), `persistCostSheetTcIn` (`:1872`), `replaceCalcChildren` (`:1425`) | page earlier; vendors, Net Hire and TC In rows #73 |

### Legacy PDF numbers and v5 renderers

| Legacy `allPdf.php?id=` | Document | v5 renderer |
|---|---|---|
| 66 | TC agency letter | `tcPdfVoyage` (`agencyLetterDb.js:1577`) and the shared letter PDF |
| 67 | Hire Invoice | `buildTcHireInvoicePdf` (`hireInvoiceTcPdfService.js:127`) |
| 68 | Other Invoice | `generateTcOtherInvoicePdf` (`otherInvoiceTcPdfService.js:112`) |
| 70 | Hire Statement | `renderTcHireStatementPdf` (`hireStatementTcPdfService.js:133`) |
| 84 | Provisional hire statement | `renderTcHireProvisionalPdf` (`hireStatementTcPdfService.js:362`) |
| 79 | Payment Advice | `renderTcPaymentAdvicePdf` (`tcPaymentAdvicePdfService.js:64`) |
| none for TC | Voyage Cashflow | `renderTcSoaReportPdf` (`tcSoaReportPdfService.js:158`) is a v5 addition. The Spot profile links Legacy id 81 (`contractFinanceProfiles.js:38`). |

---

## 3. Data map

### 3.0 Keys, sentinels and quirks that apply to every page

**Keys**

| Key | What it is |
|---|---|
| `COMID` | The nomination (contract). Every TC page opens with it. |
| `TCOUTID` | One worksheet or estimate version in `chartering_estimate_tc_master`. Every page reads the newest one: `WHERE COMID = ? AND MODULEID = ? ORDER BY TCOUTID DESC LIMIT 1` (`paymentGridTcDb.js:626-634`, `tcSoaReportDb.js:342-350`, `hireInvoiceTcDb.js:416-423`). This matches Legacy `getLatestCostSheetIDTC` (`F:10905-10912`), whose name says cost sheet but which returns `TCOUTID`. A worksheet save with a new `SHEET_NO` clones the master and so creates a newer `TCOUTID` (`tcCostSheetDb.js:784-798`). |
| `RANDOMID` (trip) | `chartering_tc_estimate_slave1.RANDOMID`, one per trip. It is the key that ties the worksheet to every invoice, payment and letter: Contract Finance puts it on each button link, and `invoice_tchire_master`, `invoice_hiretc_master`, `invoice_tcother_master`, `payment_tcother_master` and `generate_agency_letter_tc` carry it. FUGA: 93761. |
| Other RANDOMIDs | Revenue hire period `chartering_estimate_tc_slave8.RANDOMID` (FUGA 94867). TC In hire row `chartering_tc_estimate_slave2.RANDOMID` (FUGA 64369). The Contract Finance Owner side Broker row uses the slave2 value (`paymentGridTcDb.js:413`), so Payment Advice finds no slave1 for it (`tcPaymentAdviceDb.js:336`). |
| First trip | Hire periods for the Hire Invoice come from the first trip's `slave8` rows (`hireInvoiceTcDb.js:448-458`). The Hire Statement takes the trip by `RANDOMID`, else the first (`hireStatementTcDb.js:397-412`). v5 edits trip 1 of a worksheet only. |

**Quirks**

1. **Legacy `'0'` vendor sentinel.** `getCheckNullValue` turns `''`, `'NaN'` and `'Infinity'` into `0` (`F:11032-11040`). The slave1 vendor columns and the TC In row vendors are written through it, so an empty picker is stored as the string `'0'`. FUGA slave1 652 has `ADD_COMM_VENDOR='0'`, `BROKER_COMM_VENDOR='0'`, `NET_HIR_VENDOR='0'`, and its TC In row has `ADD_COMM_VENDOR='0'`, `BRO_COMM_VENDOR='0'` (clone read). `OTHER_EXP_VENDOR` and `TC_FINAL_HIERAGE_VENDOR` are written raw, so they are `''` or a code. Legacy shows a button only when `getVendorListNewBasedOnID` finds a name (`F:4130-4143`, `vendor_master.CODE = ?`), and `'0'` finds none. v5 reads with `vendorCode` (`be/services/tcEstimateMappers.js:19-23`, `'0'` becomes `''`) and writes `NULL` for empty (`nullIfEmpty`, `:12`). So a v5 save turns a `'0'` into `NULL`.
2. **`*_EST` columns Legacy fills from undefined variables.** In `insertTCCostSheetDetails` and `updateTCCostSheetDetails` the slave1 SQL (`F:24891`, `F:25263`) uses variables that are never set:

   | Column | Legacy variable | Result in Legacy | FUGA 652 (clone) | v5 writes |
   |---|---|---|---|---|
   | `TRIP_TC_EST`, `PERIOD_TC_EST` | `$txtTripTC1`, `$txtPeriod1` (only `$txtTripTC`, `$txtPeriod` exist, used for the master) | `''` | `''` | header values (`tcCostSheetDb.js:543-544`) |
   | `NO_OF_TRIP_EST` | `$txtNoOfTrips1` | `0` | `0` | header value (`:545`) |
   | `CP_TYPE_EST`, `CHARTERERS_EST` | `$txtCPType`, `$txtCharterers` | `0` | `0`, `0` | not written by the worksheet |
   | `BUNKER_DIFF_AMT` | `$txtBunkerDifference`, set only in the update function (`F:25185`) | insert path writes `0`, update path writes the value | 16712.60 | always the computed value (`:567`) |
   | `DEL_DATE_EST`, `REDEL_DATE_EST`, `TC_DAYS_EST` | `txtDeldate_N`, `txtReDeldate_N`, `txtTCdays_N`, which the page does not post (it posts `_N_M`) | sentinel `1970-01-01 08:00:00` and `0` | `1970-01-01 08:00:00`, `0.0000` | first hire period's real values (`:546-548`) |

   Never read these columns for meaning. Read the master (`TRIP_TC`, `PERIOD`, `NO_OF_TRIP`) or the hire periods (`chartering_estimate_tc_slave8`) instead. The page does that (`OpsTcCostSheetPage.jsx:200-207`).
3. **Contract type (tcinout vs tcout).** Legacy has no such field: the TC In block is always posted. v5 adds `chartering_estimate_tc_master.CONTRACT_TYPE` (varchar(16), `'tcinout'` or `'tcout'`) and `TC_IN_RECAP_JSON` (longtext). Rules:
   - Normalised by `normalizeContractType` (`tcEstimateMappers.js:212-219`). On write, an explicit `contractType` wins, else the stored value is kept, else `'tcout'` (`resolveContractTypeForWrite`, `:227-241`).
   - The label shown in headers: `CONTRACT_TYPE` if set, else "TC In/TC Out" when `PERIODID > 0` or a recap exists, else "TC Out" (`tcContractTypeLabel`, `:579-591`; read by `getContractTypeLabel`, `paymentGridTcDb.js:213-234`).
   - On a worksheet save (`resolveCostSheetTcIn`, `tcEstimateDb.js:1769-1869`): TC In/TC Out writes the TC In scalars and rows, and `TC_FINAL_HIERAGE` = the canonical hire-age. TC Out writes `TC_FINAL_HIERAGE='0'`, `NULL` for the other TC In scalars (`pick`, `:1850`), clears the TC In child rows, and keeps the recap as "dormant" JSON in `TC_IN_RECAP_JSON`.
   - Effect downstream: Contract Finance's Hire row amount is `TC_FINAL_HIERAGE`, so it is `0` on a TC Out sheet.
   - The migration must exist before a worksheet save: `requireTcContractTypeSchema` (`tcCostSheetDb.js:746`). The FUGA master 564 has `CONTRACT_TYPE = NULL` (Legacy-saved). The first v5 save records `tcinout`.
4. **Vendor locks, keyed on the latest approvers.** Hire Income vendor (`TTL_REV_VENDOR`) locks when the latest `invoice_tchire_master` row of the COMID has `APPROVERS`. Final Hire-age vendor (`TC_FINAL_HIERAGE_VENDOR`) locks when the latest `invoice_hiretc_master` row has `APPROVERS`. "Latest" is `ORDER BY INVOICEID DESC LIMIT 1`, with no status or type filter, so a draft or a Credit copy counts. Legacy: `updatecost_sheet_tc.php:825-836` and `:1636-1653`, and `cost_sheet_tc.php:826-842` and the same block near `:1510-1532`. v5: `loadVendorLocks` (`tcCostSheetDb.js:633-651`), which also keeps the stored vendor whatever the client posts (`keepLockedVendors`, `:658-685`). Legacy trusts the posted read-only field.
5. **PHP loose `!= NULL`.** The lock test is `$row['APPROVERS'] != NULL`. In PHP, `'' != NULL` is false and `'0' != NULL` is true, and no row at all reads as NULL. So only NULL, `''` or no invoice row leaves the picker open. v5 copies this: `row?.APPROVERS != null && String(row.APPROVERS) !== ''` (`tcCostSheetDb.js:641`). If the lookup throws, v5 locks (`:644`).
6. **Blank numerics: Legacy writes 0, v5 writes NULL.** Legacy writes `0` for blank numeric fields (`getCheckNullValue`). v5 writes `NULL` (`nullIfEmpty`). This is one of the differences the FUGA save-unchanged diff found (`2026-12-03-tc-worksheet-save-qa.md`, W2).

### 3.1 TC Voyage Worksheet (the source of every other page)

Read by `dbGetTcCostSheet` (`tcCostSheetDb.js:293-373`). Written by `dbSaveTcCostSheet` (`:737-895`) in one transaction. A sheet id that is not a worksheet of the nomination is refused with 404 (`requireSheetName`, `:54-68`). A closed sheet (`FINAL_STATUS = 1`) is refused with 400 (`:753-757`); Legacy still saves closed sheets through `updateclosedcost_sheet_tc.php` (not ported).

**Master: `chartering_estimate_tc_master`**

| Column | Legacy field | v5 name | R/W | Meaning and use |
|---|---|---|---|---|
| `SHEET_NO` | `cost_sheet_id` | `costSheetId` (route param) | both | Worksheet id. Joins to `cost_sheettc_name_master.COST_SHEETID`. Contract Finance and Voyage Cashflow link to the worksheet with the latest sheet that is not `PROCESS='EST'` (`getLatestCostSheetId`, `paymentGridTcDb.js:237-248`). |
| `TRIP_TC`, `PERIOD`, `NO_OF_TRIP`, `PERIODID` | `txtTripTC`, `txtPeriod`, `txtNoOfTrips`, `selPeriodContract` (`F:24777-24783`) | `header.tripTc`, `period`, `noOfTrip`, `periodId` | both | The real values. `PERIODID` links sibling COMIDs of one period contract (Hire Statement previous statements and numbering, `hireStatementTcDb.js:481-497`). |
| `TOTAL_DAYS`, `TOTAL_EARNING` | `txtTotalUdays`, `txtTotalVoyageEarning` | `header.totalDays`, `totalEarning` | write (read for display) | Sum of utilisation days and voyage earnings (`U:2464-2479`). |
| `ILOHC_USD` | `txtIlohcAMT_1` (`F:24795`, `F:25164`) | `header.ilohcUsd` | both | Revenue-side ILOHC. Voyage Cashflow's ILOHC row reads it (`tcSoaReportDb.js:343,375`). |
| `SEL_CHARTERER` | `txtCharterers` (update only, `F:25164`) | `header.charterer` | read | The charterer's vendor code. Seeds the Hire Income vendor on a new sheet (`TcCalculatePage.jsx:312-314`). Copied with the master on a new sheet; v5 never edits it (Legacy's update writes it from `txtCharterers`, `F:25164`; not ported). |
| `CONTRACT_TYPE`, `TC_IN_RECAP_JSON` | none (Zafira-only) | `contractType`, `tcInExpenses` | both | See quirk 3. |
| `TC_PERIOD_EXT_JSON` | none (Zafira-only) | `tcPeriodExtensions` | read, kept | TC Recap Add Period (Extension). The worksheet does not edit it. A save writes its hire and off-hire rows back on trip 1 (`tcCostSheetDb.js:775-777,454-457,501`). |
| `FINAL_STATUS`, `FIXED` | `update_status`, constant 1 | `finalStatus` | write | The page always saves `finalStatus: 0` (`OpsTcCostSheetPage.jsx:146`). |
| Not ported | `CHARTERING_PIC`, `CHARTERING_PIC_1/2`, `DEL_RANGE_PORT`, `RE_DEL_RANGE`, compare `OPERATOR` (`F:25164-25182`) | none | none | Not edited on the v5 worksheet. The operator is edited from the In Ops list. |

**Trip: `chartering_tc_estimate_slave1` (one row per trip)**

Form field names are `name_N` where N is the trip number (the form posts `_N_M` for rows).

| Column (type) | Legacy field | v5 payload / `mapCalcRow` name | R/W | Meaning and use downstream |
|---|---|---|---|---|
| `RANDOMID` (int) | `txtCOUTSlaveRandomID_N` | `randomId` | both | Trip key. The stored value is posted back; a new 5-digit one is generated only when blank (`tcCostSheetDb.js:569`; Legacy `F:24885-24888`). |
| `TTL_REV_VENDOR` (varchar 200) | `selESTtcVendor_N` | `ttlRevVendor` | both | **Hire Income vendor.** Contract Finance Hire Income row vendor and the Hire Invoice button; the Hire Invoice addressee (`hireInvoiceTcDb.js:461-466,481`). Defaults to the charterer on an empty sheet (quirk list, section 5, TCO-33). Locked by the latest `invoice_tchire_master.APPROVERS`. |
| `ADD_COMM_VENDOR` | `selAddCommVendor_N` | `addCommVendor` | both | Address Commission row vendor and the "Add Comm Invoice" button. |
| `BROKER_COMM_VENDOR` | `selBroCommVendor_N` | `brokerCommVendor` | both | Charterers side Broker Comm row vendor. The picker is read-only in Legacy (`updatecost_sheet_tc.php:775`), so nothing ever sets it and that row never gets a button (TCO-24). |
| `NET_HIRE_AMT` (dec 12,2) | `txtNETHire_N` | `nettHireInvoice` | both | **Net Hire to invoice.** Base of Contract Finance's Hire Income amount, Voyage Cashflow's Net Hire estimate, and the Hire Invoice context. Formula in 4.1. |
| `NETT_HIRE_EST` | `txtNettHire_N` | `nettHire` | both | Hire less commissions, ballast excluded. Voyage Cashflow's Daily Hire amount = this + commissions. |
| `NETT_REV_EST` | `txtNettRev_N` | `nettRev` | both | Hire plus ballast less commissions. The Hire Invoice's "Total TC Hire" = `NETT_REV_EST / EXCHANGE_RATE` (`hireinvoicetc.php:2627`, `hireInvoiceTcDb.js:497`). |
| `ADD_COMM_EST`, `ADD_COMM_CAL_EST` | `txtAddCommPerct_N`, `txtAddComm1_N` | `addCommPct`, `addCommAmt` | both | Address commission % and amount. Contract Finance and Voyage Cashflow rows. |
| `BROKER_COMM_EST`, `BROKER_COMM_CAL_EST` | `txtChartererAcc_N`, `txtBrokerComm_N` | `brokerCommPct`, `brokerCommAmt` | both | Charterers side broker. Note the Legacy field names cross over (`txtChartererAcc` is the percent). |
| `DAILY_GROSS_HIRE_EST`, `EXCHANGE_CURRENCY`, `EXCHANGE_RATE` (dec 12,5) | `txtDailyGrossHireUSD_N`, `selExchangeCurrency_N`, `txtExchangeRate_N` | `dailyGrossHire`, `exchangeCurrency`, `exchangeRate` | both | Hire in the fixture currency and its X-RATE (4.1). The Hire Invoice reads currency, rate and daily rate into `OLD_*` columns. |
| `UTILISATION_DAY_EST` (dec 10,4) | `txtUtilisationDays_N` | `utilisationDays` | both | Hire days less off-hire days. The TCE divisor on Contract Finance (`paymentGridTcDb.js:533`). |
| `LESS_OFF_HIRE_EST`, `CVE_EST`, `CVE_MONTH` | `txtLessOffHire_N`, `txtCVE_N`, `txtCVEM_N` | `lessOffHire`, `cve`, `cveMonth` | both | Off-hire deduction, CVE amount, CVE per month. Voyage Cashflow rows. |
| `BALLAST_BONUS_AMT`, `BUNKER_DIFF_AMT` | `txtBallastBonusAMT_N`, `txtBunkerDifference_N` | `ballastBonus`, `bunkerDiffAmt` | both | Voyage Cashflow rows. The Hire Invoice reads the ballast bonus. |
| `OTHER_INCOME_EST` | `txtOtherIncome_N` | `otherIncomeTotal` | both | Sum of other income rows. |
| `TOTAL_REV_EST`, `TOTAL_EXP_EST`, `VOYAGE_EARN_EST`, `PROFIT_PER_DAY_EST` | `txtTotalRev_N`, `txtTotalExpenses_N`, `txtVoyageEarnings_N`, `txtProfitPerDay_N` | `totalRev`, `totalExp`, `voyageEarn`, `profitPerDay` | both | Totals. Contract Finance's net and TCE must equal these (4.3). |
| `TC_FINAL_HIERAGE` (dec 16,2) | `txtFinalHireargeAmt_N` | `tcFinalHireage` | both | **Final Hire-age.** Contract Finance's Hire row amount and Voyage Cashflow's Total Hire estimate. Formula in 4.2. `'0'` on a TC Out sheet. |
| `TC_FINAL_HIERAGE_VENDOR` (varchar 45) | `selTCVendor_N` | `tcFinalVendor` and `tcInExpenses.finalVendor` | both | **Final Hire-age vendor.** The Hire Statement button and the Hire Statement owner (`hireStatementTcDb.js:434`). Required on trip 1 in Legacy (`updatecost_sheet_tc.php:1816`). Locked by the latest `invoice_hiretc_master.APPROVERS`. |
| `TXT_ILOHC_TC` (float) | `txtTcILOHC` (not suffixed) | `tcIlohc` | both | TC In ILOHC, added to Final Hire-age. Voyage Cashflow's hire cost ILOHC row. |
| `TC_OFF_HIRE`, `TC_CVE_MONTH_OFFHIRE`, `TC_CVE_AMOUNT_OFFHIRE`, `TC_BUNKERS_ON_OWNER` | `txtTCLessOffHire_N`, `txtTCOffHireCVE_N`, `txtTCOffHireCVEAMT_N`, `txtTCBunkerOnOwnerAmt_N` | `tcLessOffHire`, `tcOffHireCveMonth`, `tcOffHireCveAmt`, `tcBunkerOnOwner` | both | TC In off-hire totals. `TC_OFF_HIRE` is the Voyage Cashflow "Less Off Hire" cost row. |
| `TC_CP_DATE` (date), `TC_CP_NUMBER`, `TC_PORT_DELIVERY`, `TC_PORT_REDELIVERY` | `txtTCCPDate_N`, `txtTCCPNumber_N`, `txtTCDeliveryPort_N`, `txtTCReDeliveryPort_N` | `tcCpDate`, `tcCpNumber`, `tcDeliveryPort`, `tcRedeliveryPort` | both | Prefill for the Hire Statement header (`hireStatementTcDb.js:464-467`). |
| `AWRPCOST` | none | `awrpCost` | estimate page only | The worksheet does not write it (`tcEstimateDb.js:1849` comment). |
| Not ported | `TC_RATE` (`txtTCPerDay_N`), `TOTAL_HIREAGE` (`txtTotalHireage_N`), `ADD_COMM` (`txtAddComm_N`), `ADD_COMM_AMT` (`txtAddCommAmt_N`), `NET_HIREAGE` (`txtNetHireage_N`), `NET_HIR_VENDOR` (`selTcInExpVendor_N`) | none | none | Legacy's slave1 SQL lists these columns (`F:24891`, `F:25263`). v5 writes none of them. In practice the columns are empty in Legacy data too: 0 of 602 Bainbridge slave1 rows (`bb_full`) and 0 of 13 prod rows (`prod_tc`) have a non-zero `NET_HIREAGE` (clone read, 3 Dec). So the Chartering Register TC report, which subtracts `SUM(NET_HIREAGE)` from total expenses (`be/services/reportsDb.js:359,383`), gets 0 whether Legacy or v5 saved the sheet. Not a v5 gap. |

**Child tables**

| Table | Rows | Legacy fields (`F:` lines) | v5 payload | R/W | Downstream |
|---|---|---|---|---|---|
| `chartering_estimate_tc_slave8` | Revenue hire periods: `DEL_DATE`, `RE_DEL_DATE`, `HIRE_DAYS` (dec 12,5), `HIRE_RATE`, `HIRE_AMT`, `RANDOMID` | `txtDeldate_N_M`, `txtReDeldate_N_M`, `txtTCdays_N_M`, `txtHireRate_N_M`, `txtHireAmt_N_M`, `txtDelSlaveRandomID_N_M` (`F:24903-24933`; only rows with all four filled) | `hirePeriods[]` | both | The Hire Invoice's periods and rates (first trip). `cost_sheet_tc.php:421` seeds the first row's rate as `DAILY_GROSS_HIRE_EST × EXCHANGE_RATE` with 2 decimals. v5 leaves the rate in the hire currency and applies X-RATE in the calc (`tcCostSheetDb.js:191-205`). The v5 comment (`:192`) cites `cost_sheet_tc.php:368`, which is stale. |
| `chartering_estimate_tc_slave2` STATUS 1 | Other Income: `DESCRIPTION`, `OTHER_AMT`, `OTHER_EXP_VENDOR` | `txtOtherIncomeText`, `txtOtherIncome`, `selOthIncVendor_N_M` (`F:24936-24943`) | `otherIncome[]` | both | Contract Finance Other Income rows and Invoice button; Voyage Cashflow Other Income. |
| `chartering_estimate_tc_slave2` STATUS 2 | Other Expense: `EXPENSETYPEID`, `DESCRIPTION` (owner-related ledger code), `CHK_ADDTTL`, `OTHER_AMT`, `OTHER_EXP_VENDOR` | `selExpenseType`, `selExpOwnerRelated`, `ChkAddToTTL`, `txtOtherExpense`, `selOthExpVendor_N_M` (`F:24945-24958`) | `otherExpenses[]` | both | Contract Finance Other Expense rows, Invoice and Payment Advice buttons (`descId` = `DESCRIPTION`); Voyage Cashflow Operational Cost. Hire Statement "recoveries" are the rows whose vendor is the owner (`hireStatementTcDb.js:443-451`). Only rows with `CHK_ADDTTL = 1` count toward `TOTAL_EXP_EST`. |
| `chartering_estimate_tc_slave3` | Revenue off-hire rows | `txtOffHireReason/From/To/Days/Rate/Amt_N_M` (`F:24960-24976`) | `offHires[]` | both | Worksheet only. |
| `chartering_estimate_tc_slave5` | Revenue delivery/redelivery bunkers, `IDENTITY` `DEL`/`REDEL`. v5 also keeps off-hire bunkers here, `IDENTITY` `OFF<n>` | `selDelBunker`, `txtDelQty`, `txtDelPrice`, `txtDelAmount` (`F:24996-25022`) | `deliveryBunkers[]`, `redeliveryBunkers[]`, `offHires[].bunkers[]` | both | Delivery less redelivery gives `BUNKER_DIFF_AMT`. Off-hire bunkers count in `LESS_OFF_HIRE_EST`. |
| `chartering_estimate_tc_slave7` | Legacy: bunker rows of a revenue off-hire (`TC_SLAVE3ID`) | `selConBunker`, `txtConBunkerQty/Price/Amt` (`F:24983-24992`) | none | **not ported** | v5 never writes this table. It keeps these rows in `chartering_estimate_tc_slave5`. See "Off-hire bunkers" below. |
| `chartering_tc_estimate_slave2` | TC In hire rows (`TC_RATE`, `TD_DAYS`, `HIERAGE`, `BALLAST_BONUS`, `GROSS_HIERAGE`, `ADD_COMM`, `ADD_COMM_AMT`, `ADD_COMM_VENDOR`, `BROKERAGE_COMM`, `BROKERAGE_COMM_AMT`, `BRO_COMM_VENDOR`, `NET_HIERAGE`, `CVE_MONTH`, `CVE_AMOUNT`, `RANDOMID`) | `txtTCinDailyHire_N_M`, `txtTotalVoyageDays`, `txtHireargeAmt`, `txtBallastBonus`, `txtGrossHireargeAmt`, `txtHireargePercent(Amt)`, `selTCAddCoVendor`, `txtHireargeBroPercent(Amt)`, `selTCBroComVendor`, `txtNettHireargeAmt`, `txtTCHireargeCVE(AMT)` (`F:25110-25130`) | `tcInExpenses.hires[]` (`tcEstimateDb.js:1613-1647`) | both | Voyage Cashflow hire costs; Hire Statement periods, rates, ballast, commissions, CVE (`hireStatementTcDb.js:414-432`); Contract Finance Owners side Brokerage rows (`BRO_COMM_VENDOR`, `BROKERAGE_COMM_AMT`). |
| `chartering_tc_estimate_slave3` | TC In delivery/redelivery bunkers, `IDENTIFY` `DEL`/`REDEL` (`BUNKER_QTY`, `BUNKER_PRICE`, `BUNKER_AMT`) | `selTCDelBunker…`, `selTCReDelBunker…` (`F:25025-25057`) | `tcInExpenses.deliveryBunkers[]`, `redeliveryBunkers[]` | both | Voyage Cashflow bunker rows; Hire Statement bunker prefill. |
| `chartering_tc_estimate_slave4` | TC In off-hire rows | `txtTCOffHireReason/From/To/Days/Rate/Amt` (`F:25060-25089`) | `tcInExpenses.offHires[]` | both | Hire Statement off-hire prefill. |
| `chartering_tc_estimate_slave5` | Legacy: TC In off-hire bunker rows, with `IS_OWNER_ACCOUNT` | `selTCConBunker…`, `ChkOFFHireCal` (`F:25091-25107`) | none | **not ported** | The Hire Statement still reads owner's-account rows from it as a prefill (`hireStatementTcDb.js:1354-1357`). v5 only deletes it (`tcEstimateDb.js:1491-1493`). The clone has 0 rows. |

**Off-hire bunkers.** Legacy keeps the bunkers of a revenue off-hire in `chartering_estimate_tc_slave7`, linked by `TC_SLAVE3ID` (`F:24983-24992` insert, `F:25370-25379` update). Legacy saves a row only with a grade, a quantity and an amount. v5 keeps them in `chartering_estimate_tc_slave5` with `IDENTITY = 'OFF<n>'`. `n` is the position of the off-hire row among the saved rows, starting at 0. A worksheet save keeps them:

- The worksheet loader puts the `OFF<n>` rows back on their off-hire rows (`tcCostSheetDb.js:149-174`; `groupOffHireBunkers`, `tcEstimateMappers.js:94-112`). The worksheet page then loads the estimate, whose loader does the same (`tcEstimateDb.js:782,800`).
- Less Off Hire includes them, twice for a row with From set (`tcEstimateMappers.js:1055-1063`; see 4.0).
- The save deletes every slave5 row of the trip (`tcCostSheetDb.js:414`). It then re-inserts the `DEL`, `REDEL` and `OFF<n>` rows (`:475-499`; `offHireBunkerInserts`, `tcEstimateMappers.js:82-92`). The rows get new ids. A bunker without a grade or a quantity is not saved (`tcEstimateMappers.js:62-64`).

Off-hire bunkers are entered on the fixture page with "Add Bunkers" (`TcPeriodBlock.jsx:555`, `TcFixtureFormPage.jsx:2200-2216`). `TcCalculatePage` has no inputs for them. It carries them through, and removing an off-hire row there removes its bunkers.

PR #86 fixed the earlier loss of these rows on a worksheet save (tracker TCO-36). Checked live on 8 Dec 2026 at `217c120` on clone 13377: an off-hire row (1 day at 28,800) and an `OFF0` bunker (10 MT at $700, 7,000.00) both survived a Submit.

One gap remains (from code; not run). The Hire Invoice prefill reads off-hire bunkers from `chartering_estimate_tc_slave7` (`hireInvoiceTcDb.js:951-955`). v5 never writes that table, so bunkers entered in v5 do not reach a new Hire Invoice. In the other direction, the worksheet and estimate loaders do not read slave7 rows that Legacy saved.

**Row-level vendor locks (not ported).** Legacy marks other-income vendors `readonly` once an Other Income Invoice exists for that row (`updatecost_sheet_tc.php:880-898`), other-expense vendors once a payment advice or payment request exists (`:980-1020`), and owner-side broker vendors once an approved `Owner side Broker` payment exists (`:1255-1263`). v5 has only the two header locks.

### 3.2 Contract Finance

Read-only. One page section per trip; rows in Legacy order. All data is from `dbGetPaymentGridTc` (`paymentGridTcDb.js:618-672`) and the Legacy page `payment_grid_tc.php`.

| Row (v5 name, Legacy name) | Amount (v5) | Vendor | Paid and date (Legacy `SUM(P_AMT), P_DATE` query → v5) | Buttons → form |
|---|---|---|---|---|
| Hire Income (`payment_grid_tc.php:129-174`) | `NET_HIRE_AMT + ADD_COMM_CAL_EST + BROKER_COMM_CAL_EST` (`paymentGridTcDb.js:32-36`). Legacy shows no amount column. | `TTL_REV_VENDOR` | `invoice_tchire_master` by `COMID` (`:148` → `:149`) | Hire Invoice (needs `HIRE_INVOICE_CHK_CRETR/APP_1/APP_2`, `:139` → `:341-343`) and, only if some invoice has `NET_PAYABLE_TAX < 0`, Payment Advice with `amount=0&desc=Hire Income&invtype=Hire Income Payment` (`:140-143` → `:344-348`, `hasNegativeHirePayable` `:125`) |
| Address Commission (`:176-213`) | `ADD_COMM_CAL_EST`, `desc` = `Add Comm(<ADD_COMM_EST>%)` | `ADD_COMM_VENDOR` | `invoice_tcother_master`, `INV_IDENTITY='Address Commission Invoice'` (`:187` → `:150`) | Add Comm Invoice → Other Invoice, `invtype=Address Commission Invoice` (`:185` → `:373-377`) |
| Charterers side Broker Comm (`:215-253`) | `BROKER_COMM_CAL_EST`, `desc` = `Brokers Comm(<pct>%)` | `BROKER_COMM_VENDOR` | `payment_tcother_master`, `INV_IDENTITY='Brokers Commission'` (`:227` → `:151`) | Broker's Comm Invoice (`Brokers Commission Invoice`) and Payment Advice (`Brokers Commission`) (`:225` → `:394-402`) |
| Owners side Brokerage (`:258-313`), one per `chartering_tc_estimate_slave2` row with a vendor | `BROKERAGE_COMM_AMT`, `desc` = `Owner side Brokers Comm(<pct>%)`, `randomid` = the slave2 `RANDOMID` | `BRO_COMM_VENDOR` | `payment_tcother_master`, `INV_IDENTITY='Owner side Broker'` (`:283` → `:152`) | Invoice and Payment Advice, `invtype=Owner side Broker` (`:281` → `:408-431`) |
| Other Income (`:317-358`), per `chartering_estimate_tc_slave2` STATUS 1 | `OTHER_AMT`, `desc` = `DESCRIPTION` | `OTHER_EXP_VENDOR` | Payment advices `INV_IDENTITY='Other Payment'` for this `RANDOMID` and vendor (`:337`), else `invoice_tcother_master` `'Other Income Invoice'` (`:341`) → `getOtherIncomePayment` (`:196-210`) | Invoice (`Other Income Invoice`); Payment Advice is a dead link in Legacy (`:333`) and disabled in v5 (`:450`) |
| Other Expense (`:359-422`), per STATUS 2 | `OTHER_AMT`, `desc` = `<expense type> (<owner-related name>)`, `descId` = `DESCRIPTION` | `OTHER_EXP_VENDOR` | Advices matched on `DESCID` + `SHORT_DESC` (`:379`), else `SHORT_DESC` only when the sum is empty (`:385`), plus `request_mastertc` by vendor (`:392`) → `getOtherExpensePayment` (`:164-190`) | Invoice (`Other Expense Invoice`) and Payment Advice (`Other Payment`) (`:377` → `:468-478`) |
| Hire Expense in Legacy, "Hire" in v5 (`:423-458`; v5 label differs, reason unverified) | `TC_FINAL_HIERAGE` | `TC_FINAL_HIERAGE_VENDOR` | `invoice_hiretc_master` by `COMID` (`:432` → `:153`) | Hire Statement (needs `HIRE_STSTMENT_CHK_CRETR/APP_1/APP_2/ACC`, `:430` → `:491-492`) |

Link query keys: `comid, page, randomid, vendor, amount, desc, invtype, descId` (`:139-143,185,225,281,333,377,430`; `FORM_QUERY_KEYS`, `paymentGridTcDb.js:273-280`; `withTcFormLinks`, `:283-299`). A button shows only when the vendor name resolves (`vendor_master.CODE`), so a `'0'` vendor shows none. The user's rights come from the signed-in user (`getUserAuthorities`, `:91-123`; `vc.js:1236`).

Paid summaries: Legacy runs `SELECT sum(P_AMT), P_DATE … ORDER BY <id> DESC` with no `GROUP BY`, so the date is an arbitrary row's. v5 returns the sum plus the `P_DATE` of the first row by id (`paymentSummarySql`, `:74-77`). Same arbitrary behaviour (TCO-21).

Frontend grouping (`fe/pages/internal-user/ops/opsVcPaymentGridModel.js`): income = sections `hire-income` and `other-income`; expenses = `commissions`, `ops-costs` plus the `hireage` rows (`GROUPINGS.tc`, `:348-358`). Net and TCE in 4.3.

### 3.3 Voyage Cashflow

Read-only: `dbGetTcSoaReport` (`tcSoaReportDb.js:334-379`) builds Spot's Consolidated Statement of Accounts layout from the worksheet and the actuals.

| Block (v5 title) | Estimate column from | Actual columns from (`loadActuals`, `:298-332`) |
|---|---|---|
| HIRE (receivable) | slave1: `DAILY_GROSS_HIRE_EST`, `UTILISATION_DAY_EST`; `NETT_HIRE_EST + ADD_COMM_CAL_EST + BROKER_COMM_CAL_EST` for "Daily Hire"; `BALLAST_BONUS_AMT`, `ADD_COMM_EST/CAL`, `BROKER_COMM_EST/CAL`, `LESS_OFF_HIRE_EST`, `CVE_EST`, master `ILOHC_USD`, `BUNKER_DIFF_AMT`; "Net Hire" = `NET_HIRE_AMT` (`hireIncomeRows`, `:115-130`) | `invoice_tchire_master` (`RANDOMID, NET_PAYABLE_TAX, P_AMT`), `INVOICE_TYPE NOT IN ('PFHS')`, by `INVOICEID` |
| OTHER INCOME | `chartering_estimate_tc_slave2` STATUS 1: `DESCRIPTION`, `OTHER_AMT` (`:132-140`) | `invoice_tcother_master` with `INV_IDENTITY='Other Income Invoice'` only: `FINAL_AMOUNT`, `P_AMT`, matched by vendor |
| HIRE COSTS (payable) | `chartering_tc_estimate_slave2` rows (`TC_RATE`, `TD_DAYS`, `HIERAGE`, `BALLAST_BONUS`, `ADD_COMM(_AMT)`, `BROKERAGE_COMM(_AMT)`, `CVE_AMOUNT`), `chartering_tc_estimate_slave3` DEL/REDEL sums, `TC_OFF_HIRE`, `TXT_ILOHC_TC`; "Total Hire" = `TC_FINAL_HIERAGE` (`:143-161`) | `invoice_hiretc_master` (`RANDOMID, BALANCE_TO_OWNER, P_AMT`), non-PFHS |
| OPERATIONAL COST | STATUS 2 rows; the estimate shows only rows with `CHK_ADDTTL = 1` (`:164-179`) | `payment_tcother_master` `'Other Payment'` (`FINAL_AMOUNT`, `P_AMT`) by vendor, else `request_mastertc` (`REQ_TO_PAY`, `P_AMT`) for vendors with no advice (`:208-213`) |

Commission invoices (Address, Brokers, Owner side Broker) never appear in Voyage Cashflow because `loadActuals` reads only the `Other Income Invoice` identity. Actuals are matched to worksheet rows by vendor; a vendor with no current worksheet row is dropped (TCO-27). Documents without a matching trip `RANDOMID` go to the first trip (`groupByTrip`, `:84-91`). The page ignores `page`; it only keeps it for Back.

### 3.4 Hire Statement (owner payable)

Legacy `invoice_hiretc.php`; save `F:insertInvoiceHireDetailsTC` (`32647-33234`). Form posts and writes in `buildTcHireSave` (`hireStatementTcDb.js:720-895`) and `writeTcHireStatement` (`:911-1057`).

| Table | Columns written | Notes |
|---|---|---|
| `invoice_hiretc_master` | Full list at `:827-866` and `:911-945`. Key ones: `COMID`, `RANDOMID`, `INVOICE_NO`, `INVOICE_DATE`, `INVOICE_TYPE`, `STATUS`, `HIRE_AMT` (= total hire), `CVE_AMT`, `ADD_COMM_AMT`, `BRO_COMM_AMT`, `FINAL_AMT`, `BALANCE_TO_OWNER`, `BALLAST_BONUS`, `CHK_*`, `APPROVERS`, `CREATOR`, `TCOUTID`, `PAYMENT_STATUS`, `BANKING_DETAILS`, `VENDOR_SLAVEID`, `SHIP_OWNER` | `P_AMT` (paid) is written by the payment route. Contract Finance's Hire paid reads `P_AMT`; Voyage Cashflow reads `BALANCE_TO_OWNER` and `P_AMT`. The latest row's `APPROVERS` locks the worksheet's Final Hire-age vendor. |
| `invoice_hiretc_slave1` | Lines: `ADD`, `SUB`, `HOLD_CLEANING`, `HIRE_SURVEY` (with `CHK_OWNER_ACC`), `ORC_ID`, `PERIOD_ID` | |
| `invoice_hiretc_adj` | Adjustments `ADD`/`SUB`: `ORC_ID`, `FIXTURE_NO`, `VESSEL` | `PA0001` = previous adjustment. |
| `invoice_hiretc_slave3` | One row per period: `RANDOMID`, `UTILISED_DAYS`, `ADD_COMM`, `BROKERAGE_AMT`, `CVE_AMT`, `HIRE_AMT`, `HIRE_FROM`, `HIRE_TO` | Period rows come from `chartering_tc_estimate_slave2`. |
| `invoice_hiretc_slave5` / `slave51` | Off-hire rows and their bunkers | Prefill from `chartering_tc_estimate_slave4/5` (`:1346-1369`). |
| `invoice_hiretc_slave2` | Bunkers `OVERCONSP`, `DEL`, `REDEL` | DEL/REDEL prefill from `chartering_tc_estimate_slave3` (`:1371-1382`). |
| `invoice_hiretc_slave6` | Recoveries: worksheet expense rows whose vendor is the owner | Source `chartering_estimate_tc_slave2` STATUS 2 (`:443-451`). |
| `invoice_hiretc_slave7` | Links to previous statements (`PINVOICEID`, `IDENTIFY` `TC` or `VC`) | Their `P_AMT` is deducted (`:796-800`). |

Reads from the worksheet: slave1 `TC_FINAL_HIERAGE_VENDOR` (owner), `TC_CP_DATE`, `TC_CP_NUMBER`, `TC_PORT_DELIVERY/REDELIVERY`; TC In rows as above; master `PERIODID`. Invoice number: `<TC_NO>H<n+1>` over the latest non-PFHS statement, with period-sibling and Spot (`invoice_hire_master`) cross-checks (`nextTcInvoiceNo`, `:504-556`). Approval: `HIRE_STSTMENT_CHK_*` columns of `approval_matrix` (`APPROVAL_COLS`, `:22-29`).

### 3.5 Hire Invoice (charterer receivable)

Legacy `hireinvoicetc.php`; save `F:insertTCInvoiceHireDetails`. v5 `dbSaveTcHireInvoice` (`hireInvoiceTcDb.js:1482-1621`); live totals from `POST …/calc` (`dbCalcTcHireInvoice`, `:1092`).

Reads from the worksheet (`loadTcInvoiceContext`, `:415-509`): slave1 `TTL_REV_VENDOR` (addressee, `vendor_master` address), `EXCHANGE_CURRENCY`, `EXCHANGE_RATE`, `DAILY_GROSS_HIRE_EST`, `BALLAST_BONUS_AMT`, `NETT_REV_EST` (Total TC Hire); first trip's `chartering_estimate_tc_slave8` rows (rate, from, estimated to); master `TC_NO`, `CP_DATE1`, `DEL_RANGE_PORT`, `RE_DEL_RANGE`. The browser supplies only Hire To for each period (`applyEstimatePeriods`, `:1081-1090`). A new invoice with no earlier approved one also prefills bunkers from slave5 `DEL`/`REDEL`, and off-hire rows from slave3 with their bunkers from slave7 (`newInvoiceModel`, `:931-975`).

| Table | Columns | Notes |
|---|---|---|
| `invoice_tchire_master` | `INVOICE_TYPE`, `INVOICE_NO`, `INVOICE_DATE`, `EXCHANGE_RATE`, `EXCHANGE_CURRENCY`, `PAYMENT_TERMS`, `DESCRIPTION`, `BANKINGID`, `DUE_DATE`, `HIRE_INV_AMT` (total hire), `BALANCE_TO_OWNER`, `FINAL_AMOUNT`, `STATUS`, `SHIP_OWNER`, `ATTEN`, `RANDOMID`, `EXCHANGE_DATE`, `OLD_EXCHANGE_RATE`, `OLD_EXCHANGE_CURRENCY`, `OLD_DAILY_HIRE_RATE`, `CVE_MONTH`, `CVE_AMOUNT`, `ADDRESS_COMMISSION(_AMOUNT)`, `BROKER_COMMISSION(_AMOUNT)`, `IS_*`, tax columns, `NET_PAYABLE_TAX`, `APPROVERS`, `CREATOR`, `SYNC_STATUS` (=1 on approve), `P_AMT` (receipts total) | Full list `:1545-1556`. Contract Finance's Hire Income paid reads `P_AMT`; Voyage Cashflow reads `NET_PAYABLE_TAX` and `P_AMT`. The latest row's `APPROVERS` locks the worksheet's Hire Income vendor. |
| `invoice_tchire_slave5` and `invoice_tchire_hire_salve` | One row per period (utilised days, hire amount, rate, from, to) | `:1371-1391` |
| `invoice_tchire_slave1` | `ADD`, `SUB`, `HOLD_CLEANING`, `HIRE_SURVEY`, with `ORC_ID`, `CHK_OWNER_ACC` | `ADD` and `SUB` rows need an amount above 0. `HOLD_CLEANING` and `HIRE_SURVEY` rows need a description or an amount (`:1400-1403`) |
| `invoice_tchire_adj` | Adjustments with `FIXTURE_NO`, `VESSEL` | |
| `invoice_tchire_slave4` / `slave41` | Off-hire rows and their bunkers | |
| `invoice_tchire_slave2` | Bunkers `OVERCONSP`, `DEL`, `REDEL` | |
| `invoice_tchire_slave8` | Receipts: `RECVD_DATE`, `RECVD_REMARKS`, `RECVD_AMOUNT`; the master gets `P_AMT` = their sum, `PAYMENT_STATUS='payment_payable'` | `dbReceiveTcHireInvoicePayment`, `:1638-1686`; approved non-Accrual/PFHS only |

Numbering: `<TC_NO>H<n+1>` from the latest non-PFHS `invoice_tchire_master` (`nextInvoiceNumber`, `:512-523`; Legacy `hireinvoicetc.php:2173`). Approval: `HIRE_INVOICE_CHK_*` (`APPROVAL_COLS`, `:16-21`). Cancel writes a `Credit` copy with STATUS 8 and sets the original to 8, children copied (`:1747-1798`). Previous receipts used in the balance: `STATUS >= 5` rows of the same `RANDOMID` (`loadPrevSums`, `:1066-1077`), so a cancelled invoice and its Credit copy both count (TCO-22).

### 3.6 Payment Advice

Legacy `payment_otherstc.php`; save `F:insertTCPaymentOthersDetails` (`F:35331-35666` per the v5 comments). Key of one advice: `COMID, MODULEID, MCOMPANYID, RANDOMID, VENDOR, INV_IDENTITY (= invtype), SHORT_DESC (= desc), DESCID (= descId)` (`KEY_WHERE`, `tcPaymentAdviceDb.js:372-373`); a lookup with `DESCID` that finds nothing is repeated without it (`:376-388`).

| Table | Columns | Notes |
|---|---|---|
| `payment_tcother_master` | `INVOICE_TYPE` (payment type), `INVOICE_NO` (PO no), `INVOICE_DATE` (PO date), `EXCHANGE_RATE`, `EXCHANGE_CURRENCY`, `PAYMENT_TERMS`, `DESCRIPTION`, `INCOM_INVOICE_NO/DATE`, `AMOUNT` (= invoiced), `FINAL_AMOUNT`, `STATUS`, `SHIP_OWNER`, `ATTEN`, `RANDOMID`, `VENDOR`, `INV_IDENTITY`, `SHORT_DESC`, `INVOICED_AMT` (varchar 45), `APPROVERS`, `CREATOR`, `BANKING_DETAILS`, `VENDOR_SLAVEID`, `BANKINGID` (only when the final amount is negative, `:825`), `PAYMENT_STATUS`, `ACC_L_CODE`, `DESCID`, `SYNC_STATUS` (=1 on approve) | `:836-868`. Paid entry overwrites `P_REMARKS`, `P_AMT`, `P_DATE`, `ATTACHMENTS(_NAME)`, `P_AMT_EX`, `ACC_USER` on the one row (`:949-963`). Contract Finance reads `P_AMT`, `P_DATE`; Voyage Cashflow reads `FINAL_AMOUNT`, `P_AMT`. |
| `payment_tcother_slave1` (`PAYMENTID`) | `ADD`/`SUB` lines with `ORC_ID` | `:735-743`; only lines with an amount above 0 |
| `payment_tcother_adj` (`INVOICEID` holds the payment id) | adjustments | `:744-752` |
| `request_mastertc` | Read-only: approved payment requests of the vendor, shown on the form | `:643-650` |

Reads from the worksheet: master `TC_NO`, `CP_DATE1`, `DEL_RANGE_PORT`, `RE_DEL_RANGE`; slave1 by `RANDOMID` (`TC_FINAL_HIERAGE_VENDOR`) and one `slave8` row for the dates (`loadTripContext`, `:300-342`). Approval uses the Hire Statement columns `HIRE_STSTMENT_CHK_*` (`tcPaymentAdviceStore.js:15-20`). The invoiced amount is typed on the form and required (`validateSavePayload`, `:722`); the `amount` link key is only echoed in the redirect (`legacyRedirect`, `:708-712`).

### 3.7 Other Invoice

One Spot code path with a store per family; the TC store is `otherInvoiceStores.js:143-217`.

| Table | Columns | Notes |
|---|---|---|
| `invoice_tcother_master` | `INVOICE_NO`, `INVOICE_TYPE` (`Interim`, `Final`, `Memo`, `Debit`, `Credit`, `Adjustment`, `PFHS`, `FHS2`), `INVOICE_DATE`, `DESCRIPTION`, `BANKINGID`, `AMOUNT` (gross, from the link `amount`), `FINAL_AMOUNT` (net payable), `INV_IDENTITY` (= `invtype`), `VENDOR`, `SHORT_DESC` (= `desc`), `RANDOMID` (insert only), tax columns, `NET_PAYABLE_TAX`, `STATUS`, `APPROVERS`, `SYNC_STATUS` (=1 on approve), `P_AMT`, `P_DATE`, `P_REMARKS` | `masterColumns` `:1441-1477`. Draft key: `COMID` + `RANDOMID`, `VENDOR`, `INV_IDENTITY`, `SHORT_DESC` (`draftKey`), so two identical Other Expense rows open the same draft (as Legacy). Contract Finance reads `P_AMT` for Address Commission and Other Income; Voyage Cashflow reads `FINAL_AMOUNT`, `P_AMT` for `Other Income Invoice`. |
| `invoice_tcother_slave1` (`INVOICE_SLAVE1ID`) | `ADD`/`SUB` lines with `ORC_ID` (ledger code) | Rows without an amount are not saved. |
| `invoice_tcother_adj` | Add/Less adjustments | |

Approval: `HIRE_INVOICE_CHK_*` (not the Hire Statement ones). Required on every save: invoice type, Attn, number, date, exchange rate, exchange date, currency, payment terms, bank, ship owner (`required`, `otherInvoiceStores.js:182-185`). The receipt route overwrites `P_AMT`, `P_DATE`, `P_REMARKS` with the running total the page posts (`receiveOtherInvoicePaymentOn`, `otherInvoiceDb.js:1719-1764`). Cancel needs STATUS 5, writes a `Credit` copy with STATUS 8, keeps `ORC_ID` and the adjustments (Legacy drops them; `:1771-1843`, store `cancel`).

### 3.8 Letters

TC letters now use the Spot letter workflow. Store `tc`: `agencyLetterStores.js:25-37`.

| Table | Key columns | Notes |
|---|---|---|
| `generate_agency_letter_tc` (id `GEN_AGENCY_TC_ID`) | `COMID`, `MODULEID`, `MCOMPANYID`, `PORT` (= `'TC'` for every TC letter), `PORTID`, `PORT_OF_CALL` (= port id, `agencyLetterStores.js:36`), `DATE`, `VENDORID` (agent code), `KIND_ATTN_TO` (= letter type), `USERNAMEID/USERNAME/PASSWORD` (agent portal), `QTY`, `SHIP_OWNER`, `TERMO_OF_TOLERANCE` (= master's name, `:1200`), `CARGO_PACKING_DESC`, tolerance, `RANDOMID` (trip 1), `STATUS`, `ETA_DATE`, `ETA_DATE1`, bunker survey | Insert `insertLetterRow` (`agencyLetterDb.js:1170-1221`). Legacy TC wrote 14 columns (`F:27018`): `COMID, MODULEID, MCOMPANYID, DATE, VSL_DETAILS, VENDORID, PORT_OF_CALL, PURPOSE_OF_CALL, TERMO_OF_TOLERANCE, USERNAMEID, STATUS, SHIP_OWNER, MAIN_DESCRIPTION, LOGINID`. v5 no longer writes `PURPOSE_OF_CALL` or `MAIN_DESCRIPTION`. |
| `generate_agency_letter_tc_slave1` (`TCSLAVE1ID`) | Entities and emails | |
| `generate_agency_letter_tc_slave2` (`TCSLAVE2ID`) | Bunker rows: `GRADE`, `SUPPLIER`, `PHYSICAL`, `QUANTITY`, `BUNKERPORT` | Created by migration `tc_agency_letter` v1 (`tcAgencyLetterMigration.js:46-65`), together with 23 added letter columns (`:16-40`). |

Tabs are the port calls already saved (`PORT='TC'`, grouped by `PORTID, RANDOMID, VENDORID`, `loadTcVoyage`, `:1030-1037`). A port call is a port and an agent picked by hand, on trip 1 (`tcPortCall`, `:1072-1098`). Reads from the worksheet: master `TC_NO`, `VESSEL_IMO_ID`, `MASTERS_NAME`, `CP_DATE1`, compare `MESSAGE`, slave1 `RANDOMID` (first trip). One saved letter per letter type per port call (`:1291-1305`). Open items: TCO-18, 19, 20 (wording, left as is), 28, 29, 30.

---

## 4. Formulas

### 4.0 Rounding rules (apply everywhere)

| Rule | Legacy | v5 |
|---|---|---|
| Days from two dates | `getTimeDiff`: `(end − start) / 86400000`, `toFixed(5)`; dates are `dd-mm-yyyy hh:mm` (minute precision). `updatecost_sheet_tc.php:1983-1995`, `updatetcestimatecal.php:1962`, `hireinvoicetc.php:658-668`, `invoice_hiretc.php:506-516` | `Number(daysBetween(end, start).toFixed(5))`: `tcEstimateMappers.js:990`, `fe/services/tcEstimates.js:325`, `tcInRecapCalcs.js:13-16` (`legacyDays`), `hireInvoiceTcDb.js:149-157` (`timeDiff`), `hireStatementTcDb.js:168-177` (`diffDays`) |
| Days shown vs used | Field shows 4 decimals (`txtTCdays.toFixed(4)`, `U:2035`) but the amount uses the 5-decimal value (`:2026-2044`) | Same: `days` is 5-decimal in the maths and `toFixed(4)` in the output (`calcTcPeriodTotals`, `tcEstimateMappers.js:999`) |
| Each hire amount | `rate × days`, `toFixed(2)`, then summed (`U:2040-2044`, `:2097`) | `hireRate × days × xrate` per row. The total adds each row rounded to 2 decimals (`tcEstimateMappers.js:993-995`) |
| Commissions | Computed from the unrounded base, shown to 2 decimals (`U:2110-2124`) | Unrounded; `toFixed(2)` only in the output (`:1014-1015,1104-1105`) |
| Off-hire amount | Each row `days × rate`, `toFixed(2)` (`U:2145`). A second loop rewrites it from the 4-decimal Days box (`:2165-2173`). Then summed with off-hire bunkers (`:2201`). A row with From set adds its bunkers twice (`:2160`, `:2188`) | `Number((days × rate × xrate).toFixed(2)) + bunkers`, with dated days cut to 4 decimals first (`:1059-1060`). Copies Legacy: bunkers are added again when From is set (`:1061-1063`) |
| CVE | `(CVE per month / 30) × utilisation days` with the 5-decimal sum, `toFixed(2)` (`U:2221-2225`) | `(cveMonth / 30) × utilisationDays × xrate` (`:1073-1076`) |
| Net Hire to invoice | Net Rev stays an unrounded JS value; CVE, Less Off Hire and Bunker Diff are read back from their 2-decimal fields; ILOHC is added (`U:2228-2257`) | `nettRev − round2(lessOffHire) + round2(cve) + round2(bunkerDiff) + ilohc` (`:1080-1081`) |
| X-RATE multiplier | None. Legacy seeds the hire rate with `DAILY_GROSS_HIRE × EXCHANGE_RATE` at 2 decimals (`cost_sheet_tc.php:421,750`) | **v5 addition.** `resolveXRate` (`tcEstimateMappers.js:186-189`; blank or invalid → 0, finite → as is). Multiplies hire amounts, ballast, off-hire hire part, CVE and ILOHC. Bunkers stay in USD. The TC In Final Hire-age applies it to nett hire-age plus CVE, ILOHC, off-hire amount and off-hire CVE, not to bunkers (`computeTcInFinalHireage`, `:485,555-565`). The ballast bonus and ILOHC are saved as the hire-currency inputs so a reload does not compound X-RATE (`mergeTcCalcForSave`, `fe/services/tcEstimates.js:297-304`). |
| Hire Invoice | `roundToTwo` (`Math.round(x × 100) / 100`, `hireinvoicetc.php:1707`) on each part of the final amount (`:1242`) | `r2`, `fx2`, `fx5` (`hireInvoiceTcDb.js:53-64`) |
| Hire Statement | Each period's amounts to 2 decimals; totals are sums of those fields (`invoice_hiretc.php:809-867`) | `fix(…, 2)` per period, then sums (`hireStatementTcDb.js:225-256`) |
| Hand-rounding | JS `toFixed` on a binary tie differs from decimal rounding. FUGA hire: 13,500 × 232.22569 = 3,135,046.815, which JS stores and prints as 3,135,046.81. | Do not re-derive by hand. Run the function. |

### 4.1 Worksheet / TC estimate totals

**Legacy** (`updatecost_sheet_tc.php:2005-2260`, function `getFinalCalculation`; the estimate page `updatetcestimatecal.php` has the same shape). Per trip:

1. `days_i = getTimeDiff(ReDel_i, Del_i)`; `hire_i = round2(rate_i × days_i)` (`:2026-2044`). `nettHire = Σ hire_i` (`:2097`). `ballast = txtBallastBonusAMT`.
2. `addComm = (nettHire + ballast) × addPct / 100`; `brokerComm = (nettHire + ballast) × brokerPct / 100` (`:2101-2124`).
3. `NETT_HIRE_EST = nettHire − addComm − brokerComm` (ballast not included, `:2125`).
4. `NETT_REV_EST = nettHire + ballast − addComm − brokerComm` (`:2210`).
5. Off-hire: per row `days = getTimeDiff(To, From)`, `amt = round2(days × rate)` (`:2135-2145`), then rewritten from the 4-decimal Days box (`:2165-2173`); bunkers `Σ qty × price`. The second loop adds every row's bunkers (`:2175-2190`). A row with From set has already added them once (`:2134-2163`), so they count twice. `LESS_OFF_HIRE_EST = Σ amt + bunker sum` (`:2201`). v5 copies this (`tcEstimateMappers.js:1055-1063`, `fe/services/tcEstimates.js:384-392`). Example at X-RATE 1: 1 day at 28,800 with 7,000 of bunkers and From set adds 28,800 + 7,000 + 7,000 = **42,800**.
6. `utilisation = Σ days_i − Σ off-hire days` (`:2204`).
7. `CVE_EST = CVE per month / 30 × utilisation` (`:2221`).
8. `BUNKER_DIFF_AMT = Σ delivery − Σ redelivery` (`:2086`).
9. `NET_HIRE_AMT = NETT_REV (unrounded) − LESS_OFF_HIRE (2 dec) + CVE (2 dec) + BUNKER_DIFF (2 dec) + ILOHC` (`:2253-2257`).
10. `TOTAL_REV_EST = NET_HIRE_AMT + other income` (`:2258-2259`).
11. `TOTAL_EXP_EST = Σ other expense rows with chkVal = 1 + TC_FINAL_HIERAGE` (`:2263-2275,2426-2431`).
12. `VOYAGE_EARN_EST = TOTAL_REV − TOTAL_EXP`; `PROFIT_PER_DAY_EST = VOYAGE_EARN / utilisation` (`:2441-2460`).

**v5.** The same maths in two copies that must change together:

| Copy | Where |
|---|---|
| Server | `calcTcPeriodTotals` and `calcTcTotals`, `be/services/tcEstimateMappers.js:971-1163` |
| Browser | `calcTcPeriodTotals` and `calcTcTotals`, `fe/services/tcEstimates.js:306-490` |

`calcTcPeriodTotals` prices one period. `calcTcTotals` adds the Add Period (Extension) blocks. With none, it returns period 1 unchanged.

The page calls the browser copy (`TcCalculatePage.jsx:490-503`) and sends the results; the server copy exists for the estimate save. `totalExp` is an input, not computed there: `expenseTotal + tcInFinalHireage` (`TcCalculatePage.jsx:481-484`), where `expenseTotal` sums rows with `addToTotal === true` (`:464-469`; the server's `sumAddToTotalExpenses`, `tcEstimateMappers.js:356-361`, applies the same rule). With no hire periods the hire is `dailyGrossHire × tcDays` (`:1004-1008`).

**FUGA worked example** (worksheet 319, slave1 652, X-RATE 1). Inputs: one hire period 03-03-2026 18:36 to 22-10-2026 00:01 at 13,500/day; add comm 3.75%; broker 0%; ballast 0; CVE 1,500/month; ILOHC 5,000; delivery bunkers 338,095.00 + 37,617.60; redelivery 325,000.00 + 34,000.00; no off-hire.

| Step | Value |
|---|---|
| days | 232.22569 (shown 232.2257) |
| hire amount | 13,500 × 232.22569 = 3,135,046.815 → **3,135,046.81** |
| add comm | 3.75% of 3,135,046.81 = 117,564.255 → **117,564.26** |
| `NETT_HIRE_EST` and `NETT_REV_EST` | 3,135,046.81 − 117,564.255 = 3,017,482.555 → **3,017,482.55** |
| CVE | 1,500 / 30 × 232.22569 = 11,611.2845 → **11,611.28** |
| bunker difference | 375,712.60 − 359,000.00 = **16,712.60** |
| `NET_HIRE_AMT` | 3,017,482.555 − 0 + 11,611.28 + 16,712.60 + 5,000 = 3,050,806.435 → **3,050,806.43** |
| `TOTAL_REV_EST` | 3,050,806.43 + 0 = **3,050,806.43** |

I ran `calcTcTotals` at `58576ce` on these inputs (and both copies again at `217c120`, same values); it returned the same values as the stored slave1 columns (`NET_HIRE_AMT` 3050806.43, `ADD_COMM_CAL_EST` 117564.26, `CVE_EST` 11611.28, `BUNKER_DIFF_AMT` 16712.60, `TOTAL_REV_EST` 3050806.43). With `totalExp` 4,309,673.21 it gives `VOYAGE_EARN_EST` −1,258,866.78 and `PROFIT_PER_DAY_EST` −5,420.88, also as stored.

**Deviations from Legacy (all intended unless marked):**

| Deviation | Reason or status |
|---|---|
| X-RATE multiplier | v5 addition (owner PR #32). Legacy converts the seed instead. |
| `BUNKER_DIFF_AMT` and `*_EST` columns hold real values | Legacy writes 0 and 1970 from undefined variables (3.0 quirk 2). |
| Empty numerics saved as NULL | Legacy saves 0. |
| Seed rate stays in the hire currency | TCO-32 notes the Legacy seed is cent-rounded and v5's is full precision. |
| Worksheet refuses closed sheets | Legacy saves them through `updateclosedcost_sheet_tc.php` (not ported). |

### 4.2 TC In final hire-age

**Legacy** (`updatecost_sheet_tc.php:2278-2431`; the estimate page `updatetcestimatecal.php:2260-2394` adds `AWRPCOST`). Per TC In hire row `j`:

1. `days_j = getTimeDiff(ReDel, Del)`; `HIERAGE = round2(daily × days)`; `GROSS = round2(ballast + HIERAGE)` (`:2280-2305`).
2. `addComm = GROSS × addPct / 100`; `brokerComm = GROSS × brokerPct / 100` (broker uses **gross**, the older `hireage` version is commented out, `:2318-2321`; same at `updatetcestimatecal.php:2288-2290`).
3. `NET_HIERAGE = GROSS − addComm − brokerComm`, shown to 2 decimals; `CVE_AMOUNT = CVEmonth × 12 / 365 × days_j`, 2 decimals (`:2332-2343`).
4. Off-hire rows: `days = getTimeDiff(To, From)` (field 4 decimals), `amt = round2(days × rate)`; owner's-account bunkers (`ChkOFFHireCal`) sum to `ownersbunker` (`:2350-2392`).
5. `OffhireDays = Σ days fields, toFixed(2)`; `offHireCVE = offCVEmonth × 12 / 365 × OffhireDays`; `LessOffHire = Σ amt + offHireCVE + ownersbunker` (`:2393-2413`).
6. `TC_FINAL_HIERAGE = Σ(NET_HIERAGE fields + CVE fields) + Σ delivery − Σ redelivery − LessOffHire + ILOHC` (`:2415-2424`).

**v5.**

| Part | Where |
|---|---|
| Browser | `resolveHireRow` (`fe/pages/internal-user/tc/tcInRecapCalcs.js:211-240`), `resolveTcInOffHire` (`:338-384`), `calcTcInFinalHireage` (`:431-470`) |
| Server (recompute on save) | `computeTcInFinalHireage` (`tcEstimateMappers.js:477-576`), `resolveActiveTcInHireage` (`:299-340`) |

`nettPlusCve = Σ(nettHireage + cveAmt) × xrate`; `final = nettPlusCve + awrpCost + delTotal − reDelTotal − lessOffHire + ilohc × xrate`. Add Period (Extension) blocks add their own hire, CVE, off-hire and ILOHC at their own X-RATE (`calcTcInExtensionPeriods`, `tcInRecapCalcs.js:391-414`). The page sends the hire rows exactly as it computed them, so the server sums their saved nett hire-age and CVE (`TcCalculatePage.jsx:615-622`).

**FUGA worked example** (TC In row 64369, X-RATE 1):

| Step | Value |
|---|---|
| period | 07-11-2025 09:00 to 22-10-2026 00:01 = 348.62569 days at 12,750 |
| `HIERAGE` | 4,444,977.55 |
| add comm | 3.75% = 166,686.66; nett hire-age **4,278,290.89** |
| CVE | 1,500 × 12 / 365 × 348.62569 = **17,192.50** |
| bunkers | delivery 321,445.00 + 56,283.60 = 377,728.60; redelivery 377,728.60; difference 0 |
| off-hire | none |
| ILOHC | 5,000 |
| `TC_FINAL_HIERAGE` | 4,278,290.89 + 17,192.50 + 377,728.60 − 377,728.60 − 0 + 5,000 = **4,300,483.39** |

`computeTcInFinalHireage` returns `4300483.39` for these rows (run at `58576ce` and again at `217c120`).

**Deviations from Legacy:**

| Deviation | Status |
|---|---|
| Broker commission base: v5 uses `hireage` (`tcInRecapCalcs.js:226`); Bainbridge `dryout/` uses `GROSS = hireage + ballast` (`updatecost_sheet_tc.php:2321`). Bainbridge `sopf/` and Zafira Legacy use `hireage`. The two differ only when a TC In row has both a ballast bonus and a broker %. Bainbridge has 2 such rows (`bb_full`, 10 rows with a ballast bonus); the prod copy has 0. In v5 since `cba588f` (11 Nov). A test now expects the hire-only base (`tcInRecapCalcs.test.js:1106-1108`). | Kept. Owner decision Q-07, 5 Dec. Tracker TCO-35. |
| X-RATE | v5 addition. |
| Off-hire bunkers: Legacy keeps `ChkOFFHireCal` rows in `chartering_tc_estimate_slave5`; v5 writes no rows there. It stores the total in `TC_BUNKERS_ON_OWNER` and the rows only inside `TC_IN_RECAP_JSON`. | Table not ported (3.1). |
| Final Hire-age vendor is required only on TC In/TC Out sheets (`worksheetVendorErrors`, `OpsTcCostSheetPage.jsx:69-80`). Legacy requires `selTCVendor_1` always (`updatecost_sheet_tc.php:1816`). | TCO-33, left open. |

### 4.3 Contract Finance amounts and paid summaries

**Legacy.** There is no total. It shows rows and the paid sum and date (`payment_grid_tc.php`).

**v5.** Row amounts are in 3.2. The tiles are computed in the browser (`opsVcPaymentGridModel.js`):

- `income.total = Σ amount` over Hire Income and Other Income rows (`summarize`, `:392-431`).
- `expenseTotal = Σ amount` over commissions, other expenses and hire rows.
- `net = incomeTotal − expenseTotal`; `TCE = net / totalDays` when `totalDays > 0` (`groupPaymentGridSections`, `:476-479`). `totalDays = Σ UTILISATION_DAY_EST` over trips (`paymentGridTcDb.js:533,540`).
- A row is "settled" when its paid sum is above 0 (`isSettled`, `:83-93`).

**FUGA worked example:**

| Row | Amount |
|---|---|
| Hire Income | 3,050,806.43 + 117,564.26 + 0.00 = **3,168,370.69** |
| Address Commission | 117,564.26 |
| Charterers side Broker Comm | 0.00 |
| Other Expense | 100.00 + 100.00 + 1,170.98 + 7,818.84 = 9,189.82 |
| Hire | 4,300,483.39 |
| expenses | 117,564.26 + 0.00 + 9,189.82 + 4,300,483.39 = **4,427,237.47** |
| net | 3,168,370.69 − 4,427,237.47 = **−1,258,866.78** (equals `VOYAGE_EARN_EST`) |
| TCE | −1,258,866.78 / 232.2257 = **−5,420.88** (equals `PROFIT_PER_DAY_EST`) |

Why Hire Income is not the Voyage Cashflow figure: Contract Finance adds the commissions back to Net Hire to invoice (3,168,370.69) so that the commission rows can be deducted as expenses; Voyage Cashflow's "Daily Hire" is the gross hire 3,135,046.81. The 33,323.88 difference is CVE 11,611.28 + bunker difference 16,712.60 + ILOHC 5,000.00. Owner decision 3 Dec: keep (TCO-25).

### 4.4 Voyage Cashflow

**Legacy.** `cashflowtc.php` shows a period grid, not a statement. It reads the last non-PFHS hire statement's `BALANCE_TO_OWNER` (`:1102-1111`) and earlier invoices' `P_AMT` (`:611-622`).

**v5** (`tcSoaReportDb.js`):

- Estimate column: worksheet values (3.3). Section totals add the estimate only for rows that carry actuals (`countedRow`, `:53-60`), as Spot's `pushTotal` does.
- **Running statement rule** (`runningStatementActuals`, `:76-81`): each hire invoice or statement carries the amount still due after earlier receipts. So `paid = Σ P_AMT`, `balance = latest.<dueKey> − latest.P_AMT`, `billed = paid + balance`. `dueKey` is `NET_PAYABLE_TAX` for invoices and `BALANCE_TO_OWNER` for statements. Row balance = `billed − paid`, shown red when positive.
- Other income and expenses: `vendorLedger` sums per vendor and hands each vendor's sums out once, so two rows with the same vendor do not count a document twice (`:97-112`). Expense actuals use payment advices, else payment requests per vendor (`:208-213`).
- Uses no `STATUS` filter: a cancelled invoice and its Credit copy both count (TCO-22). A receipt on an older invoice after a newer one exists raises Invoiced (TCO-26).

**Worked example** (FUGA estimates, from `tcSoaReportDb.test.js:101-147`): receivables estimated 3,050,806.43, payables 4,309,673.21, net −1,258,866.78 (same as Contract Finance). The hire rows add up: Daily Hire 3,135,046.81 − Add Comm 117,564.26 + CVE 11,611.28 + ILOHC 5,000.00 + Bunker Diff 16,712.60 = Net Hire 3,050,806.43. Hire costs: Daily Hire 4,444,977.55 − Add Comm 166,686.66 + CVE 17,192.50 + Delivery Bunkers 377,728.60 − Less Redelivery 377,728.60 + ILOHC 5,000.00 = Total Hire 4,300,483.39. Running statements (test fixture of 4 invoices): billed 1,071,620.27, received 1,071,538.11, balance 82.16 (`:149-159`).

**Deviation from Legacy:** layout (Spot SOA, by decision) and the running-statement derivation are v5's. I did not map `cashflowtc.php` line by line, so I cannot confirm the billed rule matches every Legacy case (unverified).

### 4.5 Hire Invoice

**Legacy** (`hireinvoicetc.php`, function `getFullClaculation`, `:749-1325`; `getFullCalculationAsPerNewOffHire` at `:1327` is never called, count 1 in the file, so it is dead code):

1. Per period: `days = getTimeDiff(To, From) − matched off-hire days`. An off-hire row matches a period when its rate equals the period rate and its days are above 0 (`:893`); off-hire days are `getTimeDiff × percent / 100` (`:858-871`). `hire = rate × days`, `nettHire = Σ hire` (`:1054-1072`).
2. If "ballast" is ticked: `nettHire += round2(ballast)` (`:1090-1096`).
3. `CVE = CVEmonth / 30 × Σ days` (`:1111`), shown to 2 decimals. `Add comm = nettHire × addr% / 100`; `Broker comm = nettHire × broker% / 100` (`:1122,1133`).
4. `otheradd = Σ ADD lines (2 dec) + CVE + hold cleaning + on/off-hire survey (owner's account) + delivery bunkers (if ticked)`; `otherless = Σ SUB lines + survey (not owner's) + redelivery + over-consumption (if ticked) + add comm + broker comm` (`:1141-1238`).
5. `final = r2(nettHire) + r2(otheradd) + r2(addadj) − r2(otherless) − r2(ownersbunker) − r2(lessadj)` (`:1242`). `addadj` and `lessadj` exclude trailing `PA0001` previous-adjustment rows.
6. `Balance to Shipowner = Total TC Hire − final − previous USD amounts` (`:1245`), where Total TC Hire = `NETT_REV_EST / EXCHANGE_RATE` (`:2627`).
7. Tax: `sgst/cgst/igst/vat = final × pct / 100`; `NET_PAYABLE_TAX = (final − previous P_AMT) + taxes` (GST: sgst+cgst+igst; VAT: vat) (`:1265-1306`).

**v5:** `computeHireInvoiceTotals` (`hireInvoiceTcDb.js:176-333`), reached by `POST /ops-tc/hire-invoice/calc` and recomputed on every save. Previous sums come from `loadPrevSums` (`:1066-1077`).

**FUGA worked example: invoice 990** (S260027H1, 03-03-2026 18:36 to 18-03-2026 18:36), from `hireInvoiceTcDb.test.js:44-62` and my run:

| Step | Value |
|---|---|
| days | 15 (`invDays`) |
| `totalHire` | 13,500 × 15 = **202,500** |
| CVE | 1,500 / 30 × 15 = **750** |
| address commission | 3.75% × 202,500 = **7,593.75** |
| delivery bunkers added | 338,095.00 + 37,617.60 = 375,712.60 |
| survey (not owner's) subtracted | 450 |
| `finalAmount` | 202,500 + (750 + 375,712.60) − (450 + 7,593.75) = **570,918.85** |
| `balanceToOwner` | 3,017,482.55 − 570,918.85 − 0 = **2,446,563.70** |
| `netPayable` (no tax) | **570,918.85** |

Clone check: the stored `invoice_tchire_master` row 990 (S260027H1) has `FINAL_AMOUNT` 570,918.85, `HIRE_INV_AMT` 202,500.00, `BALANCE_TO_OWNER` 2,446,563.70 and `NET_PAYABLE_TAX` 570,918.85, equal to the values above. Invoice 1022 (S260027H4; off-hire 11-03-2026 13:30 to 16-03-2026 11:30 = 4.91667 days, total hire 743,624.96, owner's bunker 22,285, stored `FINAL_AMOUNT` 1,071,470.79) is in the same test file.

**Deviations from Legacy:**

- The calc runs on the server and the browser calls `/calc` (Legacy runs it in the page).
- Off-hire rows are saved only when the off-hire box is ticked and the row has a reason (`insertChildren`, `:1418-1421`).
- Previous payments and balances include cancelled invoices and Credit copies, as Legacy does (TCO-22).

### 4.6 Hire Statement

**Legacy** (`invoice_hiretc.php:595-1031`):

1. Per period: `days = getTimeDiff(To, From)` less matched off-hire days. A row counts when its rate equals the period rate and its days are above 0; with dates it must lie inside the period (`dateCheck >= dateFrom && dateCheckTo <= dateTo`); without dates the typed days are cut as `days × percent / 100` (`:756-798`). `hire = rate × days`, shown to 2 decimals; with ballast ticked `+ round2(ballast)` (`:803-822`).
2. Per period `addComm = nett × addPct / 100`, `broComm = nett × broPct / 100`, `CVE = CVEmonth × 12 / 365 × days`, each to 2 decimals (`:829-855`). Totals are sums of the 2-decimal fields (`:858-867`). Note: this CVE is **per 365-day year**, not the 30-day month the Hire Invoice uses.
3. `final = totalHire + otheradd + addadj − otherless − ownersbunker − lessadj`, where `otheradd` includes the CVE total, hold cleaning, owner's-account survey, delivery bunkers; `otherless` includes the commission totals, survey, redelivery and over-consumption (`:913-1006`).
4. `Balance to Shipowner = final − Σ ticked previous statements' P_AMT` (plus ticked recoveries) (`:1010`).

**v5:** `computeTcHireTotals` (`hireStatementTcDb.js:196-320`), with a browser copy `fe/services/tcHireStatement.js:45-170` (two copies; change both). Previous statements and ORC recoveries are summed into `prevSum` (`:258-260`); `balance = final − prevSum` (`:304`).

**FUGA worked example: statement 1015, S260027H13** (`hireStatementTcDb.test.js:41-76`, stored FINAL_AMT 2,790,307.69):

| Step | Value |
|---|---|
| period | 07-11-2025 09:00 to 21-05-2026 09:00 at 12,750, off-hire 0.12083 days cut from the period |
| `utilisedDays` | 194.87917 |
| `totalHire` | 12,750 × 194.87917 = **2,484,709.42** |
| add comm | 3.75% = **93,176.60** |
| CVE | 1,500 × 12 / 365 × 194.87917 = **9,610.48** |
| `finalAmt` | **2,790,307.69** |

With one previous statement of 1,350.50 ticked, `balance` = 2,790,307.69 − 1,350.50 (test `:71-76`). Clone check: the stored `invoice_hiretc_master` row 1015 has `FINAL_AMT` 2,790,307.69, `HIRE_AMT` 2,484,709.42, `CVE_AMT` 9,610.48 and `ADD_COMM_AMT` 93,176.60, equal to the values above. Its stored `BALANCE_TO_OWNER` (183,329.09) depends on the previous statements in the clone and is not comparable (finding F1).

**Deviations:** sibling statements across a period contract (including Spot `invoice_hire_master`) are loaded for the previous-statement list (`loadPeriodSiblings`, `:481-497`; `loadPreviousStatements`, `:1227-1257`). Clone note: FUGA's period also covers COMIDs 301, 310 and 317, whose statements are not in the clone, so a clone balance is 1,866,646.70 higher than Legacy's (finding F1 of the forms QA; totals match).

### 4.7 Payment Advice

**Legacy** (`payment_otherstc.php:525-595`): `Balance = invoiced − Σ P_AMT paid`; `final = Balance + otheradd + addadj − lessadj − otherless`, to 2 decimals; the bank selector flips when `final < 0` (`:574-580`).

**v5:** `computeTotals` (`tcPaymentAdviceDb.js:148-158`). Paid total is `Σ P_AMT` of the advices of the same key (`findPaidRows`, `:398-403`).

**Example** (unit test `tcPaymentAdviceDb.test.js:84-95`, not FUGA data): invoiced 1,177, paid 100, add 10, less 5, add-adj 3, less-adj 2.50 → balance 1,077, final **1,082.50**. FUGA advice 716 (CN0018, 1,177.00) is in the QA doc.

**Deviation:** Legacy has no server calc; v5 recomputes on save (`:798`). A reopened paid advice counts its own payment in "paid" (TCO-31, same as Legacy `payment_otherstc.php:1120`).

### 4.8 Other Invoice

**Legacy** (`otherinvoicetc.php:599-640`): `final = txtInvAmt + addadj + otheradd − lessadj − otherless` (each sum to 2 decimals); tax amounts `final × pct / 100`; `payable = final` or `final + GST parts` or `final + VAT`.

**v5:** `computePayable` (`otherInvoiceDb.js:310-345`): `netPayable = gross + clubTotal + addTotal − subTotal`; for TC `addTotal = round2(Σ add lines) + round2(Σ add adjustments)` and likewise `subTotal` (`:1517-1518`); each tax amount is rounded to cents (`money2`); `netPayableTax = netPayable + (GST parts or VAT)` when tax applies. TC always recomputes on the server (`serverTotals: true`); Spot trusts the posted totals.

**Worked example** (QA doc, INVOICEID 1 on the Legal row CN0018): 1,170.98 gross + 100 add + 10 add-adjustment − 5.50 less = **1,275.48**. Unit test `otherInvoiceDb.test.js:61-70`: gross 1,000, add 110, less 10, 5% + 5% GST → net 1,100, payable **1,210**.

**Deviation:** Spot rounding stays at the net; subtotals are rounded for TC only (commit `1b46b2f`). Cancel keeps cost codes and adjustments that Legacy drops.

---

## 5. Decisions and known differences

Tracker: `docs/bug-tracker/issues.json` on branch `docs/parity-tracker` (`git -C C:/Users/Lenovo/Desktop/Work/zafira_react show origin/docs/parity-tracker:docs/bug-tracker/issues.json`). Status as read on 8 Dec 2026 (tracker last updated 5 Dec).

### Owner decisions of 3 Dec 2026

| ID | Decision | Where in code |
|---|---|---|
| TCO-25 | Keep Contract Finance Hire Income = Net Hire to invoice + commissions, while Voyage Cashflow Daily Hire = gross hire (FUGA 3,168,370.69 vs 3,135,046.81). | `paymentGridTcDb.js:32-36`, `tcSoaReportDb.js:116` |
| TCO-33 | Keep pre-filling the charterer as the Hire Income vendor on a new sheet. The picker and free-text items stay open. | `TcCalculatePage.jsx:312-314` |
| TCO-18, 19, 20 | Letters wording: leave as is. 18: the agent username takes `'20'` as the year for any 20xx date (`agencyLetterDb.js:29`). 19: the master letter text is prefilled with the agent wording. 20: the TC PDA Request keeps the voyage wording. | `agencyLetterDb.js`, `OpsVcAgencyLetterPage.jsx` |

### All TCO items in the stack, and APP-13

| ID | Sev | Summary | Status |
|---|---|---|---|
| TCO-21 | low | Contract Finance "Date paid" shows an arbitrary payment's date. Legacy does the same. | owner |
| TCO-22 | med | A cancelled invoice and its Credit copy both count in Voyage Cashflow and previous-payment sums. Legacy does the same (no `STATUS` filter). | owner |
| TCO-23 | low | Hire Invoice Attn, Exchange Rate and Payment Terms inputs have no label association. | open |
| TCO-24 | low | Charterers side broker vendor is read-only, so that commission row never gets an Invoice button. Legacy `updatecost_sheet_tc.php:775`. | owner |
| TCO-26 | med | Voyage Cashflow overstates Invoiced when a receipt is recorded on an older hire invoice after a newer one exists. | open |
| TCO-27 | low | Voyage Cashflow drops actuals whose vendor has no current worksheet row. Same as the Spot SOA. | owner |
| TCO-28 | med | TC Letters: two agents at the same port share one tab, draft and saved-letter lookup. | open |
| TCO-29 | low | Letters saved before the migration (`PORT`/`PORTID` NULL) do not show in Saved Letters; added text columns stay latin1. | open |
| TCO-30 | low | Concurrency and stale keys on letters and TC forms (parallel saves, stale ids). | open |
| TCO-31 | low | A company with only Level 2 approvers cannot finish approval; a reopened paid Payment Advice counts its own payment. Legacy parity (`hireinvoicetc.php:4089`, `payment_otherstc.php:1120`). | owner, kept |
| TCO-32 | low | A stale new-sheet form can mix two source TCOUTIDs; X-RATE seeding rounds differently. A third part, multi-trip sheets showing the estimate's last trip on trip 1, is fixed by #98 (`OpsTcCostSheetPage.jsx:186-187`). 0 multi-trip sheets in Bainbridge (588) or prod (13). | open (tracker not yet updated for #98) |
| TCO-33 | low | Synthetic TC In recap shows no Final Hire-age picker; a free-text expense description still needs a vendor; a new sheet pre-fills Hire Income with the charterer. | open (pre-fill kept) |
| TCO-34 | low | Vendor pickers list at most 1000 active vendors (`tcEstimateDb.js:828-834`; prod has 35, Bainbridge 3,104). | open |
| TCO-35 | med | TC In row broker commission uses hire-age, not gross (hire-age + ballast) as Bainbridge `dryout/` does. 2 Bainbridge rows affected, 0 in the prod copy. | kept (owner Q-07, 5 Dec) |
| TCO-36 | low | Worksheet save deleted revenue off-hire bunker rows (`chartering_estimate_tc_slave5`, `OFF<n>`) written by the fixture page. It now writes them back. | fixed (#86) |
| APP-13 | high | `/api/internal-user/*` had no session guard. Every API behind it now needs a login (`be/routes/api.js:54-69`), and agents get 403 on `/internal-user`. GET links for PDFs and exports still work without a token. | fixed (#83) |

### Differences found while writing this map

D1 and D2 are now tracker items. The rest are documented here only.

| # | Difference | Where |
|---|---|---|
| D1 | Fixed by #86: a worksheet save now keeps the off-hire bunker rows (slave5 `OFF<n>`). Tracker TCO-36. | 3.1, `tcCostSheetDb.js:414,475-499` |
| D2 | TC In row broker commission base is `hireage`, Bainbridge `dryout/` uses gross. Kept by the owner. Tracker TCO-35. | 4.2, `tcInRecapCalcs.js:226` |
| D3 | v5 never writes slave1 `TC_RATE`, `TOTAL_HIREAGE`, `ADD_COMM`, `ADD_COMM_AMT`, `NET_HIREAGE`, `NET_HIR_VENDOR`; `reportsDb.js:359` reads `NET_HIREAGE`. Legacy data has these empty too (0 non-zero `NET_HIREAGE` in 602 Bainbridge and 13 prod rows), so nothing changes for the report. | 3.1 |
| D4 | The Hire Statement prefill reads owner's-account off-hire bunkers from `chartering_tc_estimate_slave5`, which v5 never writes. | 3.1, `hireStatementTcDb.js:1354-1357` |
| D5 | Contract Finance's Hire row is labelled "Hire" in v5; Legacy says "Hire Expense". | `paymentGridTcDb.js:485`, `payment_grid_tc.php:424` |
| D6 | Contract Finance adds an Amount column that Legacy does not have. | `paymentGridTcDb.js:301-325` |
| D7 | Row-level vendor locks on other income, other expense and owner-side broker rows. | not ported (3.1) |
| D8 | Closed worksheets stay read-only in v5. | not ported (`tcCostSheetDb.js:753-757`) |
| D9 | Off-hire bunker tables `chartering_estimate_tc_slave7` and `chartering_tc_estimate_slave5` are not written. Revenue off-hire bunkers go to `chartering_estimate_tc_slave5` instead. | not ported (3.1) |
| D10 | Hire Income pre-fill (`setVendorForNetHire`) exists only on `updatecost_sheet_tc.php` (`:3064-3072`), not on `cost_sheet_tc.php`; v5 pre-fills on both. | TCO-33 |
| D11 | Charterer and master columns (`SEL_CHARTERER`, `CHARTERING_PIC*`, `DEL_RANGE_PORT`, `RE_DEL_RANGE`, compare `OPERATOR`) are not edited on the v5 worksheet. | not ported |
| D12 | Bainbridge-only columns `CASHFLOWSTATUS`, `EXPECTEDPAYMENTDATE`, `OLD_INVOICE_NO` are absent from the clone's invoice masters; no v5 form writes them. | clone `information_schema` |
| D13 | The Hire Invoice prefill reads revenue off-hire bunkers from slave7, but v5 stores them in slave5 `OFF<n>` (from code; not run). | 3.1, `hireInvoiceTcDb.js:951-955` |

---

## 6. How to verify after a change

### Unit tests that cover these formulas and pages

Backend: `cd backend && npm test` (list in `backend/package.json:10`). Frontend: `cd frontend && npm test` (`frontend/package.json:14`).

| File | Covers | `it(` count (grep, approximate) |
|---|---|---|
| `be/services/tcEstimateMappers.test.js` | `calcTcTotals`, `computeTcInFinalHireage`, vendor mapping, X-RATE, 5-decimal days, cents rounding (`:692-744`), Net Hire to invoice (`:704`), off-hire rows and bunkers, Add Period | 56 |
| `be/services/tcCostSheetDb.test.js` | worksheet slave1 vendor and Net Hire columns, TC In scalars left to `resolveCostSheetTcIn`, off-hire bunkers, itinerary, Add Period rows | 11 |
| `be/services/tcEstimateService.test.js` | estimate service, including the trip id check | 8 |
| `be/services/paymentGridTcDb.test.js` | Contract Finance sections, links, rights, paid summaries, owner-related name lookup | 12 |
| `be/services/tcSoaReportDb.test.js` | Voyage Cashflow: FUGA reconciliation (`:101-147`), running statements (`:149`), vendor ledger | 8 |
| `be/services/hireStatementTcDb.test.js` | `computeTcHireTotals` against FUGA 1015, save mapping, rights | 19 |
| `be/services/hireInvoiceTcDb.test.js` | `computeHireInvoiceTotals` against FUGA 990 and 1022, save, receipts, cancel | 19 |
| `be/services/tcPaymentAdviceDb.test.js` | `computeTotals`, save, paid entry, PDF text | 15 |
| `be/services/otherInvoiceDb.test.js` | `computePayable`, TC and Spot saves, receipts, cancel | 10 |
| `be/services/agencyLetterDb.test.js` | letter store, save and TC voyage | 9 |
| `be/migrations/tcAgencyLetterMigration.test.js`, `tcContractTypeMigration.test.js`, `tcPeriodExtensionsMigration.test.js` | the three TC schema migrations | |
| `fe/pages/internal-user/tc/tcInRecapCalcs.test.js`, `tcPeriodAmounts.test.js`, `cargoTcTotals.test.js` | TC In recap maths and amounts | |
| `fe/pages/internal-user/ops/opsVcPaymentGridModel.test.js` | Contract Finance grouping, status and tiles | |

Last full run at `58576ce` (3 Dec): backend 231/231, frontend 222/222 (`npm test` in each; not re-run for the 8 Dec doc check). I also ran `calcTcTotals`, `computeTcInFinalHireage` and `computeHireInvoiceTotals` on the FUGA inputs above.

### QA approach (from the three plan docs)

Docs: `docs/plans/2026-12-03-tc-ops-forms-letters-plan.md`, `2026-12-03-tc-finance-forms-qa-plan.md`, `2026-12-03-tc-worksheet-save-qa.md`.

1. **Restore FUGA.** Put worksheet 319 (TCOUTID 564) back to its Legacy-saved rows on the clone before a run. Every write goes to the clone only (13337); never to 3306.
2. **Save unchanged.** Open FUGA's sheet and Submit with no edits. Check the form shows Hire Income CH1058 and Final Hire-age SO1272 both locked, and Net Hire to invoice 3,050,806.43.
3. **Diff the rows against Legacy.** Snapshot slave1, the child tables and the master before and after (`fuga-564-before.json` vs `fuga-564-after.json`, produced by `ws-snapshot.mjs`, which is outside the repo at `C:\Users\Lenovo\Desktop\Work\zafira-tcfin-clone\work\qa\ws-snapshot.mjs`; the SELECTs it needs are also in `…\work\preview\pv-fuga-snapshot.sql`). Every money column, vendor, RANDOMID and expense, bunker, hire period and TC In row must match. The expected differences are: `''` or `'0'` stored as NULL; `CONTRACT_TYPE` set to `tcinout`; `NO_OF_TRIP_EST`, `DEL_DATE_EST`, `REDEL_DATE_EST`, `TC_DAYS_EST` holding real values.
4. **Check the cross-page links.**
   - Contract Finance for FUGA: Hire Invoice (CH1058), Hire Statement (SO1272) and, on the Other Expense rows, Invoice and Payment Advice open with `comid, page, randomid=93761, vendor, amount, desc, invtype, descId`.
   - Contract Finance net −1,258,866.78 and TCE −5,420.88 equal the worksheet's `VOYAGE_EARN_EST` and `PROFIT_PER_DAY_EST`.
   - Voyage Cashflow estimates 3,050,806.43 receivable and 4,309,673.21 payable.
5. **Forms against Legacy-saved FUGA records.** Statements 980, 1015, 1137; invoices 990, 1022, 1189, 1179 (tax); advices 691, 716. The stored values must show in React and in the React PDF (70/84, 67, 79); Other Invoice has no FUGA record, so create one on an Other Expense row (PDF 68).
6. **Write paths.** Create, send for approval, approve, record payment or receipts, reopen, cancel and delete. After each, check the Contract Finance paid column and the Voyage Cashflow actuals change as expected, then restore FUGA (the QA left statement 1140, advice 718 and other invoices 1 and 2 on the clone).
7. **Spot regression.** Spot forms stay byte-identical (14 of 14 Spot form links and 8 of 8 Spot hire statement forms in the QA run).
8. **Evidence rules.** Report PASS, FAIL or NOT RUN. Screenshots show the React app on the clone; Legacy evidence is source (file:line) and the Legacy-saved FUGA records. The Legacy app is not run because it uses the protected 3306 database.

### Fast manual checks for a formula change

- Recompute FUGA with `calcTcTotals` (worksheet), `computeTcInFinalHireage` (TC In), `computeHireInvoiceTotals` (invoice 990), `computeTcHireTotals` (statement 1015). The answers are in section 4. Any change in the cents is a regression.
- Search both copies before editing a rounding rule: `calcTcTotals` (server and browser) and `computeTcHireTotals` (server and browser).

---

## 7. Not verified

- The `sopf/` Legacy copies (8 of 11 differ by hash) were not diffed.
- `cashflowtc.php` is not mapped line by line, so the running-statement rule is v5's derivation checked only against the unit-test fixtures.
- Legacy `insertTCInvoiceHireDetails`, `insertInvoiceHireDetailsTC`, `insertTCPaymentOthersDetails`, `insertTCInvoiceOthersDetails` column lists were not re-read. Their mappings come from the v5 code and its `F:` comments.
- Whether the Legacy Hire Statement insert writes `HIRE_FROM` and `HIRE_TO` on the master; v5 writes them only on update (`hireStatementTcDb.js:929-935`).
- The off-hire bunker fix (D1) was run live with one off-hire row and one bunker on one trip. The Hire Invoice gap (D13) was not run.
- Database facts and row counts date from 3 Dec. They were not re-read on 8 Dec.
- The TC In broker-commission deviation (D2) was not recomputed on the 2 Bainbridge rows that trigger it.
- Schema facts are from the MariaDB 10.1 clone. Prod runs MySQL 8.
