# TC Voyage Worksheet save: QA plan and results

Trello 1qiRpPw7, step 1 of `2026-12-03-tc-ops-forms-letters-plan.md`. This PR is stacked on #72 (TC Contract Finance forms).
Canonical source: Bainbridge Legacy `internal-user/dryout/cost_sheet_tc.php` / `updatecost_sheet_tc.php`, posting to
`insertTCCostSheetDetails` / `updateTCCostSheetDetails` (`includes/functions_internal_user_dryout.inc.php` 24770–25553), read with `git show HEAD:` only.

## Problem

Zafira's TC Voyage Worksheet saved hire and revenue totals only. It dropped what Contract Finance and Voyage Cashflow read:

- the charterer-side vendors (`TTL_REV_VENDOR`, `ADD_COMM_VENDOR`, `BROKER_COMM_VENDOR`);
- `NET_HIRE_AMT` (Net Hire to invoice);
- the TC In scalars and final hire-age vendor (`TC_FINAL_HIERAGE`, `TC_FINAL_HIERAGE_VENDOR`, `TC_OFF_HIRE`, `TXT_ILOHC_TC`, the TC CP fields);
- the TC In hire, bunker and off-hire rows (`chartering_tc_estimate_slave2/3/4`);
- each other income and expense row's vendor (`OTHER_EXP_VENDOR`).

On prod, contract SE6106 was saved this way: Voyage Cashflow showed Net Hire 0, and Contract Finance had no form buttons because no row had a vendor.

## What changed

| Area | Change |
|---|---|
| Worksheet page | Legacy's vendor pickers, worksheet only: Add Comm, Charterers side Broker (read-only, as in Legacy), Hire Income (defaults to the charterer, as `setVendorForNetHire` does), Final Hire-age (required), each TC In hire's Add Comm and Owner side Broker, and each Other Income and TC Expense row. Vendor list = every active vendor of the company, `NAME ( CODE )`. |
| Locks | Hire Income locks once the latest TC hire invoice has approvers; Final Hire-age once the latest hire statement has (U:836, U:1636). The server keeps the stored vendor whatever is posted. |
| Validation | Final Hire-age vendor required on a TC In/TC Out sheet (U:1816); an expense row with a description and an amount needs a vendor (U:1748). |
| TC Expense description | Legacy's owner-related cost select (`#selOwRel`, value = ledger code) on both the worksheet and the estimate page. Free text saved earlier still shows. |
| Save | slave1 gets the vendors, `NET_HIRE_AMT` and the TC In scalars (TC Out: final hire-age 0, as the estimate save does). Trip 1's TC In rows go through the estimate's own child writer (`writeWorksheetTcIn` → `replaceCalcChildren`). Master gets `ILOHC_USD` and `CONTRACT_TYPE`. A new sheet now starts from the copied trip's full detail, TC In rows and vendors included. |
| Days rounding | Legacy `getTimeDiff` rounds days to 5 decimals and each hire amount to cents, then sums them. Net Hire to invoice adds the 2-decimal CVE, less off-hire and bunker difference to the unrounded Net Rev. React now does the same on the worksheet, the estimate page, the TC In recap and the server copy of the totals. |
| No of trips | The page took slave1's `NO_OF_TRIP_EST` (Legacy writes 0 there from an undefined variable) instead of the master's; it now shows and saves the master's value. |

No migration: every column and table already exists on prod.

## Scenarios (clone 13337, local stack, signed in as Support with all hire rights)

| # | Scenario | Result | Evidence |
|---|---|---|---|
| W1 | FUGA's Legacy-saved sheet 319 opens with every stored vendor, both locks and Legacy's Net Hire to invoice | PASS: Hire Income CH1058 (locked), Final Hire-age SO1272 (locked), 4 expense rows with SO1272/SO1272/CN0018/PI0013 and their ledger-code descriptions; Net Hire to invoice 3,050,806.43 = stored | `w1-fuga-revenue-vendors`, `w1-fuga-tc-expense-and-tc-in-vendors` |
| W2 | Submit FUGA's sheet unchanged, then diff every column and child row against the Legacy-saved rows | PASS. Every money column is identical (NET_HIRE_AMT, TC_FINAL_HIERAGE 4,300,483.39, TOTAL_EXP_EST, VOYAGE_EARN_EST, TOTAL_EARNING), and so are all vendors, RANDOMIDs and the expense, bunker, hire period and TC In rows. Differences: '' or '0' stored as NULL; CONTRACT_TYPE recorded as tcinout; slave1 `NO_OF_TRIP_EST`, `DEL_DATE_EST`, `REDEL_DATE_EST`, `TC_DAYS_EST` hold the real values where Legacy writes 0 / 1970 from undefined variables | `fuga-564-before.json` vs `fuga-564-after.json` (ws-snapshot) |
| W3 | Contract saved in Zafira without vendors (COMID 1, 25002, the prod shape): new sheet, Submit with the required vendors empty, then pick them and submit | PASS: the empty submit is stopped with "Select the Final Hire-age Vendor. Select the vendor for TC expense row 1." and nothing is saved; with vendors picked the save returns 200 | `w3-validation`, `w3-vendors-set` |
| W4 | COMID 1 Contract Finance after the save | PASS: Hire Invoice (CH0003), Hire Statement (SO1272), and Invoice + Payment Advice on the new P&I row. All three forms open, keyed on the trip's unchanged RANDOMID 39369 | `w4-comid1-contract-finance`, `w4-comid1-hire-statement`, `w4-comid1-hire-invoice`, `w4-comid1-payment-advice` |
| W5 | COMID 1 Voyage Cashflow after the save | PASS: Net Hire 1,586,400.00 (not 0), Total Hire 94,650.00, P&I estimated 2,500.00 | `w5-comid1-voyage-cashflow` |
| W6 | Reopen sheet 320 | PASS: Hire Income CH0003, Final Hire-age SO1272, P and I Cost (DE0068) with PI0013 | `w6-comid1-sheet-reopened`, `w6-comid1-revenue-vendors` |
| W7 | The chartering estimate page | PASS: no worksheet vendor pickers; TC Expense description is the owner-related select | `w7-estimate-page` |
| W8 | Backend `npm test`, frontend `npm test`, frontend `npm run build` | PASS: 220/220, 199/199, build OK | |

QA records on clone 13337: COMID 1 sheet 320 (TCOUTID 566 after the rerun). FUGA sheet 319 was restored from the Legacy copy before the final W2 run and is now the Zafira re-save shown in W2.

## Not ported, or kept as Legacy (owner decisions)

- **Charterers side broker vendor** is read-only, as in Legacy (U:775). Nothing ever sets it, so the charterer-side broker commission row never gets an Invoice button, on Legacy or here.
- **Row locks** Legacy applies to other income / expense / owner-side broker vendors once an invoice or payment exists (U:880-1020, U:1263) are not ported; the hire income and final hire-age locks are.
- **Off-hire bunker rows** (`chartering_estimate_tc_slave7`, `chartering_tc_estimate_slave5`) are not written, the same as the estimate save: Zafira keeps off-hire bunkers in its own shape.
- **Master columns not on the page**: CHARTERING_PIC, SEL_CHARTERER, DEL_RANGE_PORT, RE_DEL_RANGE, and the compare OPERATOR (edited from the In Ops list in Zafira).
- **Closed sheets** stay read-only; Legacy still saves them through `updateclosedcost_sheet_tc.php`.
- **Trips 2+**: the page edits trip 1, as before; later trips keep their stored values and TC In rows.

## Overlap with PR #57

#57 (unmerged) also routes the worksheet's TC In section through the estimate writer, for trip 1 of TC In/TC Out sheets. It does not write the charterer-side vendors, NET_HIRE_AMT or the row vendors. The two PRs touch the same functions, so whichever merges second needs a rebase.

## After deploy

Each prod TC worksheet needs one re-save with its vendors picked (the 4 prod contracts have none stored), so Contract Finance shows its buttons and Voyage Cashflow its Net Hire.
