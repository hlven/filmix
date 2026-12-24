import { h } from '../dom.js';
import { getWatchlist, getContinue, getHistory } from '../store.js';
import { posterGrid, emptyState, listTabs } from '../components.js';
import { listPage } from '../rules.js';

export async function render(root) {
  document.title = 'Мій список – FILMIX';
  root.append(h('div', { class: 'page' }, listTabs('list'), h('p', { class: 'lead', text: 'Фільми, які ви зберегли.' })));
  const [items, cont, hist] = await Promise.all([getWatchlist(true), getContinue().catch(() => []), getHistory().catch(() => ({ items: [] }))]);
  if (!items.length) {
    root.append(emptyState('Список порожній', 'На сторінці фільму натисніть «Мій список», і він з’явиться тут.',
      h('a', { class: 'btn btn-main', href: '#/catalog?type=movie', text: 'Дивитися фільми' })));
    return;
  }
  const rows = (id) => { const r = [...cont.filter((c) => c.item_id === id), ...hist.items.filter((x) => x.item_id === id)]; return r.length ? r : null; };
  const sec = h('div', { class: 'sec' });
  let pages = 1;
  const more = h('button', { class: 'btn btn-plain', type: 'button', text: 'Показати ще' });
  const draw = () => {
    sec.replaceChildren(posterGrid(listPage(items, pages), rows));
    if (listPage(items, pages).length < items.length) sec.append(h('p', { class: 'page h-clear' }, more));
  };
  more.addEventListener('click', () => { pages += 1; draw(); });
  draw();
  root.append(sec);
}
