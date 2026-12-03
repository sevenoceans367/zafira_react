# TC Contract Finance forms: browser QA plan

Trello 1qiRpPw7. This PR is stacked on #71 (TC Letters).
Canonical source: Bainbridge Legacy PHP, read with `git show HEAD:` only.
Cohort contract: FUGA (COMID 318, TC No S260027, TCOUTID 564, trip RANDOMID 93761) on clone DB 127.0.0.1:13337.

TC Ops shows FUGA only under business type Dry (`?selBType=3`). Every write goes to the clone only. Each step gets one screenshot.

## Forms and the records used to check them

| Form | Legacy page | React route | Tables | Legacy-saved FUGA records used as fixtures |
|---|---|---|---|---|
| Hire Statement (payable to the owner, SO1272) | `invoice_hiretc.php` | `/ops-tc/hire-statement` | `invoice_hiretc_*` | 980 (S260027H9), 1015 (H13, first off-hire), 1137 (H23, latest) |
| Hire Invoice (receivable from the charterer, CH1058) | `hireinvoicetc.php` | `/ops-tc/hire-invoice` | `invoice_tchire_*` | 990, 1022 (first off-hire), 1189 (hold cleaning), 1179 (tax = Yes) |
| Payment Advice | `payment_otherstc.php` | `/ops-tc/payment-advice` | `payment_tcother_*` | 691 (SO1272, 100.00), 716 (CN0018, 1,177.00) |
| Other Invoice | `otherinvoicetc.php` | `/ops-tc/other-invoice` | `invoice_tcother_*` | FUGA has none; new invoices on the Other Expense rows |

A Legacy-saved record must show the same stored values in React and in its React PDF: final amount, balance, and each period and line.

## Scenarios

### A. Entry from Contract Finance
1. On TC Contract Finance for FUGA, the Hire Invoice (Hire Income row), Hire Statement (Hire row), Invoice and Payment Advice (Other Expense rows) buttons are enabled. Each opens its form with the Legacy query: `comid, page, randomid, vendor, amount, desc, invtype, descId`.
2. Opening from In Ops, Post Ops and History (`page` 1/2/3) keeps `page`, so the form's Back returns to the same Contract Finance view.

### B. Hire Statement (owner payable)
3. Open saved statements 980, 1015 and 1137. Their values match the stored rows, and PDF 70 carries the same totals.
4. Create the next statement: periods, rates, off-hire cut from the period days, owners' off-hire bunkers, ORC recoveries, and the previous statements deducted. Save, send for approval, approve.
5. Record the payment. Contract Finance's Hire row shows the paid amount and date. Voyage Cashflow's Paid column changes.
6. Check the provisional PDF (84). Then Open and Delete with management rights.

### C. Hire Invoice (charterer receivable)
7. Open saved invoices 990, 1022, 1189 and 1179 (tax). Values match, and PDF 67 matches.
8. Create the next invoice: hire period with Hire To edited, CVE, address commission, previous payments deducted. Save, send for approval, approve.
9. Record two partial receipts. Contract Finance's Hire Income paid shows their sum. Voyage Cashflow's Invoiced and Received columns change.
10. Cancel. A Credit copy appears, matching Legacy's status pair.

### D. Payment Advice
11. Open saved advices 691 and 716. Values match, and PDF 79 matches.
12. On the P&I row (PI0013, 7,818.84): create, save, send for approval, approve, enter the payment. Contract Finance shows that row's paid amount and date. Voyage Cashflow changes.
13. Reopen, then delete a test advice. The row's paid summary goes back.

### E. Other Invoice
14. On the Legal row (CN0018, 1,170.98): create with an Add Adjustment and an Other Less line. The totals recompute. Save, send for approval, approve, then record two receipts.
15. Check PDF 68. Then cancel: the Credit copy keeps the cost codes and adjustments.
16. The two identical Shipowner rows (SO1272, 100.00) open the same draft, as in Legacy.

### F. Rights and Spot regression
17. A user without the form's approval-matrix rights does not get that form's buttons, as in Legacy.
18. Spot forms are unchanged. The Other Invoice and Operational Costs form JSON is byte-identical to the baseline from before this PR, and a Spot other-invoice save still writes the same tables.

## Evidence rules
- The screenshots are of the React app on the clone. Legacy evidence comes from source (file:line) and from the Legacy-saved FUGA records. The local Legacy app was not run, because it uses the protected 3306 database.
- Each result is PASS, FAIL or NOT RUN.
