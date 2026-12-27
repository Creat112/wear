// Shared API client with short-lived access-token handling and cross-host support.
const getConfig = () => window.SAVX_CONFIG || {};
export const API_ORIGIN = (getConfig().API_ORIGIN || '').replace(/\/+$/, '');
export const API_BASE = `${API_ORIGIN}/api`;
export const ASSET_ORIGIN = (getConfig().ASSET_ORIGIN || API_ORIGIN || '').replace(/\/+$/, '');

export const resolveAssetUrl = (path) => {
    if (!path) return '';
    if (/^(https?:|data:|blob:)/i.test(path)) return path;
    const normalized = path.startsWith('/') ? path : `/${path}`;
    return ASSET_ORIGIN ? `${ASSET_ORIGIN}${normalized}` : normalized.slice(1);
};

const ACCESS_TOKEN_KEY = 'accessToken';
let refreshPromise = null;

export const getAccessToken = () => sessionStorage.getItem(ACCESS_TOKEN_KEY);

export const setAccessToken = (token) => {
    if (token) {
        sessionStorage.setItem(ACCESS_TOKEN_KEY, token);
    } else {
        sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    }
};

export const clearAuthStorage = () => {
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem('currentUser');
    sessionStorage.removeItem('currentUser');
};

const updateStoredUser = (user) => {
    if (!user) return;
    const storage = localStorage.getItem('currentUser') ? localStorage : sessionStorage;
    storage.setItem('currentUser', JSON.stringify(user));
};

// The refresh token is an HttpOnly cookie, so JavaScript never reads it.
export const refreshAccessToken = async () => {
    if (refreshPromise) return refreshPromise;

    refreshPromise = (async () => {
        try {
            const response = await fetch(`${API_BASE}/auth/refresh`, {
                method: 'POST',
                credentials: 'include'
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok || !result.accessToken) {
                setAccessToken(null);
                return null;
            }
            setAccessToken(result.accessToken);
            updateStoredUser(result.user);
            return result;
        } catch (error) {
            setAccessToken(null);
            return null;
        } finally {
            refreshPromise = null;
        }
    })();

    return refreshPromise;
};

const request = async (endpoint, { method = 'GET', data, retry = true, signal, headers: extraHeaders = {} } = {}) => {
    const headers = { ...extraHeaders };
    const token = getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (data !== undefined) headers['Content-Type'] = 'application/json';

    const response = await fetch(`${API_BASE}${endpoint}`, {
        method,
        headers,
        credentials: 'include',
        body: data === undefined ? undefined : JSON.stringify(data),
        signal
    });
    const result = await response.json().catch(() => ({}));

    if (
        response.status === 401 &&
        retry &&
        !endpoint.startsWith('/auth/')
    ) {
        const refreshed = await refreshAccessToken();
        if (refreshed) {
            return request(endpoint, { method, data, retry: false, signal, headers: extraHeaders });
        }
    }

    if (!response.ok) {
        const error = new Error(result.error || `API Error: ${response.statusText}`);
        error.status = response.status;
        throw error;
    }
    return result;
};

export const api = {
    get: (endpoint, options = {}) => request(endpoint, options),
    post: (endpoint, data, options = {}) => request(endpoint, { ...options, method: 'POST', data }),
    put: (endpoint, data) => request(endpoint, { method: 'PUT', data }),
    delete: endpoint => request(endpoint, { method: 'DELETE' })
};