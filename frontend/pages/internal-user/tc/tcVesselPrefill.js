/**
 * Vessel pick on the TC Recap and the TC Ops worksheet: clearVesselParticulars empties the vessel identity and
 * particulars, applyVesselPrefill fills them from the vessel's estimate prefill (fetchVesselEstimatePrefill).
 */
export function applyVesselPrefill(prev, prefill, vesselMeta = {}) {
  if (!prefill && !vesselMeta.id) return prev;
  const flag = prefill?.flag || prev.flag;
  return {
    ...prev,
    vesselImoId: String(prefill?.vesselImoId || vesselMeta.id || prev.vesselImoId),
    vesselName: prefill?.vesselName || vesselMeta.name || prev.vesselName,
    vesselType: prefill?.vesselType || prev.vesselType,
    flag,
    flag1: prefill?.flag || prev.flag1 || flag,
    imoNo: prefill?.imoNo || prev.imoNo,
    summerDwt: prefill?.dwtSummer || prev.summerDwt,
    dwtSummerCp: prefill?.dwtSummer || prev.dwtSummerCp,
    summerDraft: prefill?.draft || prefill?.summerDraft || prev.summerDraft,
    loa1: prefill?.loa || prev.loa1,
    breadth: prefill?.beam || prev.breadth,
    yearBuild: prefill?.builtYear || prev.yearBuild,
    grainCap: prefill?.grainCap || prev.grainCap,
    baleCap: prefill?.baleCap || prev.baleCap,
    grossTonn: prefill?.gnrt || prev.grossTonn,
    netTonn: prefill?.nrt || prev.netTonn,
    tpc1: prefill?.tpc || prev.tpc1,
    vesselCode: prefill?.vesselCode
      || prev.vesselCode
      || String(prefill?.vesselImoId || vesselMeta.id || prev.vesselCode || ''),
    businessTypeId: prefill?.businessTypeId != null && prefill.businessTypeId !== ''
      ? String(prefill.businessTypeId)
      : (vesselMeta.businessTypeId || prev.businessTypeId),
    bFullSpeedCp: prefill?.bFullSpeed || prev.bFullSpeedCp,
    lFullSpeedCp: prefill?.lFullSpeed || prev.lFullSpeedCp,
    // Tanker / gas particulars
    cargoTankCap: prefill?.cargoTankCap ?? prev.cargoTankCap,
    noOfGrades: prefill?.noOfGrades ?? prev.noOfGrades,
    noOfCargoPumps: prefill?.noOfCargoPumps ?? prev.noOfCargoPumps,
    totalSbtCap: prefill?.totalSbtCap ?? prev.totalSbtCap,
    cargoPumpCap: prefill?.cargoPumpCap ?? prev.cargoPumpCap,
    // Full vessel particulars modal
    buildYard: prefill?.buildYard ?? prev.buildYard,
    classId: prefill?.classId ?? prev.classId,
    lastSpSurvey: prefill?.lastSpSurvey ?? prev.lastSpSurvey,
    lastDd: prefill?.lastDd ?? prev.lastDd,
    ownersPi: prefill?.ownersPi ?? prev.ownersPi,
    callSign: prefill?.callSign ?? prev.callSign,
    inmarsatTel: prefill?.inmarsatTel ?? prev.inmarsatTel,
    inmarsatMail: prefill?.inmarsatMail ?? prev.inmarsatMail,
    keelTopMast: prefill?.keelTopMast ?? prev.keelTopMast,
    waterlineTopMast: prefill?.waterlineTopMast ?? prev.waterlineTopMast,
    portOfReg: prefill?.portOfReg ?? prev.portOfReg,
  };
}

export function clearVesselParticulars(prev) {
  return {
    ...prev,
    vesselImoId: '',
    vesselName: '',
    vesselType: '',
    flag: '',
    flag1: '',
    vesselCode: '',
    imoNo: '',
    yearBuild: '',
    summerDwt: '',
    summerDraft: '',
    loa1: '',
    breadth: '',
    grossTonn: '',
    netTonn: '',
    tpc1: '',
    grainCap: '',
    baleCap: '',
    cargoTankCap: '',
    noOfGrades: '',
    noOfCargoPumps: '',
    totalSbtCap: '',
    cargoPumpCap: '',
    buildYard: '',
    classId: '',
    lastSpSurvey: '',
    lastDd: '',
    ownersPi: '',
    callSign: '',
    inmarsatTel: '',
    inmarsatMail: '',
    keelTopMast: '',
    waterlineTopMast: '',
    portOfReg: '',
  };
}

/**
 * Vessel identity and particulars a Vessel pick refills (applyVesselPrefill), as on the TC Recap. They are saved on
 * this sheet's row when the vessel changes (header.vessel).
 */
export const VESSEL_PREFILL_KEYS = [
  'vesselImoId', 'vesselName', 'vesselCode', 'vesselType', 'businessTypeId', 'flag', 'flag1', 'imoNo', 'yearBuild',
  'summerDwt', 'dwtSummerCp', 'summerDraft', 'loa1', 'breadth', 'grossTonn', 'netTonn', 'tpc1', 'grainCap', 'baleCap',
  'cargoTankCap', 'noOfGrades', 'noOfCargoPumps', 'totalSbtCap', 'cargoPumpCap', 'buildYard', 'classId',
  'lastSpSurvey', 'lastDd', 'ownersPi', 'callSign', 'inmarsatTel', 'inmarsatMail', 'keelTopMast', 'waterlineTopMast',
  'portOfReg', 'bFullSpeedCp', 'lFullSpeedCp',
];
