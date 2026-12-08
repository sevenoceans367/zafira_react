# Review round 1: #107 contract wired into the worksheet

Stack: feat/tc-worksheet-phone-layout f9c51f8b (P3 + P4 + P6 with #107 07d3f77 merged), clone 127.0.0.1:13377 zafira_tcws, UI 5321.
Sheet: GOLDEN VIOLET `/internal-user/vc/ops-tc/cost-sheet?comid=5&cost_sheet_id=6&page=1` (TCOUTID 17).

| # | Journey | Result |
|---|---|---|
| 1 | Save, then reload | 18 of 18 reference figures match. POST finalStatus 0, no reopen, no header keys (none changed). Message "TC Worksheet saved successfully." |
| 2 | Submit | POST finalStatus 1. FINAL_STATUS 1. Reload shows "Closed TC Cost Sheet" with only Re-Open Worksheet. |
| 3 | Re-Open | POST finalStatus 0, reopen true. FINAL_STATUS 0. Reload shows Save and Submit. |
| 4 | Stale tab: two tabs open, Submit in A, Save in B | B gets 400 "This TC Worksheet sheet is closed. Re-open it first." in the Error alert and the page banner. FINAL_STATUS stays 1. Re-opened afterwards. |
| 5 | Add Period block with no dates (5 days at 7000), Save, reload | The block reloads with blank dates, 5 days, 7000.00, 35000.00. Period 1 keeps only its own row. DB slave8 row 122 holds 1970-01-01 08:00 (server placeholder). |
| 6 | Remove that block, Save | Fixture back to one hire row; reference figures match again. |
