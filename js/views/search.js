// One search (v2.4): the library by title, actor, director or genre, with the Latin-layout retry;
// an empty query shows everything. No match: «Попросити додати», and when «Відкрити» is on, the
// TMDB results right here (each opens its page with «Попросити фільм»).
import { h, icon, clear } from '../dom.js';
import { api } from '../api.js';
import { getCatalog, discoverKnownOn } from '../store.js';
import { posterGrid } from '../components.js';
import { plural } from '../util.js';
import { searchLibrary } from '../rules.js';
import { setHashSilently } from '../main.js';

export async function render(root, { query, me }) {
  document.title = 'Пошук – FILMIX';
  const kids = !!me?.user?.kids;
  const input = h('input', { id: 'q', type: 'search', autocomplete: 'off', enterkeyhint: 'search', spellcheck: 'false', maxlength: '80', placeholder: 'Сінтел, мультик…' });
  const status = h('p', { class: 'count', role: 'status', 'aria-live': 'polite' });
  const results = h('div', { class: 'sec' });
  root.append(
    h('div', { class: 'page' }, h('h1', { text: 'Пошук' }),
      h('div', { class: 'field' }, h('label', { for: 'q', text: 'Назва, актор або жанр' }), h('div', { class: 'field-box search-box' }, icon('search'), input))),
    status, results);
  const items = await getCatalog();
  let t = 0, seq = 0;
  const draw = () => {
    const q = input.value.trim();
    const my = ++seq;
    clear(results);
    if (!q) {
      status.textContent = '';
      results.append(h('div', { class: 'sec-head' }, h('h2', { text: `Усе у FILMIX · ${items.length}` })), posterGrid(items));
      return;
    }
    const { hits, swapped } = searchLibrary(items, q);
    status.textContent = hits.length ? `Знайдено ${hits.length} ${plural(hits.length, ['назву', 'назви', 'назв'])}` : '';
    if (hits.length) {
      if (swapped) results.append(h('p', { class: 'page swap-note', text: `Показуємо знайдене за запитом «${swapped}»` }));
      results.append(posterGrid(hits));
      return;
    }
    // The query goes into the request form, so nobody types it twice.
    const ask = `#/requests?title=${encodeURIComponent(q)}`;
    results.append(h('div', { class: 'page miss' },
      h('h2', { text: kids ? `Нічого не знайшли за «${q}»` : `«${q}» у FILMIX поки немає` }),
      kids ? h('p', { class: 'muted', text: 'У дитячому акаунті є тільки дитячі фільми.' }) : h('div', { class: 'form-row' }, h('a', { class: 'btn btn-main', href: ask, text: 'Попросити додати' }))));
    if (!kids && discoverKnownOn() && q.length >= 2) tmdb(q, my);
  };
  async function tmdb(q, my) {
    const box = h('section', { class: 'sec', 'aria-label': 'Немає в бібліотеці' }, h('div', { class: 'sec-head' }, h('h2', { text: 'Немає в бібліотеці' })), h('p', { class: 'page muted', text: 'Шукаємо…' }));
    results.append(box);
    try {
      const r = await api(`/api/discover/search?q=${encodeURIComponent(q)}`, { quiet: true });
      if (my !== seq) return;
      const { dItem } = await import('./discover.js');
      const cards = (r.items || []).map(dItem).filter(Boolean);
      box.lastChild.replaceWith(cards.length ? h('div', { class: 'grid', role: 'list' }, cards) : h('p', { class: 'page muted', text: 'Там теж нічого. Спробуйте назву англійською.' }));
    } catch { if (my === seq) box.remove(); }
  }
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const q = input.value.trim();
      setHashSilently(q ? `#/search?q=${encodeURIComponent(q)}` : '#/search');
      draw();
    }, 250);
  });
  input.value = query.get('q') || '';
  draw();
  input.focus();
  return () => clearTimeout(t);
}
