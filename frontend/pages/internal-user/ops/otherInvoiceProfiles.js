import {
  cancelOtherInvoice,
  deleteOtherInvoice,
  downloadOtherInvoicePdf,
  fetchOtherInvoiceBanking,
  fetchOtherInvoiceForm,
  receiveOtherInvoicePayment,
  reopenOtherInvoice,
  saveOtherInvoice,
} from '../../../services/opsVc.js';

const pick = (params, ...keys) => {
  for (const key of keys) {
    const value = params.get(key);
    if (value != null && value !== '') return value;
  }
  return '';
};

/**
 * Other Invoice page per Ops family. `readContext` turns the URL into the page context
 * (Spot: the comma id and cost-sheet leg; TC: Legacy otherinvoicetc.php keys), `contextKey`
 * re-loads the form when it changes, `formParams` is the form request. `sections` switches
 * the family-specific blocks; the service helpers take the profile so both share the page.
 */
export const OTHER_INVOICE_PROFILES = {
  spot: {
    readContext: (params) => ({
      id: pick(params, 'id'),
      name: pick(params, 'name'),
      amountTitle: pick(params, 'amountTitle', 'amounttitle'),
      page: pick(params, 'page') || '1',
      portType: pick(params, 'portType', 'porttype'),
      randomId: pick(params, 'randomId', 'randomid'),
      portId: pick(params, 'portId', 'portid'),
      voyageNo: pick(params, 'voyageNo', 'voyage_no'),
    }),
    isReady: (ctx) => Boolean(ctx.id),
    missingMessage: 'Invoice context id is required.',
    formParams: (ctx) => ({
      id: ctx.id,
      name: ctx.name,
      amountTitle: ctx.amountTitle,
      amounttitle: ctx.amountTitle,
      page: ctx.page,
      portType: ctx.portType,
      porttype: ctx.portType,
      randomId: ctx.randomId,
      randomid: ctx.randomId,
      portId: ctx.portId,
      portid: ctx.portId,
      voyageNo: ctx.voyageNo,
    }),
    pageTitle: (form, ctx) => (form?.pType || ctx.name || 'Other Invoice').toUpperCase(),
    backHref: (form, ctx) => `/internal-user/vc/ops/payment-grid?comid=${encodeURIComponent(form?.comId || ctx.id.split(',')[0] || '')}&page=${encodeURIComponent(ctx.page)}`,
    sections: {
      freightDetails: true,
      hireDetails: false,
      vendorManual: true,
      clubs: true,
      holdPayable: true,
      vendorBank: true,
      adjustments: false,
      costType: false,
      reopenDelete: true,
    },
    fetchForm: (params) => fetchOtherInvoiceForm(params, 'spot'),
    save: (fd) => saveOtherInvoice(fd, 'spot'),
    banking: (id) => fetchOtherInvoiceBanking(id, 'spot'),
    pay: (id, payload) => receiveOtherInvoicePayment(id, payload, 'spot'),
    cancel: (id) => cancelOtherInvoice(id, 'spot'),
    reopen: (id) => reopenOtherInvoice(id, 'spot'),
    remove: (id) => deleteOtherInvoice(id, 'spot'),
    pdf: (id) => downloadOtherInvoicePdf(id, 'spot'),
  },
  tc: {
    readContext: (params) => ({
      comId: pick(params, 'comid', 'comId'),
      page: pick(params, 'page') || '1',
      randomId: pick(params, 'randomid', 'randomId'),
      vendor: pick(params, 'vendor'),
      amount: pick(params, 'amount'),
      desc: pick(params, 'desc'),
      invType: pick(params, 'invtype', 'invType'),
    }),
    isReady: (ctx) => Boolean(ctx.comId && ctx.randomId),
    missingMessage: 'comid and randomid are required.',
    formParams: (ctx) => ({
      comid: ctx.comId,
      page: ctx.page,
      randomid: ctx.randomId,
      vendor: ctx.vendor,
      amount: ctx.amount,
      desc: ctx.desc,
      invtype: ctx.invType,
    }),
    pageTitle: (form, ctx) => (form?.pType || ctx.invType || 'Other Invoice').toUpperCase(),
    roundSubtotals: true,
    // otherinvoicetc.php: IGST excludes SGST/CGST, tax on the unrounded amount (otc:346-368, 599-640).
    legacyTax: true,
    // Legacy has no converted-amount field on the screen (only the PDF converts).
    showExchanged: false,
    // otherinvoicetc.php:1400-1419: correspondent rows always shown, no IFSC row.
    legacyCorrespondent: true,
    backHref: (form, ctx) => `/internal-user/vc/ops-tc/payment-grid?comid=${encodeURIComponent(ctx.comId)}&page=${encodeURIComponent(ctx.page)}`,
    sections: {
      freightDetails: false,
      hireDetails: true,
      vendorManual: false,
      clubs: false,
      holdPayable: false,
      vendorBank: false,
      adjustments: true,
      costType: true,
      reopenDelete: false,
    },
    fetchForm: (params) => fetchOtherInvoiceForm(params, 'tc'),
    save: (fd) => saveOtherInvoice(fd, 'tc'),
    banking: (id) => fetchOtherInvoiceBanking(id, 'tc'),
    pay: (id, payload) => receiveOtherInvoicePayment(id, payload, 'tc'),
    cancel: (id) => cancelOtherInvoice(id, 'tc'),
    reopen: (id) => reopenOtherInvoice(id, 'tc'),
    remove: (id) => deleteOtherInvoice(id, 'tc'),
    pdf: (id) => downloadOtherInvoicePdf(id, 'tc'),
  },
};
