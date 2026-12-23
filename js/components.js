// Shared UI pieces of design option B: posters on a shelf, continue cards, the hero, empty states.
import { h, img, icon } from './dom.js';
import { mediaUrl } from './api.js';
import { progressFraction, formatTime } from './util.js';
import { resumeAction, leftText, episodeTextFromId, nextEpisodeText, ratingText, ageBadge } from './logic.js';
import { stitch } from './stitch.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let uid = 0;
const nextId = (p) => `${p}${++uid}`;

/** Placeholder poster: the title set in the display face on the shelf colour. */
function placeholder(item) {
  return h('span', { class: 'ph', 'aria-hidden': 'true' }, item.title || '', item.year ? h('small', { text: String(item.year) }) : null);
}

export function posterObj(item, { alt = '', eager = false } = {}) {
  return h('span', { class: 'obj' }, img(mediaUrl(item.poster), alt, '', () => placeholder(item), eager) || placeholder(item));
}

export function stillImg(item, eager = false) {
  const src = mediaUrl(item.backdrop) || mediaUrl(item.poster);
  return img(src, '', '', () => h('span', { class: 'ph', 'aria-hidden': 'true' }, item.title || ''), eager);
}

/**
 * Poster + plank + name. `rows` are this user's history/continue rows for the title; when there
 * are some, the poster carries a play mark and the line says what pressing play will do.
 */
export function posterItem(item, rows = null) {
  const act = rows?.length ? resumeAction(item, rows) : null;
  const href = `#/title/${encodeURIComponent(item.id)}`;
  return h('a', { class: 'item', href, 'aria-label': act ? `${item.title}. ${act.label}` : null },
    h('span', { class: 'stand' }, posterObj(item),
      act ? h('span', { class: 'badge', 'aria-hidden': 'true' }, icon('play')) : null),
    h('span', { class: 'plank', 'aria-hidden': 'true' }),
    h('span', { class: 'name', text: item.title }),
    act ? h('span', { class: 'facts go', text: act.label }) : null,
    scoreLine(item));
}

/** Star + «7,4» (only when the title has a rating). */
export function ratingEl(r) {
  const t = ratingText(r);
  return t ? h('span', { class: 'rating', 'aria-label': `Оцінка ${t} з 10` }, icon('star', 'ico star'), h('span', { 'aria-hidden': 'true', text: t })) : null;
}

/** Small outlined age badge such as «12+». */
export function ageEl(a) {
  const t = ageBadge(a);
  return t ? h('span', { class: 'age', 'aria-label': `Вік: ${t}`, text: t }) : null;
}

/** Rating and age on one line, or nothing. */
export function scoreLine(item, cls = 'score') {
  const r = ratingEl(item.rating), a = ageEl(item.age_rating);
  return r || a ? h('span', { class: cls }, r, a) : null;
}

function rowButtons(row) {
  const prev = h('button', { class: 'row-btn prev', type: 'button', hidden: true, 'aria-label': 'Гортати назад' }, icon('back'));
  const next = h('button', { class: 'row-btn next', type: 'button', 'aria-label': 'Гортати далі' }, icon('chev'));
  const by = (d) => row.scrollBy({ left: d * row.clientWidth * 0.8, behavior: reduce.matches ? 'auto' : 'smooth' });
  prev.addEventListener('click', () => by(-1));
  next.addEventListener('click', () => by(1));
  const sync = () => {
    prev.hidden = row.scrollLeft < 8;
    next.hidden = row.scrollLeft + row.clientWidth > row.scrollWidth - 8;
  };
  row.addEventListener('scroll', sync, { passive: true });
  requestAnimationFrame(sync);
  return [prev, next];
}

/** A titled shelf of posters; null when empty. */
export function shelf(title, items, { more = null, rowsFor = null, first = false } = {}) {
  if (!items?.length) return null;
  const id = nextId('r');
  const row = h('div', { class: 'row', id, role: 'list' },
    items.map((it) => { const a = posterItem(it, rowsFor ? rowsFor(it.id) : null); a.setAttribute('role', 'listitem'); return a; }),
    h('span', { class: 'item fill', 'aria-hidden': 'true' }, h('span', { class: 'stand' }, h('span', { class: 'obj' })), h('span', { class: 'plank' })));
  const [prev, next] = rowButtons(row);
  return h('section', { class: `sec${first ? ' sec-first' : ''}`, 'aria-labelledby': `${id}h` },
    h('div', { class: 'sec-head' }, h('h2', { id: `${id}h`, text: title }), more ? h('a', { href: more, text: 'Усі' }) : null),
    h('div', { class: 'row-wrap' }, prev, row, next));
}

/** Posters in a grid (catalog, list, search results). */
export function posterGrid(items, rowsFor = null) {
  return h('div', { class: 'grid', role: 'list' }, items.map((it) => {
    const a = posterItem(it, rowsFor ? rowsFor(it.id) : null);
    a.setAttribute('role', 'listitem');
    return a;
  }));
}

/** One «Продовжити перегляд» card from a /api/continue row. */
export function contCard(entry, { animate = false } = {}) {
  const item = { id: entry.item_id, type: entry.type, title: entry.title, poster: entry.poster, backdrop: entry.backdrop };
  const act = resumeAction(item, [entry]);
  const label = episodeTextFromId(entry.episode_id);
  const epLine = entry.type === 'series' && label
    ? `${label}${entry.episode_title ? `. ${entry.episode_title}` : ''}`
    : null;
  const dur = Number(entry.duration_s) || 0;
  const pos = entry.next ? 0 : Number(entry.position_s) || 0;
  return h('div', { class: 'cont', role: 'listitem' },
    h('a', { class: 'card', href: act.href, 'aria-label': `${act.label}: ${entry.title}${epLine ? `, ${epLine}` : ''}` },
      h('span', { class: 'still' }, stillImg(item), h('span', { class: 'playmark', 'aria-hidden': 'true' }, icon('play'))),
      h('h3', { text: entry.title }),
      epLine ? h('p', { class: 'ep', text: epLine }) : null,
      stitch(progressFraction({ position_s: pos, duration_s: dur }), { key: `${entry.item_id}|${entry.episode_id || ''}`, animate }),
      h('p', { class: 'left' },
        h('span', { text: entry.next ? nextEpisodeText(dur) : leftText(dur - pos) }),
        dur && !entry.next ? h('b', { text: `${formatTime(pos)} з ${formatTime(dur)}` }) : null)));
}

export function contRow(entries, opts) {
  if (!entries?.length) return null;
  return h('section', { class: 'sec sec-first', 'aria-labelledby': 'h-cont' },
    h('div', { class: 'sec-head' }, h('h2', { id: 'h-cont', text: 'Продовжити перегляд' })),
    h('div', { class: 'row-wrap' }, h('div', { class: 'row cont-row', role: 'list' }, entries.map((e) => contCard(e, opts)))));
}

export function emptyState(title, text, action = null) {
  return h('div', { class: 'empty' }, h('h2', { text: title }), text ? h('p', { text }) : null, action);
}

export function skeletonHome() {
  return h('div', { 'aria-hidden': 'true' },
    h('span', { class: 'skel skel-line' }), h('div', { class: 'skel-row' }, [1, 2, 3, 4, 5].map(() => h('span', { class: 'skel' }))),
    h('span', { class: 'skel skel-line' }), h('div', { class: 'skel-row' }, [1, 2, 3, 4, 5].map(() => h('span', { class: 'skel' }))));
}
