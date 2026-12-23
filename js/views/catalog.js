import { h, clear } from '../dom.js';
import { getCatalog, getContinue, getHistory } from '../store.js';
import { posterGrid, emptyState } from '../components.js';
import { field } from '../forms.js';
import { plural } from '../util.js';
import { parseCatalogQuery, catalogHash, filterCatalog, genreList } from '../logic.js';
import { setHashSilently } from '../main.js';

const TYPES = [['', 'Усе'], ['movie', 'Фільми'], ['series', 'Серіали'], ['kids', 'Для дітей']];
const SORTS = [['new', 'Нові спершу'], ['az', 'За назвою, А–Я'], ['year', 'За роком']];

export async function render(root, { query }) {
  document.title = 'Каталог – FILMIX';
  const state = parseCatalogQuery(query);
  root.append(h('div', { class: 'page wide' }, h('h1', { text: 'Каталог' })));
  const [items, cont, hist] = await Promise.all([getCatalog(), getContinue().catch(() => []), getHistory().catch(() => ({ items: [] }))]);
  const rowsFor = (id) => { const r = [...cont.filter((c) => c.item_id === id), ...hist.items.filter((x) => x.item_id === id)]; return r.length ? r : null; };

  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Що показати' });
  const genres = genreList(items);
  if (state.genre && !genres.includes(state.genre)) genres.push(state.genre);
  const genre = h('select', { name: 'genre' }, h('option', { value: '', text: 'Усі жанри' }), genres.map((g) => h('option', { value: g, text: g })));
  const years = items.map((i) => Number(i.year)).filter(Number.isFinite);
  const minY = years.length ? Math.min(...years) : 1900, maxY = years.length ? Math.max(...years) : 2100;
  const yearInput = (name, ph) => h('input', { name, type: 'number', inputmode: 'numeric', min: String(minY), max: String(maxY), placeholder: ph });
  const from = yearInput('from', String(minY));
  const to = yearInput('to', String(maxY));
  const sort = h('select', { name: 'sort' }, SORTS.map(([v, t]) => h('option', { value: v, text: t })));
  const count = h('p', { class: 'count', role: 'status', 'aria-live': 'polite' });
  const results = h('div');
  const reset = h('button', { class: 'btn btn-text', type: 'button', text: 'Скинути фільтри' });

  root.append(
    h('div', { class: 'filters' }, chips,
      h('div', { class: 'selects' },
        field('c-genre', 'Жанр', genre, { select: true }),
        field('c-from', 'Рік від', from),
        field('c-to', 'Рік до', to),
        field('c-sort', 'Порядок', sort, { select: true }))),
    count, results);

  const draw = () => {
    chips.replaceChildren(...TYPES.map(([v, t]) => h('button', {
      class: 'chip', type: 'button', 'aria-pressed': String(state.type === v), text: t,
      onclick: () => { state.type = v; apply(); },
    })));
    genre.value = state.genre;
    from.value = state.from ? String(state.from) : '';
    to.value = state.to ? String(state.to) : '';
    sort.value = state.sort;
    const list = filterCatalog(items, state);
    const n = list.length;
    count.textContent = `${n} ${plural(n, ['назва', 'назви', 'назв'])}`;
    clear(results);
    if (!n) {
      results.append(emptyState('Нічого не знайшли', 'Спробуйте інший жанр або ширші роки.', reset));
    } else results.append(posterGrid(list, rowsFor));
  };
  // The filter state lives in the URL, so a link or the back button restores it.
  const apply = () => { setHashSilently(catalogHash(state)); draw(); };
  genre.addEventListener('change', () => { state.genre = genre.value; apply(); });
  sort.addEventListener('change', () => { state.sort = sort.value; apply(); });
  const yr = (el) => { const v = Number(el.value); return el.value && Number.isInteger(v) && v >= 1870 && v <= 2100 ? v : null; };
  from.addEventListener('change', () => { state.from = yr(from); apply(); });
  to.addEventListener('change', () => { state.to = yr(to); apply(); });
  reset.addEventListener('click', () => { Object.assign(state, parseCatalogQuery('')); apply(); });
  draw();
  if (!items.length) { clear(results); results.append(emptyState('Каталог порожній', 'Фільми з’являться тут, щойно їх додадуть.')); }
}
