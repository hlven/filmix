import { h } from '../dom.js';
import { getWatchlist, getContinue, getHistory } from '../store.js';
import { posterGrid, emptyState } from '../components.js';

export async function render(root) {
  document.title = 'Мій список – FILMIX';
  root.append(h('div', { class: 'page' }, h('h1', { text: 'Мій список' }), h('p', { class: 'lead', text: 'Те, що ви відклали на потім.' })));
  const [items, cont, hist] = await Promise.all([getWatchlist(true), getContinue().catch(() => []), getHistory().catch(() => ({ items: [] }))]);
  if (!items.length) {
    root.append(emptyState('Список порожній', 'На сторінці фільму натисніть «У мій список», і він з’явиться тут.',
      h('a', { class: 'btn btn-main', href: '#/catalog', text: 'Відкрити каталог' })));
    return;
  }
  const rows = (id) => { const r = [...cont.filter((c) => c.item_id === id), ...hist.items.filter((x) => x.item_id === id)]; return r.length ? r : null; };
  root.append(h('div', { class: 'sec' }, posterGrid(items, rows)));
}
