// Фільми / Серіали (the catalog with a type preset). For a small family library (audit fix 17):
// one row of genre chips (only genres with 2+ titles, «Усі» first), newest first; a sort select
// appears only past 24 titles. The chip state lives in the URL (catalogHash).
import { h, clear } from '../dom.js';
import { getCatalog, getContinue, getHistory } from '../store.js';
import { posterGrid, emptyState } from '../components.js';
import { field } from '../forms.js';
import { plural } from '../util.js';
import { parseCatalogQuery, catalogHash, filterCatalog } from '../logic.js';
import { setHashSilently } from '../main.js';
import { genreChips } from '../rules.js';

const SORTS = [['new', 'Нові спершу'], ['az', 'За назвою, А–Я'], ['year', 'За роком']];
const TITLES = { movie: 'Фільми', series: 'Серіали', kids: 'Для дітей', '': 'Усі назви' };

export async function render(root, { query }) {
  const state = parseCatalogQuery(query);
  state.from = null; state.to = null; // years are not offered any more; an old link still opens
  const heading = state.genre === 'Анімація' && !state.type ? 'Мультфільми' : TITLES[state.type] ?? 'Усі назви';
  document.title = `${heading} – FILMIX`;
  const h1 = h('h1', { text: heading });
  root.append(h('div', { class: 'page wide' }, h1));
  const [items, cont, hist] = await Promise.all([getCatalog(), getContinue().catch(() => []), getHistory().catch(() => ({ items: [] }))]);
  const rowsFor = (id) => { const r = [...cont.filter((c) => c.item_id === id), ...hist.items.filter((x) => x.item_id === id)]; return r.length ? r : null; };
  const ofType = filterCatalog(items, { ...state, genre: '', sort: 'new' });
  const genres = genreChips(ofType);
  if (state.genre && !genres.includes(state.genre)) genres.unshift(state.genre);

  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Жанр' });
  const sort = ofType.length > 24 ? h('select', { name: 'sort' }, SORTS.map(([v, t]) => h('option', { value: v, text: t }))) : null;
  const count = h('p', { class: 'count', role: 'status', 'aria-live': 'polite' });
  const results = h('div');
  root.append(h('div', { class: 'filters' }, genres.length ? chips : null, sort ? field('c-sort', 'Порядок', sort, { select: true }) : null), count, results);

  const draw = () => {
    if (!sort) state.sort = 'new';
    chips.replaceChildren(...[['', 'Усі'], ...genres.map((g) => [g, g])].map(([v, t]) => h('button', {
      class: 'chip', type: 'button', 'aria-pressed': String(state.genre === v), text: t,
      onclick: () => { state.genre = v; apply(); },
    })));
    if (sort) sort.value = state.sort;
    const list = filterCatalog(items, state);
    const n = list.length;
    count.textContent = `${n} ${plural(n, ['назва', 'назви', 'назв'])}`;
    clear(results);
    if (!items.length) results.append(emptyState('Тут поки порожньо', 'Фільми з’являться тут, щойно їх додадуть.'));
    else if (!n) results.append(emptyState('Тут поки нічого немає', 'Спробуйте інший жанр.', h('button', { class: 'btn btn-plain', type: 'button', text: 'Показати всі', onclick: () => { state.genre = ''; apply(); } })));
    else results.append(posterGrid(list, rowsFor));
  };
  const apply = () => { setHashSilently(catalogHash(state)); draw(); };
  sort?.addEventListener('change', () => { state.sort = sort.value; apply(); });
  draw();
}
