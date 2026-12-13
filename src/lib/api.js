import { supabase } from './supabase';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

// Single-flight promise so concurrent API calls never trigger parallel refresh_token rotations
let inFlightRefreshPromise = null;

async function refreshSessionSingleFlight() {
  if (!inFlightRefreshPromise) {
    inFlightRefreshPromise = (async () => {
      try {
        const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
        if (!refreshErr && refreshed?.session?.access_token) {
          return refreshed.session.access_token;
        }

        // If Supabase rejected the refresh token itself (400/401/403, e.g. revoked or already used),
        // clear the dead local session so AuthProvider routes the user cleanly back to Login.
        const errMsg = String(refreshErr?.message || '').toLowerCase();
        const isRevokedOrInvalid =
          !refreshed?.session?.access_token ||
          refreshErr?.status === 400 ||
          refreshErr?.status === 401 ||
          refreshErr?.status === 403 ||
          refreshErr?.name === 'AuthSessionMissingError' ||
          errMsg.includes('refresh token') ||
          errMsg.includes('invalid grant') ||
          errMsg.includes('session missing');

        if (isRevokedOrInvalid) {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        }
        return null;
      } finally {
        inFlightRefreshPromise = null;
      }
    })();
  }
  return inFlightRefreshPromise;
}

async function getValidAccessToken(forceRefresh = false) {
  try {
    if (forceRefresh) {
      return await refreshSessionSingleFlight();
    }

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;

    // Refresh proactively if expired or within 60 seconds of expiry
    const expiresAtMs = session.expires_at ? session.expires_at * 1000 : 0;
    if (!session.access_token || (expiresAtMs && expiresAtMs <= Date.now() + 60_000)) {
      const refreshedToken = await refreshSessionSingleFlight();
      if (refreshedToken) {
        return refreshedToken;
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

  if (!token) {
    const error = new Error('Unauthorized: No active authentication session.');
    error.status = 401;
    throw error;
  }

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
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

async function fetchBlob(endpoint, hasRetriedAuth = false) {
  const url = `${API_BASE_URL}${endpoint}`;
  const token = await getValidAccessToken(hasRetriedAuth);

  if (!token) {
    const error = new Error('Unauthorized: No active authentication session.');
    error.status = 401;
    throw error;
  }

  const response = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` }
  });

  if (response.status === 401 && !hasRetriedAuth) {
    const freshToken = await getValidAccessToken(true);
    if (freshToken && freshToken !== token) {
      return fetchBlob(endpoint, true);
    }
  }

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(data.error || data.message || `Failed to load document (${response.status})`);
    error.status = response.status;
    throw error;
  }

  const blob = await response.blob();
  return {
    blob,
    url: URL.createObjectURL(blob),
    isObjectUrl: true,
    contentType: response.headers.get('Content-Type') || blob.type
  };
}

export const api = {
  get: (endpoint) => request(endpoint, { method: 'GET' }),
  post: (endpoint, body) => request(endpoint, { method: 'POST', body: JSON.stringify(body) }),
  patch: (endpoint, body) => request(endpoint, { method: 'PATCH', body: JSON.stringify(body) }),
  put: (endpoint, body) => request(endpoint, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (endpoint) => request(endpoint, { method: 'DELETE' }),
  fetchBlob
};
