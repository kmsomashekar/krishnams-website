// JSON calls that report the server's own error message.
export async function api(path, options = {}) {
  const response = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) throw new Error(body?.error?.message || 'Request failed');
  return body.data;
}

export const post = (path, payload) => api(path, { method: 'POST', body: JSON.stringify(payload) });
