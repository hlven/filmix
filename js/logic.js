// v2 pure helpers: resume labels, history days, catalog filters, invite codes, embeds.
// No DOM, no network. Tested by tests/logic.test.js.
import { canResume, isFinished, formatTime, formatRuntime, formatBytes, plural } from './util.js';

const enc = encodeURIComponent;
const byNewest = (a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''));

/** "s01e03" -> "С1 Е3"; anything else -> "". */
export function epLabelFromId(id) {
  const m = /^s(\d+)e(\d+)$/i.exec(id || '');
  return m ? `С${Number(m[1])} Е${Number(m[2])}` : '';
}

/** "s01e03" -> [1, 3]; anything else -> null. */
export function epNumbers(id) {
  const m = /^s(\d+)e(\d+)$/i.exec(id || '');
  return m ? [Number(m[1]), Number(m[2])] : null;
}

const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);

/** «Сезон 1, серія 2»; «Серія 2» when the series has one season (or the season is unknown). */
export function episodeText(season, episode, singleSeason = false) {
  if (singleSeason || season === null || season === undefined || !Number.isFinite(Number(season))) return `Серія ${episode}`;
  return `Сезон ${season}, серія ${episode}`;
}

/** Same, from an episode id such as "s01e02". */
export function episodeTextFromId(id, singleSeason = false) {
  const se = epNumbers(id);
  return se ? episodeText(se[0], se[1], singleSeason) : '';
}

/** Player link; fromStart adds ?from=0 so the player does not resume. */
export function playHref(itemId, epId = null, fromStart = false) {
  return `#/play/${enc(itemId)}${epId ? `/${enc(epId)}` : ''}${fromStart ? '?from=0' : ''}`;
}

/**
 * SPEC-v2.1 2: what the primary play action of a title does and says, for the hero, cards, the
 * title page and history. `progress` is this user's rows for the title (from /api/items progress,
 * /api/history or /api/continue; a continue row with `next: true` means "start that episode").
 * `item.episodes` is optional; without it a finished episode that has no `next` row counts as the last.
 * @returns {{mode:'start'|'resume'|'next'|'again', label:string, href:string, restart:string|null,
 *   episodeId:string|null, progress:object|null}}
 */
export function resumeAction(item, progress = []) {
  const id = item.id;
  const rows = (progress || []).filter((p) => p && (!p.item_id || p.item_id === id)).sort(byNewest);
  if (item.type !== 'series') {
    const p = rows.find((x) => !x.episode_id) || null;
    if (p && canResume(p)) {
      return { mode: 'resume', label: `Продовжити з ${formatTime(p.position_s)}`, href: playHref(id), restart: playHref(id, null, true), episodeId: null, progress: p };
    }
    if (p && (p.finished || isFinished(Number(p.position_s), Number(p.duration_s)))) {
      return { mode: 'again', label: 'Дивитися ще раз', href: playHref(id, null, true), restart: null, episodeId: null, progress: p };
    }
    return { mode: 'start', label: 'Дивитися', href: playHref(id, null, true), restart: null, episodeId: null, progress: null };
  }

  const eps = Array.isArray(item.episodes) ? item.episodes : null;
  const single = eps ? new Set(eps.map((e) => e.season)).size === 1 : item.seasons_count === 1;
  const labelOf = (epId) => {
    const e = eps?.find((x) => x.id === epId);
    const se = e ? [e.season, e.episode] : epNumbers(epId);
    return se ? lower(episodeText(se[0], se[1], single)) : '';
  };
  const latest = rows.find((x) => x.episode_id) || null;
  const first = eps?.[0]?.id || null;
  if (!latest) {
    return { mode: 'start', label: 'Дивитися', href: playHref(id, first, true), restart: null, episodeId: first, progress: null };
  }
  const ep = latest.episode_id;
  if (latest.next) {
    return { mode: 'next', label: `Дивитися: ${labelOf(ep, latest)}`, href: playHref(id, ep, true), restart: null, episodeId: ep, progress: null };
  }
  if (canResume(latest)) {
    return {
      mode: 'resume', label: `Продовжити: ${labelOf(ep, latest)}, ${formatTime(latest.position_s)}`,
      href: playHref(id, ep), restart: playHref(id, ep, true), episodeId: ep, progress: latest,
    };
  }
  if (latest.finished || isFinished(Number(latest.position_s), Number(latest.duration_s))) {
    const idx = eps ? eps.findIndex((e) => e.id === ep) : -1;
    if (idx >= 0 && idx + 1 < eps.length) {
      const nx = eps[idx + 1].id;
      return { mode: 'next', label: `Дивитися: ${labelOf(nx)}`, href: playHref(id, nx, true), restart: null, episodeId: nx, progress: null };
    }
    const again = first || ep;
    return { mode: 'again', label: 'Дивитися ще раз', href: playHref(id, again, true), restart: null, episodeId: again, progress: latest };
  }
  // Started, but too little to resume: start that episode again.
  return { mode: 'start', label: `Дивитися: ${labelOf(ep, latest)}`, href: playHref(id, ep, true), restart: null, episodeId: ep, progress: null };
}

// ---------- history ----------

const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** "Сьогодні", "Вчора", "20 грудня", "20 грудня 2025" (local time). */
export function dayLabel(date, now = new Date()) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (dayKey(d) === dayKey(now)) return 'Сьогодні';
  if (dayKey(d) === dayKey(y)) return 'Вчора';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ''}`;
}

/** History entries (newest first) -> [{key, label, items}] by local day, order kept. */
export function groupByDay(entries, now = new Date()) {
  const out = [];
  let cur = null;
  for (const e of entries || []) {
    const d = new Date(e.updated_at);
    const key = Number.isNaN(d.getTime()) ? 'unknown' : dayKey(d);
    if (!cur || cur.key !== key) { cur = { key, label: key === 'unknown' ? 'Раніше' : dayLabel(d, now), items: [] }; out.push(cur); }
    cur.items.push(e);
  }
  return out;
}

/** "21:40" local time. */
export function clockTime(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "Залишилось 9 хв", "Залишилось 1 год 12 хв", "Залишилось менше хвилини". */
export function leftText(sec) {
  if (!Number.isFinite(sec) || sec < 60) return 'Залишилось менше хвилини';
  return `Залишилось ${formatRuntime(Math.floor(sec / 60))}`; // rounded down: 14:47 is «14 хв»
}

// ---------- facts ----------

const ANIM = new Set(['анімація', 'мультфільм', 'мультсеріал']);

/** Option C plain sentence: "Мультфільм 2021 року, 10 хвилин. Можна дітям." */
export function plainFacts(item) {
  const animated = (item.genres || []).some((g) => ANIM.has(String(g).toLowerCase()));
  const parts = [];
  if (item.type === 'series') {
    const n = item.episodes_count ?? item.episodes?.length ?? 0;
    parts.push(`${animated ? 'Мультсеріал' : 'Серіал'}${item.year ? ` ${item.year}\u00a0року` : ''}${n ? `, ${n}\u00a0${plural(n, ['серія', 'серії', 'серій'])}` : ''}.`);
  } else {
    const min = item.runtime_min || (item.media?.duration_s ? item.media.duration_s / 60 : 0);
    const m = min ? Math.max(1, Math.round(min)) : 0;
    parts.push(`${animated ? 'Мультфільм' : 'Фільм'}${item.year ? ` ${item.year}\u00a0року` : ''}${m ? `, ${m}\u00a0${plural(m, ['хвилина', 'хвилини', 'хвилин'])}` : ''}.`);
  }
  if (item.kids) parts.push('Можна дітям.');
  return parts.join(' ');
}

// ---------- catalog ----------

export const CATALOG_DEFAULTS = Object.freeze({ type: '', genre: '', from: null, to: null, sort: 'new' });
const TYPES = new Set(['', 'movie', 'series', 'kids']);
const SORTS = new Set(['new', 'az', 'year']);
const yearOf = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 1870 && n <= 2100 ? n : null; };

/** URLSearchParams (from the hash) -> a clean filter state; unknown values fall back to defaults. */
export function parseCatalogQuery(qs) {
  const q = qs instanceof URLSearchParams ? qs : new URLSearchParams(qs || '');
  const s = { ...CATALOG_DEFAULTS };
  if (TYPES.has(q.get('type') || '')) s.type = q.get('type') || '';
  s.genre = (q.get('genre') || '').slice(0, 50);
  s.from = yearOf(q.get('from'));
  s.to = yearOf(q.get('to'));
  if (SORTS.has(q.get('sort'))) s.sort = q.get('sort');
  return s;
}

/** State -> "#/catalog?..." keeping only non-default values. */
export function catalogHash(s) {
  const q = new URLSearchParams();
  if (s.type) q.set('type', s.type);
  if (s.genre) q.set('genre', s.genre);
  if (s.from) q.set('from', String(s.from));
  if (s.to) q.set('to', String(s.to));
  if (s.sort && s.sort !== 'new') q.set('sort', s.sort);
  const t = q.toString();
  return `#/catalog${t ? `?${t}` : ''}`;
}

/** Filter + sort catalog items. Catalog order from the server is newest first. */
export function filterCatalog(items, s = CATALOG_DEFAULTS) {
  let lo = s.from, hi = s.to;
  if (lo && hi && lo > hi) [lo, hi] = [hi, lo];
  const out = (items || []).filter((it) => {
    if (s.type === 'movie' && it.type !== 'movie') return false;
    if (s.type === 'series' && it.type !== 'series') return false;
    if (s.type === 'kids' && !it.kids) return false;
    if (s.genre && !(it.genres || []).includes(s.genre)) return false;
    if ((lo || hi) && !Number.isFinite(Number(it.year))) return false;
    if (lo && Number(it.year) < lo) return false;
    if (hi && Number(it.year) > hi) return false;
    return true;
  });
  if (s.sort === 'az') out.sort((a, b) => String(a.title).localeCompare(String(b.title), 'uk'));
  else if (s.sort === 'year') out.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0) || String(a.title).localeCompare(String(b.title), 'uk'));
  else out.sort((a, b) => String(b.added_at || '').localeCompare(String(a.added_at || '')));
  return out;
}

/** Genres sorted by count then name, for the filter. */
export function genreList(items) {
  const n = new Map();
  for (const it of items || []) for (const g of it.genres || []) n.set(g, (n.get(g) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'uk')).map(([g]) => g);
}

// ---------- invite ----------

/** Normalised invite code or null: letters, digits, '-' and spaces, 4..64 chars. */
export function cleanInviteCode(raw) {
  let s = String(raw ?? '');
  try { s = decodeURIComponent(s); } catch { /* keep raw */ }
  s = s.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9 -]{2,62}[A-Za-z0-9]$/.test(s)) return null;
  return s;
}

/** "#join=<code>" (v2 link) or "#k=<code>" (v1 link) -> code; anything else -> null. */
export function parseInviteHash(hash) {
  const m = /^#(?:join|k)=([^&]*)$/.exec(String(hash || ''));
  return m ? cleanInviteCode(m[1]) : null;
}

// ---------- embeds (SPEC-v2.1 3 and 4) ----------

const YT_KEY = /^[A-Za-z0-9_-]{11}$/;
const YT_CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;

/** Trailer object or key -> youtube-nocookie embed URL, or null when it is not a valid key. */
export function trailerEmbedUrl(trailer) {
  const key = typeof trailer === 'string' ? trailer : (trailer && (!trailer.site || trailer.site === 'youtube') ? trailer.key : null);
  if (!YT_KEY.test(String(key || ''))) return null;
  return `https://www.youtube-nocookie.com/embed/${key}?autoplay=1&rel=0&playsinline=1&hl=uk&cc_lang_pref=uk`;
}

/**
 * Attributes of every YouTube iframe (trailer, TV). Security review L3: sandboxed so the frame
 * cannot navigate FILMIX itself; popups may leave the sandbox (YouTube links open normally).
 * The page is no-referrer, but YouTube embeds refuse to play without a referrer.
 */
export function embedFrameAttrs(title) {
  return {
    title,
    sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox',
    allow: 'autoplay; fullscreen; picture-in-picture; encrypted-media',
    allowfullscreen: true,
    referrerpolicy: 'strict-origin-when-cross-origin',
  };
}

/** Live stream embed of a YouTube channel, or null. */
export function liveEmbedUrl(channelId) {
  if (!YT_CHANNEL.test(String(channelId || ''))) return null;
  return `https://www.youtube-nocookie.com/embed/live_stream?channel=${channelId}&autoplay=1&playsinline=1&hl=uk`;
}

/** The channel's live page on youtube.com (channels with several live streams at once), or null. */
export function liveYoutubeUrl(channelId) {
  if (!YT_CHANNEL.test(String(channelId || ''))) return null;
  return `https://www.youtube.com/channel/${channelId}/live`;
}

/** How a TV tile acts: 'off' (not on air), 'youtube' (open outside FILMIX) or 'embed' (our frame). */
export function tvMode(ch) {
  if (ch?.offline) return 'off';
  return ch?.watch === 'youtube' ? 'youtube' : 'embed';
}

// ---------- subtitles (SPEC-v2 4) ----------

const SUB_LANGS = new Set(['uk', 'en']);
const langOf = (l) => String(l || '').toLowerCase().split(/[-_]/)[0];
export const isShownSubLang = (lang) => SUB_LANGS.has(langOf(lang));

/** Keep only uk and en subtitle tracks (order kept). */
export function shownSubs(list) {
  return (list || []).filter((t) => isShownSubLang(t?.lang));
}

// ---------- v2.2: words, ratings, credits ----------

/** A «next episode» card: «Наступна серія · 22 хв» (a length, never a bare clock time). */
export function nextEpisodeText(durationS) {
  const d = Number(durationS);
  return d >= 30 ? `Наступна серія · ${formatRuntime(d / 60)}` : 'Наступна серія';
}

const LICENCE_TAIL = /\s*Blender Foundation, CC BY\.?\s*$/;
/**
 * Overview for display. shortcut: the Blender licence sentence is cut on display until the
 * library data is cleaned (the credit now has its own `credit` field); drop this when it is.
 */
export function cleanOverview(text) {
  return String(text ?? '').replace(LICENCE_TAIL, '').trim();
}

/** «7,4» from {value, votes} (shown only with 20+ votes) or a plain number; else null. */
export function ratingText(r) {
  let v = r;
  if (r && typeof r === 'object') {
    if (!(Number(r.votes) >= 20)) return null;
    v = r.value;
  }
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 10) return null;
  return (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
}

const AGES = new Set(['0+', '6+', '12+', '16+', '18+']);
export const ageBadge = (a) => (AGES.has(a) ? a : null);

/** Library titles sharing genres with `item`: most shared genres first, then newest. */
export function similarTitles(item, catalog, limit = 12) {
  const mine = new Set(item?.genres || []);
  if (!mine.size) return [];
  return (catalog || [])
    .filter((c) => c.id !== item.id)
    .map((c) => ({ c, n: (c.genres || []).filter((g) => mine.has(g)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || String(b.c.added_at || '').localeCompare(String(a.c.added_at || '')))
    .slice(0, limit)
    .map((x) => x.c);
}

/** Disk figures in plain words for Керування, with one warning when something needs attention. */
export function diskSummary(s) {
  const lib = s.library_bytes || 0, cap = s.library_cap_bytes || 0, free = s.disk_free_bytes || 0, min = s.min_free_bytes || 0;
  const lines = [
    `Фільми займають ${formatBytes(lib)} із ${formatBytes(cap)}, які їм дозволено.`,
    `На сервері вільно ${formatBytes(free)}.`,
  ];
  if (s.incoming_bytes) lines.push(`Ще завантажується ${formatBytes(s.incoming_bytes)}.`);
  let warning = null;
  if (cap && lib > cap) warning = `Фільми займають більше, ніж дозволено (${formatBytes(lib)} із ${formatBytes(cap)}). Нові фільми не додадуться, поки ви не видалите старі.`;
  else if (min && free < min * 1.2) warning = `На сервері майже не залишилось місця: вільно ${formatBytes(free)}, а має бути щонайменше ${formatBytes(min)}. Видаліть щось непотрібне.`;
  return { lines, warning };
}

const REQ_TABS = { new: 'Нові', added: 'Додані', declined: 'Відхилені' };
/** Toast after an admin saves a request: say which tab it moved to. */
export function requestMovedText(status, filter) {
  return filter && status !== filter && REQ_TABS[status] ? `Збережено. Прохання тепер у вкладці «${REQ_TABS[status]}».` : 'Збережено.';
}

/** Letter on a TV tile: a leading number stays whole («24»), else the first letter. */
export function tvMark(name) {
  const s = String(name || '').trim();
  const m = /^\d+/.exec(s);
  return m ? m[0] : [...s][0] || '';
}

/** Kids accounts do not see ТБ at all (news is not for children). */
export const canSeeTv = (user) => !user?.kids;

/** Security L4: an invite code from the address bar is kept only when nobody is signed in. */
export function inviteToKeep(hash, signedIn) {
  return signedIn ? null : parseInviteHash(hash);
}

/** «Відкрити» link for a DiscoverItem: our own title page when it is in the library. */
export function discoverHref(d) {
  if (d?.in_library_id) return `#/title/${enc(d.in_library_id)}`;
  if (!d || !['movie', 'tv'].includes(d.type) || !/^[1-9]\d{0,9}$/.test(String(d.tmdb_id))) return null;
  return `#/discover/${d.type}/${d.tmdb_id}`;
}

/** The resume banner shows the real position after the seek, or nothing when it did not land. */
export function resumeBannerTime(wanted, current) {
  return wanted > 0 && Number(current) >= 1 ? Number(current) : null;
}

/** What a 404 for a title means to this person: hidden from a kids account, or really gone. */
export function missingTitleText(kids, what = 'film') {
  if (kids) return 'Цей фільм недоступний у дитячому акаунті.';
  return what === 'video' ? 'Цього відео вже немає в бібліотеці.' : 'Цього фільму вже немає в бібліотеці.';
}

// ---------- v2.4: the «Кінозал» look ----------

const ACCOUNT_ROUTES = new Set(['me', 'requests', 'discover', 'admin']);
/**
 * Which top-level place a route lights up in the header and the tab bar: «Фільми» / «Серіали» are
 * the catalog with a type, «Переглянуте» is a tab of «Мій список», the account pages sit behind
 * the avatar. `query` is the route's URLSearchParams (or null).
 * @returns {'home'|'movies'|'series'|'catalog'|'search'|'list'|'tv'|'account'|'title'|string}
 */
export function placeOf(route, query = null) {
  if (route === 'catalog') {
    const t = query?.get?.('type') || '';
    return t === 'movie' ? 'movies' : t === 'series' ? 'series' : 'catalog';
  }
  if (route === 'history' || route === 'list') return 'list';
  if (ACCOUNT_ROUTES.has(route)) return 'account';
  return route || 'home';
}

/** «ще 15 хв», «ще 1 год 12 хв», «менше хвилини» under a continue card. */
export function leftShort(sec) {
  if (!Number.isFinite(sec) || sec < 60) return 'менше хвилини';
  return `ще ${formatRuntime(Math.floor(sec / 60))}`;
}

/** «Фільм», «Мультфільм», «Серіал», «Мультсеріал». */
export function kindLabel(item) {
  const animated = (item?.genres || []).some((g) => ANIM.has(String(g).toLowerCase()));
  if (item?.type === 'series') return animated ? 'Мультсеріал' : 'Серіал';
  return animated ? 'Мультфільм' : 'Фільм';
}

/**
 * The meta line of the hero and the title page: «★ 7,4 · 2010 · 15 хв · 12+ · Мультфільм».
 * Only the parts that exist; a missing rating is left out, never shown as «--».
 * @returns {{kind:'rating'|'year'|'length'|'age'|'type', text:string}[]}
 */
export function metaParts(item) {
  if (!item) return [];
  const out = [];
  const r = ratingText(item.rating);
  if (r) out.push({ kind: 'rating', text: r });
  if (Number(item.year) > 0) out.push({ kind: 'year', text: String(item.year) });
  if (item.type === 'series') {
    const n = item.episodes_count ?? item.episodes?.length ?? 0;
    if (n) out.push({ kind: 'length', text: `${n}\u00a0${plural(n, ['серія', 'серії', 'серій'])}` });
  } else {
    const min = item.runtime_min || (item.media?.duration_s ? item.media.duration_s / 60 : 0);
    if (min) out.push({ kind: 'length', text: formatRuntime(Math.max(1, Math.round(min))).replace(/ /g, '\u00a0') });
  }
  const age = ageBadge(item.age_rating);
  if (age) out.push({ kind: 'age', text: age });
  out.push({ kind: 'type', text: kindLabel(item) });
  return out;
}

