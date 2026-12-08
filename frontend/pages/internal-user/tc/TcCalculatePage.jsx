import React, { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { RowAddButton, RowDelButton, Button, DmyDateInput, LoadingOverlay } from '@bainbridge/shared-ui';
import { appPath } from '@bainbridge/shared-routing';
import { useTcModule } from '../../../hooks/useTcModule.js';
import { saveTcCalculation } from '../../../services/tcEstimates.js';
import TcFormHeaderActions from './TcFormHeaderActions.jsx';
import WorksheetActionFooter from '../WorksheetActionFooter.jsx';
import TcInHireRecapModal from './TcInHireRecapModal.jsx';
import { shouldIncludeTcInInPayload } from './tcInRecapCalcs.js';
import { displayHireAmount } from './tcPeriodAmounts.js';
import {
  EMPTY_BUNKER,
  EMPTY_EXPENSE,
  EMPTY_HIRE,
  EMPTY_INCOME,
  EMPTY_ITIN_EXP,
  EMPTY_OFF,
  updateRow,
} from './tcCalcForm.js';
import { useTcCalcForm } from './useTcCalcForm.js';
import styles from './TcPages.module.css';

/**
 * A Legacy vendor picker (#selVendor: active vendors, value CODE, label "NAME ( CODE )").
 * A stored code that is no longer listed still shows, so a save never drops it silently.
 */
function VendorSelect({ value, onChange, options, disabled = false, label }) {
  const current = value == null ? '' : String(value);
  const listed = !current || options.some((opt) => String(opt.id) === current);
  return (
    <select aria-label={label} value={current} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      <option value="">---Select from list---</option>
      {listed ? null : <option value={current}>{current}</option>}
      {options.map((opt, index) => (
        <option key={`${index}-${opt.id}`} value={opt.id}>{opt.name}</option>
      ))}
    </select>
  );
}

/**
 * Legacy worksheet TC In vendors: the final hire-age vendor (selTCVendor, required on trip 1, U:1816) and each
 * TC In hire's add comm / broker comm vendor (selTCAddCoVendor / selTCBroComVendor, U:1235-1338).
 */
function TcInVendorFields({ tcIn, options, finalLocked, onChange }) {
  const hires = tcIn?.hires || [];
  const patchHire = (index, patch) => {
    const patchRows = (rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row));
    const periods = tcIn?.periods;
    onChange({
      hires: patchRows(hires),
      // The Hire Recap popup opens from periods[0].hires and copies them back on Apply, so keep both in step.
      ...(periods?.[0]?.hires
        ? { periods: [{ ...periods[0], hires: patchRows(periods[0].hires) }, ...periods.slice(1)] }
        : {}),
    });
  };
  return (
    <div style={{ marginTop: 12 }}>
      <div className={styles.formGrid}>
        <div className={styles.field}>
          <label>Final Hire-age Vendor *</label>
          <VendorSelect
            label="Final Hire-age Vendor"
            value={tcIn?.finalVendor}
            options={options}
            disabled={finalLocked}
            onChange={(v) => onChange({ finalVendor: v })}
          />
          {finalLocked ? (
            <span className={styles.muted}>Locked: a hire statement has been sent for approval.</span>
          ) : null}
        </div>
      </div>
      {hires.length ? (
        <table className={styles.rowTable}>
          <thead>
            <tr><th>TC In hire</th><th>Add Comm Vendor</th><th>Owner side Broker Vendor</th></tr>
          </thead>
          <tbody>
            {hires.map((row, index) => (
              <tr key={`tcin-vendor-${index}`}>
                <td>{`${row.deliveryDate || '—'} to ${row.redeliveryDate || '—'}`}</td>
                <td>
                  <VendorSelect
                    label={`TC In hire ${index + 1} add comm vendor`}
                    value={row.addCommVendor}
                    options={options}
                    onChange={(v) => patchHire(index, { addCommVendor: v })}
                  />
                </td>
                <td>
                  <VendorSelect
                    label={`TC In hire ${index + 1} owner side broker vendor`}
                    value={row.brokerVendor}
                    options={options}
                    onChange={(v) => patchHire(index, { brokerVendor: v })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

/** Legacy #selOwRel (owner-related cost, value LASER_CODE); free text saved earlier stays selectable. */
function OwnerRelatedSelect({ value, onChange, options, label }) {
  const current = value == null ? '' : String(value);
  const listed = !current || options.some((opt) => String(opt.id) === current);
  return (
    <select aria-label={label} value={current} onChange={(e) => onChange(e.target.value)}>
      <option value="">Select</option>
      {listed ? null : <option value={current}>{current}</option>}
      {options.map((opt, index) => (
        <option key={`${index}-${opt.id}`} value={opt.id}>{opt.name}</option>
      ))}
    </select>
  );
}
function lookupName(list, id) {
  if (id == null || id === '') return '';
  const found = (list || []).find((opt) => String(opt.id) === String(id));
  return found?.name || String(id);
}

export default function TcCalculatePage({
  initialDetail = null,
  overrideTcOutId = null,
  readOnly: readOnlyProp = null,
  listHref: listHrefProp = null,
  pageTitle = null,
  onSave = null,
  hideEditFixture = false,
  stickyFooter = false,
  saveLabel = 'Save Calculation',
  // Voyage Worksheet only: Legacy updatecost_sheet_tc.php vendor pickers and their approval locks.
  worksheetVendors = false,
  vendorLocks = null,
} = {}) {
  const navigate = useNavigate();
  const { tcPath } = useTcModule();
  const { tcOutId: paramTcOutId } = useParams();
  const [searchParams] = useSearchParams();
  const tcOutId = overrideTcOutId || paramTcOutId;
  const readOnly = readOnlyProp != null
    ? Boolean(readOnlyProp)
    : searchParams.get('mode') === 'view';
  const {
    detail,
    lookups,
    form,
    setForm,
    loading,
    error,
    setError,
    incomeTotal,
    tcInFinalHireage,
    totalExpenses,
    itineraryExpenseTotal,
    totals,
    isTcInOut,
    vendorOptions,
    setCalcField,
    patchHirePeriod,
    patchBunker,
    patchOffHire,
    buildSavePayload,
  } = useTcCalcForm({ initialDetail, tcOutId });
  const [tcInOpen, setTcInOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const listHref = listHrefProp
    || (searchParams.get('from') === 'ops-tc'
      ? appPath('/internal-user/vc/ops-tc/in-ops-glance')
      : tcPath());


  const handleSave = async (event) => {
    event.preventDefault();
    if (readOnly) return;
    setSaving(true);
    setError('');
    try {
      const payload = buildSavePayload();
      if (onSave) {
        await onSave(payload);
      } else {
        await saveTcCalculation(tcOutId, {
          contractType: payload.contractType,
          baseContractType: detail?.contractType || form.contractType || '',
          calc: payload.calc,
          hirePeriods: payload.hirePeriods,
          otherIncome: payload.otherIncome,
          otherExpenses: payload.otherExpenses,
          offHires: payload.offHires,
          itinerary: payload.itinerary,
          itineraryExpenses: payload.itineraryExpenses,
          tcInExpenses: payload.tcInExpenses,
        });
        navigate(`${tcPath()}?msg=0`);
      }
    } catch (err) {
      setError(err.message || 'Failed to save calculation.');
    } finally {
      setSaving(false);
    }
  };

  if (!form && loading) {
    return (
      <div className={`zafira-page ${styles.page}`}>
        <LoadingOverlay active label="Loading calculation…" />
      </div>
    );
  }

  if (!form) {
    return (
      <div className={`zafira-page ${styles.page}`}>
        {error ? <div className={styles.error}>{error}</div> : null}
      </div>
    );
  }

  const titleText = pageTitle
    || `${readOnly ? 'View Estimate' : 'Edit Estimate'}${detail?.tcNo ? ` — ${detail.tcNo}` : ''}`;

  const Footer = stickyFooter ? WorksheetActionFooter : 'div';

  return (
    <div className={`zafira-page ${styles.page} ${stickyFooter ? styles.worksheetPage : ''}`}>
      {stickyFooter ? null : <TcFormHeaderActions listHref={listHref} disabled={saving} />}
      {loading ? <LoadingOverlay active label="Loading calculation…" /> : null}
      {error ? <div className={styles.error}>{error}</div> : null}
      <h3 className={styles.title}>{titleText}</h3>

      <form className={stickyFooter ? styles.worksheetForm : undefined} onSubmit={handleSave}>
        <div className={readOnly ? styles.viewModeLock : undefined}>
        <div className={styles.headerBar}>
          <div className={styles.field}>
            <label>Fixture Type</label>
            <div className={styles.fieldRead}>{lookupName(lookups?.fixtureTypes, detail?.fixtureType) || 'TC Out'}</div>
          </div>
          <div className={styles.field}>
            <label>Vessel</label>
            <div className={styles.fieldRead}>{detail?.vesselName || '—'}</div>
          </div>
          <div className={styles.field}>
            <label>Type</label>
            <div className={styles.fieldRead}>{detail?.vesselType || '—'}</div>
          </div>
          <div className={styles.field}>
            <label>Flag</label>
            <div className={styles.fieldRead}>{detail?.flag || '—'}</div>
          </div>
          <div className={styles.field}>
            <label>Date</label>
            <div className={styles.fieldRead}>{detail?.tcDate || '—'}</div>
          </div>
          <div className={styles.field}>
            <label>TC No.</label>
            <div className={styles.fieldRead}>{detail?.tcNo || '—'}</div>
          </div>
          <div className={styles.field}>
            <label>CP Date</label>
            <div className={styles.fieldRead}>{detail?.cpDate || '—'}</div>
          </div>
          <div className={styles.field}>
            <label>CP Type</label>
            <div className={styles.fieldRead}>{lookupName(lookups?.cpTypes, detail?.cpType) || '—'}</div>
          </div>
          <div className={styles.field}>
            <label>Trip TC</label>
            <div className={styles.fieldRead}>{form.calc.tripTc || '—'}</div>
          </div>
          <div className={styles.field}>
            <label>Period</label>
            <div className={styles.fieldRead}>{form.calc.period || '—'}</div>
          </div>
          <div className={styles.field}>
            <label>No. Of Trips</label>
            <div className={styles.fieldRead}>{form.calc.noOfTrip || '—'}</div>
          </div>
          <div className={styles.field}>
            <label>Charterers</label>
            <div className={styles.fieldRead}>{lookupName(lookups?.charterers, detail?.charterer) || '—'}</div>
          </div>
        </div>

        <div className={styles.section}>
          <h4 className={styles.sectionTitle}>Estimates — Hire Periods</h4>
          <table className={styles.rowTable}>
            <thead>
              <tr>
                <th />
                <th>Del Date/Time</th>
                <th>Re Del Date/Time</th>
                <th>TC Days</th>
                <th>Hire Rate (USD)</th>
                <th>Hire Income Amount (USD)</th>
              </tr>
            </thead>
            <tbody>
              {form.hirePeriods.map((row, index) => (
                <tr key={`hire-${index}`}>
                  <td>
                    <RowDelButton
                      title="Remove row"
                      onClick={() => setForm((prev) => ({
                        ...prev,
                        hirePeriods: prev.hirePeriods.length > 1
                          ? prev.hirePeriods.filter((_, i) => i !== index)
                          : [{ ...EMPTY_HIRE }],
                      }))}
                    />
                  </td>
                  <td>
                    <DmyDateInput
                      enableTime
                      value={row.delDate}
                      onChange={(value) => patchHirePeriod(index, { delDate: value })}
                    />
                  </td>
                  <td>
                    <DmyDateInput
                      enableTime
                      value={row.reDelDate}
                      onChange={(value) => patchHirePeriod(index, { reDelDate: value })}
                    />
                  </td>
                  <td><input className={styles.inputReadonly} readOnly value={row.days || totals.hirePeriods?.[index]?.days || ''} /></td>
                  <td>
                    <input
                      value={row.hireRate}
                      onChange={(e) => patchHirePeriod(index, { hireRate: e.target.value })}
                    />
                  </td>
                  <td><input className={styles.inputReadonly} readOnly value={displayHireAmount(
                    row.amount,
                    totals.hirePeriods?.[index]?.amount || '',
                    { daysRaw: row.days, rateRaw: row.hireRate },
                  )} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <RowAddButton label="Add"
            onClick={() => setForm((prev) => ({ ...prev, hirePeriods: [...prev.hirePeriods, { ...EMPTY_HIRE }] }))}
          />
        </div>

        <div className={styles.fixtureLayout}>
          <div className={styles.section}>
            <h4 className={styles.sectionTitle}>Delivery Bunkers</h4>
            <BunkerTable
              rows={form.deliveryBunkers}
              bunkers={lookups?.bunkers}
              onChange={(index, patch) => patchBunker('del', index, patch)}
              onRemove={(index) => setForm((prev) => ({
                ...prev,
                deliveryBunkers: prev.deliveryBunkers.length > 1
                  ? prev.deliveryBunkers.filter((_, i) => i !== index)
                  : [{ ...EMPTY_BUNKER }],
              }))}
            />
            <RowAddButton label="Add"
              onClick={() => setForm((prev) => ({
                ...prev,
                deliveryBunkers: [...prev.deliveryBunkers, { ...EMPTY_BUNKER }],
              }))}
            />
            <div className={styles.muted}>Total: {totals.delBunkerTotal || '0.00'}</div>
          </div>

          <div className={styles.section}>
            <h4 className={styles.sectionTitle}>Redelivery Bunkers</h4>
            <BunkerTable
              rows={form.redeliveryBunkers}
              bunkers={lookups?.bunkers}
              onChange={(index, patch) => patchBunker('redel', index, patch)}
              onRemove={(index) => setForm((prev) => ({
                ...prev,
                redeliveryBunkers: prev.redeliveryBunkers.length > 1
                  ? prev.redeliveryBunkers.filter((_, i) => i !== index)
                  : [{ ...EMPTY_BUNKER }],
              }))}
            />
            <RowAddButton label="Add"
              onClick={() => setForm((prev) => ({
                ...prev,
                redeliveryBunkers: [...prev.redeliveryBunkers, { ...EMPTY_BUNKER }],
              }))}
            />
            <div className={styles.muted}>Total: {totals.reDelBunkerTotal || '0.00'}</div>
          </div>
        </div>

        <div className={styles.section}>
          <h4 className={styles.sectionTitle}>Off Hire</h4>
          <table className={styles.rowTable}>
            <thead>
              <tr>
                <th />
                <th>Reason</th>
                <th>From</th>
                <th>To</th>
                <th>Days</th>
                <th>Rate/Day</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {form.offHires.map((row, index) => (
                <tr key={`off-${index}`}>
                  <td>
                    <RowDelButton
                      title="Remove row"
                      onClick={() => setForm((prev) => ({
                        ...prev,
                        offHires: prev.offHires.length > 1
                          ? prev.offHires.filter((_, i) => i !== index)
                          : [{ ...EMPTY_OFF }],
                      }))}
                    />
                  </td>
                  <td><textarea rows={2} value={row.reason} onChange={(e) => patchOffHire(index, { reason: e.target.value })} /></td>
                  <td><DmyDateInput enableTime value={row.from} onChange={(value) => patchOffHire(index, { from: value })} /></td>
                  <td><DmyDateInput enableTime value={row.to} onChange={(value) => patchOffHire(index, { to: value })} /></td>
                  <td><input value={row.days} onChange={(e) => patchOffHire(index, { days: e.target.value })} /></td>
                  <td><input value={row.hireRate} onChange={(e) => patchOffHire(index, { hireRate: e.target.value })} /></td>
                  <td><input className={styles.inputReadonly} readOnly value={row.amount} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <RowAddButton label="Add"
            onClick={() => setForm((prev) => ({ ...prev, offHires: [...prev.offHires, { ...EMPTY_OFF }] }))}
          />
        </div>

        <div className={`${styles.fixtureLayout} ${styles.calculationLayout}`}>
          <div className={styles.section}>
            <h4 className={styles.sectionTitle}>Revenue Calculations — USD</h4>
            <div className={styles.formGrid}>
              <div className={styles.field}>
                <label>Hire PDPR Currency</label>
                <input className={styles.inputReadonly} readOnly value={form.calc.exchangeCurrency} />
              </div>
              <div className={styles.field}>
                <label>Exchange Rate To USD</label>
                <input className={styles.inputReadonly} readOnly value={form.calc.exchangeRate} />
              </div>
              <div className={styles.field}>
                <label>Hire Fixed Period PDPR</label>
                <input className={styles.inputReadonly} readOnly value={form.calc.hireFixPer} />
              </div>
              <div className={styles.field}>
                <label>Hire Fixed Period PDPR (USD)</label>
                <input className={styles.inputReadonly} readOnly value={form.calc.dailyGrossHire} />
              </div>
              <div className={styles.field}>
                <label>Ballast Bonus (USD)</label>
                <input value={form.calc.ballastBonus} onChange={(e) => setCalcField('ballastBonus', e.target.value)} />
              </div>
              <div className={styles.field}>
                <label>Add Comm (%)</label>
                <div className={styles.pairFields}>
                  <input value={form.calc.addCommPct} onChange={(e) => setCalcField('addCommPct', e.target.value)} />
                  <input className={styles.inputReadonly} readOnly value={totals.addCommAmt || ''} />
                </div>
              </div>
              {worksheetVendors ? (
                <div className={styles.field}>
                  <label>Add Comm Vendor</label>
                  <VendorSelect
                    label="Add Comm Vendor"
                    value={form.calc.addCommVendor}
                    options={vendorOptions}
                    onChange={(v) => setCalcField('addCommVendor', v)}
                  />
                </div>
              ) : null}
              <div className={styles.field}>
                <label>Charterers side Broker Comm. (%)</label>
                <div className={styles.pairFields}>
                  <input className={styles.inputReadonly} readOnly value={form.calc.brokerCommPct} />
                  <input className={styles.inputReadonly} readOnly value={totals.brokerCommAmt || ''} />
                </div>
              </div>
              {worksheetVendors ? (
                <div className={styles.field}>
                  <label>Charterers side Broker Vendor</label>
                  {/* Legacy renders this picker readonly (updatecost_sheet_tc.php:775): it keeps the stored vendor. */}
                  <VendorSelect
                    label="Charterers side Broker Vendor"
                    value={form.calc.brokerCommVendor}
                    options={vendorOptions}
                    onChange={() => {}}
                    disabled
                  />
                </div>
              ) : null}
              <div className={styles.field}>
                <label>Net Hire (USD)</label>
                <input className={styles.inputReadonly} readOnly value={totals.nettHire || ''} />
              </div>
              <div className={styles.field}>
                <label>Net Rev (USD)</label>
                <input className={styles.inputReadonly} readOnly value={totals.nettRev || ''} />
              </div>
              <div className={styles.field}>
                <label>Net TC Days</label>
                <input className={styles.inputReadonly} readOnly value={totals.netTcDays || totals.utilisationDays || ''} />
              </div>
              <div className={styles.field}>
                <label>Net Hire/Day</label>
                <input className={styles.inputReadonly} readOnly value={totals.netHirePerDay || ''} />
              </div>
              <div className={styles.field}>
                <label>Less Off hire</label>
                <input className={styles.inputReadonly} readOnly value={totals.lessOffHire || ''} />
              </div>
              <div className={styles.field}>
                <label>CVE (USD/Month)</label>
                <div className={styles.pairFields}>
                  <input className={styles.inputReadonly} readOnly value={form.calc.cveMonth} />
                  <input className={styles.inputReadonly} readOnly value={totals.cve || ''} />
                </div>
              </div>
              <div className={styles.field}>
                <label>ILOHC (USD)</label>
                <input value={form.calc.ilohcAmt} onChange={(e) => setCalcField('ilohcAmt', e.target.value)} />
              </div>
              <div className={styles.field}>
                <label>Bunker Difference</label>
                <input className={styles.inputReadonly} readOnly value={totals.bunkerDiffAmt || ''} />
              </div>
              <div className={styles.field}>
                <label>Net Hire to invoice (USD)</label>
                <input className={styles.inputReadonly} readOnly value={totals.nettHireInvoice || ''} />
              </div>
              {worksheetVendors ? (
                <div className={styles.field}>
                  <label>Hire Income Vendor</label>
                  <VendorSelect
                    label="Hire Income Vendor"
                    value={form.calc.ttlRevVendor}
                    options={vendorOptions}
                    onChange={(v) => setCalcField('ttlRevVendor', v)}
                    disabled={Boolean(vendorLocks?.hireIncome)}
                  />
                  {vendorLocks?.hireIncome ? (
                    <span className={styles.muted}>Locked: a hire invoice has been sent for approval.</span>
                  ) : null}
                </div>
              ) : null}
            </div>

            <h4 className={styles.sectionTitle}>Other Income</h4>
            <table className={styles.rowTable}>
              <thead><tr><th /><th>Description</th><th>Amount</th>{worksheetVendors ? <th>Vendor</th> : null}</tr></thead>
              <tbody>
                {form.otherIncome.map((row, index) => (
                  <tr key={`inc-${index}`}>
                    <td>
                      <RowDelButton
                        title="Remove row"
                        onClick={() => setForm((prev) => ({
                          ...prev,
                          otherIncome: prev.otherIncome.length > 1
                            ? prev.otherIncome.filter((_, i) => i !== index)
                            : [{ ...EMPTY_INCOME }],
                        }))}
                      />
                    </td>
                    <td>
                      <input
                        value={row.description}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          otherIncome: updateRow(prev.otherIncome, index, { description: e.target.value }),
                        }))}
                      />
                    </td>
                    <td>
                      <input
                        value={row.amount}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          otherIncome: updateRow(prev.otherIncome, index, { amount: e.target.value }),
                        }))}
                      />
                    </td>
                    {worksheetVendors ? (
                      <td>
                        <VendorSelect
                          label={`Other income ${index + 1} vendor`}
                          value={row.vendor}
                          options={vendorOptions}
                          onChange={(v) => setForm((prev) => ({
                            ...prev,
                            otherIncome: updateRow(prev.otherIncome, index, { vendor: v }),
                          }))}
                        />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
            <RowAddButton label="Add"
              onClick={() => setForm((prev) => ({
                ...prev,
                otherIncome: [...prev.otherIncome, { ...EMPTY_INCOME }],
              }))}
            />
            <div className={styles.formGrid} style={{ marginTop: 12 }}>
              <div className={styles.field}>
                <label>Total Rev</label>
                <input className={styles.inputReadonly} readOnly value={totals.totalRev || ''} />
              </div>
              <div className={styles.field}>
                <label>Utilisation Days</label>
                <input className={styles.inputReadonly} readOnly value={totals.utilisationDays || ''} />
              </div>
            </div>
          </div>

          <div className={styles.section}>
            <h4 className={styles.sectionTitle}>Pre Contractual Details</h4>
            <h5 className={styles.subsectionTitle}>Itinerary</h5>
            <div className={styles.itinRow}>
              <div className={styles.field}>
                <label>From</label>
                <input
                  maxLength={255}
                  value={form.itinerary.from.place}
                  onChange={(e) => setForm((prev) => ({
                    ...prev,
                    itinerary: { ...prev.itinerary, from: { ...prev.itinerary.from, place: e.target.value } },
                  }))}
                />
              </div>
              <div className={styles.field}>
                <label>Date</label>
                <DmyDateInput
                  value={form.itinerary.from.date}
                  onChange={(value) => setForm((prev) => ({
                    ...prev,
                    itinerary: { ...prev.itinerary, from: { ...prev.itinerary.from, date: value } },
                  }))}
                />
              </div>
              <div className={styles.field}>
                <label>Notes</label>
                <textarea
                  rows={1}
                  value={form.itinerary.from.notes}
                  onChange={(e) => setForm((prev) => ({
                    ...prev,
                    itinerary: { ...prev.itinerary, from: { ...prev.itinerary.from, notes: e.target.value } },
                  }))}
                />
              </div>
            </div>
            <div className={styles.itinRow}>
              <div className={styles.field}>
                <label>To</label>
                <input
                  maxLength={255}
                  value={form.itinerary.to.place}
                  onChange={(e) => setForm((prev) => ({
                    ...prev,
                    itinerary: { ...prev.itinerary, to: { ...prev.itinerary.to, place: e.target.value } },
                  }))}
                />
              </div>
              <div className={styles.field}>
                <label>Date</label>
                <DmyDateInput
                  value={form.itinerary.to.date}
                  onChange={(value) => setForm((prev) => ({
                    ...prev,
                    itinerary: { ...prev.itinerary, to: { ...prev.itinerary.to, date: value } },
                  }))}
                />
              </div>
              <div className={styles.field}>
                <label>Notes</label>
                <textarea
                  rows={1}
                  value={form.itinerary.to.notes}
                  onChange={(e) => setForm((prev) => ({
                    ...prev,
                    itinerary: { ...prev.itinerary, to: { ...prev.itinerary.to, notes: e.target.value } },
                  }))}
                />
              </div>
            </div>

            <h4 className={styles.sectionTitle}>EXPENSES</h4>
            <table className={styles.rowTable}>
              <thead>
                <tr><th /><th>Expense Type</th><th>Description</th><th>Amount</th><th>Notes</th></tr>
              </thead>
              <tbody>
                {form.itineraryExpenses.map((row, index) => (
                  <tr key={`itin-exp-${index}`}>
                    <td>
                      <RowDelButton
                        title="Remove row"
                        onClick={() => setForm((prev) => ({
                          ...prev,
                          itineraryExpenses: prev.itineraryExpenses.length > 1
                            ? prev.itineraryExpenses.filter((_, i) => i !== index)
                            : [{ ...EMPTY_ITIN_EXP }],
                        }))}
                      />
                    </td>
                    <td>
                      <input
                        maxLength={50}
                        value={row.expenseType}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          itineraryExpenses: updateRow(prev.itineraryExpenses, index, { expenseType: e.target.value }),
                        }))}
                      />
                    </td>
                    <td>
                      <input
                        maxLength={50}
                        value={row.description}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          itineraryExpenses: updateRow(prev.itineraryExpenses, index, { description: e.target.value }),
                        }))}
                      />
                    </td>
                    <td>
                      <input
                        value={row.amount}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          itineraryExpenses: updateRow(prev.itineraryExpenses, index, { amount: e.target.value }),
                        }))}
                      />
                    </td>
                    <td>
                      <input
                        value={row.notes}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          itineraryExpenses: updateRow(prev.itineraryExpenses, index, { notes: e.target.value }),
                        }))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className={styles.muted}>Total (USD): {itineraryExpenseTotal.toFixed(2)}</div>
            <RowAddButton label="Add"
              onClick={() => setForm((prev) => ({
                ...prev,
                itineraryExpenses: [...prev.itineraryExpenses, { ...EMPTY_ITIN_EXP }],
              }))}
            />

            <h4 className={styles.sectionTitle}>TC Expense</h4>
            <table className={styles.rowTable}>
              <thead>
                <tr>
                  <th /><th>Type</th><th>Description</th><th>Add to TTL</th><th>Amount</th>
                  {worksheetVendors ? <th>Vendor</th> : null}
                </tr>
              </thead>
              <tbody>
                {form.otherExpenses.map((row, index) => (
                  <tr key={`exp-${index}`}>
                    <td>
                      <RowDelButton
                        title="Remove row"
                        onClick={() => setForm((prev) => ({
                          ...prev,
                          otherExpenses: prev.otherExpenses.length > 1
                            ? prev.otherExpenses.filter((_, i) => i !== index)
                            : [{ ...EMPTY_EXPENSE }],
                        }))}
                      />
                    </td>
                    <td>
                      <select
                        value={row.expenseTypeId || ''}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          otherExpenses: updateRow(prev.otherExpenses, index, { expenseTypeId: e.target.value }),
                        }))}
                      >
                        <option value="">Select</option>
                        {(lookups?.expenseTypes || []).map((opt) => (
                          <option key={opt.id} value={opt.id}>{opt.name}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <OwnerRelatedSelect
                        label={`TC expense ${index + 1} description`}
                        value={row.description}
                        options={lookups?.ownerRelatedCosts || []}
                        onChange={(v) => setForm((prev) => ({
                          ...prev,
                          otherExpenses: updateRow(prev.otherExpenses, index, { description: v }),
                        }))}
                      />
                    </td>
                    <td className={styles.center}>
                      <input
                        type="checkbox"
                        checked={row.addToTotal !== false}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          otherExpenses: updateRow(prev.otherExpenses, index, { addToTotal: e.target.checked }),
                        }))}
                      />
                    </td>
                    <td>
                      <input
                        value={row.amount || ''}
                        onChange={(e) => setForm((prev) => ({
                          ...prev,
                          otherExpenses: updateRow(prev.otherExpenses, index, { amount: e.target.value }),
                        }))}
                      />
                    </td>
                    {worksheetVendors ? (
                      <td>
                        <VendorSelect
                          label={`TC expense ${index + 1} vendor`}
                          value={row.vendor}
                          options={vendorOptions}
                          onChange={(v) => setForm((prev) => ({
                            ...prev,
                            otherExpenses: updateRow(prev.otherExpenses, index, { vendor: v }),
                          }))}
                        />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
            <RowAddButton label="Add"
              onClick={() => setForm((prev) => ({
                ...prev,
                otherExpenses: [...prev.otherExpenses, { ...EMPTY_EXPENSE }],
              }))}
            />

            {isTcInOut ? (
              <div className={`${styles.tcInButtonRow} ${styles.viewModeAllow}`}>
                <strong>TC In Expenses</strong>
                <Button
                  variant="outline"
                  label={readOnly ? 'View TC In Hire Recap' : 'Add TC In Hire Recap'}
                  onClick={() => setTcInOpen(true)}
                />
                <span className={styles.muted}>Final Hire-age: {Number(tcInFinalHireage || 0).toFixed(2)}</span>
              </div>
            ) : (
              <div className={`${styles.tcInButtonRow} ${styles.viewModeAllow}`}>
                <strong>TC In Expenses</strong>
                <span className={styles.muted}>Inactive (Contract Type: TC Out) — Hire Recap retained dormant</span>
              </div>
            )}

            {worksheetVendors && isTcInOut && shouldIncludeTcInInPayload(form.tcInExpenses) ? (
              <TcInVendorFields
                tcIn={form.tcInExpenses}
                options={vendorOptions}
                finalLocked={Boolean(vendorLocks?.finalHireage)}
                onChange={(patch) => setForm((prev) => ({
                  ...prev,
                  tcInExpenses: { ...prev.tcInExpenses, ...patch },
                }))}
              />
            ) : null}

            <div className={styles.formGrid} style={{ marginTop: 16 }}>
              <div className={styles.field}>
                <label>Total Expenses</label>
                <input className={styles.inputReadonly} readOnly value={totalExpenses.toFixed(2)} />
              </div>
              <div className={styles.field}>
                <label>TC Earnings</label>
                <input className={styles.inputReadonly} readOnly value={totals.voyageEarn || ''} />
              </div>
              <div className={styles.field}>
                <label>Profit / Day</label>
                <input className={styles.inputReadonly} readOnly value={totals.profitPerDay || ''} />
              </div>
            </div>
          </div>
        </div>
        </div>

        <Footer className={stickyFooter ? styles.worksheetFooterBleed : styles.formActions}>
          {!readOnly ? (
            <>
              <Button
                type="submit"
                variant={stickyFooter ? 'submit' : undefined}
                label={saving ? 'Saving…' : saveLabel}
                disabled={saving}
              />
              {!hideEditFixture && tcOutId ? (
                <Button variant="outline" label="Edit Fixture" href={tcPath(`${tcOutId}/edit`)} disabled={saving} />
              ) : null}
            </>
          ) : null}
          <Button
            variant={stickyFooter ? 'saveOutline' : 'outline'}
            icon={stickyFooter ? 'chevron-left' : undefined}
            label={stickyFooter || readOnly ? 'Back' : 'Cancel'}
            href={listHref}
            disabled={saving}
          />
        </Footer>
      </form>

      <TcInHireRecapModal
        open={tcInOpen}
        value={form.tcInExpenses}
        detail={detail}
        lookups={lookups}
        readOnly={readOnly}
        onClose={() => setTcInOpen(false)}
        onApply={(next) => {
          if (readOnly) return;
          setForm((prev) => ({ ...prev, tcInExpenses: next }));
          setTcInOpen(false);
        }}
      />
    </div>
  );
}

function BunkerTable({ rows, bunkers, onChange, onRemove }) {
  const optionsFor = (selectedId) => {
    const list = (bunkers || []).map((opt) => ({ id: String(opt.id), name: opt.name }));
    const selected = selectedId != null && String(selectedId).trim() !== '' ? String(selectedId) : '';
    if (selected && !list.some((opt) => opt.id === selected)) {
      list.unshift({ id: selected, name: `Grade #${selected}` });
    }
    return list;
  };

  return (
    <table className={styles.rowTable}>
      <thead>
        <tr>
          <th />
          <th>Bunker Grade</th>
          <th>Qty (MT)</th>
          <th>Bunker Date</th>
          <th>Price USD/MT</th>
          <th>Amount</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => {
          const selectedId = row.bunkerId != null ? String(row.bunkerId) : '';
          return (
            <tr key={`bunker-${index}`}>
              <td>
                <RowDelButton title="Remove row" onClick={() => onRemove(index)} />
              </td>
              <td>
                <select value={selectedId} onChange={(e) => onChange(index, { bunkerId: e.target.value })}>
                  <option value="">Select</option>
                  {optionsFor(selectedId).map((opt) => (
                    <option key={opt.id} value={opt.id}>{opt.name}</option>
                  ))}
                </select>
              </td>
              <td><input value={row.qty || ''} onChange={(e) => onChange(index, { qty: e.target.value })} /></td>
              <td><DmyDateInput value={row.bunkerDate || ''} onChange={(value) => onChange(index, { bunkerDate: value })} /></td>
              <td><input value={row.price || ''} onChange={(e) => onChange(index, { price: e.target.value })} /></td>
              <td><input className={styles.inputReadonly} readOnly value={row.amount || ''} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
