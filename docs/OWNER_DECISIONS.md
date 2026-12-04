# Owner decisions — Laytime Tanker (NAK-166)

## Detention and Reversible

Dry and Tanker have one mode per port. Detention and Reversible are mutually exclusive. With both off, the port uses Standard.

- **Reversible.** Dry pools the allowance and weighted counted time in days. Tanker carries weighted counted time in hours. Clicking the receiving Tanker port copies the preceding reversible port’s allowance into its editable field. The value in that field is the total allowance used by the calculation. Close contributing ports in voyage order. The first non-reversible port settles. Reversible is available when there is a following cargo call. A closed settlement must be reopened before its contributing ports can change.
- **Standard settlement.** Actual time is weighted counted time, plus reversible carry, less weighted deductions. With allowance remaining, despatch is the time saved at the daily despatch rate. With excess actual time, demurrage is the excess at the daily demurrage rate. Each contributing port's saved actual time is already net of its own deductions.
- **Detention settlement.** Charge weighted counted time less weighted deductions at the daily rate. The charge does not depend on allowance. Divide Tanker hours by 24 before applying the rate. When Detention receives reversible carry, it settles the pooled counted time and deductions and ends the chain. Despatch is zero. Deductions exceeding counted time require correction before saving.

With 72 h allowed and 48 h counted at a reversible Tanker port and 30 h counted at the next port, the next port shows 78 h actual. Its prefilled 72 h gives 6 h demurrage. Entering 24 h gives 54 h demurrage. Entering 96 h gives 18 h despatch. At USD 600/day, the amounts are USD 150, USD 1,350, and USD 450 respectively, with no receiving-port deductions. On a Detention settlement with 6 h of weighted deductions, 72 h are chargeable at USD 1,200/day for USD 3,600.

The Tanker allowance prefill and Standard settlement follow the Bainbridge Legacy worksheet verified side by side and the matching Zafira Legacy SOPF handler. The separate Zafira Legacy Dry Out handler prefills prior actual time. The Legacy SOPF `allPdf.php` displays the detention rate per day. That unit applies throughout the editor, server and PDF.
## Tanker allowance persistence

Save writes the displayed hours directly to `laytime_master.LAYTIME_ALLOWED`.
A direct reload restores those hours. An explicit click on the tab can prefill
the preceding reversible port’s allowance again. Closed records show their own
stored allowance and settlement. Standard or Reversible Save/Close still
requires hours on non-first Tanker ports.

## Deduction application (Dry and Tanker)

Decided 3 Dec 2026. This replaces the Bainbridge rule, which only cut the demurrage excess.

A deduction is time that does not count as laytime used. Its weighted time
(duration × LT partial %) is subtracted once from Actual Laytime before Actual is
compared with the allowance. The subtraction is done in hours and the result is
rounded once to four decimals (Dry: 1 h less 0.5 h is 0.0208 day). This follows Zafira Legacy Dry Out
getFinalCalculation. So a deduction:

- reduces demurrage when the port finishes over laytime;
- increases despatch when the port finishes inside laytime;
- turns into despatch when it is larger than the time over laytime. There is no
  negative demurrage and no crossover block.

With 72 hours allowed, 100 hours counted, a 4-hour weighted deduction, and a
$20,000/day rate, actual is 96 hours and demurrage is 24 hours, or $20,000. With
60 hours counted instead, actual is 56 hours and despatch is 16 hours.

**Once on demurrage, always on demurrage.** Deduction time after laytime expires
does not count. Laytime is used at the weighted rate of the counting activities
running at each moment, less the deductions running then, starting from any
reversible carry. It expires when time used reaches the allowance. A deduction
after that moment nets 0 h, and one that spans it counts only up to it. The
Deductions table shows the hours actually deducted in Net Duration, with a note
for the hours on demurrage. If any counting activity or deduction that has time
has no dates, the rows cannot be placed in time and all deductions count. A row
with no dates and no time adds nothing and is ignored.

Deductions larger than all counted time are a data error and block Save.

**Stored manual amounts and the freight invoice.** A nonzero manual demurrage or
despatch amount replaces the calculated amount only on the side the port settles.
If deductions move a port from demurrage to despatch, a stored manual demurrage is
no longer used, on the laytime statement or the freight invoice. With nothing
calculated on either side, the manual amount stands as in Legacy. When a freight
invoice is saved, every billed laytime row must still match its closed laytime;
if the laytime was reopened or re-closed with a new amount, the save is refused
and the invoice must be reloaded.

The SOA keeps the Bainbridge layout: time on demurrage from Laytime, amounts from
the cost sheet.
Detention keeps its own rule (see above). The Activities cumulative column shows
the remaining allowance from counted rows only, without deductions.

Dry also blocks a financial save when there is counted time with zero allowance,
or a counting activity with zero counted time and positive allowance. Legacy
can show different time and money in these cases. Blank allowance remains
unknown. A worksheet whose activities are all explicitly LT(NC) uses the
existing empty-list rule when actual time is zero.

## Nego Dialogues

Tanker and Dry save dialogue rows per Laytime record in `laytime_negotiation`.
The USD total sums all dialogue amounts across statuses and stays separate from
calculated and manual demurrage. Until retention is decided, saved completed
dialogues cannot be deleted or moved back to a pending status. Corrections to
their other fields remain available. Settlement and invoicing remain open.

## All Clear / Laytime Ends / DEMM Starts / Agent

These are **not** blocked on new `laytime_master` columns / migrations.

- **Agent (read-only, Tanker):** use the newest ordinary `KIND_ATTN_TO='nomination'` agency letter for the same voyage, company and port call. Exclude OPA via `LP_DP='Yes'` when that column exists. Fall back to the company-scoped worksheet vendor for the LP, DP or TP. The field shows a dash when neither source identifies an agent.
- **All Clear / Laytime Ends / DEMM Starts:** editable through existing `laytime_slave2` rows. Fresh Tanker forms keep all `sof_slave_6` point events and fill missing named fields from `sof_slave_3`. Saved blanks take precedence. Edits and clears update all aliases for the field, and Save validates each alias by timestamp.
- Do **not** infer Laytime Ends from cargo completion or DEMM Starts from allowance without a separate approved formula decision.
