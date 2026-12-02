export async function api(path, body, signal) {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Server returned an invalid JSON response (${response.status})`);
  }

  if (!response.ok || !payload.ok) {
    const failure = new Error(payload.error || `Request failed (${response.status})`);
    if (payload.response_base64 !== undefined) { failure.responseBase64 = payload.response_base64; failure.responseBytes = payload.response_bytes; }
    throw failure;
  }

  return payload.data;
}

export async function uploadApi(path, formData, signal) {
  const response = await fetch(path, { method: 'POST', body: formData, signal });
  let payload;
  try { payload = await response.json(); }
  catch { throw new Error(`Server returned an invalid upload response (${response.status})`); }
  if (!response.ok || !payload.ok) throw new Error(payload.error || `Upload failed (${response.status})`);
  return payload.data;
}

export function readDefaultConnection() {
  const value = (name) => document.querySelector(`meta[name="${name}"]`)?.content ?? '';
  return {
    host: value('mtp-client-host') || '149.154.167.51',
    port: Number(value('mtp-client-port')) || 443,
    dc: Number(value('mtp-client-dc')) || 2,
    pfs: true,
    initialize: true,
  };
}

export function readDefaultMediaConnection() {
  const value = (name) => document.querySelector(`meta[name="${name}"]`)?.content ?? '';
  return {
    genericHost: value('mtp-client-storm-generic-host') || value('mtp-client-host') || '149.154.167.51',
    genericPort: Number(value('mtp-client-storm-generic-port')) || Number(value('mtp-client-port')) || 443,
    host: value('mtp-client-media-host') || value('mtp-client-host') || '149.154.167.51',
    port: Number(value('mtp-client-media-port')) || Number(value('mtp-client-port')) || 443,
    dc: Number(value('mtp-client-media-dc')) || Number(value('mtp-client-dc')) || 2,
  };
}
