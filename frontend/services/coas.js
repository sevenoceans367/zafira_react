const BASE = '/api/internal-user/coa';

async function parseJson(response, fallbackMessage) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || fallbackMessage);
  }
  return data;
}

function toQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value == null || value === '') return;
    search.set(key, String(value));
  });
  const query = search.toString();
  return query ? `?${query}` : '';
}

export async function fetchCoaLookups() {
  const response = await fetch(`${BASE}/lookups`);
  return parseJson(response, 'Failed to load COA lookups.');
}

export async function fetchRunningCoas(params = {}) {
  const response = await fetch(`${BASE}/running${toQuery(params)}`);
  return parseJson(response, 'Failed to load running COAs.');
}

export async function fetchCoa(coaId) {
  const response = await fetch(`${BASE}/running/${encodeURIComponent(coaId)}`);
  return parseJson(response, 'Failed to load COA.');
}

export async function createCoa(payload) {
  const response = await fetch(`${BASE}/running`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson(response, 'Failed to create COA.');
}

export async function updateCoa(coaId, payload) {
  const response = await fetch(`${BASE}/running/${encodeURIComponent(coaId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson(response, 'Failed to update COA.');
}

export async function cancelCoa(coaId, remarks) {
  const response = await fetch(`${BASE}/running/${encodeURIComponent(coaId)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ remarks }),
  });
  return parseJson(response, 'Failed to cancel COA.');
}

export async function saveCoaMonthlyRemarks(coaId, remarks) {
  const response = await fetch(`${BASE}/running/${encodeURIComponent(coaId)}/monthly-remarks`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ remarks }),
  });
  return parseJson(response, 'Failed to save monthly remarks.');
}

export async function fetchCoaNominations(coaId, { selBType } = {}) {
  const response = await fetch(`${BASE}/running/${encodeURIComponent(coaId)}/nominations${toQuery({ selBType })}`);
  return parseJson(response, 'Failed to load COA nominations.');
}

/** Operator Assignment list (Legacy getUserList: active internal and management users). */
export async function fetchCoaOperators() {
  const response = await fetch(`${BASE}/operators`);
  return parseJson(response, 'Failed to load operators.');
}

/** Delete a COA voyage that has not been sent to Ops. */
export async function deleteCoaVoyage(coaId, fcaId) {
  const response = await fetch(
    `${BASE}/running/${encodeURIComponent(coaId)}/voyages/${encodeURIComponent(fcaId)}`,
    { method: 'DELETE' },
  );
  return parseJson(response, 'Failed to delete voyage.');
}

/** Send a saved draft COA voyage to Ops with the chosen operator. */
export async function sendCoaVoyageToOps(coaId, fcaId, operatorId) {
  const response = await fetch(
    `${BASE}/running/${encodeURIComponent(coaId)}/voyages/${encodeURIComponent(fcaId)}/send-to-ops`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatorId: String(operatorId ?? '') }),
    },
  );
  return parseJson(response, 'Failed to send voyage to Ops.');
}

export async function fetchCargoRelets(params = {}) {
  const response = await fetch(`${BASE}/cargo-relets${toQuery(params)}`);
  return parseJson(response, 'Failed to load cargo relets.');
}

export async function fetchCargoRelet(fcaId) {
  const response = await fetch(`${BASE}/cargo-relets/${encodeURIComponent(fcaId)}`);
  return parseJson(response, 'Failed to load cargo relet.');
}

export async function fetchNextCargoReletNo(params = {}) {
  const response = await fetch(`${BASE}/cargo-relets/next-number${toQuery(params)}`);
  return parseJson(response, 'Failed to load next cargo relet number.');
}

export async function createCargoRelet(payload) {
  const response = await fetch(`${BASE}/cargo-relets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson(response, 'Failed to create cargo relet.');
}

export async function updateCargoRelet(fcaId, payload) {
  const response = await fetch(`${BASE}/cargo-relets/${encodeURIComponent(fcaId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson(response, 'Failed to update cargo relet.');
}

export async function deleteCargoRelet(fcaId) {
  const response = await fetch(`${BASE}/cargo-relets/${encodeURIComponent(fcaId)}`, {
    method: 'DELETE',
  });
  return parseJson(response, 'Failed to delete cargo relet.');
}

export async function fetchCoaOpsVoyages(params = {}) {
  const response = await fetch(`${BASE}/ops${toQuery(params)}`);
  return parseJson(response, 'Failed to load COA operations.');
}

export async function moveVoyageToHistory(comId) {
  const response = await fetch(`${BASE}/ops/${encodeURIComponent(comId)}/history`, {
    method: 'POST',
  });
  return parseJson(response, 'Failed to move voyage to History.');
}

export async function updateCoaOpsOperator(comId, operatorId) {
  const response = await fetch(`${BASE}/ops/${encodeURIComponent(comId)}/operator`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operatorId }),
  });
  return parseJson(response, 'Failed to update operator.');
}

export async function fetchCoaPostfixPics() {
  const response = await fetch(`${BASE}/postfix-pics`);
  return parseJson(response, 'Failed to load Postfix PIC list.');
}

export async function moveVoyageToPostOps(comId, { postfixPicId = '' } = {}) {
  const response = await fetch(`${BASE}/ops/${encodeURIComponent(comId)}/post-ops`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postfixPicId }),
  });
  return parseJson(response, 'Failed to move voyage to Post Ops.');
}
