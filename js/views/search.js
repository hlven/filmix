import { h, clear, icon } from '../dom.js';
import { getCatalog } from '../store.js';
import { posterCard } from '../components.js';
import { searchItems, plural } from '../util.js';

let lastQuery = '';

export async function render(root) {
  const input = h('input', {
    id: 'q', class: 'search-input', type: 'search', placeholder: 'Назва або рік', autocomplete: 'off',
    enterkeyhint: 'search', 'aria-label': 'Пошук фільмів і серіалів', value: lastQuery,
  });
  const status = h('p', { class: 'search-status', 'aria-live': 'polite' });
  const grid = h('div', { class: 'grid' });
  root.append(h('section', { class: 'search' },
    h('form', { class: 'search-bar', role: 'search', onsubmit: (ev) => { ev.preventDefault(); input.blur(); } },
      icon('search', 'ic search-ic'), input),
    status, grid));

  const catalog = await getCatalog();
  const run = () => {
    lastQuery = input.value;
    const q = input.value.trim();
    clear(grid);
    if (!q) {
      const n = catalog.length;
      status.textContent = n ? `У бібліотеці ${n} ${plural(n, ['назва', 'назви', 'назв'])}. Почніть писати.` : 'Бібліотека поки порожня.';
      grid.append(...catalog.slice(0, 24).map(posterCard));
      return;
    }
    const hits = searchItems(catalog, q);
    status.textContent = hits.length ? `Знайдено: ${hits.length}` : `Нічого не знайшли за «${q}». Спробуйте коротше слово.`;
    grid.append(...hits.map(posterCard));
  };
  input.addEventListener('input', run);
  run();
  input.focus();
}
