// Session-scoped caches of server state. Views read through these.
import { api, mediaToken } from './api.js';

const cache = { me: null, catalog: null, progress: null, prefs: null };

export function resetStore() {
  cache.me = cache.catalog = cache.progress = cache.prefs = null;
}

export async function getMe(force = false) {
  if (!cache.me || force) cache.me = await api('/api/me');
  return cache.me;
}
export const peekMe = () => cache.me;
export function setMe(me) { cache.me = me; }

export async function getCatalog(force = false) {
  if (!cache.catalog || force) {
    await mediaToken().catch(() => null); // posters need ?mt=
    const r = await api('/api/catalog');
    cache.catalog = r.items || [];
  }
  return cache.catalog;
}
export const peekCatalog = () => cache.catalog;

export async function getProgress(force = false) {
  if (!cache.progress || force) {
    try {
      const r = await api('/api/progress');
      cache.progress = r.items || [];
    } catch (e) {
      if (e.code === 'no_profile') return [];
      throw e;
    }
  }
  return cache.progress;
}
export function invalidateProgress() { cache.progress = null; }

export async function getPrefs() {
  if (!cache.prefs) {
    try { cache.prefs = (await api('/api/prefs')) || {}; } catch { cache.prefs = {}; }
  }
  return cache.prefs;
}

export async function savePrefs(patch) {
  const next = { audio_lang: 'uk', sub_lang: 'off', ...(cache.prefs || {}), ...patch };
  cache.prefs = next;
  try { cache.prefs = (await api('/api/prefs', { method: 'PUT', body: { audio_lang: next.audio_lang, sub_lang: next.sub_lang }, quiet: true })) || next; } catch { /* keep local */ }
  return cache.prefs;
}

export function invalidateCatalog() { cache.catalog = null; }
