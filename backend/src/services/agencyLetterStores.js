/**
 * Where each Ops family keeps its letters. Every agency-letter statement takes its
 * table and key names from the store, so Spot and TC share one code path.
 *
 * - letter / id: the letter header table and its primary key.
 * - entities / bunkers: the child tables. Their foreign key is the store's `id`
 *   column; `entitiesPk` / `bunkersPk` are their own primary keys (used for ordering).
 * - lpDp: the header has Spot's LP_DP flag column.
 * - loadPortCost: Spot letters link to loadport_cost_master by letter id.
 * - extraColumns(payload): header columns the store writes beyond the shared Spot set.
 */
export const LETTER_STORES = {
  spot: {
    profile: 'spot',
    letter: 'generate_agency_letter',
    id: 'GEN_AGENCY_ID',
    entities: 'generate_agency_letter_slave1',
    entitiesPk: 'SLAVEID',
    bunkers: 'generate_agency_letter_slave2',
    bunkersPk: 'SLAVEID',
    lpDp: true,
    loadPortCost: true,
    extraColumns: () => ({}),
  },
  tc: {
    profile: 'tc',
    letter: 'generate_agency_letter_tc',
    id: 'GEN_AGENCY_TC_ID',
    entities: 'generate_agency_letter_tc_slave1',
    entitiesPk: 'TCSLAVE1ID',
    bunkers: 'generate_agency_letter_tc_slave2',
    bunkersPk: 'TCSLAVE2ID',
    lpDp: false,
    loadPortCost: false,
    // Legacy TC letters keep the port of call in PORT_OF_CALL as well as PORTID.
    extraColumns: (payload) => ({ PORT_OF_CALL: String(payload.portId ?? '') }),
  },
};

export function getLetterStore(profile = 'spot') {
  const store = LETTER_STORES[profile];
  if (!store) {
    const error = new Error(`Unknown agency letter profile: ${profile}`);
    error.status = 400;
    throw error;
  }
  return store;
}
