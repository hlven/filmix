import { h, clear, icon } from '../dom.js';
import { getCatalog, getProgress } from '../store.js';
import { backdropImg, posterCard, continueCard, row, skeletonRow, itemSub } from '../components.js';
import { continueWatching, topGenres, formatRuntime } from '../util.js';

export async function render(root, { me }) {
  const page = h('div', { class: 'home' });
  root.append(page);
  page.append(h('div', { class: 'hero hero-skel', 'aria-hidden': 'true' }, h('div', { class: 'hero-inner' },
    h('span', { class: 'skel skel-hero-title' }), h('span', { class: 'skel skel-line' }))),
  skeletonRow(4, true), skeletonRow(7));
  page.setAttribute('aria-busy', 'true');

  const [catalog, progress] = await Promise.all([getCatalog(), getProgress().catch(() => [])]);
  clear(page);
  page.removeAttribute('aria-busy');

  if (!catalog.length) {
    page.append(emptyLibrary(me));
    return;
  }

  page.append(hero(catalog[0]));
  const rows = h('div', { class: 'rows' });
  page.append(rows);

  const cont = continueWatching(progress, catalog);
  const movies = catalog.filter((i) => i.type === 'movie');
  const series = catalog.filter((i) => i.type === 'series');
  const kids = catalog.filter((i) => i.kids);
  const cards = (list) => list.map(posterCard);

  rows.append(...[
    row('Продовжити перегляд', cont.map((c) => continueCard(c)), { wide: true }),
    row('Нове', cards(catalog.slice(0, 16))),
    movies.length && series.length ? row('Фільми', cards(movies)) : null,
    series.length ? row('Серіали', cards(series)) : null,
    !me?.profile?.kids && kids.length && kids.length < catalog.length ? row('Для дітей', cards(kids)) : null,
    ...topGenres(catalog, 4, 2).map((g) => row(g, cards(catalog.filter((i) => (i.genres || []).includes(g))))),
  ].filter(Boolean));
}

function hero(item) {
  const href = `#/title/${encodeURIComponent(item.id)}`;
  const playHref = item.type === 'movie' ? `#/play/${encodeURIComponent(item.id)}` : href;
  const meta = [itemSub(item), formatRuntime(item.runtime_min), (item.genres || []).slice(0, 2).join(', ')].filter(Boolean).join(' · ');
  return h('section', { class: 'hero', 'aria-label': 'Новинка' },
    h('div', { class: 'hero-media' }, backdropImg(item, 'hero-img')),
    h('div', { class: 'hero-inner' },
      h('p', { class: 'hero-kicker', text: 'Щойно додали' }),
      h('h1', { class: 'hero-title' }, h('a', { href, text: item.title })),
      meta ? h('p', { class: 'hero-meta', text: meta }) : null,
      item.overview ? h('p', { class: 'hero-overview', text: item.overview }) : null,
      h('div', { class: 'hero-actions' },
        h('a', { class: 'btn btn-primary btn-lg', href: playHref }, icon('play'), h('span', { text: 'Дивитися' })),
        item.type === 'movie' ? h('a', { class: 'btn btn-ghost btn-lg', href, text: 'Про фільм' }) : null)));
}

function emptyLibrary(me) {
  return h('section', { class: 'empty empty-lib' },
    h('div', { class: 'empty-reel', 'aria-hidden': 'true' }),
    h('h1', { class: 'empty-title', text: 'Тут поки що порожньо' }),
    me?.is_admin
      ? h('div', { class: 'empty-steps' },
        h('p', { text: 'Як додати перший фільм:' }),
        h('ol', null,
          h('li', { text: 'Скопіюйте файл фільму в папку D:\\FILMIX\\inbox на комп’ютері.' }),
          h('li', { text: 'Запустіть імпорт FILMIX на тому ж комп’ютері. Він підготує фільм і надішле його на сервер.' }),
          h('li', { text: 'Оновіть цю сторінку. Фільм з’явиться тут.' })))
      : h('p', { class: 'lead', text: 'Фільми з’являться, щойно їх додадуть. Загляньте трохи згодом.' }));
}
