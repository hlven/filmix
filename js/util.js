// Pure helpers: no DOM, no network. Tested by tests/util.test.js.

/** Seconds -> "37:12" or "1:05:09". Negative / invalid -> "0:00". */
export function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Minutes -> "2 год 46 хв", "45 хв", "2 год". */
export function formatRuntime(min) {
  if (!Number.isFinite(min) || min <= 0) return '';
  min = Math.max(1, Math.round(min));
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h && m) return `${h} год ${m} хв`;
  return h ? `${h} год` : `${m} хв`;
}

/** Ukrainian plural: plural(5, ['серія','серії','серій']) -> 'серій'. */
export function plural(n, forms) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}

/** Bytes -> "3,1 ГБ". */
export function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '—';
  const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  const v = i === 0 ? String(Math.round(n)) : n.toFixed(n < 10 ? 1 : 0);
  return `${v.replace('.', ',')} ${units[i]}`;
}

/**
 * Search normalisation: lower case, apostrophes dropped, diacritics folded
 * (so "ї" matches "і", "é" matches "e"), everything else non-alphanumeric -> space.
 */
export function normalize(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/['’ʼ`´"«»]/g, '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** «мультик», «мультфільми», «мультсеріал»… mean the Анімація genre. */
const CARTOON = /^мульт/;

/**
 * True when every query word is in the title, original title, year, genres, cast or directors.
 * A word like «мультик» matches the Анімація genre.
 */
export function matchesQuery(item, query) {
  const q = normalize(query);
  if (!q) return false;
  const list = (v) => (Array.isArray(v) ? v.join(' ') : '');
  const hay = normalize(`${item.title ?? ''} ${item.original_title ?? ''} ${item.year ?? ''} ${list(item.genres)} ${list(item.cast)} ${list(item.directors)}`);
  return q.split(' ').every((w) => hay.includes(CARTOON.test(w) ? 'анімац' : w) || (CARTOON.test(w) && hay.includes(w)));
}

/** Filter + rank: title-prefix matches first, then the rest in catalog order. */
export function searchItems(items, query) {
  const q = normalize(query);
  if (!q) return [];
  const hits = items.filter((it) => matchesQuery(it, q));
  const score = (it) => (normalize(it.title).startsWith(q) || normalize(it.original_title).startsWith(q) ? 0 : 1);
  return hits
    .map((it, i) => ({ it, i, s: score(it) }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.it);
}

/** Below this many seconds there is no place worth keeping. */
export const RESUME_MIN_S = 5;

/** Server rule (usability round): the last min(180 s, max(20 s, 7 %)) counts as watched. */
export function isFinished(position, duration) {
  if (!(duration > 0)) return false;
  return position >= duration - Math.min(180, Math.max(20, 0.07 * duration));
}

/** Should the player / title page offer "Продовжити з ..."? */
export function canResume(p) {
  return !!p && !p.finished && Number(p.position_s) > RESUME_MIN_S &&
    !isFinished(Number(p.position_s), Number(p.duration_s));
}

/** Progress fraction 0..1 for a bar; finished -> 1. */
export function progressFraction(p) {
  if (!p) return 0;
  if (p.finished) return 1;
  const d = Number(p.duration_s);
  if (!(d > 0)) return 0;
  return Math.min(1, Math.max(0, Number(p.position_s) / d));
}

/**
 * "Продовжити перегляд" row: one entry per item (its newest progress), only
 * resumable ones, newest first, joined with catalog items the profile can see.
 */
export function continueWatching(progressItems, catalogItems, limit = 20) {
  const byId = new Map(catalogItems.map((it) => [it.id, it]));
  const sorted = [...progressItems].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  const seen = new Set();
  const out = [];
  for (const p of sorted) {
    if (seen.has(p.item_id)) continue;
    seen.add(p.item_id);
    const item = byId.get(p.item_id);
    if (!item || !canResume(p)) continue;
    out.push({ item, progress: p });
    if (out.length >= limit) break;
  }
  return out;
}

/** Episode label "С1 Е3". */
export function episodeLabel(ep) {
  return ep ? `С${ep.season} Е${ep.episode}` : '';
}

/**
 * What the series "play" button should start: the newest resumable episode,
 * else the episode after the newest finished one, else the first.
 * Returns {episode, progress|null, mode: 'resume'|'next'|'start'} or null.
 */
export function seriesNextUp(episodes, progress) {
  if (!episodes?.length) return null;
  const mine = (progress || []).filter((p) => p.episode_id)
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  const latest = mine[0];
  if (latest) {
    const idx = episodes.findIndex((e) => e.id === latest.episode_id);
    if (idx >= 0) {
      if (canResume(latest)) return { episode: episodes[idx], progress: latest, mode: 'resume' };
      if (latest.finished || isFinished(latest.position_s, latest.duration_s)) {
        if (idx + 1 < episodes.length) return { episode: episodes[idx + 1], progress: null, mode: 'next' };
      }
      return { episode: episodes[idx], progress: null, mode: 'start' };
    }
  }
  return { episode: episodes[0], progress: null, mode: 'start' };
}

/** Top genres by count, ties by first appearance. */
export function topGenres(items, n = 4, minCount = 2) {
  const counts = new Map();
  for (const it of items) for (const g of it.genres || []) counts.set(g, (counts.get(g) || 0) + 1);
  return [...counts.entries()].filter(([, c]) => c >= minCount)
    .sort((a, b) => b[1] - a[1]).slice(0, n).map(([g]) => g);
}

/** Stable small hash for placeholder poster colours. */
export function hashString(s) {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Append a query param to a URL that may already have a query string. */
export function withParam(url, key, value) {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

/** Admin DELETE path for a whole title, or for one episode of a series (SPEC 4.4). */
export function adminDeletePath(itemId, episodeId) {
  const p = `/api/admin/items/${encodeURIComponent(itemId)}`;
  return episodeId ? `${p}?episode_id=${encodeURIComponent(episodeId)}` : p;
}