import { h, icon } from '../dom.js';
import { api, setToken } from '../api.js';
import { resetStore, setUser } from '../store.js';
import { go, deviceName, takeJoinCode, dropJoinCode } from '../main.js';
import { field, passwordField, fail, clearErrors, formError, avatarPicker, waitText } from '../forms.js';
import { cleanInviteCode } from '../logic.js';
import { authFrame } from './login.js';

export async function render(root) {
  document.title = 'Створити акаунт – FILMIX';
  const fromLink = takeJoinCode();
  const code = h('input', { name: 'code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '64' });
  const fCode = field('jc', 'Код запрошення', code, { hint: 'Його надсилає той, хто запросив вас до FILMIX.' });
  const name = h('input', { name: 'name', autocomplete: 'username', autocapitalize: 'words', maxlength: '24' });
  const fName = field('jn', 'Ім’я', name, { hint: 'Так вас бачитимуть рідні. Від 2 до 24 знаків.' });
  const pass = passwordField('jp', 'Пароль', { autocomplete: 'new-password', hint: 'Щонайменше 6 знаків.' });
  const avatars = avatarPicker('av', 'a5');
  const submit = h('button', { class: 'btn btn-main btn-block', type: 'submit', text: 'Створити акаунт' });
  const codeBlock = fromLink
    ? h('p', { class: 'code-note' }, icon('check'), h('span', { text: 'Код запрошення вже додано з посилання.' }))
    : fCode;
  const form = h('form', { novalidate: true }, codeBlock, fName, pass.el, avatars.el, submit);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    clearErrors(form);
    const c = fromLink || cleanInviteCode(code.value);
    const n = name.value.trim().replace(/\s+/g, ' ');
    if (!fromLink && !c) { fail(fCode, 'Введіть код запрошення з повідомлення.'); return; }
    if ([...n].length < 2) { fail(fName, 'Ім’я має бути щонайменше з 2 знаків.'); return; }
    if (pass.input.value.length < 6) { fail(pass.el, 'Пароль закороткий: потрібно щонайменше 6 знаків.'); return; }
    submit.disabled = true;
    try {
      const r = await api('/api/register', {
        method: 'POST', auth: false, quiet: true,
        body: { code: c, name: n, password: pass.input.value, avatar: avatars.value(), device: deviceName() },
      });
      dropJoinCode();
      setToken(r.token);
      resetStore();
      setUser(r.user);
      go('#/', { replace: true });
    } catch (e) {
      submit.disabled = false;
      if (e.code === 'bad_code') {
        if (fromLink) { dropJoinCode(); formError(form, 'Це запрошення вже не діє. Попросіть нове посилання.'); }
        else fail(fCode, 'Такого коду немає. Перевірте його або попросіть нове запрошення.');
      } else if (e.code === 'name_taken') fail(fName, `Ім’я «${n}» уже зайняте. Додайте прізвище або першу літеру прізвища.`);
      else if (e.code === 'bad_name') fail(fName, 'Можна літери, цифри, пробіл, дефіс і апостроф, від 2 до 24 знаків.');
      else if (e.code === 'weak_password') fail(pass.el, 'Пароль має бути від 6 до 128 знаків.');
      else if (e.status === 429) formError(form, waitText(e));
      else if (e.status === 0) formError(form, 'Немає зв’язку із сервером. Перевірте інтернет.');
      else formError(form, 'Не вдалося створити акаунт. Спробуйте ще раз.');
    }
  });

  root.append(h('div', { class: 'auth' }, authFrame(false),
    h('h1', { text: 'Створити акаунт' }),
    h('p', { class: 'lead', text: 'Ваша історія переглядів і список будуть тільки вашими.' }),
    form,
    h('p', { class: 'alt' }, 'Уже маєте акаунт? ', h('a', { href: '#/login', text: 'Увійти' }))));
  (fromLink ? name : code).focus();
}
