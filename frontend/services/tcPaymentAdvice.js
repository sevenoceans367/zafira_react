import { BASE, parseJson, toQuery } from './opsTc.js';

const PATH = `${BASE}/ops-tc/payment-advice`;

/** params mirror Legacy payment_otherstc.php: comid, page, randomid, vendor, amount, desc, invtype, descId. */
export async function fetchTcPaymentAdviceForm(params = {}) {
  const response = await fetch(`${PATH}${toQuery(params)}`);
  return parseJson(response, 'Failed to load the payment advice form.');
}

export async function saveTcPaymentAdvice(formData) {
  const response = await fetch(PATH, { method: 'POST', body: formData });
  return parseJson(response, 'Failed to save the payment advice.');
}

export async function saveTcPaymentAdvicePaid(paymentId, formData) {
  const response = await fetch(`${PATH}/${encodeURIComponent(paymentId)}/payment`, { method: 'POST', body: formData });
  return parseJson(response, 'Failed to save the payment details.');
}

export async function reopenTcPaymentAdvice(paymentId) {
  const response = await fetch(`${PATH}/${encodeURIComponent(paymentId)}/reopen`, { method: 'POST' });
  return parseJson(response, 'Failed to open the payment advice.');
}

export async function deleteTcPaymentAdvice(paymentId) {
  const response = await fetch(`${PATH}/${encodeURIComponent(paymentId)}`, { method: 'DELETE' });
  return parseJson(response, 'Failed to delete the payment advice.');
}

export async function downloadTcPaymentAdvicePdf(paymentId) {
  const response = await fetch(`${PATH}/${encodeURIComponent(paymentId)}/pdf`);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || 'Failed to download the payment advice PDF.');
  }
  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') || '';
  const filename = disposition.match(/filename="?([^"]+)"?/i)?.[1] || `Payment-TC-${paymentId}.pdf`;
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
