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

## Results (2026-12-03, local stack on clone 13337, signed in as Support with all hire rights)

The scenarios ran in a real browser (Playwright on the local UI). Screenshots are on `pr-assets/tc-ops-finance-links/tc-forms/`.

| # | Scenario | Result | Evidence |
|---|---|---|---|
| 1 | Contract Finance buttons open the forms with Legacy's query | PASS | 01; the Statement link is `?comid=318&page=1&randomid=93761&vendor=SO1272` |
| 2 | `page` flows through to the form and its Back | PASS for page=1 in the browser; pages 2 and 3 by unit test only | breadcrumb links to `payment-grid?comid=318&page=1` |
| 3 | Hire Statement: saved statements | PASS on Total Hire (1015 = 2,790,307.69, as stored). Balance not comparable: see finding F1 | browser view of H13 |
| 4 | Hire Statement H24: Hire To, previous statements, send, Level 1, Level 2 | PASS (INVOICEID 1140) | 02, 03, 04, 06 |
| 5 | Payment on H24 → Contract Finance and Voyage Cashflow | PASS: Hire paid +184,817.86 on both | 07, 08 |
| 6 | PDF 70, provisional PDF 84; Delete | PASS (Delete through the API, test statement 1139) | 09, 10 |
| 6b | Open (reopen) a statement | NOT RUN in the browser (the builder ran it through the API) | |
| 7 | Hire Invoice: saved invoices | PASS by API recompute of all 15 FUGA invoices (builder); PDF 67 text matches for 990 and 1022 | |
| 8 | Hire Invoice H16: send, Level 1, Level 2 | PASS (INVOICEID 1193): final 3,484,675.10, net 256,067.72 = final − 3,228,607.38 received | 27b, 28, 30 |
| 9 | Two receipts (100,000.00 + 50,000.50) | PASS: two receipt rows; Contract Finance Hire Income and Voyage Cashflow Received each +150,000.50 | 33, 34, 35, 36 |
| 10 | Cancel → Credit copy | PASS: both status 8, receipts and hire period copied; then both deleted to restore FUGA | 38 |
| 10b | Negative hire invoice → Contract Finance offers Hire Income Payment advice, and its form opens | PASS | 31, 32 |
| 11 | Payment Advice: saved 691 and 716 | PASS by API (builder); not opened in the browser | |
| 12 | P&I advice: validation, send, Level 1, Level 2, payment | PASS (PAYMENTID 718): Contract Finance P&I row Paid 03-12-2026; Voyage Cashflow paid +7,818.84 | 11, 12, 14, 16, 17, 18, 18b |
| 13 | Reopen and delete an advice | NOT RUN in the browser (the builder ran both through the API on 717) | |
| 14 | Other Invoice: adjustments, validation, send, Level 1, Level 2, two receipts | PASS (INVOICEID 1): 1,170.98 + 100 + 10 − 5.50 = 1,275.48; receipts post the running total | 19, 21, 22, 24 |
| 15 | PDF 68; cancel keeps cost codes and adjustments on the Credit copy | PASS (INVOICEID 2 is the Credit copy; PDF titled Credit Note) | 25, 26, 27 |
| 16 | Duplicate Shipowner rows share one draft | PASS by API (builder); NOT RUN in the browser | |
| 17 | User without hire rights | PASS after the fix below: no Hire Invoice or Hire Statement buttons, no create buttons on Payment Advice | 39, 40 |
| 18 | Spot unchanged | PASS: 14 of 14 Spot form links and 8 of 8 Spot hire statement forms return byte-identical JSON; a Spot other-invoice save writes the same tables (builder) | |

Clone records left as QA evidence: hire statement 1140 (H24, paid), payment advice 718 (paid), other invoices 1 and 2 (the cancelled pair). FUGA's hire invoices are back to the 15 Legacy ones.

### Fixed during QA
- Contract Finance read the hire rights of the configured app user instead of the signed-in user, so every user saw the Hire Invoice and Hire Statement buttons (a #69 bug).
- A new hire statement carried over an approver (151) who is not in the approver list. The hidden id was posted with the form.
- Breadcrumbs repeated the page name, and Contract Finance did not link back.
- Duplicate React keys on cost types that share a ledger code (Hire Invoice, Other Invoice).
- Hire Invoice used Legacy-looking native controls. It is restyled on the v5 components, and hire days show five decimals as in Legacy.

### Findings reported, not changed
- **F1 (clone data).** FUGA's period also covers COMIDs 301, 310 and 317. Their statements (916–969) are not in the clone, so a statement's balance is 1,866,646.70 higher than Legacy's. Totals match.
- **F2 (#69, Legacy parity).** Contract Finance "Date paid" comes from Legacy's `SUM(P_AMT), P_DATE` query without GROUP BY, so it shows an arbitrary row's date (08-03-2026 after a 03-12-2026 payment). Legacy shows the same.
- **F3 (Spot, out of scope).** React's Spot Hire Statement shows Balance = final amount. It does not read or write `invoice_hire_slave5/7/61`, and it subtracts the off-hire amount where Legacy cuts off-hire days. This is why TC got its own module.
- **F4 (Legacy parity).** A cancelled invoice and its Credit copy both stay in Voyage Cashflow and in previous-payment sums, because those readers have no STATUS filter. Legacy behaves the same.
- **F5.** Hire Invoice inputs for Attn, Exchange Rate and Payment Terms have no label association (accessibility).

## Evidence rules
- The screenshots are of the React app on the clone. Legacy evidence comes from source (file:line) and from the Legacy-saved FUGA records. The local Legacy app was not run, because it uses the protected 3306 database.
- Each result is PASS, FAIL or NOT RUN.
