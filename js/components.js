// Shared UI pieces: posters, rows, progress bars, skeletons.
import { h, img, icon } from './dom.js';
import { mediaUrl } from './api.js';
import { hashString, progressFraction, formatRuntime, episodeLabel, plural } from './util.js';

// Placeholder poster palettes: dusk tones, each a [from, to] pair.
const DUSK = [
  ['#21345c', '#0b1830'], ['#3b2a4f', '#141026'], ['#244a4a', '#0c1f22'], ['#4a3424', '#1c120b'],
  ['#2c3f6b', '#121a33'], ['#4b2f3a', '#1a0f15'], ['#34452b', '#121a0e'], ['#1f3d5a', '#0a1726'],
];

export function placeholderPoster(item, cls = 'poster-ph') {
  const [a, b] = DUSK[hashString(item.id || item.title) % DUSK.length];
  return h('div', { class: cls, style: { background: `linear-gradient(160deg, ${a}, ${b})` }, 'aria-hidden': 'true' },
    h('span', { class: 'poster-ph-title', text: item.title || '' }),
    item.year ? h('span', { class: 'poster-ph-year', text: String(item.year) }) : null);
}

export function posterImg(item) {
  return img(mediaUrl(item.poster), '', 'poster-img', () => placeholderPoster(item));
}

export function backdropImg(item, cls = 'backdrop-img') {
  const src = mediaUrl(item.backdrop) || mediaUrl(item.poster);
  return img(src, '', cls, () => h('div', { class: `${cls} backdrop-ph` }));
}

export function progressBar(p, cls = 'pbar') {
  const f = progressFraction(p);
  if (f <= 0) return null;
  return h('span', { class: cls, role: 'progressbar', 'aria-label': 'Переглянуто', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(f * 100)) },
    h('span', { class: `${cls}-fill`, style: { width: `${(f * 100).toFixed(1)}%` } }));
}

export function itemSub(item) {
  if (item.type === 'series') {
    const n = item.episodes_count || 0;
    return [item.year, n ? `${n} ${plural(n, ['серія', 'серії', 'серій'])}` : 'Серіал'].filter(Boolean).join(' · ');
  }
  return item.year ? String(item.year) : '';
}

export function posterCard(item) {
  return h('a', { class: 'card', href: `#/title/${encodeURIComponent(item.id)}` },
    h('span', { class: 'card-poster' }, posterImg(item), item.kids ? h('span', { class: 'badge-kids', text: 'Для дітей' }) : null),
    h('span', { class: 'card-title', text: item.title }),
    h('span', { class: 'card-sub', text: itemSub(item) }));
}

export function continueCard({ item, progress }, episodes = null) {
  const ep = progress.episode_id;
  const label = ep ? episodeLabel(parseEp(ep)) : null;
  const left = Math.max(0, (progress.duration_s || 0) - (progress.position_s || 0));
  const href = `#/play/${encodeURIComponent(item.id)}${ep ? `/${encodeURIComponent(ep)}` : ''}`;
  return h('a', { class: 'card card-wide', href, 'aria-label': `Продовжити: ${item.title}${label ? `, ${label}` : ''}` },
    h('span', { class: 'card-still' }, backdropImg(item, 'still-img'),
      h('span', { class: 'still-play', 'aria-hidden': 'true' }, icon('play')),
      progressBar(progress, 'pbar')),
    h('span', { class: 'card-title', text: item.title }),
    h('span', { class: 'card-sub', text: [label, `залишилось ${remaining(left)}`].filter(Boolean).join(' · ') }));
}

function remaining(sec) {
  const m = Math.round(sec / 60);
  if (m < 1) return 'хвилина';
  return formatRuntime(m);
}

/** "s01e03" -> {season:1, episode:3} */
export function parseEp(id) {
  const m = /^s(\d+)e(\d+)$/i.exec(id || '');
  return m ? { season: Number(m[1]), episode: Number(m[2]) } : null;
}

export function row(title, cards, { wide = false } = {}) {
  if (!cards.length) return null;
  const track = h('div', { class: `row-track${wide ? ' wide' : ''}`, role: 'list' }, cards.map((c) => {
    c.setAttribute('role', 'listitem');
    return c;
  }));
  const scroll = (dir) => track.scrollBy({ left: dir * track.clientWidth * 0.85, behavior: 'smooth' });
  return h('section', { class: 'row' },
    h('div', { class: 'row-head' },
      h('h2', { class: 'row-title', text: title }),
      h('div', { class: 'row-arrows' },
        h('button', { class: 'icon-btn', 'aria-label': 'Прокрутити назад', onclick: () => scroll(-1) }, icon('back')),
        h('button', { class: 'icon-btn flip', 'aria-label': 'Прокрутити далі', onclick: () => scroll(1) }, icon('back')))),
    track);
}

export function skeletonRow(n = 6, wide = false) {
  return h('section', { class: 'row', 'aria-hidden': 'true' },
    h('div', { class: 'row-head' }, h('span', { class: 'skel skel-line' })),
    h('div', { class: `row-track${wide ? ' wide' : ''}` },
      Array.from({ length: n }, () => h('span', { class: 'card' }, h('span', { class: `skel ${wide ? 'skel-still' : 'skel-poster'}` }), h('span', { class: 'skel skel-text' })))));
}
