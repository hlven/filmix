import { h, icon, toast, confirmDialog } from '../dom.js';
import { api, logout } from '../api.js';
import { getMe, setUser, getPrefs, savePrefs, resetStore } from '../store.js';
import { field, passwordField, fail, clearErrors, formError, avatarPicker, waitText } from '../forms.js';
import { avatarEl } from '../avatars.js';
import { go, applyTextSize } from '../main.js';

export async function render(root) {
  document.title = 'Мій акаунт – FILMIX';
  const [{ user }, prefs] = await Promise.all([getMe(), getPrefs()]);
  const headAv = avatarEl(user.avatar);
  const headName = h('h1', { text: user.name });

  // name + avatar
  const name = h('input', { name: 'name', autocomplete: 'username', maxlength: '24', value: user.name });
  const fName = field('me-n', 'Ім’я', name, { hint: 'Від 2 до 24 знаків.' });
  const avatars = avatarPicker('me-av', user.avatar, 'Значок');
  const saveP = h('button', { class: 'btn btn-main', type: 'submit', text: 'Зберегти' });
  const profile = h('form', { class: 'panel', novalidate: true }, h('h2', { text: 'Ім’я і значок' }), fName, avatars.el, h('div', { class: 'form-row' }, saveP));
  profile.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    clearErrors(profile);
    const n = name.value.trim().replace(/\s+/g, ' ');
    if ([...n].length < 2) { fail(fName, 'Ім’я має бути щонайменше з 2 знаків.'); return; }
    const body = {};
    if (n !== user.name) body.name = n;
    if (avatars.value() !== user.avatar) body.avatar = avatars.value();
    if (!Object.keys(body).length) { toast('Нічого не змінилось'); return; }
    saveP.disabled = true;
    try {
      const u = await api('/api/me', { method: 'PATCH', body });
      Object.assign(user, u);
      setUser(user);
      toast('Збережено');
      go('#/me', { replace: true });
    } catch (e) {
      if (e.code === 'name_taken') fail(fName, `Ім’я «${n}» уже зайняте.`);
      else if (e.code === 'bad_name') fail(fName, 'Можна літери, цифри, пробіл, дефіс і апостроф.');
      else if (e.status !== 0) formError(profile, 'Не вдалося зберегти.');
    }
    saveP.disabled = false;
  });

  // «Великий текст»
  const big = h('input', { type: 'checkbox', id: 'me-big', checked: prefs.text_size === 'large' });
  big.addEventListener('change', async () => {
    const size = big.checked ? 'large' : 'normal';
    applyTextSize(size);
    await savePrefs({ text_size: size });
  });
  const textSize = h('div', { class: 'panel' }, h('h2', { text: 'Розмір тексту' }),
    h('label', { class: 'switch', for: 'me-big' }, big, h('span', { class: 'track', 'aria-hidden': 'true' }),
      h('span', { class: 'txt' }, h('b', { text: 'Великий текст' }), h('small', { text: 'Більші літери й кнопки на всіх ваших пристроях.' }))));

  // password
  const cur = passwordField('me-pc', 'Поточний пароль');
  const nw = passwordField('me-pn', 'Новий пароль', { autocomplete: 'new-password', hint: 'Щонайменше 6 знаків. На інших пристроях доведеться увійти знову.' });
  const savePw = h('button', { class: 'btn btn-plain', type: 'submit' }, icon('key'), 'Змінити пароль');
  const pw = h('form', { class: 'panel', novalidate: true }, h('h2', { text: 'Пароль' }), cur.el, nw.el, h('div', { class: 'form-row' }, savePw));
  pw.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    clearErrors(pw);
    if (!cur.input.value) { fail(cur.el, 'Введіть поточний пароль.'); return; }
    if (nw.input.value.length < 6) { fail(nw.el, 'Новий пароль закороткий: потрібно щонайменше 6 знаків.'); return; }
    savePw.disabled = true;
    try {
      await api('/api/me/password', { method: 'POST', body: { current: cur.input.value, new: nw.input.value } });
      pw.reset();
      toast('Пароль змінено');
    } catch (e) {
      if (e.code === 'bad_password') fail(cur.el, 'Поточний пароль не підходить.');
      else if (e.code === 'weak_password') fail(nw.el, 'Пароль має бути від 6 до 128 знаків.');
      else if (e.status === 429) formError(pw, waitText(e));
      else if (e.status !== 0) formError(pw, 'Не вдалося змінити пароль.');
    }
    savePw.disabled = false;
  });

  const out = h('button', { class: 'btn btn-plain', type: 'button' }, icon('out'), 'Вийти');
  out.addEventListener('click', async () => { await logout(); resetStore(); go('#/login', { replace: true }); });
  const outAll = h('button', { class: 'btn btn-text', type: 'button', text: 'Вийти на всіх пристроях' });
  outAll.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Вийти на всіх пристроях?', text: 'На кожному телефоні й комп’ютері доведеться знову ввести ім’я і пароль.', ok: 'Вийти всюди' });
    if (!ok) return;
    await logout(true);
    resetStore();
    go('#/login', { replace: true });
  });

  root.append(h('div', { class: 'page' },
    h('div', { class: 'me-head' }, headAv, headName),
    h('p', { class: 'lead', text: 'Мій акаунт: розмір тексту, прохання, ім’я і пароль.' }),
    h('div', { class: 'me-links' },
      h('a', { class: 'btn btn-plain', href: '#/requests' }, icon('ask'), 'Попросити фільм'),
      h('a', { class: 'btn btn-plain', href: '#/list' }, icon('list'), 'Мій список'),
      user.is_admin ? h('a', { class: 'btn btn-plain', href: '#/admin' }, icon('gear'), 'Керування') : null),
    textSize, profile, pw,
    h('div', { class: 'stack' }, out, outAll)));
}
