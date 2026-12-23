import { h, icon, clear } from '../dom.js';
import { getCatalog, discoverKnownOn } from '../store.js';
import { posterGrid } from '../components.js';
import { searchItems, plural } from '../util.js';
import { setHashSilently } from '../main.js';

export async function render(root, { query, me }) {
  document.title = 'Пошук – FILMIX';
  const input = h('input', { id: 'q', type: 'search', autocomplete: 'off', enterkeyhint: 'search', spellcheck: 'false', maxlength: '80' });
  const status = h('p', { class: 'count', role: 'status', 'aria-live': 'polite' });
  const results = h('div', { class: 'sec' });
  root.append(
    h('div', { class: 'page' }, h('h1', { text: 'Пошук' }),
      h('div', { class: 'field' }, h('label', { for: 'q', text: 'Назва або рік' }), h('div', { class: 'field-box' }, icon('search'), input))),
    status, results);
  const items = await getCatalog();
  let t = 0;
  const draw = () => {
    const q = input.value.trim();
    clear(results);
    if (!q) {
      status.textContent = '';
      results.append(h('p', { class: 'page muted', text: 'Почніть вводити назву фільму або серіалу.' }));
      return;
    }
    const hits = searchItems(items, q);
    status.textContent = hits.length ? `Знайдено ${hits.length} ${plural(hits.length, ['назву', 'назви', 'назв'])}` : '';
    if (hits.length) results.append(posterGrid(hits));
    else {
      // The query goes into the request form, so nobody types it twice.
      const ask = `#/requests?title=${encodeURIComponent(q)}`;
      results.append(h('div', { class: 'page' },
        h('p', { text: me?.user?.kids ? `Нічого не знайшли за «${q}». У дитячому акаунті є тільки дитячі фільми.` : `У нас поки немає «${q}». Спробуйте коротше слово або попросіть додати.` }),
        me?.user?.kids ? null : h('div', { class: 'form-row' },
          h('a', { class: 'btn btn-main', href: ask, text: 'Попросити фільм' }),
          discoverKnownOn() ? h('a', { class: 'btn btn-plain', href: `#/discover?q=${encodeURIComponent(q)}`, text: 'Шукати у «Відкрити»' }) : null)));
    }
  };
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const q = input.value.trim();
      setHashSilently(q ? `#/search?q=${encodeURIComponent(q)}` : '#/search');
    }, 400);
    draw();
  });
  input.value = query.get('q') || '';
  draw();
  input.focus();
  return () => clearTimeout(t);
}
