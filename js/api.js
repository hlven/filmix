// Backend client: base URL, session token, media token, JSON calls.
import { resolveBackend } from './discovery.js';
import { withParam } from './util.js';
import { offlineDecision } from './rules.js';

const K_TOKEN = 'fx_token';
const K_MT = 'fx_mt';
const K_DEVICE = 'fx_device'; // SPEC-v2.3 1: long-lived device token of this browser / install
const MT_MIN_LEFT_MS = 60 * 60 * 1000;

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

export const storage = {
  getItem: ls.get, setItem: ls.set, removeItem: ls.del,
};

export class ApiError extends Error {
  constructor(status, code, data) {
    super(code || `http_${status}`);
    this.status = status;
    this.code = code;
    this.data = data || {};
  }
}

const state = {
  base: null,
  mt: null, // {mt, expires_at}
  mtPromise: null,
  onUnauthorized: () => {},
  onOffline: () => {},
  onNetworkToast: () => {},
};

export function setHandlers({ onUnauthorized, onOffline, onNetworkToast }) {
  if (onUnauthorized) state.onUnauthorized = onUnauthorized;
  if (onOffline) state.onOffline = onOffline;
  if (onNetworkToast) state.onNetworkToast = onNetworkToast;
}

/** One 4 s /api/health check of the current server. */
async function healthy() {
  if (!state.base) return false;
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = setTimeout(() => ctl?.abort(), 4000);
  try { const r = await fetch(`${state.base}/api/health`, { cache: 'no-store', signal: ctl?.signal }); return r.ok; } catch { return false; } finally { clearTimeout(t); }
}

export const getBase = () => state.base;
export const getToken = () => ls.get(K_TOKEN);
export const hasToken = () => !!ls.get(K_TOKEN);

export function setToken(t) {
  ls.set(K_TOKEN, t);
  state.mt = null;
  ls.del(K_MT);
}

export function clearToken() {
  ls.del(K_TOKEN);
  ls.del(K_MT);
  state.mt = null;
}

export const getDevice = () => ls.get(K_DEVICE);
export const hasDevice = () => !!ls.get(K_DEVICE);
export function setDevice(t) { if (t) ls.set(K_DEVICE, t); }
export function clearDevice() { ls.del(K_DEVICE); }

export async function discover() {
  state.base = await resolveBackend({
    fetch: (u, i) => fetch(u, i),
    storage,
    pageUrl: location.href,
  });
  return state.base;
}

/**
 * JSON request. 401 -> token cleared and onUnauthorized(); network failure -> ApiError(0,'network')
 * and onOffline() (unless opts.quiet).
 */
export async function api(path, { method = 'GET', body, keepalive = false, quiet = false, auth = true, device = false } = {}) {
  if (!state.base) throw new ApiError(0, 'network');
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const tok = getToken();
  if (auth && tok) headers.Authorization = `Bearer ${tok}`;
  const dev = device ? getDevice() : null;
  if (dev) headers['X-Filmix-Device'] = dev;
  let r;
  try {
    r = await fetch(state.base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive,
      cache: 'no-store',
    });
  } catch (e) {
    // v2.4 (audit fix 6): a failed tap is a toast and the control rolls back; a failed page load
    // is the offline screen only when the server's health check fails too.
    if (!quiet) {
      const during = method === 'GET' ? 'load' : 'action';
      const healthOk = during === 'load' ? await healthy() : true;
      const what = offlineDecision({ during, healthOk });
      if (what === 'offline') state.onOffline();
      else if (what === 'toast') state.onNetworkToast();
    }
    throw new ApiError(0, 'network');
  }
  let data = null;
  const text = await r.text().catch(() => '');
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  // A wrong PIN or password is not a dead session: only other 401s sign this device's user out.
  if (r.status === 401 && auth && path !== '/api/login' && data?.error !== 'bad_pin' && data?.error !== 'bad_password') {
    clearToken();
    if (!quiet) state.onUnauthorized();
    throw new ApiError(401, 'unauthorized', data);
  }
  if (!r.ok) throw new ApiError(r.status, data?.error, data);
  return data;
}

function mtFresh(m) {
  return m && m.mt && Date.parse(m.expires_at) - Date.now() > MT_MIN_LEFT_MS;
}

/** Media token, refreshed when less than 1 h is left. */
export async function mediaToken(force = false) {
  if (!force) {
    if (mtFresh(state.mt)) return state.mt.mt;
    try {
      const saved = JSON.parse(ls.get(K_MT) || 'null');
      if (mtFresh(saved)) { state.mt = saved; return saved.mt; }
    } catch { /* ignore */ }
  }
  if (!state.mtPromise) {
    state.mtPromise = api('/api/media-token')
      .then((m) => { state.mt = m; ls.set(K_MT, JSON.stringify(m)); return m.mt; })
      .finally(() => { state.mtPromise = null; });
  }
  return state.mtPromise;
}

/** Absolute media URL for a server path like /media/<id>/poster.jpg (needs a current media token). */
export function mediaUrl(path) {
  if (!path || !state.base) return null;
  const abs = /^https?:/i.test(path) ? path : state.base + path;
  return state.mt?.mt ? withParam(abs, 'mt', state.mt.mt) : abs;
}

/** Best-effort logout (this device, or all=true for every device); the local token is dropped either way. */
export async function logout(all = false) {
  try { await api(all ? '/api/logout-all' : '/api/logout', { method: 'POST', quiet: true }); } catch { /* ignore */ }
  clearToken();
}
