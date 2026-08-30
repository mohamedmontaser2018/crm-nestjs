const BASE_URL = '/api';

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const message = (data && (data.message || data.error)) || `Request failed (${res.status})`;
    const err = new Error(Array.isArray(message) ? message.join(', ') : message);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  register: (payload) => request('/auth/register', { method: 'POST', body: payload }),
  login: (payload) => request('/auth/login', { method: 'POST', body: payload }),

  listContacts: (token) => request('/contacts', { token }),
  createContact: (token, payload) => request('/contacts', { method: 'POST', body: payload, token }),

  listDeals: (token) => request('/deals', { token }),
  createDeal: (token, payload) => request('/deals', { method: 'POST', body: payload, token }),
  transitionDeal: (token, id, stage) =>
    request(`/deals/${id}/transition`, { method: 'POST', body: { stage }, token }),

  dashboardSummary: (token) => request('/dashboard/summary', { token }),
};
