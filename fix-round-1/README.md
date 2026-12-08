# Fix round 1 (Sol review cycle 1): browser evidence

Stack: feat/tc-worksheet-phone-layout c41b92fb (contains #110 6928c08a and #111 054f99a8), clone 127.0.0.1:13377 zafira_tcws, GOLDEN VIOLET sheet 6 (TCOUTID 17).

| Item | Check | Result |
|---|---|---|
| 2 | Closed TC In/Out sheet with Final Hire-age Vendor "0" (set on the clone: TC_IN_RECAP_JSON.finalVendor and slave1 TC_FINAL_HIERAGE_VENDOR), Re-Open | PASS. No validation stop; POST finalStatus 0, reopen true, finalVendor "0" (loaded payload); FINAL_STATUS 0; Save/Submit shown. Vendor restored to CH0005 afterwards. |
| 3 | Hire Fixed Period PDPR 6500 -> 6600, Save, reload | PASS. Editable; DAILY_GROSS_HIRE_EST 6600.00; reloads 6600.00; totals unchanged (trip rows carry the rate, as in Legacy). Brokerage (%) readOnly. Restored to 6500. |
| 4 | Period 1 emptied, Period 2 = 5 days x 7000 (no dates), Save, reload | PASS. Before and after reload: Net TC Days 5, Nett Rev 35000.00; Period 1 stays empty. |
| 5 | Add Period with only Ballast Bonus 1000, Save, reload | PASS. Nett Rev 164893.92 -> 165893.92; block sent and reloads with Ballast Bonus 1000. Removed afterwards. |
| 6 | Add Period with a days-only row (5 days) | PASS. Net TC Days stays 26.7035, Net Hire/Day 6175.00; Save stops with "Enter the delivery dates or the hire rate for Add Period 2, row 1."; nothing posted. |
| - | Restored sheet, Save, reload | PASS. 18 of 18 reference figures. |
