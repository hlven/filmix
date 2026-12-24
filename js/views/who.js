// «Хто дивиться?» (SPEC-v2.3 1): every account of the family as a big avatar + name. A tap enters;
// a PIN account asks for its PIN on the keypad; an admin without a PIN gives the password once and
// is then offered to set a PIN. #/who/new is «Додати себе».
import { h, icon, toast } from '../dom.js';
import { avatarEl } from '../avatars.js';
import { pickerAccounts, enterAccount, addSelf, savePin } from '../device.js';
import { enterNeeds, isPin, pinWaitText } from '../entry.js';
import { pinPad, openSheet } from '../sheet.js';
import { passwordField, field, fail, clearErrors, formError, avatarPicker, waitText } from '../forms.js';
import { go, enterHome } from '../main.js';
import { grow } from '../motion.js';
import { authFrame } from './login.js';

export async function render(root, { args }) {
  if (args[0] === 'new') return renderAdd(root);
  document.title = 'Хто дивиться? – FILMIX';
  const grid = h('ul', { class: 'who-grid', 'aria-label': 'Акаунти' });
  const page = h('div', { class: 'who' }, authFrame(false), h('h1', { text: 'Хто дивиться?' }), grid,
    h('p', { class: 'who-alt' }, h('a', { class: 'link', href: '#/login', text: 'Увійти з паролем' })));
  root.append(page);
  let list;
  try {
    list = await pickerAccounts();
  } catch (e) {
    if (e.gone) { toast('Цей пристрій вийшов з FILMIX. Відкрийте запрошення або увійдіть з паролем.'); go('#/welcome', { replace: true }); return; }
    if (e.status === 0) { grid.replaceWith(h('p', { class: 'form-err', text: 'Немає зв’язку із сервером. Перевірте інтернет.' })); return; }
    throw e;
  }
  list.forEach((acc, i) => grid.append(tile(acc, i)));
  grid.classList.toggle('many', list.length > 6);
  grid.append(h('li', { style: { '--i': String(list.length) } },
    h('a', { class: 'who-tile who-add', href: '#/who/new' },
      h('span', { class: 'who-av add', 'aria-hidden': 'true' }, icon('plus')),
      h('span', { class: 'who-name', text: 'Додати себе' }))));
}

function tile(acc, i) {
  const needs = enterNeeds(acc);
  const av = h('span', { class: 'who-av' }, avatarEl(acc.avatar, 'av'),
    needs !== 'none' ? h('span', { class: 'lock', 'aria-hidden': 'true' }, icon('key')) : null);
  const label = `${acc.name}${acc.kids ? ', дитячий акаунт' : ''}${needs === 'pin' ? ', потрібен PIN' : needs === 'password' ? ', потрібен пароль' : ''}`;
  const btn = h('button', { class: 'who-tile', type: 'button', 'aria-label': label, title: acc.name }, av, h('span', { class: 'who-name', text: acc.name }),
    acc.kids ? h('span', { class: 'who-kid', 'aria-hidden': 'true', text: 'Дитячий' }) : null);
  btn.addEventListener('click', () => start(acc, btn, av));
  return h('li', { style: { '--i': String(i) } }, btn);
}

let entering = false;
async function start(acc, btn, av) {
  if (entering) return;
  const needs = enterNeeds(acc);
  if (needs === 'none') {
    entering = true;
    btn.setAttribute('aria-busy', 'true');
    grow(av);
    let later = null; // the list was out of date: the account needs a secret now
    try { await enterAccount(acc.id); enterHome(av); } catch (e) {
      if (e.code === 'pin_required') later = withPin; else if (e.code === 'password_required') later = withPassword; else failed(e);
    } finally { entering = false; btn.removeAttribute('aria-busy'); }
    if (later) later(acc, av);
    return;
  }
  if (needs === 'pin') return withPin(acc, av);
  return withPassword(acc, av);
}

function failed(e) {
  if (e.gone) { toast('Цей пристрій вийшов з FILMIX. Відкрийте запрошення ще раз.'); go('#/welcome', { replace: true }); return; }
  if (e.status === 404) { toast('Цього акаунта вже немає.'); go('#/who', { replace: true }); return; }
  if (e.status === 0) toast('Немає зв’язку із сервером. Перевірте інтернет.');
  else if (e.status === 429) toast(waitText(e));
  else if (e.code === 'pin_locked') toast('Забагато неправильних PIN. Увійдіть з паролем, тоді PIN знову працюватиме.');
  else toast('Не вдалося увійти. Спробуйте ще раз.');
}

async function withPin(acc, av) {
  const pad = pinPad({ title: acc.name, avatar: acc.avatar });
  for (;;) {
    const pin = await pad.ask();
    if (pin === null) return;
    try {
      await enterAccount(acc.id, { pin });
      pad.close('ok');
      grow(av);
      setTimeout(() => enterHome(av), 120);
      return;
    } catch (e) {
      if (e.code === 'bad_pin' || (e.status === 401 && !e.gone)) pad.fail('Неправильний PIN. Спробуйте ще раз.');
      else if (e.status === 429) pad.lock(pinWaitText(e.data?.retry_after_s), e.data?.retry_after_s);
      else { pad.close('error'); failed(e); return; }
    }
  }
}

// An admin without a PIN yet: the password once, then «Задайте PIN».
function withPassword(acc, av) {
  const pass = passwordField('wp', 'Пароль');
  const submit = h('button', { class: 'btn btn-main btn-block', type: 'submit', text: 'Увійти' });
  const form = h('form', { novalidate: true }, pass.el, submit);
  const sheet = openSheet({
    label: acc.name, cls: 'pass-sheet',
    content: [avatarEl(acc.avatar, 'av pin-av'), h('h2', { class: 'pin-title', text: acc.name }),
      h('p', { class: 'pin-sub', text: 'Введіть пароль. Потім задасте PIN і далі входитимете за ним.' }), form],
  });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    clearErrors(form);
    if (!pass.input.value) { fail(pass.el, 'Введіть пароль.'); return; }
    submit.disabled = true;
    try {
      await enterAccount(acc.id, { password: pass.input.value });
      const password = pass.input.value;
      sheet.close('ok');
      setTimeout(() => offerPin(acc, av, password), 220);
    } catch (e) {
      submit.disabled = false;
      if (e.code === 'bad_password' || (e.status === 401 && !e.gone)) fail(pass.el, 'Пароль не підходить. Перевірте розкладку клавіатури.');
      else if (e.status === 429) formError(form, waitText(e));
      else { sheet.close('error'); failed(e); }
    }
  });
  pass.input.focus();
}

/** «Задайте PIN»: new + repeat, saved with PUT /api/me/pin; «Не зараз» goes on to Головна. */
function offerPin(acc, av, password) {
  let skipped = false;
  const later = h('button', { class: 'btn btn-text', type: 'button', text: 'Не зараз' });
  const pad = pinPad({ title: 'Задайте PIN', avatar: acc.avatar, sub: 'Чотири цифри. Потім вхід у цей акаунт буде за PIN, без пароля.', extra: h('div', { class: 'pin-extra' }, later), onClose: () => { if (!skipped) enterHome(null); } });
  later.addEventListener('click', () => { pad.close('later'); });
  (async () => {
    for (;;) {
      const a = await pad.ask({ title: 'Задайте PIN', sub: 'Чотири цифри. Потім вхід у цей акаунт буде за PIN, без пароля.' });
      if (a === null) return;
      const b = await pad.ask({ title: 'Ще раз той самий PIN', sub: 'Щоб не помилитися.' });
      if (b === null) return;
      if (a !== b) { pad.fail('PIN-коди різні. Почнімо спочатку.'); continue; }
      try {
        await savePin({ pin: a, current_password: password }); // an admin's first PIN needs the password
        skipped = true;
        pad.close('ok');
        toast('PIN збережено');
        setTimeout(() => enterHome(av), 120);
        return;
      } catch (e) {
        if (e.status === 0) pad.fail('Немає зв’язку із сервером.', { clear: true });
        else pad.fail('Не вдалося зберегти PIN. Спробуйте інший.');
      }
    }
  })();
}

// ---------- «Додати себе» ----------
function renderAdd(root) {
  document.title = 'Додати себе – FILMIX';
  const name = h('input', { name: 'name', autocomplete: 'nickname', autocapitalize: 'words', maxlength: '24' });
  const fName = field('an', 'Ім’я', name, { hint: 'Так вас бачитимуть рідні. Від 2 до 24 знаків.' });
  const avatars = avatarPicker('aav', 'a5', 'Ваш значок');
  const pin = h('input', { name: 'pin', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', maxlength: '4', pattern: '[0-9]*' });
  const fPin = field('ap', 'PIN, якщо хочете', pin, { hint: 'Чотири цифри. Без PIN у ваш акаунт може зайти будь-хто з цього пристрою.' });
  const submit = h('button', { class: 'btn btn-main btn-block', type: 'submit', text: 'Додати мене' });
  const form = h('form', { novalidate: true }, fName, avatars.el, fPin, submit);
  pin.addEventListener('input', () => { const v = pin.value.replace(/\D/g, '').slice(0, 4); if (v !== pin.value) pin.value = v; });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    clearErrors(form);
    const n = name.value.trim().replace(/\s+/g, ' ');
    if ([...n].length < 2) { fail(fName, 'Ім’я має бути щонайменше з 2 знаків.'); return; }
    if (pin.value && !isPin(pin.value)) { fail(fPin, 'PIN: рівно чотири цифри. Або залиште поле порожнім.'); return; }
    submit.disabled = true;
    try {
      await addSelf({ name: n, avatar: avatars.value(), pin: pin.value || undefined });
      enterHome(null);
    } catch (e) {
      submit.disabled = false;
      if (e.gone) { toast('Цей пристрій вийшов з FILMIX. Відкрийте запрошення ще раз.'); go('#/welcome', { replace: true }); }
      else if (e.code === 'name_taken') fail(fName, `Ім’я «${n}» уже зайняте. Додайте першу літеру прізвища.`);
      else if (e.code === 'bad_name') fail(fName, 'Можна літери, цифри, пробіл, дефіс і апостроф, від 2 до 24 знаків.');
      else if (e.code === 'bad_pin') fail(fPin, 'PIN: рівно чотири цифри.');
      else if (e.status === 429) formError(form, 'На сьогодні вже додано багато акаунтів. Спробуйте завтра або попросіть адміністратора.');
      else if (e.status === 0) formError(form, 'Немає зв’язку із сервером. Перевірте інтернет.');
      else formError(form, 'Не вдалося додати акаунт. Спробуйте ще раз.');
    }
  });
  const back = h('a', { class: 'round', href: '#/who', 'aria-label': 'Назад до акаунтів' }, icon('back'));
  root.append(h('div', { class: 'auth' }, authFrame(false),
    h('div', { class: 'auth-head' }, back, h('h1', { text: 'Додати себе' })),
    h('p', { class: 'lead', text: 'Ваша історія і список окремо від інших. Пароль не потрібен.' }),
    form));
  name.focus();
}
