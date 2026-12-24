// Shared UI pieces of the «Кінозал» look: poster cards, continue cards, rows, the meta line, empty states.
import { h, img, icon } from './dom.js';
import { mediaUrl } from './api.js';
import { progressFraction } from './util.js';
import { resumeAction, leftText, episodeTextFromId, nextEpisodeText, ratingText, ageBadge, metaParts } from './logic.js';
import { progressBar } from './progress.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let uid = 0;
const nextId = (p) => `${p}${++uid}`;

/** Placeholder poster: the title set in the display face on a dark card. */
function placeholder(item) {
  return h('span', { class: 'ph', 'aria-hidden': 'true' }, h('b', { text: item.title || '' }), item.year ? h('small', { text: String(item.year) }) : null);
}

export function posterObj(item, { alt = '', eager = false } = {}) {
  return h('span', { class: 'obj' }, img(mediaUrl(item.poster), alt, '', () => placeholder(item), eager) || placeholder(item));
}

export function stillImg(item, eager = false) {
  const src = mediaUrl(item.backdrop) || mediaUrl(item.poster);
  return img(src, '', '', () => h('span', { class: 'ph', 'aria-hidden': 'true' }, item.title || ''), eager);
}

/** Rating and age as small chips on the poster's corner (nothing when neither exists). */
function posterChips(item) {
  const r = ratingText(item.rating), a = ageBadge(item.age_rating);
  if (!r && !a) return null;
  return h('span', { class: 'chips', 'aria-hidden': 'true' },
    r ? h('span', { class: 'chip-r' }, icon('star', 'ico star'), r) : null,
    a ? h('span', { class: 'chip-a', text: a }) : null);
}

/** What a screen reader hears for a poster: «Сон слонів, 2006, 7,4, 12+» (audit fix 22). */
function posterLabel(item) {
  return [item.title, item.year, ratingText(item.rating), ageBadge(item.age_rating)].filter(Boolean).join(', ');
}

/**
 * The hover strip's one line: «2022 · 4 хв» and then «· Мультфільм» as its own piece, which CSS
 * drops onto a clipped second line when the poster is too narrow for it.
 */
function infoText(item) {
  const parts = metaParts(item).filter((p) => p.kind !== 'rating' && p.kind !== 'age');
  const head = parts.filter((p) => p.kind !== 'type').map((p) => p.text).join(' · ');
  const type = parts.find((p) => p.kind === 'type')?.text;
  return h('span', { class: 'p-txt' }, head ? h('span', { text: head }) : null,
    type ? h('span', { class: 'p-type', text: head ? `· ${type}` : type }) : null);
}

/**
 * A poster card: poster (with rating/age chips), name, and, when this user has started it, a thin
 * progress line on the poster and what pressing play will do. `rows` are the user's rows for it.
 */
export function posterItem(item, rows = null) {
  const act = rows?.length ? resumeAction(item, rows) : null;
  const href = `#/title/${encodeURIComponent(item.id)}`;
  const label = `${posterLabel(item)}${act ? `. ${act.label}` : ''}`;
  const frac = act?.mode === 'resume' && act.progress ? progressFraction(act.progress) : 0;
  return h('a', { class: 'item', href, 'aria-label': label, title: item.title },
    h('span', { class: 'stand' }, posterObj(item), posterChips(item),
      h('span', { class: 'p-info', 'aria-hidden': 'true' }, icon('play'), infoText(item)),
      frac > 0 ? h('span', { class: 'p-line', 'aria-hidden': 'true' }, h('span', { style: { transform: `scaleX(${frac})` } })) : null),
    h('span', { class: 'name', text: item.title }),
    act ? h('span', { class: 'facts go', text: act.label }) : (item.year ? h('span', { class: 'facts', text: String(item.year) }) : null));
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

/** «★ 7,4 · 2010 · 15 хв · 12+ · Мультфільм»: only the parts that exist. */
export function metaLine(item, cls = 'meta') {
  const parts = metaParts(item);
  if (!parts.length) return null;
  const out = [];
  parts.forEach((p, i) => {
    if (i) out.push(h('span', { class: 'sep', 'aria-hidden': 'true', text: '·' }));
    if (p.kind === 'rating') out.push(h('span', { class: 'm-r', 'aria-label': `Оцінка ${p.text} з 10` }, icon('star', 'ico star'), h('span', { 'aria-hidden': 'true', text: p.text })));
    else if (p.kind === 'age') out.push(h('span', { class: 'm-a', 'aria-label': `Вік: ${p.text}`, text: p.text }));
    else out.push(h('span', { text: p.text }));
  });
  return h('p', { class: cls }, out);
}

function rowButtons(row) {
  const prev = h('button', { class: 'row-btn prev', type: 'button', hidden: true, 'aria-label': 'Гортати назад' }, icon('back'));
  const next = h('button', { class: 'row-btn next', type: 'button', hidden: true, 'aria-label': 'Гортати далі' }, icon('chev'));
  const by = (d) => row.scrollBy({ left: d * row.clientWidth * 0.8, behavior: reduce.matches ? 'instant' : 'smooth' });
  prev.addEventListener('click', () => by(-1));
  next.addEventListener('click', () => by(1));
  const sync = () => {
    prev.hidden = row.scrollLeft < 8;
    next.hidden = row.scrollLeft + row.clientWidth > row.scrollWidth - 8;
  };
  row.addEventListener('scroll', sync, { passive: true });
  // The observer belongs to the row and goes with it (a window listener kept every old page alive).
  if (typeof ResizeObserver === 'function') new ResizeObserver(sync).observe(row);
  requestAnimationFrame(sync);
  return [prev, next];
}

/** A titled row of posters; null when empty. */
export function shelf(title, items, { more = null, rowsFor = null, first = false } = {}) {
  if (!items?.length) return null;
  const id = nextId('r');
  const row = h('div', { class: 'row', id, role: 'list', dataset: { shelf: title } },
    items.map((it) => { const a = posterItem(it, rowsFor ? rowsFor(it.id) : null); a.setAttribute('role', 'listitem'); return a; }));
  const [prev, next] = rowButtons(row);
  return h('section', { class: `sec${first ? ' sec-first' : ''}`, 'aria-labelledby': `${id}h` },
    h('div', { class: 'sec-head' }, h('h2', { id: `${id}h`, text: title }),
      more ? h('a', { href: more, 'aria-label': `${title}: усі` }, 'Усі', icon('chev', 'ico more-ico')) : null),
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

/** One «Продовжити перегляд» card from a /api/continue row: a 16:9 still, a thin bar, «ще 15 хв». */
export function contCard(entry, { animate = false } = {}) {
  const item = { id: entry.item_id, type: entry.type, title: entry.title, poster: entry.poster, backdrop: entry.backdrop };
  const act = resumeAction(item, [entry]);
  const label = episodeTextFromId(entry.episode_id);
  const epLine = entry.type === 'series' && label
    ? `${label}${entry.episode_title ? `. ${entry.episode_title}` : ''}`
    : null;
  const dur = Number(entry.duration_s) || 0;
  const pos = entry.next ? 0 : Number(entry.position_s) || 0;
  const left = entry.next ? nextEpisodeText(dur) : leftText(dur - pos);
  return h('div', { class: 'cont', role: 'listitem' },
    h('a', { class: 'card', href: act.href, 'aria-label': `${act.label}: ${entry.title}${epLine ? `, ${epLine}` : ''}, ${left}` },
      h('span', { class: `still${item.backdrop ? '' : ' still-poster'}` },
        // no backdrop: the poster at 2:3 on the left over a blurred copy of itself (audit fix 20)
        item.backdrop || !item.poster ? stillImg(item) : [img(mediaUrl(item.poster), '', 'still-blur', () => null), img(mediaUrl(item.poster), '', 'still-p', () => null)],
        h('span', { class: 'playmark', 'aria-hidden': 'true' }, icon('play')),
        entry.next ? null : progressBar(progressFraction({ position_s: pos, duration_s: dur }), { key: `${entry.item_id}|${entry.episode_id || ''}`, animate })),
      h('span', { class: 'cont-t' },
        h('span', { class: 'cont-name', text: entry.title }),
        h('span', { class: 'cont-left', text: left })),
      epLine ? h('span', { class: 'ep', text: epLine }) : null));
}

export function contRow(entries, opts) {
  if (!entries?.length) return null;
  return h('section', { class: 'sec sec-cont', 'aria-labelledby': 'h-cont' },
    h('div', { class: 'sec-head' }, h('h2', { id: 'h-cont', text: 'Продовжити перегляд' })),
    h('div', { class: 'row-wrap' }, h('div', { class: 'row cont-row', role: 'list', dataset: { shelf: 'Продовжити перегляд' } }, entries.map((e) => contCard(e, opts)))));
}

/** «Мій список» and «Переглянуте»: two tabs of one place (the v2.4 navigation). */
export function listTabs(current) {
  return h('nav', { class: 'list-tabs', 'aria-label': 'Мій список' },
    h('a', { href: '#/list', 'aria-current': current === 'list' ? 'page' : null, text: 'Мій список' }),
    h('a', { href: '#/history', 'aria-current': current === 'history' ? 'page' : null, text: 'Переглянуте' }));
}

export function emptyState(title, text, action = null) {
  return h('div', { class: 'empty' }, h('h2', { text: title }), text ? h('p', { text }) : null, action);
}

export function skeletonHome() {
  return h('div', { class: 'skel-home', 'aria-hidden': 'true' },
    h('span', { class: 'skel skel-hero' }),
    h('span', { class: 'skel skel-line' }), h('div', { class: 'skel-row' }, [1, 2, 3, 4, 5, 6].map(() => h('span', { class: 'skel' }))));
}
