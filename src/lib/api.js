import { supabase } from './supabase';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

async function getValidAccessToken(forceRefresh = false) {
  try {
    if (forceRefresh) {
      const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
      if (!refreshErr && refreshed?.session?.access_token) {
        return refreshed.session.access_token;
      }
      return null;
    }

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;

    // Refresh proactively if expired or within 60 seconds of expiry
    const expiresAtMs = session.expires_at ? session.expires_at * 1000 : 0;
    if (!session.access_token || (expiresAtMs && expiresAtMs <= Date.now() + 60_000)) {
      const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
      if (!refreshErr && refreshed?.session?.access_token) {
        return refreshed.session.access_token;
      }
    }

    return session.access_token || null;
  } catch (err) {
    console.warn('Could not read or refresh session token for API call:', err);
    return null;
  }
}

async function request(endpoint, options = {}, hasRetriedAuth = false) {
  const url = `${API_BASE_URL}${endpoint}`;
  const token = await getValidAccessToken(hasRetriedAuth);

  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  const response = await fetch(url, {
    ...options,
    headers
  });

  // If backend rejects an expired token with 401, attempt one transparent session refresh & retry
  if (response.status === 401 && !hasRetriedAuth) {
    const freshToken = await getValidAccessToken(true);
    if (freshToken && freshToken !== token) {
      return request(endpoint, options, true);
    }
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(data.error || data.message || `Request failed with status ${response.status}`);
    error.status = response.status;
    error.response = data;
    throw error;
  }

  return data;
}

export const api = {
  get: (endpoint) => request(endpoint, { method: 'GET' }),
  post: (endpoint, body) => request(endpoint, { method: 'POST', body: JSON.stringify(body) }),
  patch: (endpoint, body) => request(endpoint, { method: 'PATCH', body: JSON.stringify(body) }),
  put: (endpoint, body) => request(endpoint, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (endpoint) => request(endpoint, { method: 'DELETE' })
};
