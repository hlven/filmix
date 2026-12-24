// Backend discovery per SPEC 2 as changed by SPEC 1.1 (pure apart from injected fetch/storage).
// Tested by tests/discovery.test.js with a mocked fetch.
import { STABLE_BACKENDS } from './config.js';

export const RAW_POINTER = 'https://raw.githubusercontent.com/hlven/filmix-url/pointer/url.json';
export const API_POINTER = 'https://api.github.com/repos/hlven/filmix-url/contents/url.json?ref=pointer';
export const HEALTH_TIMEOUT_MS = 4000;
const POINTER_TIMEOUT_MS = 6000;

export const K_API = 'fx_api';
export const K_OVERRIDE = 'fx_api_override';

/** "https://x.y/" -> "https://x.y"; anything that is not http(s) -> null. */
export function cleanBase(url) {
  if (typeof url !== 'string') return null;
  const u = url.trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(u) ? u : null;
}

const LAN_HOST = /^(?:localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|[a-z0-9-]+(?:\.(?:local|lan|home|fritz\.box))?)$/i;

/** True when the page itself is served from localhost / 127.0.0.1 (the only place ?api= works). */
export function isDevPage(pageUrl) {
  try {
    const h = new URL(pageUrl).hostname;
    return h === 'localhost' || h === '127.0.0.1';
  } catch {
    return false;
  }
}

/** True when the page is served directly by our local LAN server (router Wi-Fi). */
export function isLanPage(pageUrl) {
  try {
    const u = new URL(pageUrl);
    return (u.protocol === 'http:' || u.protocol === 'https:') && LAN_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

const TUNNEL_HOST = /^[a-z0-9-]+\.trycloudflare\.com$/;

/**
 * A backend the production app may talk to: https, default port, no path or credentials, and the
 * host is a single-label *.trycloudflare.com name or listed in STABLE_BACKENDS. Returns the
 * normalised origin or null. Applies to url.json and localStorage values alike.
 */
export function allowedBackend(url, allow = STABLE_BACKENDS) {
  const base = cleanBase(url);
  if (!base) return null;
  let u;
  try { u = new URL(base); } catch { return null; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || u.pathname !== '/' || u.search || u.hash) return null;
  const host = u.hostname;
  if (!TUNNEL_HOST.test(host) && !allow.some((a) => String(a).toLowerCase() === host)) return null;
  return u.origin;
}

async function fetchWithTimeout(fetchFn, url, ms, init = {}) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  try {
    // The race also covers fetch implementations that ignore the abort signal.
    return await Promise.race([
      fetchFn(url, { ...init, signal: ctl?.signal }),
      new Promise((_, rej) => {
        timer = setTimeout(() => { ctl?.abort(); rej(new Error('timeout')); }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** True when {base}/api/health answers {"ok": true, "app": "filmix"}. */
export async function checkHealth(base, fetchFn, ms = HEALTH_TIMEOUT_MS) {
  try {
    const r = await fetchWithTimeout(fetchFn, `${base}/api/health`, ms, { cache: 'no-store' });
    if (!r.ok) return false;
    const j = await r.json();
    return !!j && j.ok === true && j.app === 'filmix';
  } catch {
    return false;
  }
}

/** Decode the GitHub contents API answer: {"content": base64, "encoding": "base64"}. */
export function decodeContentsApi(j) {
  if (!j || typeof j.content !== 'string') return null;
  const b64 = j.content.replace(/\s+/g, '');
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function readPointer(fetchFn, url, kind) {
  try {
    const r = await fetchWithTimeout(fetchFn, url, POINTER_TIMEOUT_MS, {
      cache: 'no-store',
      headers: kind === 'api' ? { Accept: 'application/vnd.github+json' } : undefined,
    });
    if (!r.ok) return null;
    const j = await r.json();
    const obj = kind === 'api' ? decodeContentsApi(j) : j;
    return allowedBackend(obj?.url);
  } catch {
    return null;
  }
}

/**
 * Apply the dev override from the page URL: ?api=<url> stores it, ?api= clears it.
 * Only on a page served from localhost / 127.0.0.1; anywhere else the parameter is ignored and
 * any stored override is removed. Returns true when the page URL had an api parameter.
 */
export function applyOverride(pageUrl, storage) {
  const u = new URL(pageUrl);
  const has = u.searchParams.has('api');
  if (!isDevPage(pageUrl)) {
    storage.removeItem(K_OVERRIDE);
    return has;
  }
  if (!has) return false;
  const v = cleanBase(u.searchParams.get('api') || '');
  if (v) storage.setItem(K_OVERRIDE, v);
  else storage.removeItem(K_OVERRIDE);
  return true;
}

/**
 * Resolve the backend base URL. Order: dev override (dev page only), last good (fx_api),
 * raw.githubusercontent, GitHub contents API. Each candidate must be an allowed backend
 * (allowedBackend) and pass /api/health; the override only needs to be http(s).
 * @param {{fetch:Function, storage:Storage, pageUrl:string, now?:()=>number}} o
 * @returns {Promise<string|null>}
 */
export async function resolveBackend({ fetch: fetchFn, storage, pageUrl, now = Date.now }) {
  const tried = new Set();
  const attempt = async (base) => {
    if (!base || tried.has(base)) return false;
    tried.add(base);
    return checkHealth(base, fetchFn);
  };

  if (isDevPage(pageUrl)) {
    const override = cleanBase(storage.getItem(K_OVERRIDE) || '');
    if (override && (await attempt(override))) return override;
  } else {
    storage.removeItem(K_OVERRIDE);
  }

  // LAN self-hosted mode: try same-origin backend first (zero external network lookups)
  if (isLanPage(pageUrl)) {
    const sameOrigin = cleanBase(new URL(pageUrl).origin);
    if (sameOrigin && (await attempt(sameOrigin))) return sameOrigin;
  }

  const stored = storage.getItem(K_API);
  const last = allowedBackend(stored || '');
  if (stored && !last) storage.removeItem(K_API);
  if (last && (await attempt(last))) return last;

  const pointers = [
    [`${RAW_POINTER}?ts=${now()}`, 'json'],
    [API_POINTER, 'api'],
  ];
  for (const [url, kind] of pointers) {
    const base = await readPointer(fetchFn, url, kind);
    if (base && (await attempt(base))) {
      storage.setItem(K_API, base);
      return base;
    }
  }
  return null;
}
