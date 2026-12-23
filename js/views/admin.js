import { h, clear, icon, toast, confirmDialog } from '../dom.js';
import { api } from '../api.js';
import { getMe, invalidateCatalog } from '../store.js';
import { formatBytes, episodeLabel, adminDeletePath } from '../util.js';

export async function render(root) {
  const page = h('div', { class: 'admin' }, h('h1', { class: 'page-title', text: 'Керування' }));
  root.append(page);
  const disk = h('section', { class: 'panel', 'aria-busy': 'true' }, h('h2', { class: 'panel-title', text: 'Диск сервера' }), h('span', { class: 'skel skel-line' }));
  const items = h('section', { class: 'panel' }, h('h2', { class: 'panel-title', text: 'Фільми й серіали' }), h('span', { class: 'skel skel-line' }));
  const profiles = h('section', { class: 'panel' }, h('h2', { class: 'panel-title', text: 'Профілі' }));
  const pw = h('section', { class: 'panel' }, h('h2', { class: 'panel-title', text: 'Сімейний пароль' }));
  page.append(disk, items, profiles, pw);

  await Promise.all([drawDisk(disk), drawItems(items, disk), drawProfiles(profiles)]);
  drawPassword(pw);
}

async function drawDisk(sec) {
  const s = await api('/api/admin/stats');
  clear(sec).removeAttribute('aria-busy');
  const total = s.disk_total_bytes || 1;
  const used = Math.max(0, total - s.disk_free_bytes);
  const other = Math.max(0, used - s.library_bytes - s.incoming_bytes);
  const pct = (n) => `${Math.max(0, Math.min(100, (n / total) * 100)).toFixed(2)}%`;
  const low = s.disk_free_bytes < s.min_free_bytes * 1.2;
  sec.append(
    h('h2', { class: 'panel-title', text: 'Диск сервера' }),
    h('div', { class: 'disk', role: 'img', 'aria-label': `Вільно ${formatBytes(s.disk_free_bytes)} з ${formatBytes(total)}` },
      h('span', { class: 'disk-lib', style: { width: pct(s.library_bytes) } }),
      h('span', { class: 'disk-inc', style: { width: pct(s.incoming_bytes) } }),
      h('span', { class: 'disk-other', style: { width: pct(other) } }),
      h('span', { class: 'disk-min', style: { left: `calc(100% - ${pct(s.min_free_bytes)})` }, title: 'Мінімум вільного місця' })),
    h('ul', { class: 'disk-legend' },
      h('li', null, h('i', { class: 'sw sw-lib' }), `Бібліотека: ${formatBytes(s.library_bytes)} з ліміту ${formatBytes(s.library_cap_bytes)}`),
      s.incoming_bytes ? h('li', null, h('i', { class: 'sw sw-inc' }), `Завантажується: ${formatBytes(s.incoming_bytes)}`) : null,
      h('li', null, h('i', { class: 'sw sw-other' }), `Інше на диску: ${formatBytes(other)}`),
      h('li', { class: low ? 'warn' : '' }, h('i', { class: 'sw sw-free' }), `Вільно: ${formatBytes(s.disk_free_bytes)} (мінімум ${formatBytes(s.min_free_bytes)})`)),
    h('p', { class: 'muted', text: `Назв у бібліотеці: ${s.items ?? 0}` }));
}

async function drawItems(sec, diskSec) {
  const r = await api('/api/admin/items');
  const list = r.items || [];
  clear(sec).append(h('h2', { class: 'panel-title', text: 'Фільми й серіали' }));
  if (!list.length) { sec.append(h('p', { class: 'muted', text: 'Поки нічого. Додайте фільми через імпорт на комп’ютері.' })); return; }
  const ul = h('ul', { class: 'adm-list' });
  for (const it of list) {
    const info = h('span', { class: 'muted' });
    const drawInfo = () => { info.textContent = [it.year, it.type === 'series' ? `серіал, серій: ${it.episodes_count || 0}` : 'фільм', formatBytes(it.size_bytes)].filter(Boolean).join(' · '); };
    drawInfo();
    const isSeries = it.type === 'series';
    const li = h('li', { class: 'adm-item' },
      h('div', { class: 'adm-main' }, h('strong', { text: it.title }), info),
      h('div', { class: 'adm-actions' },
        isSeries ? h('button', {
          class: 'btn btn-ghost btn-sm', 'aria-expanded': 'false',
          onclick: (ev) => toggleEpisodes(li, it, ev.currentTarget, drawInfo, diskSec),
        }, icon('next'), h('span', { text: 'Серії' })) : null,
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => editItem(li, it, sec, diskSec) }, icon('edit'), h('span', { text: 'Змінити' })),
        h('button', {
          class: 'btn btn-danger-quiet btn-sm',
          onclick: async () => {
            const ok = await confirmDialog({ title: `Видалити «${it.title}»?`, text: `Файли (${formatBytes(it.size_bytes)}) буде стерто із сервера назавжди, разом із переглядами.`, ok: 'Видалити', danger: true });
            if (!ok) return;
            try {
              const d = await api(adminDeletePath(it.id), { method: 'DELETE' });
              toast(`Видалено. Звільнено ${formatBytes(d.freed_bytes)}.`);
              invalidateCatalog();
              li.remove();
              drawDisk(diskSec).catch(() => {});
            } catch { toast('Не вдалося видалити.'); }
          },
        }, icon('trash'), h('span', { text: 'Видалити' }))));
    ul.append(li);
  }
  sec.append(ul);
}

/** Episode list of a series with a delete button per episode (DELETE ...?episode_id=). */
async function toggleEpisodes(li, it, btn, drawInfo, diskSec) {
  const open = li.querySelector('.adm-eps');
  if (open) { open.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
  let meta;
  try { meta = await api(`/api/admin/items/${encodeURIComponent(it.id)}/meta`); } catch { toast('Не вдалося відкрити.'); return; }
  if (li.querySelector('.adm-eps')) return; // a second click arrived while loading
  const eps = meta.episodes || [];
  const ul = h('ul', { class: 'adm-list adm-eps', 'aria-label': `Серії «${it.title}»` });
  if (!eps.length) ul.append(h('li', { class: 'adm-item muted', text: 'Серій немає.' }));
  for (const ep of eps) {
    const label = [episodeLabel(ep), ep.title].filter(Boolean).join(' · ');
    const size = ep.media?.size_bytes || 0;
    const row = h('li', { class: 'adm-item' },
      h('div', { class: 'adm-main' }, h('span', { text: label }), size ? h('span', { class: 'muted', text: formatBytes(size) }) : null),
      h('div', { class: 'adm-actions' }, h('button', {
        class: 'btn btn-danger-quiet btn-sm', 'aria-label': `Видалити серію ${label}`,
        onclick: async () => {
          const ok = await confirmDialog({
            title: `Видалити серію ${episodeLabel(ep)}?`,
            text: `«${it.title}», ${label}${size ? ` (${formatBytes(size)})` : ''}: файли серії буде стерто із сервера назавжди, разом із переглядами. Інші серії залишаться.`,
            ok: 'Видалити серію',
            danger: true,
          });
          if (!ok) return;
          try {
            const d = await api(adminDeletePath(it.id, ep.id), { method: 'DELETE' });
            toast(`Серію видалено. Звільнено ${formatBytes(d.freed_bytes)}.`);
            invalidateCatalog();
            row.remove();
            it.episodes_count = Math.max(0, (it.episodes_count || 1) - 1);
            it.size_bytes = Math.max(0, (it.size_bytes || 0) - (d.freed_bytes || 0));
            drawInfo();
            if (!ul.children.length) ul.append(h('li', { class: 'adm-item muted', text: 'Серій немає.' }));
            drawDisk(diskSec).catch(() => {});
          } catch { toast('Не вдалося видалити серію.'); }
        },
      }, icon('trash'), h('span', { text: 'Видалити' }))));
    ul.append(row);
  }
  li.append(ul);
  btn.setAttribute('aria-expanded', 'true');
}

async function editItem(li, it, sec, diskSec) {
  if (li.querySelector('form')) return;
  let meta;
  try { meta = await api(`/api/admin/items/${encodeURIComponent(it.id)}/meta`); } catch { toast('Не вдалося відкрити.'); return; }
  const f = (id, label, el) => h('div', { class: 'field' }, h('label', { class: 'field-label', for: id, text: label }), el);
  const uid = `e-${it.id}`;
  const title = h('input', { id: `${uid}-t`, class: 'field-input', value: meta.title || '', required: true });
  const orig = h('input', { id: `${uid}-o`, class: 'field-input', value: meta.original_title || '' });
  const year = h('input', { id: `${uid}-y`, class: 'field-input', inputmode: 'numeric', value: meta.year ?? '' });
  const overview = h('textarea', { id: `${uid}-d`, class: 'field-input', rows: '4' });
  overview.value = meta.overview || '';
  const genres = h('input', { id: `${uid}-g`, class: 'field-input', value: (meta.genres || []).join(', ') });
  const kids = h('input', { type: 'checkbox', id: `${uid}-k`, class: 'switch-input', checked: !!meta.kids });
  const msg = h('p', { class: 'form-msg', role: 'alert' });
  const form = h('form', { class: 'adm-edit', novalidate: true },
    f(`${uid}-t`, 'Назва українською', title),
    f(`${uid}-o`, 'Оригінальна назва', orig),
    f(`${uid}-y`, 'Рік', year),
    f(`${uid}-g`, 'Жанри, через кому', genres),
    f(`${uid}-d`, 'Опис', overview),
    h('label', { class: 'switch', for: `${uid}-k` }, kids, h('span', { class: 'switch-track', 'aria-hidden': 'true' }), h('span', { class: 'switch-text' }, h('strong', { text: 'Для дітей' }))),
    msg,
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => form.remove(), text: 'Скасувати' }),
      h('button', { type: 'submit', class: 'btn btn-primary', text: 'Зберегти' })));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const y = year.value.trim();
    if (!title.value.trim()) { msg.textContent = 'Назва потрібна.'; return; }
    if (y && !/^\d{4}$/.test(y)) { msg.textContent = 'Рік: чотири цифри, наприклад 2024.'; return; }
    const body = {
      title: title.value.trim(),
      original_title: orig.value.trim(),
      year: y ? Number(y) : null,
      overview: overview.value.trim(),
      genres: genres.value.split(',').map((g) => g.trim()).filter(Boolean),
      kids: kids.checked,
    };
    try {
      await api(`/api/admin/items/${encodeURIComponent(it.id)}`, { method: 'PATCH', body });
      invalidateCatalog();
      toast('Збережено.');
      await drawItems(sec, diskSec);
    } catch { msg.textContent = 'Не вдалося зберегти.'; }
  });
  li.append(form);
  title.focus();
}

async function drawProfiles(sec) {
  const me = await getMe(true);
  clear(sec).append(h('h2', { class: 'panel-title', text: 'Профілі' }));
  if (!me.profiles?.length) { sec.append(h('p', { class: 'muted', text: 'Профілів ще немає.' })); return; }
  const ul = h('ul', { class: 'adm-list' });
  for (const p of me.profiles) {
    const li = h('li', { class: 'adm-item' },
      h('div', { class: 'adm-main' }, h('strong', null, `${p.avatar || '🙂'} ${p.name}`), p.kids ? h('span', { class: 'muted', text: 'дитячий' }) : null),
      h('div', { class: 'adm-actions' }, h('button', {
        class: 'btn btn-danger-quiet btn-sm',
        onclick: async () => {
          const ok = await confirmDialog({ title: `Видалити профіль «${p.name}»?`, text: 'Історію переглядів цього профілю буде втрачено.', ok: 'Видалити', danger: true });
          if (!ok) return;
          try {
            await api(`/api/profiles/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
            li.remove();
            toast('Профіль видалено.');
            getMe(true).catch(() => {});
          } catch { toast('Не вдалося видалити профіль.'); }
        },
      }, icon('trash'), h('span', { text: 'Видалити' }))));
    ul.append(li);
  }
  sec.append(ul);
}

function drawPassword(sec) {
  const input = h('input', { id: 'fampw', class: 'field-input', type: 'text', minlength: '6', autocomplete: 'new-password', autocapitalize: 'none', spellcheck: 'false' });
  const msg = h('p', { class: 'form-msg', role: 'alert' });
  const form = h('form', { class: 'pw-form', novalidate: true },
    h('p', { class: 'muted', text: 'Новий пароль знадобиться для входу на нових пристроях.' }),
    h('label', { class: 'field-label', for: 'fampw', text: 'Новий пароль, щонайменше 6 символів' }),
    input, msg,
    h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn btn-primary', text: 'Змінити пароль' })));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const v = input.value.trim();
    if (v.length < 6) { msg.textContent = 'Пароль закороткий: потрібно щонайменше 6 символів.'; return; }
    const ok = await confirmDialog({ title: 'Змінити сімейний пароль?', text: 'Старий пароль і старе посилання-запрошення перестануть працювати.', ok: 'Змінити' });
    if (!ok) return;
    try {
      await api('/api/admin/family-password', { method: 'POST', body: { password: v } });
      input.value = '';
      msg.textContent = '';
      toast('Пароль змінено.');
    } catch { msg.textContent = 'Не вдалося змінити пароль.'; }
  });
  sec.append(form);
}
