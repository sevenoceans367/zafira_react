import { BASE, parseJson, toQuery } from './opsTc.js';

const URL_BASE = `${BASE}/ops-tc/hire-invoice`;
const jsonHeaders = { 'Content-Type': 'application/json' };

export async function fetchTcHireInvoiceForm(params = {}) {
  const response = await fetch(`${URL_BASE}${toQuery(params)}`);
  return parseJson(response, 'Failed to load TC Hire Invoice.');
}

export async function calcTcHireInvoice(payload) {
  const response = await fetch(`${URL_BASE}/calc`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(payload) });
  return parseJson(response, 'Failed to calculate TC Hire Invoice.');
}

export async function saveTcHireInvoice(payload, files = []) {
  const form = new FormData();
  Object.entries(payload).forEach(([key, value]) => {
    if (value == null) return;
    form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  });
  files.forEach((file) => form.append('attach_file', file));
  const response = await fetch(URL_BASE, { method: 'POST', body: form });
  return parseJson(response, 'Failed to save TC Hire Invoice.');
}

export async function receiveTcHireInvoicePayment(invoiceId, { remarks, rows, existing = [], files = [] }) {
  const form = new FormData();
  form.append('remarks', remarks || '');
  form.append('rows', JSON.stringify(rows));
  form.append('existingAttachments', existing.map((f) => f.file).join(','));
  form.append('existingAttachmentNames', existing.map((f) => f.name).join(','));
  files.forEach((file) => form.append('mul_file', file));
  const response = await fetch(`${URL_BASE}/${encodeURIComponent(invoiceId)}/payment`, { method: 'POST', body: form });
  return parseJson(response, 'Failed to save payment.');
}

export async function reopenTcHireInvoice(invoiceId) {
  const response = await fetch(`${URL_BASE}/${encodeURIComponent(invoiceId)}/reopen`, { method: 'POST' });
  return parseJson(response, 'Failed to reopen hire invoice.');
}

export async function cancelTcHireInvoice(invoiceId) {
  const response = await fetch(`${URL_BASE}/${encodeURIComponent(invoiceId)}/cancel`, { method: 'POST' });
  return parseJson(response, 'Failed to cancel hire invoice.');
}

export async function deleteTcHireInvoice(invoiceId) {
  const response = await fetch(`${URL_BASE}/${encodeURIComponent(invoiceId)}`, { method: 'DELETE' });
  return parseJson(response, 'Failed to delete hire invoice.');
}

export async function downloadTcHireInvoicePdf(invoiceId) {
  const response = await fetch(`${URL_BASE}/${encodeURIComponent(invoiceId)}/pdf`);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || 'Failed to download hire invoice PDF.');
  }
  const blob = await response.blob();
  const name = (response.headers.get('Content-Disposition') || '').match(/filename="?([^"]+)"?/i)?.[1]
    || `Hire-Invoice-${invoiceId}.pdf`;
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}
