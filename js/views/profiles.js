import { h, clear, icon, toast, put } from '../dom.js';
import { api, logout } from '../api.js';
import { getMe, setMe, resetStore } from '../store.js';
import { go } from '../main.js';

export const AVATARS = ['🦊', '🐻', '🐰', '🦉', '🐱', '🐶', '🐢', '🦔', '🐝', '🌻', '🍒', '🌙', '⭐', '🚀', '⚽', '🎈', '👵', '👴', '👩', '👨', '👧', '👦', '👶', '🐘'];

export async function render(root) {
  const me = await getMe(true);
  const wrap = h('section', { class: 'profiles' });
  root.append(wrap);
  showList(wrap, me);
}

function showList(wrap, me) {
  clear(wrap);
  const grid = h('ul', { class: 'profile-grid', role: 'list' });
  for (const p of me.profiles || []) {
    const current = me.profile?.id === p.id;
    grid.append(h('li', null, h('button', {
      class: `profile-tile${current ? ' current' : ''}`,
      'aria-label': `${p.name}${p.kids ? ', дитячий профіль' : ''}${current ? ', зараз обрано' : ''}`,
      onclick: (ev) => choose(ev.currentTarget, p),
    },
    h('span', { class: 'profile-avatar', 'aria-hidden': 'true', text: p.avatar || '🙂' }),
    h('span', { class: 'profile-name', text: p.name }),
    p.kids ? h('span', { class: 'profile-kids', text: 'дитячий' }) : null)));
  }
  if ((me.profiles || []).length < 12) {
    grid.append(h('li', null, h('button', { class: 'profile-tile add', onclick: () => showForm(wrap, me) },
      h('span', { class: 'profile-avatar' }, icon('plus')),
      h('span', { class: 'profile-name', text: 'Додати' }))));
  }
  put(wrap,
    h('h1', { class: 'page-title center', text: 'Хто дивиться?' }),
    (me.profiles || []).length ? null : h('p', { class: 'lead center', text: 'Створіть профіль для кожного, хто дивиться. Так FILMIX пам’ятає, хто на якій хвилині зупинився.' }),
    grid,
    h('div', { class: 'profiles-foot' },
      h('button', {
        class: 'btn btn-quiet',
        onclick: async () => { await logout(); resetStore(); go('#/login', { replace: true }); },
        text: 'Вийти з FILMIX на цьому пристрої',
      })),
  );
  if (!(me.profiles || []).length) showForm(wrap, me, true);
  else wrap.querySelector('.profile-tile.current, .profile-tile')?.focus();
}

async function choose(btn, p) {
  btn.disabled = true;
  try {
    const r = await api('/api/profile/select', { method: 'POST', body: { profile_id: p.id } });
    const me = await getMe(true).catch(() => null);
    if (me) setMe({ ...me, profile: r.profile || p });
    go('#/');
  } catch (e) {
    btn.disabled = false;
    if (e.status) toast('Не вдалося обрати профіль. Спробуйте ще раз.');
  }
}

function showForm(wrap, me, first = false) {
  clear(wrap);
  let avatar = AVATARS[(me.profiles || []).length % AVATARS.length];
  const name = h('input', { id: 'pname', class: 'field-input', maxlength: '24', required: true, autocomplete: 'off', enterkeyhint: 'done' });
  const picker = h('div', { class: 'emoji-grid', role: 'radiogroup', 'aria-label': 'Аватар' });
  const renderPicker = () => {
    clear(picker);
    for (const a of AVATARS) {
      const on = a === avatar;
      picker.append(h('button', {
        type: 'button', class: `emoji${on ? ' on' : ''}`, role: 'radio', 'aria-checked': String(on), 'aria-label': a,
        tabindex: on ? '0' : '-1',
        onclick: () => { avatar = a; renderPicker(); picker.querySelector('.on')?.focus(); },
      }, a));
    }
  };
  picker.addEventListener('keydown', (ev) => {
    const i = AVATARS.indexOf(avatar);
    const step = { ArrowRight: 1, ArrowDown: 6, ArrowLeft: -1, ArrowUp: -6 }[ev.key];
    if (!step) return;
    ev.preventDefault();
    avatar = AVATARS[(i + step + AVATARS.length) % AVATARS.length];
    renderPicker();
    picker.querySelector('.on')?.focus();
  });
  renderPicker();
  const kids = h('input', { type: 'checkbox', id: 'pkids', class: 'switch-input' });
  const msg = h('p', { class: 'form-msg', role: 'alert' });
  const save = h('button', { class: 'btn btn-primary btn-lg', type: 'submit', text: 'Створити профіль' });

  const form = h('form', { class: 'profile-form', novalidate: true },
    h('h1', { class: 'page-title', text: first ? 'Створімо перший профіль' : 'Новий профіль' }),
    h('label', { class: 'field-label', for: 'pname', text: 'Ім’я' }),
    name,
    h('p', { class: 'field-label', id: 'avlabel', text: 'Аватар' }),
    picker,
    h('label', { class: 'switch', for: 'pkids' }, kids, h('span', { class: 'switch-track', 'aria-hidden': 'true' }),
      h('span', { class: 'switch-text' }, h('strong', { text: 'Дитячий профіль' }), h('small', { text: 'Тільки фільми, позначені для дітей' }))),
    msg,
    h('div', { class: 'form-actions' },
      first ? null : h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => showList(wrap, me), text: 'Скасувати' }),
      save));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const n = name.value.trim();
    if (!n) { msg.textContent = 'Напишіть ім’я.'; name.focus(); return; }
    save.disabled = true;
    try {
      const p = await api('/api/profiles', { method: 'POST', body: { name: n, avatar, kids: kids.checked } });
      const fresh = await getMe(true);
      if (fresh.profiles.length === 1 || first) { await choose(save, p); return; }
      showList(wrap, fresh);
    } catch (e) {
      save.disabled = false;
      if (e.code === 'exists') msg.textContent = 'Профіль з таким ім’ям уже є.';
      else if (e.status === 400) msg.textContent = 'Ім’я має бути від 1 до 24 символів.';
      else if (e.status) msg.textContent = 'Не вдалося створити профіль. Можливо, їх уже 12.';
    }
  });
  wrap.append(form);
  name.focus();
}
