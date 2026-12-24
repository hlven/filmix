import { h, icon, toast, confirmDialog } from '../dom.js';
import { api, logout, hasDevice } from '../api.js';
import { switchAccount, forgetDevice, savePin, pickerAccounts } from '../device.js';
import { pinNudge } from '../rules.js';
import { pinPad, openSheet } from '../sheet.js';
import { pinWaitText, pinNeedsPassword } from '../entry.js';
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

  const out = h('button', { class: 'btn btn-plain', type: 'button' }, icon('user'), 'Змінити акаунт');
  out.addEventListener('click', async () => { await switchAccount(); go(hasDevice() ? '#/who' : '#/welcome', { dir: 'back' }); });
  const outAll = h('button', { class: 'btn btn-text', type: 'button', text: 'Вийти на всіх пристроях' });
  outAll.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Вийти на всіх пристроях?', text: 'На кожному телефоні й комп’ютері доведеться знову вибрати свій акаунт.', ok: 'Вийти всюди' });
    if (!ok) return;
    await logout(true);
    resetStore();
    go(hasDevice() ? '#/who' : '#/welcome', { replace: true });
  });
  const forget = hasDevice() ? h('button', { class: 'btn btn-danger-quiet', type: 'button' }, icon('out'), 'Забути цей пристрій') : null;
  forget?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Забути цей пристрій?',
      text: 'Тут більше не буде списку акаунтів. Щоб знову дивитися на цьому пристрої, знадобиться запрошення або пароль. Акаунти й історія залишаться.',
      ok: 'Забути', danger: true,
    });
    if (!ok) return;
    try { await forgetDevice(); } catch { /* forgotten here anyway */ }
    go('#/welcome', { replace: true });
  });

  // audit fix 16: text size, PIN, name, password; then this device; then security
  out.className = 'btn btn-main';
  const kidsHere = hasDevice() && !user.kids && !user.is_admin && !user.has_pin
    ? await pickerAccounts().then((a) => pinNudge({ user, accounts: a })).catch(() => false) : false;
  root.append(h('div', { class: 'page me-page' },
    h('div', { class: 'me-head' }, headAv, headName),
    textSize, pinPanel(user, kidsHere), profile, user.has_password === false ? null : pw,
    h('section', { class: 'panel' }, h('h2', { text: 'Цей пристрій' }), h('div', { class: 'form-row' }, out, forget)),
    h('section', { class: 'panel' }, h('h2', { text: 'Безпека' }),
      h('p', { class: 'muted', text: 'Якщо загубили телефон або увійшли на чужому комп’ютері.' }), h('div', { class: 'form-row' }, outAll))));
}

// ---------- PIN (SPEC-v2.3 1): set, change, remove (an admin can only change it) ----------
function pinPanel(user, kidsHere = false) {
  const has = !!user.has_pin;
  const state = h('p', { class: 'muted', text: has
    ? 'PIN увімкнено. Без нього у ваш акаунт не зайти.'
    : kidsHere ? 'На цьому пристрої є дитячий акаунт. Задайте PIN, щоб дитина не зайшла у ваш.'
    : user.is_admin ? 'PIN не задано: для входу потрібен пароль.' : 'PIN не задано: з цього пристрою у ваш акаунт може зайти будь-хто.' });
  const setBtn = h('button', { class: 'btn btn-plain', type: 'button' }, icon('key'), has ? 'Змінити PIN' : 'Задати PIN');
  const rmBtn = has && !user.is_admin ? h('button', { class: 'btn btn-text', type: 'button', text: 'Прибрати PIN' }) : null;
  setBtn.addEventListener('click', () => pinFlow(user, has ? 'change' : 'set'));
  rmBtn?.addEventListener('click', () => pinFlow(user, 'remove'));
  return h('div', { class: 'panel' }, h('h2', { text: 'PIN' }), state,
    user.is_admin ? h('p', { class: 'muted', text: 'Для адміністратора PIN обов’язковий: прибрати його не можна, лише змінити.' }) : null,
    h('div', { class: 'form-row' }, setBtn, rmBtn));
}

/** One keypad for the whole flow: current PIN (or the password instead), new PIN, the new one again. */
function pinFlow(user, mode) {
  let usePassword = false;
  const pwLink = mode !== 'set' && user.has_password !== false ? h('button', { class: 'btn btn-text', type: 'button', text: 'Не пам’ятаю PIN: ввести пароль' }) : null;
  const firstAdminPin = pinNeedsPassword(user, mode);
  const pad = firstAdminPin ? null : pinPad({ title: mode === 'set' ? 'Новий PIN' : 'Поточний PIN', avatar: user.avatar, extra: pwLink ? h('div', { class: 'pin-extra' }, pwLink) : null });
  let password = '';
  const viaPassword = async (sub) => {
    pad?.close('password');
    password = await askPassword(sub);
    if (password) { usePassword = true; run(); }
  };
  pwLink?.addEventListener('click', () => viaPassword());
  const run = async () => {
    const p = usePassword ? pinPad({ title: mode === 'remove' ? 'Прибрати PIN' : 'Новий PIN', avatar: user.avatar }) : pad;
    for (;;) {
      let cur = null;
      if (mode !== 'set' && !usePassword) {
        cur = await p.ask({ title: 'Поточний PIN', sub: 'Введіть PIN, який зараз задано.' });
        if (cur === null) return;
      }
      let next = null;
      if (mode !== 'remove') {
        next = await p.ask({ title: 'Новий PIN', sub: 'Чотири цифри.' });
        if (next === null) return;
        const again = await p.ask({ title: 'Ще раз новий PIN', sub: 'Щоб не помилитися.' });
        if (again === null) return;
        if (again !== next) { p.fail('PIN-коди різні. Почнімо спочатку.'); continue; }
      }
      const body = { pin: next };
      if (cur) body.current_pin = cur;
      if (usePassword) body.current_password = password;
      try {
        await savePin(body);
        user.has_pin = mode !== 'remove';
        setUser(user);
        p.close('ok');
        toast(mode === 'remove' ? 'PIN прибрано' : 'PIN збережено');
        go('#/me', { replace: true });
        return;
      } catch (e) {
        if (e.code === 'bad_pin') p.fail('Поточний PIN не підходить.');
        else if (e.code === 'bad_password') { p.close('error'); toast('Пароль не підходить. Перевірте розкладку клавіатури і спробуйте ще раз.'); return; }
        else if (e.code === 'password_required' && !usePassword && user.has_password !== false) {
          p.close('password');
          password = await askPassword(FIRST_PIN_SUB);
          if (password) { usePassword = true; run(); }
          return;
        } else if (e.status === 429) p.lock(pinWaitText(e.data?.retry_after_s), e.data?.retry_after_s);
        else { p.fail(e.status === 0 ? 'Немає зв’язку із сервером.' : 'Не вдалося зберегти PIN.'); }
      }
    }
  };
  // An admin's first PIN: the server wants the current password, so ask for it before the keypad.
  if (firstAdminPin) viaPassword(FIRST_PIN_SUB);
  else run();
}

const FIRST_PIN_SUB = 'Щоб задати перший PIN, введіть пароль свого акаунта.';

function askPassword(sub = 'Пароль вашого акаунта замість поточного PIN.') {
  return new Promise((resolve) => {
    const pass = passwordField('mpw', 'Пароль');
    const ok = h('button', { class: 'btn btn-main btn-block', type: 'submit', text: 'Далі' });
    const form = h('form', { novalidate: true }, pass.el, ok);
    let value = '';
    const sheet = openSheet({ label: 'Пароль', cls: 'pass-sheet', content: [h('h2', { class: 'pin-title', text: 'Пароль' }), h('p', { class: 'pin-sub', text: sub }), form], onClose: () => resolve(value) });
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (!pass.input.value) { fail(pass.el, 'Введіть пароль.'); return; }
      value = pass.input.value;
      sheet.close('ok');
    });
    pass.input.focus();
  });
}
