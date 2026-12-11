const BASE = '/api/internal-user/sopf';

export async function fetchEstimateVcIn(id) {
  const response = await fetch(`${BASE}/estimates/${encodeURIComponent(id)}/vc-in`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Failed to open VC-In estimate.');
  }
  return data;
}

export async function fetchEstimateDetail(id, { variant } = {}) {
  const query = variant === 'vc-in' ? '?variant=vc-in' : '';
  const response = await fetch(`${BASE}/estimates/${encodeURIComponent(id)}${query}`);
  if (!response.ok) {
    throw new Error('Failed to load estimate.');
  }
  return response.json();
}

export async function fetchEstimateLookups(estimateType) {
  const params = new URLSearchParams({ estimateType: String(estimateType || 2) });
  const response = await fetch(`${BASE}/estimates/lookups?${params}`);
  if (!response.ok) {
    throw new Error('Failed to load estimate lookups.');
  }
  return response.json();
}

export async function fetchPeriodPrefill(periodId) {
  if (!periodId) return null;
  const response = await fetch(`${BASE}/estimates/period-prefill/${encodeURIComponent(periodId)}`);
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error('Failed to load period contract prefill.');
  }
  return response.json();
}

/** Empty query + businessType → every vessel of that business type (Legacy Vessel select). */
export async function searchVessels(query, { businessType } = {}) {
  const params = new URLSearchParams({ q: query });
  if (businessType != null && businessType !== '') params.set('businessType', String(businessType));
  const response = await fetch(`${BASE}/vessels/search?${params}`);
  if (!response.ok) {
    throw new Error('Failed to search vessels.');
  }
  const data = await response.json();
  return data.rows ?? [];
}

export async function fetchVesselEstimatePrefill(vesselId) {
  if (!vesselId) return null;
  const response = await fetch(
    `${BASE}/vessels/${encodeURIComponent(vesselId)}/estimate-prefill`,
  );
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error('Failed to load vessel details.');
  }
  return response.json();
}

export async function fetchPortDistance(payload) {
  const maxAttempts = 3;
  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/port-distance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || 'Failed to fetch port distance.');
      }
      return data;
    } catch (err) {
      lastError = err;
      // Vite proxy ECONNRESET / Failed to fetch usually means backend was
      // restarting (node --watch) or briefly unavailable — retry once or twice.
      const msg = String(err?.message || err || '');
      const transient = /failed to fetch|networkerror|econnreset|econnrefused|load failed/i.test(msg);
      if (!transient || attempt === maxAttempts) break;
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }

  throw lastError || new Error('Failed to fetch port distance.');
}

/** Seametrix-backed port search (PHP getportapi.php). */
export async function searchEstimatePorts(query) {
  const params = new URLSearchParams({ q: query || '' });
  const response = await fetch(`${BASE}/ports/search?${params}`);
  if (!response.ok) {
    throw new Error('Failed to search ports.');
  }
  const data = await response.json();
  return Array.isArray(data) ? data : (data.rows ?? []);
}

export async function fetchCanalOrcRates(payload) {
  const response = await fetch(`${BASE}/canal-orc-rates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Failed to load canal ORC rates.');
  }
  return data;
}

export async function createEstimateDetail(payload, files = []) {
  const body = new FormData();
  body.append('payload', JSON.stringify(payload));
  for (const file of files) {
    body.append('attach_file', file);
  }
  const response = await fetch(`${BASE}/estimates`, {
    method: 'POST',
    body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Failed to create estimate.');
  }
  return data;
}

/** PHP options.php?id=149 — returns true when voyage/TC number already exists. */
export async function checkVoyageNoExists(voyageNo, {
  excludeId,
  excludeComId,
  estimateNo,
  allowSameVoyage = false,
} = {}) {
  const params = new URLSearchParams({ vno: String(voyageNo || '') });
  if (excludeId != null && excludeId !== '') {
    params.set('excludeId', String(excludeId));
  }
  if (excludeComId != null && excludeComId !== '') {
    params.set('excludeComId', String(excludeComId));
  }
  if (estimateNo != null && estimateNo !== '') {
    params.set('estimateNo', String(estimateNo));
  }
  if (allowSameVoyage) {
    params.set('allowSameVoyage', '1');
  }
  const response = await fetch(`${BASE}/estimates/voyage-exists?${params}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Failed to check voyage number.');
  }
  return Boolean(data.exists);
}

/** Next EstN for a voyage (used by replicate). */
export async function fetchNextEstimateNo(voyageNo) {
  const params = new URLSearchParams({ vno: String(voyageNo || '') });
  const response = await fetch(`${BASE}/estimates/next-estimate-no?${params}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Failed to resolve next estimate number.');
  }
  return Number(data.estimateNo) > 0 ? Number(data.estimateNo) : 1;
}

export async function updateEstimateDetail(id, payload, files = [], { variant } = {}) {
  const body = new FormData();
  body.append('payload', JSON.stringify(payload));
  for (const file of files) {
    body.append('attach_file', file);
  }
  const query = variant === 'vc-in' ? '?variant=vc-in' : '';
  const response = await fetch(`${BASE}/estimates/${encodeURIComponent(id)}${query}`, {
    method: 'PUT',
    body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Failed to update estimate.');
  }
  return data;
}
