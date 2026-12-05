/** Shared helpers for the Daily Positions Report and the Live Map Daily Positions popup. */

export const DAILY_POSITION_SECTIONS = [
  { key: 'load-towards', label: 'Towards Load Port', towards: true },
  { key: 'load-at', label: 'At Load Port', towards: false },
  { key: 'disch-towards', label: 'Towards Discharge Port', towards: true },
  { key: 'disch-at', label: 'At Discharge Port', towards: false },
];

export const DAILY_POSITION_STATUS = [
  { id: 'all', name: 'All Positions' },
  ...DAILY_POSITION_SECTIONS.map((section) => ({ id: section.key, name: section.label })),
];

export const CHIP_LABEL = {
  spot: 'SPOT',
  tc: 'TC',
  coa: 'COA',
  period: 'PERIOD',
  relet: 'RELET',
};

export const ACCENT = {
  spot: '#f4652c',
  tc: '#14919b',
  coa: '#6c47ff',
  period: '#3b82f6',
  relet: '#5b6472',
};

const ACTIVITY_BY_STATUS = {
  'load-towards': { activity: 'sea', activityLabel: 'At Sea' },
  'load-at': { activity: 'loading', activityLabel: 'Loading' },
  'disch-towards': { activity: 'sea', activityLabel: 'At Sea' },
  'disch-at': { activity: 'discharging', activityLabel: 'Discharging' },
};

/** "ETA" towards a port, "ARRVD/ETC" at a port (options.php getDailyPositionReport headers). */
export function etaLabel(status) {
  return DAILY_POSITION_SECTIONS.find((section) => section.key === status)?.towards === false
    ? 'ARRVD/ETC'
    : 'ETA';
}

export function fullLineText(row) {
  return [
    `Vessel: ${row.vesselName}`,
    `Nom ID/Voyage ID: ${row.nomVoyage}`,
    `Operator Name: ${row.operator}`,
    `Charterer: ${row.charterer}`,
    `Shipper: ${row.shipper}`,
    `Owner: ${row.owner}`,
    `Port: ${row.port}`,
    `${etaLabel(row.status)}: ${row.eta}`,
    `Cargo: ${row.cargo}`,
    `Qty(MT): ${row.qty}`,
    `Laycan: ${row.laycan}`,
    `Agent: ${row.agent}`,
    `Broker: ${row.broker}`,
    `Dem. Rate(USD/Day): ${row.demRate}`,
    `Dis Port(s): ${row.disPorts}`,
    `Remarks: ${row.remarks}`,
  ].join('\n');
}

/** Flatten daily-position-report records into the Live Map popup shape. */
export function toPopupRows(rows = []) {
  return rows.map((row) => {
    const activity = ACTIVITY_BY_STATUS[row.status] || { activity: 'sea', activityLabel: 'At Sea' };
    const position = row.disPorts && !row.status.startsWith('disch')
      ? `${row.port} – ${row.disPorts}`
      : row.port;
    return {
      ...row,
      type: row.contractType,
      position,
      ...activity,
    };
  });
}

export function uniqueOperators(rows = []) {
  const names = [...new Set(rows.map((row) => row.operator).filter(Boolean))].sort();
  return [{ id: 'all', name: 'All Operators' }, ...names.map((name) => ({ id: name, name }))];
}
