// Session-scoped caches of server state. Views read through these.
import { api, mediaToken } from './api.js';

const cache = { me: null, catalog: null, prefs: null, watch: null, cont: null, hist: null };

export function resetStore() {
  for (const k of Object.keys(cache)) cache[k] = null;
  cache.discover = undefined;
  cache.discoverKnown = false;
  cache.online = undefined;
  cache.onlineKnown = false;
  cache.onlineHome = null;
}

// The temporary password typed at login, kept in memory only, so the set-new-password screen
// does not ask for it again. Gone on reload (then that screen asks for it).
let tempPassword = '';
export function rememberTempPassword(p) { tempPassword = p || ''; }
/** Read without clearing: the screen may render again after a redirect. */
export function peekTempPassword() { return tempPassword; }
/** Forget it once the new password is saved (or on logout). */
export function clearTempPassword() { tempPassword = ''; }

/** {user, requests_unread} of this session (SPEC-v2 2). */
export async function getMe(force = false) {
  if (!cache.me || force) cache.me = await api('/api/me');
  return cache.me;
}
export const peekMe = () => cache.me;
export function setUser(user) { cache.me = { user }; }

export async function getCatalog(force = false) {
  if (!cache.catalog || force) {
    await mediaToken().catch(() => null); // posters need ?mt=
    const r = await api('/api/catalog');
    cache.catalog = r.items || [];
  }
  return cache.catalog;
}
export const peekCatalog = () => cache.catalog;
export function invalidateCatalog() { cache.catalog = null; }

/** "Продовжити перегляд" rows (HistoryEntry + next). */
export async function getContinue(force = false) {
  if (!cache.cont || force) cache.cont = (await api('/api/continue')).items || [];
  return cache.cont;
}

/** Newest 100 history rows: enough for card labels and the history page's first screen. */
export async function getHistory(force = false) {
  if (!cache.hist || force) {
    const r = await api('/api/history?limit=100');
    cache.hist = { items: r.items || [], total: r.total || 0 };
  }
  return cache.hist;
}

export function invalidateProgress() { cache.cont = null; cache.hist = null; }

/** Watchlist items, newest first. */
export async function getWatchlist(force = false) {
  if (!cache.watch || force) cache.watch = (await api('/api/watchlist')).items || [];
  return cache.watch;
}

/** Add or remove a title; returns the new state. The local list follows at once. */
export async function setInWatchlist(item, on) {
  await api(`/api/watchlist/${encodeURIComponent(item.id)}`, { method: on ? 'PUT' : 'DELETE' });
  if (cache.watch) {
    cache.watch = cache.watch.filter((x) => x.id !== item.id);
    if (on) cache.watch.unshift({ ...item, added_at: new Date().toISOString() });
  }
  return on;
}

/**
 * «Відкрити» rows, or null when the server has no TMDB token (404) or, for a kids account, no rows.
 * Asked once per session; a network or 503 failure is not remembered.
 */
export async function getDiscoverHome() {
  if (cache.discover !== undefined && cache.discover !== null) return cache.discover.rows;
  if (cache.discover === null && cache.discoverKnown) return null;
  try {
    const r = await api('/api/discover/home', { quiet: true });
    const rows = (r?.rows || []).filter((x) => x.items?.length);
    cache.discover = rows.length ? { rows } : null;
  } catch (e) {
    if (e.status !== 404 && e.status !== 403) return null;
    cache.discover = null;
  }
  cache.discoverKnown = true;
  return cache.discover ? cache.discover.rows : null;
}
export const discoverKnownOn = () => !!cache.discover;

/** Online proxied Ukrainian cinema availability (cached once per session). */
export async function getOnlineStatus(force = false) {
  if (!force && cache.onlineKnown) return cache.online;
  try {
    const r = await api('/api/online/status', { quiet: true });
    cache.online = r?.enabled ? r : null;
    cache.onlineKnown = true;
  } catch (e) {
    if (e.status === 404 || e.status === 403) {
      cache.online = null;
      cache.onlineKnown = true;
    }
    return null;
  }
  return cache.online;
}
export const onlineKnownOn = () => !!cache.online;

/** Cached unified online home payload (hero + unified rows). */
export async function getOnlineHome(force = false) {
  if (!force && cache.onlineHome && Date.now() - cache.onlineHome.at < 5 * 60_000) {
    return cache.onlineHome.data;
  }
  await mediaToken().catch(() => null);
  const data = await api('/api/online/home', { quiet: true });
  cache.onlineHome = { at: Date.now(), data };
  return data;
}
export function invalidateOnlineHome() { cache.onlineHome = null; }

export async function getPrefs() {
  if (!cache.prefs) {
    try { cache.prefs = (await api('/api/prefs')) || {}; } catch { cache.prefs = {}; }
  }
  return cache.prefs;
}

/** Save prefs fields. Only the given fields are sent (the server merges). */
export async function savePrefs(patch) {
  cache.prefs = { audio_lang: 'uk', sub_lang: 'off', ...(cache.prefs || {}), ...patch };
  try { cache.prefs = (await api('/api/prefs', { method: 'PUT', body: patch, quiet: true })) || cache.prefs; } catch { /* keep local */ }
  return cache.prefs;
}
