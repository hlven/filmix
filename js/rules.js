// v2.4 UX-audit rules, pure (no DOM, no network). Tested by tests/audit.test.js.
import { canResume, topGenres, searchItems, normalize } from './util.js';

const DAY = 86400000;

/**
 * Головна's poster shelves under the hero (audit fix 1). In order: «Нове», «Фільми», «Серіали»,
 * «Для дітей» (not for kids accounts), the top genres. A shelf needs 3 titles, is skipped when
 * 70 % or more of it is already on a shelf above, and there are at most `max`. A small library
 * (< 20) calls only the last 30 days «Нове» (at most 10). Nothing left: one grid of everything.
 * @returns {{title:string, items:object[], more:string|null, genre?:string, grid?:boolean}[]}
 */
export function homeShelves(items, { kids = false, now = Date.now(), max = 4 } = {}) {
  const all = items || [];
  if (!all.length) return [];
  const fresh = all.length < 20
    ? all.filter((i) => now - Date.parse(i.added_at || 0) <= 30 * DAY).slice(0, 10)
    : all.slice(0, 12);
  const cands = [
    { title: 'Нове', items: fresh.length === all.length ? [] : fresh, more: '#/catalog' },
    { title: 'Фільми', items: all.filter((i) => i.type === 'movie'), more: '#/catalog?type=movie' },
    { title: 'Серіали', items: all.filter((i) => i.type === 'series'), more: '#/catalog?type=series' },
    kids ? null : { title: 'Для дітей', items: all.filter((i) => i.kids), more: '#/catalog?type=kids' },
    ...topGenres(all, 4, 3).map((g) => ({ title: g, genre: g, items: all.filter((i) => (i.genres || []).includes(g)), more: `#/catalog?genre=${encodeURIComponent(g)}` })),
  ].filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const c of cands) {
    if (out.length >= max) break;
    if (c.items.length < 3) continue;
    const repeat = c.items.filter((i) => seen.has(i.id)).length / c.items.length;
    if (repeat >= 0.7) continue;
    c.items.forEach((i) => seen.add(i.id));
    out.push(c);
  }
  return out.length ? out : [{ title: 'Усе у FILMIX', items: all, more: null, grid: true }];
}

/** «Продовжити перегляд»: only real places to continue, plus «next episode» rows (fix 3). */
export function continueRows(entries) {
  return (entries || []).filter((e) => e && (e.next || canResume(e)));
}

/**
 * A season's episodes on the title page (fix 7): 8 around the current one, 2 before and 5 after,
 * shifted to stay 8 at either end. Up to 9 episodes all show (hiding one would be silly).
 * @returns {{list: object[], hidden: number}}
 */
export function episodeWindow(eps, currentId, before = 2, after = 5) {
  const all = eps || [];
  const size = before + 1 + after;
  if (all.length <= size + 1) return { list: all, hidden: 0 };
  const at = Math.max(0, all.findIndex((e) => e.id === currentId));
  const start = Math.min(Math.max(0, at - before), all.length - size);
  return { list: all.slice(start, start + size), hidden: all.length - size };
}

/** Фільми / Серіали chips (fix 17): genres with at least `min` titles, most titles first. */
export function genreChips(items, min = 2) {
  const n = new Map();
  for (const it of items || []) for (const g of it.genres || []) n.set(g, (n.get(g) || 0) + 1);
  return [...n].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1]).map(([g]) => g);
}

/** Мій список renders `PAGE_SIZE` posters per «Показати ще» (worst case: 500 saved). */
export const PAGE_SIZE = 60;
export const listPage = (items, pages = 1) => (items || []).slice(0, PAGE_SIZE * pages);

// EN (QWERTY) key -> the Ukrainian letter on the same key (ЙЦУКЕН, as on Windows / Android).
const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.\\`";
const UK = 'йцукенгшщзхїфівапролджєячсмитьбюґ\'';
const SWAP = new Map([...EN].map((c, i) => [c, UK[i]]));

/** «cjy» -> «сон»: text typed with the Latin layout on (case kept; other characters unchanged). */
export function layoutSwap(s) {
  return [...String(s ?? '')].map((ch) => {
    const lo = ch.toLowerCase();
    const u = SWAP.get(lo);
    if (!u) return ch;
    return ch !== lo ? u.toUpperCase() : u;
  }).join('');
}

/**
 * Library search with the audit's help (fix 12): title, original title, year, genres, cast,
 * directors («мультик» = Анімація). With 0 hits and Latin letters, retry with the layout swap.
 * @returns {{hits: object[], swapped: string|null}} swapped: the query actually used, when swapped
 */
export function searchLibrary(items, query) {
  if (!normalize(query)) return { hits: [], swapped: null };
  const hits = searchItems(items || [], query);
  if (hits.length || !/[a-z]/i.test(query)) return { hits, swapped: null };
  const sw = layoutSwap(String(query).trim());
  const again = searchItems(items || [], sw);
  return again.length ? { hits: again, swapped: sw } : { hits: [], swapped: null };
}

/**
 * One day of history as cards (fix 13): a series with 2+ episodes that day is one card (its
 * newest episode leads), a film or a single episode stays one card. Order: newest first.
 * @returns {{kind:'series'|'one', item_id:string, entries:object[], latest:object}[]}
 */
export function groupHistory(day) {
  const out = [];
  const bySeries = new Map();
  for (const e of day || []) {
    if (e.episode_id && bySeries.has(e.item_id)) { bySeries.get(e.item_id).entries.push(e); continue; }
    const card = { kind: 'one', item_id: e.item_id, entries: [e], latest: e };
    if (e.episode_id) bySeries.set(e.item_id, card);
    out.push(card);
  }
  for (const c of out) if (c.entries.length > 1) c.kind = 'series';
  return out;
}

/**
 * Do something after `ms` unless it is undone first («Прибрати» with «Повернути», fix 13).
 * flush(opts) runs it now (leaving the page; `opts` reaches run, e.g. {keepalive: true} on
 * pagehide); each runs at most once.
 */
export function delayedAction({ ms = 5000, run, timers = globalThis }) {
  let state = 'waiting';
  const fire = (opts) => { if (state !== 'waiting') return; state = 'done'; run(opts); };
  const id = timers.setTimeout(() => fire(), ms);
  return {
    undo() { if (state !== 'waiting') return false; state = 'undone'; timers.clearTimeout(id); return true; },
    flush(opts) { if (state !== 'waiting') return; timers.clearTimeout(id); fire(opts); },
  };
}

/** The phone tab bar, in order (fix 14): no ТБ for kids; the avatar only when signed in. */
export function tabKeys(user) {
  return ['home', 'search', user?.kids ? null : 'tv', 'list', user ? 'account' : null].filter(Boolean);
}

/**
 * The one-time card on Головна (fix 11): an adult account without a PIN, on a device whose
 * picker has a kids account, until it is dismissed. Admins are left out (no PIN = password).
 */
export function pinNudge({ user, accounts, dismissed = false }) {
  if (!user || user.kids || user.is_admin || user.has_pin || dismissed) return false;
  return (accounts || []).some((a) => a?.kids);
}

/**
 * What a network failure means to the person (fix 6): during a tap it is a toast and the
 * control rolls back; a page that failed to load is the offline screen only when a health check
 * of the current server fails too, else the page offers «Спробувати ще».
 * @returns {'toast'|'offline'|'retry'}
 */
export function offlineDecision({ during, healthOk }) {
  if (during !== 'load') return 'toast';
  return healthOk ? 'retry' : 'offline';
}

/**
 * The answered-request notice on Головна. `POST /api/requests/seen` marks every answer read, so
 * the «Додали «…»» card (which shows one answer) appears only when it is the only unread one;
 * otherwise the plain count that leads to «Попросити фільм» (second review, minor 3).
 * `meCount` is /api/me's requests_unread, used when the list has no unread rows.
 * @returns {{kind: 'added', req: object} | {kind: 'count', count: number} | null}
 */
export function requestNoticeKind(reqs, meCount = 0) {
  const unread = (reqs || []).filter((r) => r?.reply_unread);
  const count = unread.length || Number(meCount) || 0;
  if (!count) return null;
  if (unread.length === 1 && unread[0].status === 'added' && unread[0].item_id) return { kind: 'added', req: unread[0] };
  return { kind: 'count', count };
}
