# Owner decisions — Laytime Tanker (NAK-166)

## Detention and Reversible

Dry and Tanker have one mode per port. Detention and Reversible are mutually exclusive. With both off, the port uses Standard.

- **Reversible.** Pool the allowance and weighted counted time with the next cargo call on the same voyage. Tanker uses hours and Dry uses days. Close contributing ports in voyage order. The first non-reversible port settles the pool. Reversible is available when there is a following cargo call. A closed settlement must be reopened before its contributing ports can change.
- **Standard settlement.** With allowance remaining, despatch is the time saved at the daily despatch rate. With excess actual time, subtract weighted deductions once from the excess and apply the daily demurrage rate. Deductions on contributing ports carry with the pool.
- **Detention settlement.** Charge weighted counted time less weighted deductions at the daily rate. The charge does not depend on allowance. Divide Tanker hours by 24 before applying the rate. When Detention receives reversible carry, it settles the pooled counted time and deductions and ends the chain. Despatch is zero. Deductions exceeding counted time require correction before saving.

For example, with 72 h allowed and 48 h counted at the first port and 24 h allowed and 30 h counted at the next, the pool has 96 h allowed and 78 h counted. A Standard settlement gives 18 h despatch, or USD 450 at USD 600/day. A Detention settlement with 6 h of weighted deductions gives 72 chargeable hours, or USD 3,600 at USD 1,200/day.

The Legacy Dry Out and SOPF `laytime_calculation.php` worksheets carry the preceding reversible call's stored allowance and actual. Their live Tanker tab handlers disagree on the allowance, so the shared pool rule above applies on both modern editors. The Legacy SOPF `allPdf.php` displays the detention rate per day. That unit applies throughout the editor, server and PDF.
## Tanker own-allowance persistence (existing schema)

No new `laytime_master` column or migration. Legacy stores only the pooled
`LAYTIME_ALLOWED` per port: Dry Out and SOPF `updationLaytimeRecords`
write the posted pooled value, and the tab-switch handlers copy the
predecessor's stored allowance/actual into the next port before Save
overwrites that port's pooled total. The modern editor therefore reconstructs
this port's own hours as pooled minus the incoming reversible carry - and
only when that reconstruction is provably current. Only a first cargo call
(no predecessor exists) is proven own-only. Every other unprovable state
leaves own blank and both editor and server require explicit hours before
Standard or Reversible Save/Close (422) instead of guessing: a stored pooled
below the incoming carry predates the carry (S2); a predecessor re-saved
after this port settled invalidates the stored pooled (S1, detected by
child-row save order - every save replaces slave rows, so the last-saved
port owns the highest slave IDs); a non-first call with no carry may hide a
removed zero-counted carry (S3).
Freight invoice and SOA
keep their existing paths.

## Deduction application (demurrage)

Tanker Laytime follows Zafira Legacy getFinalCalculation at pin 93c44b4, lines 449 to 470.
Actual Laytime includes weighted counting time and reversible carry. The weighted
deduction is applied once when calculating demurrage. Despatch uses the difference
between allowed and actual time.

With 72 hours allowed, 100 hours counted, a 4-hour weighted deduction, and a
$20,000/day rate, demurrage is 24 hours or $20,000.

When weighted deductions exceed the gross time on demurrage, Save blocks the
negative calculated amount. The commercial treatment of that crossover still
needs confirmation.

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
