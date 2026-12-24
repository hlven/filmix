import { h, clear, icon, toast, confirmDialog, infoDialog, put } from '../dom.js';
import { api } from '../api.js';
import { invalidateCatalog, getCatalog } from '../store.js';
import { formatBytes, adminDeletePath, normalize } from '../util.js';
import { dayLabel, diskSummary, requestMovedText, episodeText } from '../logic.js';
import { avatarEl } from '../avatars.js';
import { field, formError } from '../forms.js';
import { qrSvg } from '../qr.js';
import { requestCard, STATUS } from './requests.js';
import { route } from '../main.js';

// Usability review: one section at a time instead of one very long page.
const SECTIONS = [
  ['people', 'Люди', 'Хто має акаунт, дитячі акаунти, скинути пароль.'],
  ['invite', 'Запрошення', 'Посилання або код, з яким рідні відкривають FILMIX на своєму пристрої.'],
  ['devices', 'Пристрої', 'Де відкрито FILMIX. Будь-який пристрій можна вивести.'],
  ['requests', 'Прохання', 'Які фільми просять додати, і ваша відповідь.'],
  ['titles', 'Фільми', 'Назви, описи, трейлери; видалити фільм або серію.'],
  ['space', 'Місце', 'Скільки місця займають фільми на сервері.'],
];

export async function render(root, { me, args }) {
  document.title = 'Керування – FILMIX';
  const cur = SECTIONS.find(([k]) => k === args[0]) || SECTIONS[0];
  const sec = h('section', { class: 'panel', 'aria-labelledby': 'a-sec', dataset: { h: 'a-sec', title: cur[1] } },
    h('h2', { id: 'a-sec', text: cur[1] }), h('p', { class: 'muted', text: 'Завантаження…' }));
  root.append(h('div', { class: 'page' }, h('h1', { text: 'Керування' }),
    h('nav', { class: 'adm-tabs', 'aria-label': 'Розділи керування' }, SECTIONS.map(([k, t]) =>
      h('a', { class: 'chip', href: `#/admin/${k}`, 'aria-current': k === cur[0] ? 'true' : null, text: t }))),
    h('p', { class: 'adm-help', text: cur[2] }),
    sec));
  const refreshDisk = () => {};
  const draw = {
    people: () => drawUsers(sec, me?.user), invite: () => drawInvite(sec), devices: () => drawDevices(sec), requests: () => drawRequests(sec),
    titles: () => drawItems(sec, refreshDisk), space: () => drawDisk(sec),
  }[cur[0]];
  await draw().catch((e) => { if (e.status !== 0) clear(sec).append(head(sec), h('p', { class: 'form-err', text: 'Не вдалося завантажити.' })); });
}

const head = (sec) => h('h2', { id: sec.dataset.h, text: sec.dataset.title });

// ---------- users ----------
async function drawUsers(sec, self) {
  const r = await api('/api/admin/users');
  const list = h('ul', { class: 'adm-list' });
  clear(sec).append(head(sec), list);
  for (const u of r.users || []) list.append(userRow(u, self, list));
}

function userRow(u, self, list) {
  const sw = (key, label, help) => {
    const input = h('input', { type: 'checkbox', id: `u-${u.id}-${key}`, checked: !!u[key] });
    input.addEventListener('change', async () => {
      try {
        Object.assign(u, await api(`/api/admin/users/${encodeURIComponent(u.id)}`, { method: 'PATCH', body: { [key]: input.checked } }));
        toast('Збережено');
      } catch (e) {
        input.checked = !input.checked;
        toast(e.code === 'last_admin' ? 'Це єдиний адміністратор: спершу призначте іншого.' : 'Не вдалося змінити.');
      }
    });
    return h('label', { class: 'switch', for: input.id }, input, h('span', { class: 'track', 'aria-hidden': 'true' }),
      h('span', { class: 'txt' }, h('b', { text: label }), h('small', { text: help })));
  };
  // Plain sentences, no declined names (the name always stands in quotes after a noun).
  const seen = u.last_seen_at ? `Останній вхід: ${dayLabel(u.last_seen_at).toLowerCase()}.` : 'Ще жодного входу.';
  const facts = `${seen} Переглянуто назв: ${u.titles_watched ?? 0}. Пристроїв, де виконано вхід: ${u.sessions ?? 0}.`;
  const reset = h('button', { class: 'btn btn-plain btn-sm', type: 'button' }, icon('key'), 'Скинути пароль');
  reset.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: `Скинути пароль для «${u.name}»?`, text: 'Буде створено тимчасовий пароль. На всіх пристроях цієї людини доведеться увійти знову.', ok: 'Скинути' });
    if (!ok) return;
    try {
      const r = await api(`/api/admin/users/${encodeURIComponent(u.id)}/reset-password`, { method: 'POST' });
      await infoDialog({
        title: `Тимчасовий пароль для «${u.name}»`,
        text: 'Передайте цей пароль. Він показується лише зараз. Після входу FILMIX попросить придумати новий пароль.',
        big: r.temp_password, copy: true,
      });
    } catch { toast('Не вдалося скинути пароль.'); }
  });
  const del = self?.id === u.id ? null : h('button', { class: 'btn btn-danger-quiet btn-sm', type: 'button' }, icon('trash'), 'Видалити');
  const li = h('li', { class: 'adm-item' },
    h('div', { class: 'adm-main' }, avatarEl(u.avatar),
      h('div', null, h('strong', { text: `${u.name}${self?.id === u.id ? ' (ви)' : ''}` }),
        h('span', { class: 'muted', text: facts }))),
    h('div', { class: 'adm-sub' },
      sw('kids', 'Дитячий акаунт', 'Бачить лише мультфільми й фільми для дітей, без ТБ.'),
      sw('is_admin', 'Адміністратор', 'Може відкривати «Керування»: люди, прохання, фільми.')),
    h('div', { class: 'adm-actions' }, reset, del));
  del?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: `Видалити акаунт «${u.name}»?`, text: 'Зникнуть історія, список і прохання цієї людини. Повернути не вийде.', ok: 'Видалити', danger: true });
    if (!ok) return;
    try {
      await api(`/api/admin/users/${encodeURIComponent(u.id)}`, { method: 'DELETE' });
      li.remove();
      toast('Акаунт видалено');
      list.querySelector('button')?.focus();
    } catch (e) { toast(e.code === 'last_admin' ? 'Не можна видалити єдиного адміністратора.' : 'Не вдалося видалити.'); }
  });
  return li;
}

// ---------- invite ----------
async function drawInvite(sec) {
  const r = await api('/api/admin/invite');
  // Web Share where the phone has it (Viber, Telegram, SMS...), else copy.
  const canShare = typeof navigator.share === 'function';
  const share = canShare ? h('button', { class: 'btn btn-main', type: 'button' }, icon('share'), 'Надіслати запрошення') : null;
  share?.addEventListener('click', async () => {
    try { await navigator.share({ title: 'FILMIX', text: 'Запрошення до сімейного FILMIX. Відкрийте посилання і виберіть себе:', url: r.link }); } catch { /* closed */ }
  });
  const copy = h('button', { class: canShare ? 'btn btn-plain' : 'btn btn-main', type: 'button' }, icon('copy'), 'Копіювати посилання');
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(r.link); toast('Посилання скопійовано'); } catch {
      const sel = getSelection(); const range = document.createRange(); range.selectNodeContents(linkText); sel.removeAllRanges(); sel.addRange(range);
      toast('Виділено. Скопіюйте вручну.');
    }
  });
  const rotate = h('button', { class: 'btn btn-text', type: 'button', text: 'Створити нове запрошення' });
  rotate.addEventListener('click', async () => {
    const revoke = h('input', { type: 'checkbox', id: 'rot-rev' });
    const ok = await confirmDialog({
      title: 'Створити нове запрошення?',
      text: 'Старе посилання і код перестануть працювати. Акаунти залишаться.',
      ok: 'Створити',
      extra: h('label', { class: 'switch dlg-switch', for: 'rot-rev' }, revoke, h('span', { class: 'track', 'aria-hidden': 'true' }),
        h('span', { class: 'txt' }, h('b', { text: 'Також вийти на всіх пристроях' }),
          h('small', { text: 'Кожному пристрою, і цьому теж, знадобиться нове запрошення або пароль.' }))),
    });
    if (!ok) return;
    const all = revoke.checked;
    try {
      await api('/api/admin/invite/rotate', { method: 'POST', body: all ? { revoke_devices: true } : undefined });
      if (all) { toast('Нове запрошення готове. Усі пристрої вийшли.'); route(); return; }
      await drawInvite(sec);
      toast('Нове запрошення готове');
    } catch { toast('Не вдалося.'); }
  });
  const linkText = h('p', { class: 'link-text', text: r.link });
  clear(sec).append(head(sec), h('div', { class: 'invite' },
    h('p', { class: 'muted', text: `Надішліть це посилання рідним або покажіть QR-код. Хто відкриє посилання, побачить на своєму пристрої акаунти родини і зможе додати себе. Код запрошення: ${r.code}` }),
    linkText,
    h('div', { class: 'form-row' }, share, copy, rotate),
    h('div', { class: 'qr' }, qrSvg(r.link, 'QR-код запрошення'))));
}

// ---------- devices (SPEC-v2.3 1) ----------
async function drawDevices(sec) {
  const r = await api('/api/admin/devices');
  const list = h('ul', { class: 'adm-list' });
  clear(sec).append(head(sec), list);
  const none = () => { if (!list.children.length) list.append(h('li', { class: 'muted', text: 'Жоден пристрій ще не відкривав FILMIX.' })); };
  for (const d of r.devices || []) {
    const seen = d.last_seen_at ? `Останній раз: ${dayLabel(d.last_seen_at).toLowerCase()}.` : 'Ще не використовувався.';
    const added = d.created_at ? ` Додано: ${dayLabel(d.created_at).toLowerCase()}.` : '';
    const who = (d.accounts || []).length ? `Акаунти: ${d.accounts.join(', ')}.` : 'Ще ніхто не входив.';
    const out = h('button', { class: 'btn btn-danger-quiet btn-sm', type: 'button' }, icon('out'), 'Вивести');
    const name = d.label || 'Пристрій без назви';
    const li = h('li', { class: 'adm-item' },
      h('div', { class: 'adm-main' }, h('div', null, h('strong', { text: name }), h('span', { class: 'muted', text: `${who} ${seen}${added}` }))),
      h('div', { class: 'adm-actions' }, out));
    out.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: `Вивести «${name}»?`, text: 'На цьому пристрої закриються всі акаунти. Щоб дивитися там знову, знадобиться запрошення або пароль.', ok: 'Вивести', danger: true });
      if (!ok) return;
      try {
        await api(`/api/admin/devices/${encodeURIComponent(d.id)}`, { method: 'DELETE' });
        li.remove();
        none();
        toast('Пристрій виведено');
      } catch (e) { if (e.status !== 401) toast('Не вдалося.'); }
    });
    list.append(li);
  }
  none();
}

// ---------- requests ----------
async function drawRequests(sec, status = 'new') {
  const [r, titles] = await Promise.all([api(`/api/admin/requests${status ? `?status=${status}` : ''}`), getCatalog().catch(() => [])]);
  libTitles = titles.slice().sort((a, b) => a.title.localeCompare(b.title, 'uk'));
  const filter = h('div', { class: 'seasons', role: 'group', 'aria-label': 'Які прохання показати' },
    [['new', 'Нові'], ['added', 'Додані'], ['declined', 'Відхилені'], ['', 'Усі']].map(([v, t]) =>
      h('button', { class: 'chip', type: 'button', 'aria-pressed': String(v === status), text: t, onclick: () => drawRequests(sec, v).catch(() => toast('Не вдалося завантажити.')) })));
  const list = h('ul', { class: 'req-list' });
  clear(sec).append(head(sec), filter, list);
  const items = r.items || [];
  if (!items.length) list.append(h('li', { class: 'muted', text: 'Прохань немає.' }));
  for (const q of items) list.append(requestRow(q, status, list));
}

let libTitles = []; // the library, A–Я, for «Який фільм додали?»

// Saving one request touches only that card, so replies typed into other cards stay.
function requestRow(q, filter, list) {
  const sel = h('select', { name: 'status' }, Object.entries(STATUS).map(([v, t]) => h('option', { value: v, text: t })));
  sel.value = q.status;
  const reply = h('textarea', { name: 'reply', rows: '2', maxlength: '300' });
  reply.value = q.reply || '';
  // «Додано»: pick the title from the library; it then goes into the author's Мій список
  const guess = q.item_id || libTitles.find((i) => normalize(i.title) === normalize(q.title))?.id || '';
  const pick = h('select', { name: 'item_id' }, h('option', { value: '', text: 'Оберіть назву' }), libTitles.map((i) => h('option', { value: String(i.id), text: `${i.title}${i.year ? ` (${i.year})` : ''}` })));
  pick.value = String(guess);
  const fPick = field(`rq-${q.id}-i`, 'Який фільм додали', pick, { select: true, hint: 'Фільм з’явиться в «Моєму списку» автора прохання, якщо він доступний для цього акаунта.' });
  const syncPick = () => { fPick.hidden = sel.value !== 'added'; };
  sel.addEventListener('change', syncPick);
  syncPick();
  const save = h('button', { class: 'btn btn-main btn-sm', type: 'submit', text: 'Зберегти' });
  const del = h('button', { class: 'btn btn-danger-quiet btn-sm', type: 'button' }, icon('trash'), 'Видалити');
  const form = h('form', { class: 'adm-sub', novalidate: true },
    field(`rq-${q.id}-s`, 'Стан', sel, { select: true }),
    fPick,
    field(`rq-${q.id}-r`, 'Відповідь (бачить автор)', reply),
    h('div', { class: 'adm-actions' }, save, del));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const body = { status: sel.value, reply: reply.value.trim() };
      if (sel.value === 'added') {
        const hit = libTitles.find((i) => String(i.id) === pick.value);
        body.item_id = hit ? hit.id : null;
      }
      const saved = await api(`/api/admin/requests/${encodeURIComponent(q.id)}`, { method: 'PATCH', body });
      toast(requestMovedText(saved?.status || sel.value, filter));
      const moved = filter && (saved?.status || sel.value) !== filter;
      if (moved) { card.remove(); if (!list.children.length) list.append(h('li', { class: 'muted', text: 'Прохань немає.' })); return; }
      const fresh = requestRow({ ...q, ...saved }, filter, list);
      card.replaceWith(fresh);
    } catch { formError(form, 'Не вдалося зберегти.'); }
  });
  del.addEventListener('click', async () => {
    if (!await confirmDialog({ title: 'Видалити прохання?', text: `«${q.title}», автор: ${q.user?.name || 'невідомо'}.`, ok: 'Видалити', danger: true })) return;
    try {
      await api(`/api/admin/requests/${encodeURIComponent(q.id)}`, { method: 'DELETE' });
      card.remove();
      if (!list.children.length) list.append(h('li', { class: 'muted', text: 'Прохань немає.' }));
      toast('Видалено');
    } catch { toast('Не вдалося видалити.'); }
  });
  const card = requestCard(q, { showUser: true, extra: form, linkAdded: false });
  return card;
}

// ---------- titles ----------
async function drawItems(sec, refreshDisk) {
  const r = await api('/api/admin/items');
  const list = r.items || [];
  clear(sec).append(head(sec));
  if (!list.length) { sec.append(h('p', { class: 'muted', text: 'Поки нічого. Додайте фільми через імпорт на комп’ютері.' })); return; }
  const ul = h('ul', { class: 'adm-list' });
  for (const it of list) ul.append(itemRow(it, sec, refreshDisk));
  sec.append(ul);
}

function itemRow(it, sec, refreshDisk) {
  const info = h('span', { class: 'muted' });
  const drawInfo = () => {
    info.textContent = `${it.type === 'series' ? `Серіал, серій: ${it.episodes_count || 0}` : 'Фільм'}${it.year ? `, ${it.year}` : ''}. ${formatBytes(it.size_bytes)}`;
  };
  drawInfo();
  const li = h('li', { class: 'adm-item' });
  const eps = it.type === 'series' ? h('button', { class: 'btn btn-plain btn-sm', type: 'button', 'aria-expanded': 'false' }, icon('chev'), 'Серії') : null;
  const edit = h('button', { class: 'btn btn-plain btn-sm', type: 'button' }, icon('edit'), 'Змінити');
  const del = h('button', { class: 'btn btn-danger-quiet btn-sm', type: 'button' }, icon('trash'), 'Видалити');
  put(li, h('div', { class: 'adm-main' }, h('div', null, h('strong', { text: it.title }), info)), h('div', { class: 'adm-actions' }, eps, edit, del));
  eps?.addEventListener('click', () => toggleEpisodes(li, it, eps, drawInfo, refreshDisk));
  edit.addEventListener('click', () => editItem(li, it, sec, refreshDisk));
  del.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: `Видалити «${it.title}»?`, text: `Файли (${formatBytes(it.size_bytes)}) буде стерто із сервера назавжди, разом із переглядами.`, ok: 'Видалити', danger: true });
    if (!ok) return;
    try {
      const d = await api(adminDeletePath(it.id), { method: 'DELETE' });
      toast(`Видалено. Звільнено ${formatBytes(d.freed_bytes)}.`);
      invalidateCatalog();
      li.remove();
      refreshDisk();
    } catch { toast('Не вдалося видалити.'); }
  });
  return li;
}

/** Episode list of a series with a delete button per episode (DELETE ...?episode_id=). */
async function toggleEpisodes(li, it, btn, drawInfo, refreshDisk) {
  const open = li.querySelector('.adm-eps');
  if (open) { open.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
  let meta;
  try { meta = await api(`/api/admin/items/${encodeURIComponent(it.id)}/meta`); } catch { toast('Не вдалося відкрити.'); return; }
  if (li.querySelector('.adm-eps')) return; // a second click arrived while loading
  const ul = h('ul', { class: 'adm-list adm-eps', 'aria-label': `Серії «${it.title}»` });
  const none = () => { if (!ul.children.length) ul.append(h('li', { class: 'adm-item muted', text: 'Серій немає.' })); };
  for (const ep of meta.episodes || []) {
    const epName = episodeText(ep.season, ep.episode);
    const label = `${epName}${ep.title ? `. ${ep.title}` : ''}`;
    const size = ep.media?.size_bytes || 0;
    const b = h('button', { class: 'btn btn-danger-quiet btn-sm', type: 'button', 'aria-label': `Видалити серію ${label}` }, icon('trash'), 'Видалити');
    const row = h('li', { class: 'adm-item' },
      h('div', { class: 'adm-main' }, h('div', null, h('strong', { text: label }), size ? h('span', { class: 'muted', text: formatBytes(size) }) : null)),
      h('div', { class: 'adm-actions' }, b));
    b.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: `Видалити: ${epName.toLowerCase()}?`,
        text: `«${it.title}», ${label}${size ? ` (${formatBytes(size)})` : ''}: файли серії буде стерто із сервера назавжди, разом із переглядами. Інші серії залишаться.`,
        ok: 'Видалити серію', danger: true,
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
        none();
        refreshDisk();
      } catch { toast('Не вдалося видалити серію.'); }
    });
    ul.append(row);
  }
  none();
  li.append(ul);
  btn.setAttribute('aria-expanded', 'true');
}

const trailerLink = (t) => (t?.key ? `https://youtu.be/${t.key}` : '');

async function editItem(li, it, sec, refreshDisk) {
  if (li.querySelector('form')) return;
  let meta;
  try { meta = await api(`/api/admin/items/${encodeURIComponent(it.id)}/meta`); } catch { toast('Не вдалося відкрити.'); return; }
  const uid = `e-${it.id}`;
  const title = h('input', { value: meta.title || '', maxlength: '300' });
  const orig = h('input', { value: meta.original_title || '', maxlength: '300' });
  const year = h('input', { inputmode: 'numeric', value: meta.year ?? '' });
  const overview = h('textarea', { rows: '4' });
  overview.value = meta.overview || '';
  const genres = h('input', { value: (meta.genres || []).join(', ') });
  const oldTrailer = trailerLink(meta.trailer);
  const trailer = h('input', { type: 'url', inputmode: 'url', value: oldTrailer, placeholder: 'https://www.youtube.com/watch?v=…', spellcheck: 'false' });
  const kids = h('input', { type: 'checkbox', id: `${uid}-k`, checked: !!meta.kids });
  const age = h('select', null, [['', 'Не вказано'], ['0+', '0+'], ['6+', '6+'], ['12+', '12+'], ['16+', '16+'], ['18+', '18+']].map(([v, t]) => h('option', { value: v, text: t })));
  age.value = meta.age_rating || '';
  const directors = h('input', { value: (meta.directors || []).join(', ') });
  const cast = h('input', { value: (meta.cast || []).join(', ') });
  const cancel = h('button', { type: 'button', class: 'btn btn-plain', text: 'Скасувати' });
  const form = h('form', { class: 'adm-sub', novalidate: true },
    field(`${uid}-t`, 'Назва українською', title),
    field(`${uid}-o`, 'Оригінальна назва', orig),
    field(`${uid}-y`, 'Рік', year),
    field(`${uid}-g`, 'Жанри, через кому', genres),
    field(`${uid}-d`, 'Опис', overview),
    field(`${uid}-tr`, 'Трейлер на YouTube', trailer, { hint: 'Посилання на відео. Порожнє поле прибирає трейлер.' }),
    field(`${uid}-a`, 'Вік', age, { select: true }),
    field(`${uid}-dr`, 'Режисер, через кому', directors, { hint: 'До 5 імен.' }),
    field(`${uid}-c`, 'У ролях, через кому', cast, { hint: 'До 8 імен.' }),
    h('label', { class: 'switch', for: kids.id }, kids, h('span', { class: 'track', 'aria-hidden': 'true' }), h('span', { class: 'txt' }, h('b', { text: 'Для дітей' }))),
    h('div', { class: 'adm-actions' }, cancel, h('button', { type: 'submit', class: 'btn btn-main', text: 'Зберегти' })));
  cancel.addEventListener('click', () => form.remove());
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const y = year.value.trim();
    if (!title.value.trim()) { formError(form, 'Назва потрібна.'); return; }
    if (y && !/^\d{4}$/.test(y)) { formError(form, 'Рік: чотири цифри, наприклад 2024.'); return; }
    const body = {
      title: title.value.trim(), original_title: orig.value.trim(), year: y ? Number(y) : null,
      overview: overview.value.trim(), genres: genres.value.split(',').map((g) => g.trim()).filter(Boolean), kids: kids.checked,
    };
    const tr = trailer.value.trim();
    if (tr !== oldTrailer) body.trailer_url = tr || null; // sent only when changed
    // v2.2 fields, also only when changed (an older server refuses unknown keys)
    const names = (el, n) => el.value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, n);
    if ((age.value || null) !== (meta.age_rating || null)) body.age_rating = age.value || null;
    const dr = names(directors, 5), cs = names(cast, 8);
    if (dr.join('|') !== (meta.directors || []).join('|')) body.directors = dr;
    if (cs.join('|') !== (meta.cast || []).join('|')) body.cast = cs;
    try {
      await api(`/api/admin/items/${encodeURIComponent(it.id)}`, { method: 'PATCH', body });
      invalidateCatalog();
      toast('Збережено');
      await drawItems(sec, refreshDisk);
    } catch (e) {
      formError(form, e.status === 400 && 'trailer_url' in body ? 'Посилання на трейлер не підходить: потрібне посилання на відео YouTube.' : 'Не вдалося зберегти.');
    }
  });
  li.append(form);
  title.focus();
}

// ---------- space ----------
async function drawDisk(sec) {
  const s = await api('/api/admin/stats');
  const sum = diskSummary(s);
  const cap = s.library_cap_bytes || 1;
  const pct = Math.max(0, Math.min(100, (s.library_bytes / cap) * 100));
  clear(sec).append(head(sec),
    sum.warning ? h('p', { class: 'warn-box', role: 'alert', text: sum.warning }) : null,
    // One bar: how much of the allowed space the films use.
    h('div', { class: 'disk', role: 'img', 'aria-label': sum.lines[0] },
      h('span', { class: 'd-lib', style: { width: `${pct.toFixed(1)}%`, background: s.library_bytes > cap ? 'var(--kalyna-text)' : null } })),
    h('div', { class: 'disk-lines' }, sum.lines.map((t) => h('p', { text: t })),
      h('p', { class: 'muted', text: `Фільмів і серіалів у бібліотеці: ${s.items ?? 0}.` })));
}
