-- One-time data fix: COA voyages saved before the COA voyage flow (PR #135) carry their COA only
-- on the Ops row (freight_cost_estimate_compare.COAAID); the voyage row (freight_cost_estimete_master.COAID)
-- stayed NULL. Legacy insertCOAestimatesDetails always writes the voyage's COAID.
-- While COAID is NULL these voyages also show in the Spot estimate list, count as Spot in
-- P&L at a Glance, and are invoiced without the COA prorate.
--
-- Prod on 2026-12-11 (read-only check): FCAID 97 (COA 4), 136 and 137 (COA 5); all In Ops, none invoiced.
-- Run once, after the COA voyage flow is deployed. Undo: backfill_coa_voyage_coaid_rollback.sql.

-- 1. Proceed only if the pre-check returns all 3 reviewed pairs with COAID NULL.
SELECT m.FCAID, m.COAID, m.COA_SPOT, m.COA_NUMBER, c.COMID, c.COAAID, c.STATUS
FROM freight_cost_estimete_master m
JOIN freight_cost_estimate_compare c ON c.COMID = m.COMID AND c.FCAID = m.FCAID
WHERE m.FCAID IN (97, 136, 137);

-- 2. Copy the COA from the voyage's own Ops row. Expect 3 changed rows on the first run and 0 on a re-run.
UPDATE freight_cost_estimete_master m
JOIN freight_cost_estimate_compare c ON c.COMID = m.COMID AND c.FCAID = m.FCAID
SET m.COAID = c.COAAID
WHERE (m.FCAID, c.COAAID) IN ((97, 4), (136, 5), (137, 5))
  AND m.COAID IS NULL;

-- 3. Verify: expect 3 rows with COAID = COAAID, and 0 COA Ops rows left without a voyage COAID.
SELECT m.FCAID, m.COAID, c.COAAID
FROM freight_cost_estimete_master m
JOIN freight_cost_estimate_compare c ON c.COMID = m.COMID AND c.FCAID = m.FCAID
WHERE m.FCAID IN (97, 136, 137);

SELECT COUNT(*) AS coa_ops_rows_without_voyage_coaid
FROM freight_cost_estimate_compare c
JOIN freight_cost_estimete_master m ON m.COMID = c.COMID AND m.FCAID = c.FCAID
WHERE c.COAAID IS NOT NULL AND (m.COAID IS NULL OR m.COAID = 0);
