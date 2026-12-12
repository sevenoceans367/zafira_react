const BASE = '/api/internal-user/combined-soa-payable';

function toQuery(params) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value != null && value !== '') search.set(key, String(value));
  });
  return search.size ? '?' + search.toString() : '';
}

async function readJson(response, fallbackMessage) {
  const data = await response.json().catch(() => null);
  if (!response.ok || data == null) {
    throw new Error(data?.message || fallbackMessage);
  }
  return data;
}

async function request(path, fallbackMessage, options) {
  // The shared auth fetch wrapper adds the bearer token to /api requests.
  return readJson(await fetch(BASE + path, options), fallbackMessage);
}

function detailPath(variant, soaId) {
  return '/' + variant + '/' + encodeURIComponent(soaId);
}

export function fetchGroupPayments(variant, filters, signal) {
  const path = variant === 'spot' ? '' : '/' + variant;
  return request(path + toQuery(filters), 'Failed to load Group Payments.', { signal });
}

export function fetchGroupPaymentLookups(contractType, signal) {
  return request('/lookups' + toQuery({ contractType }), 'Failed to load payment lookups.', { signal });
}

export function fetchGroupPaymentCostLines(filters, signal) {
  return request('/cost-lines' + toQuery(filters), 'Failed to load voyage cost lines.', { signal });
}

export function createGroupPayment(variant, body) {
  return request(variant === 'tc' ? '/tc' : '', 'Failed to create group payment.', {
    method: 'POST',
    body,
  });
}

export function fetchGroupPayment(variant, soaId, signal) {
  return request(detailPath(variant, soaId), 'Failed to load group payment.', { signal });
}

export function updateGroupPayment(variant, soaId, body) {
  return request(detailPath(variant, soaId), 'Failed to update group payment.', {
    method: 'PUT',
    body,
  });
}

export function reopenGroupPayment(variant, soaId) {
  return request(detailPath(variant, soaId) + '/reopen', 'Failed to reopen group payment.', {
    method: 'POST',
  });
}

export async function downloadGroupPaymentPdf(variant, soaId, soaNo) {
  const response = await fetch(BASE + detailPath(variant, soaId) + '/pdf');
  if (!response.ok) await readJson(response, 'Failed to download the group payment PDF.');
  if (!response.headers.get('content-type')?.includes('application/pdf')) {
    throw new Error('Failed to download the group payment PDF.');
  }
  const disposition = response.headers.get('Content-Disposition') || '';
  // Prefer the server's per-SOA name; fall back to the Legacy-style name.
  const encoded = /filename\*=(?:UTF-8|utf-8)''([^;]+)/.exec(disposition)?.[1];
  let filename = /filename="?([^";]+)"?/i.exec(disposition)?.[1];
  if (encoded) {
    try { filename = decodeURIComponent(encoded.trim()); } catch { /* keep the plain filename */ }
  }
  filename ||= 'Combined_SOA_Payable_' + soaNo + '.pdf';
  const objectUrl = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
