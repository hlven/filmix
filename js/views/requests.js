import { h, clear, icon, toast } from '../dom.js';
import { api } from '../api.js';
import { getMe } from '../store.js';
import { field, fail, clearErrors, formError } from '../forms.js';
import { dayLabel, discoverHref } from '../logic.js';

export const STATUS = { new: 'Чекає', added: 'Додано', declined: 'Не вийде додати' };

/** One request card; `extra` is appended (admin controls). */
export function requestCard(r, { showUser = false, extra = null, linkAdded = true } = {}) {
  const st = r.status in STATUS ? r.status : 'new';
  const tmdb = r.tmdb_id && r.type ? discoverHref({ tmdb_id: r.tmdb_id, type: r.type }) : null;
  return h('li', { class: 'req' },
    h('h3', null, `${r.title}${r.year ? ` (${r.year})` : ''}`, !showUser && r.reply_unread ? h('span', { class: 'unread', text: 'Нова відповідь' }) : null),
    r.note ? h('p', { class: 'note', text: r.note }) : null,
    h('p', { class: `st ${st}` }, st === 'added' ? icon('check') : null,
      st === 'new' && !showUser
        ? `Надіслано ${dayLabel(r.created_at).toLowerCase()} · чекаємо відповіді`
        : `${STATUS[st]} · ${showUser && r.user?.name ? `${r.user.name}, ` : ''}${dayLabel(r.created_at).toLowerCase()}`),
    r.reply ? h('p', { class: 'reply', text: r.reply }) : null,
    // «Додано» with a title: straight to it (it is in Мій список already); without one, search for it
    st === 'added' && linkAdded ? (r.item_id
      ? h('a', { class: 'btn btn-main btn-sm', href: `#/title/${encodeURIComponent(r.item_id)}` }, icon('play'), 'Дивитися')
      : h('a', { class: 'link', href: `#/search?q=${encodeURIComponent(r.title)}`, text: 'Знайти у FILMIX' })) : null,
    showUser && tmdb ? h('a', { class: 'link', href: tmdb, text: 'Що це за фільм' }) : null,
    extra);
}

export async function render(root, { query }) {
  document.title = 'Попросити фільм – FILMIX';
  const title = h('input', { name: 'title', maxlength: '120', autocomplete: 'off', value: (query.get('title') || '').slice(0, 120) });
  const fTitle = field('rq-t', 'Назва', title);
  const year = h('input', { name: 'year', type: 'number', inputmode: 'numeric', min: '1870', max: '2100' });
  const fYear = field('rq-y', 'Рік, якщо знаєте', year);
  const note = h('textarea', { name: 'note', maxlength: '300', rows: '3' });
  const fNote = field('rq-n', 'Коментар', note, { hint: 'Наприклад, «з українською озвучкою» або «для онуків». До 300 знаків.' });
  const submit = h('button', { class: 'btn btn-main', type: 'submit', text: 'Попросити додати' });
  const form = h('form', { class: 'panel', novalidate: true }, h('h2', { text: 'Який фільм додати?' }), fTitle, fYear, fNote, h('div', { class: 'form-row' }, submit));
  const mine = h('ul', { class: 'req-list' });
  const mineSec = h('section', { class: 'sec' }, h('h2', { class: 'day', text: 'Мої прохання' }), mine);
  root.append(h('div', { class: 'page' },
    h('h1', { text: 'Попросити фільм' }),
    h('p', { class: 'lead', text: 'Напишіть, який фільм або серіал додати. Відповідь з’явиться тут і на головній.' }),
    form, mineSec));

  const load = async () => {
    const r = await api('/api/requests');
    clear(mine);
    const items = r.items || [];
    mineSec.hidden = !items.length;
    mine.append(...items.map((x) => requestCard(x)));
    // The answers are on screen now: mark them read (the notice on Головна goes away).
    if (items.some((x) => x.reply_unread)) {
      api('/api/requests/seen', { method: 'POST', quiet: true }).then(() => getMe(true)).catch(() => {});
    }
  };
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    clearErrors(form);
    const t = title.value.trim();
    const y = year.value.trim();
    if (!t) { fail(fTitle, 'Напишіть назву.'); return; }
    if (y && !(/^\d{4}$/.test(y) && Number(y) >= 1870 && Number(y) <= 2100)) { fail(fYear, 'Рік: чотири цифри, наприклад 2019.'); return; }
    submit.disabled = true;
    try {
      await api('/api/requests', { method: 'POST', body: { title: t, year: y ? Number(y) : null, note: note.value.trim() || null } });
      form.reset();
      title.value = '';
      toast('Прохання надіслано');
      await load();
    } catch (e) {
      if (e.code === 'limit') formError(form, 'Забагато прохань за день. Спробуйте завтра.');
      else if (e.status !== 0) formError(form, 'Не вдалося надіслати. Спробуйте ще раз.');
    }
    submit.disabled = false;
  });
  await load();
  if (title.value) note.focus();
}
