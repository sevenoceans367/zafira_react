# Tanker Laytime side-by-side test

Use editable Tanker voyages on disposable database copies. The test used Bainbridge Legacy COMID **3174**, Burgas → Batumi, and the React worktree COMID **2**, Tanjung Kling → Sri Racha. The worksheets used identical test inputs. In Legacy, enter **VC/TC Out**, go to **In Ops at a glance VC**, select **Tanker**, and open **Laytime**. In React, open the Tanker **Laytime** worksheet and expand **Summary**.

Use **Save** in React and **Submit to edit** in Legacy. Leave **Nego Dialogues** empty on a fresh fixture. Existing dialogues on the copied voyage were left alone. Ignore **Final Demurrage (USD)** and compare the calculated amount boxes below. Leave manual demurrage and despatch overrides blank or zero.

| What to enter or compare | React | Bainbridge Legacy |
|---|---|---|
| Mode | **Options → Reversible** or **Detention** | **Reversible** or **Detention** checkbox |
| Allowance | **Summary → Laytime Allowed** | **Laytime Allowed (Hrs)** |
| Counted time | **Summary → Actual Laytime** | **Actual Laytime As Per Below Entry(Hrs)** |
| Daily demurrage or detention rate | **Summary → Demurrage Rate** or **Detention Rate (USD/day)** | **Demurrage Rate (USD/Day)** or **Detention Rate (USD/Day)** |
| Daily despatch rate | **Summary → Dispatch Rate** | **Despatch Rate (USD/Day)** |
| Demurrage hours or detention charge basis | **Summary → Time to Demm** or **Chargeable Time** | **Time to demurrage(Hrs)** |
| Despatch hours | **Summary → Time to Disp** | **Time to despatch(Hrs)** |
| Calculated demurrage or detention | **Summary → Demm (USD)** or **Detention (USD)** | **Demurrage(USD)** or **Detention(USD)** |
| Calculated despatch | **Summary → Disp (USD)** | **Despatch(USD)** |
| Activity inclusion and percentage | **Activities → LT** set to **C**, **LT Partial %** | **LT (C)** checked, **LT (NC)** clear, **LT (Partial %)** |
| Weighted deduction to compare | **Deductions → Net Duration** | **Deductions → Duration (Hrs)** to the right of **LT (Partial %)** |

Enable one mode per port. With both switches off the port uses Standard. A terminal port can omit the Reversible checkbox.

## R · Reversible with no deductions

1. Open **Port A (LP)**. Turn **Reversible** on and **Detention** off. Enter **72** in **Laytime Allowed**, **600** in the daily Demurrage Rate, and **600** in the daily Dispatch/Despatch Rate.
2. Enter the two activity rows below. Set **LT** to **C** in React or tick **LT (C)** in Legacy. Enter **100** in **LT Partial %** on both rows. Clear deductions on both ports.

   | Activity in Port | Start | Finish | Duration |
   |---|---|---|---:|
   | Count 1 | `01-12-2026 00:00` | `02-12-2026 00:00` | 24 h |
   | Count 2 | `02-12-2026 00:00` | `03-12-2026 00:00` | 24 h |

3. Confirm Port A shows **48 h Actual Laytime**, **24 h Time to Disp**, **$600 despatch**, and **$0 demurrage** in the worksheet. Save Port A. The worksheet shows these figures on the contributing port before settlement.
4. Open **Port B (DP)**. Leave both modes off. Enter one counting activity from `01-12-2026 00:00` to `02-12-2026 06:00`, with **LT Partial % = 100**. Enter **600** for both daily rates. If you just entered the activity, save Port B, then switch back to A and click B again to check the prefill.
5. Compare the three rows below. **24 and 96 are both total allowance entries**. Each platform uses exactly the value in its Port B allowance box.
6. Return Port B to **24**, save, and reload directly on Port B. Confirm the allowance is still **24** and the result is still **$1,350 demurrage**. Clicking the Port B tab again reapplies **72** from Port A.

| Port B action | Allowed | Actual | Time to Demm | Demm amount | Time to Disp | Disp amount |
|---|---:|---:|---:|---:|---:|---:|
| Click Port B after saving A | 72 h | 78 h | 6 h | $150.00 | 0 h | $0.00 |
| Enter 24, save, and reload directly | 24 h | 78 h | 54 h | $1,350.00 | 0 h | $0.00 |
| Enter 96 | 96 h | 78 h | 0 h | $0.00 | 18 h | $450.00 |

**Result · PASS.** These values matched in Bainbridge Legacy and the React worktree.

## R-Ded · Reversible with deductions at both ports

1. Keep the activities, modes, and **$600/day** rates from R. On **Port A**, add one **Deductions** row labeled **Weather**, from `01-12-2026 00:00` to `01-12-2026 04:00`, at **LT Partial % = 100**. Confirm its net deduction is **4 h** and save Port A.
2. Click **Port B**. Keep both modes off and add one **Weather** deduction from `01-12-2026 00:00` to `01-12-2026 06:00`, at **LT Partial % = 100**. Confirm its net deduction is **6 h**.
3. Check the outputs below. Return the allowance to **24**, save, and reload directly on Port B.

| Port B allowance | Actual | Time to Demm | Demm amount | Time to Disp | Disp amount |
|---:|---:|---:|---:|---:|---:|
| 72 h prefilled | 78 h | 0 h | $0.00 | 0 h | $0.00 |
| 24 h entered and saved | 78 h | 48 h | $1,200.00 | 0 h | $0.00 |
| 96 h entered | 78 h | 0 h | $0.00 | 18 h | $450.00 |

**Result · PASS.** Both kept actual time at **48 + 30 = 78 h**. At 24 h allowed, both used **78 − 24 − 6 = 48 h**. The Standard settlement applies Port B’s 6 h once. Port A’s 4 h does not reduce Port B’s Standard settlement. Despatch still uses **96 − 78 = 18 h**.

## D and D2 · Detention on one port

1. Use a standalone cargo port or Port A from R. Turn **Reversible** off. Keep **Laytime Allowed = 72** and the two 24 h counted activities. Set the daily **Demurrage Rate = 1200** and **Dispatch/Despatch Rate = 600** while the rate field is available.
2. For **D**, clear deductions. For **D2**, add one **Weather** deduction from `01-12-2026 00:00` to `01-12-2026 06:00`, at **LT Partial % = 100**. Confirm a net deduction of **6 h**. In React, use the date picker to commit the date and time.
3. Turn **Detention** on. Record the amount immediately. Change the daily detention rate to **1201**, record the amount, and change it back to **1200**. Save and reload directly on that port.

| Scenario | Allowed | Actual | React chargeable hours | React detention at $1,200/day | React despatch |
|---|---:|---:|---:|---:|---:|
| D · No deductions | 72 h | 48 h | 48 h | $2,400.00 | $0.00 |
| D2 · 6 h deduction at 100% | 72 h | 48 h | 42 h | $2,100.00 | $0.00 |

The daily detention formula is **(counted hours − weighted deductions) ÷ 24 × daily rate**. Allowance does not enter this calculation.

In React’s Detention summary, read **Actual Laytime**, **Deductions Applied**, **Chargeable Time**, and **Detention (USD)**. For D, those fields show **48 h**, **0 h**, **48 h**, and **$2,400**. For D2, they show **48 h**, **6 h**, **42 h**, and **$2,100**. The despatch results are hidden in Detention mode.

| Scenario | Bainbridge Legacy immediately after enabling Detention | Legacy after editing the rate | Legacy stored and displayed after Save/reload | React after Save/reload |
|---|---:|---:|---:|---:|
| D | $57,600.00 | $0.00 | $0.00 | $2,400.00 |
| D2 | $57,600.00 | $0.00 | $0.00 | $2,100.00 |

**Result · FAIL for same-value parity in D and D2.** React passed the specified daily-rate calculation in both cases. On toggle, Legacy multiplies **48 × 1,200** and ignores the deduction. Editing the rate calls the Standard calculation, so the charge drops to **$0** with 72 h allowed and 48 h actual. Legacy saved and reloaded that zero with Detention still checked. Legacy kept **Time to demurrage = 0** and **Time to despatch = 24 h** after reload, and hid the despatch amount. [Legacy toggle](/C:/xampp/htdocs/bainbridge/internal-user/dryout/laytime_calculation.php:2477) · [Legacy rate recalculation](/C:/xampp/htdocs/bainbridge/internal-user/dryout/laytime_calculation.php:449) · [React calculation](/D:/Codeit/Worktrees/zafira_react/tanker-reversible-legacy/backend/src/services/laytimeCalculations.js:213)

React D was verified using the browser toggle, rate edit, and Save. At **$1,201/day** the amount was **$2,402**, then returned to **$2,400** at **$1,200/day**. D2 was saved through the authenticated API with the test deduction and checked in the browser after reloading.

## R-Ded with Detention on the receiving port

1. Set Port A to the R-Ded inputs and save it with **Reversible on**. Keep the **4 h** deduction at A and **6 h** at B.
2. At Port B, enter **24** in **Laytime Allowed** and **1200** in the demurrage rate. Turn on **Detention** with **Reversible off** at B. Commit a rate edit and save with the rate back at **1200**. Reload directly on Port B.
3. Compare **78 h Actual Laytime** and the amount fields. React’s Detention calculation applies both weighted deductions to carried actual time, giving **78 − 4 − 6 = 68 h** and **$3,400**. Its despatch is **$0**.

**Result · FAIL for same-value parity.** Legacy showed **$93,600** immediately after the toggle. Recalculating and saving produced **48 h** in **Time to demurrage(Hrs)** and **$2,400** in **Detention(USD)** after reload. That amount follows the Standard calculation **(78 − 24 − 6) ÷ 24 × 1,200**.

## Verification scope

Legacy used the original PHP worksheet with a restricted database login that could write only to its disposable clone. React used the local fixed branch and its own disposable clone. The Reversible checks used the normal tab and allowance controls, authenticated saves, and reloads. The React settlement cases were also verified against values returned after saving through the authenticated API.
