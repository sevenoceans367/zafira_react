-- Undo a backfill run whose pre-check confirmed all 3 reviewed voyages had COAID NULL.
-- Expect 3 changed rows if all backfilled values still match, and 0 on a re-run.
UPDATE freight_cost_estimete_master
SET COAID = NULL
WHERE (FCAID, COAID) IN ((97, 4), (136, 5), (137, 5));

-- Verify: expect 3 rows with COAID NULL if all backfilled values still matched.
SELECT FCAID, COAID FROM freight_cost_estimete_master WHERE FCAID IN (97, 136, 137);
