-- Undo backfill_coa_voyage_coaid.sql: put the 3 voyage rows back to COAID NULL.
UPDATE freight_cost_estimete_master
SET COAID = NULL
WHERE FCAID IN (97, 136, 137);

SELECT FCAID, COAID FROM freight_cost_estimete_master WHERE FCAID IN (97, 136, 137);
