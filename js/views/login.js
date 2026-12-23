import { h } from '../dom.js';
import { api, setToken } from '../api.js';
import { resetStore, setUser, rememberTempPassword } from '../store.js';
import { go, deviceName } from '../main.js';
import { field, passwordField, fail, clearErrors, formError, waitText } from '../forms.js';

const SHELF = ['spring', 'sintel', 'wing-it', 'big-buck-bunny', 'coffee-run'];

/** The login and join screens share the wordmark and (for login) a small shelf of posters. */
export function authFrame(withShelf) {
  return [
    h('div', { class: 'auth-top' }, h('a', { class: 'wordmark', href: '#/login', text: 'FILMIX' })),
    withShelf ? h('div', { class: 'auth-shelf', 'aria-hidden': 'true' },
      SHELF.map((n) => h('span', { class: 'obj' }, h('img', { src: `img/shelf-${n}.webp`, alt: '', width: '168', height: '238' })))) : null,
    withShelf ? h('div', { class: 'auth-plank', 'aria-hidden': 'true' }) : null,
  ];
}

export async function render(root) {
  document.title = 'Вхід – FILMIX';
  const name = h('input', { name: 'name', autocomplete: 'username', autocapitalize: 'words', maxlength: '24', required: true });
  const fName = field('ln', 'Ім’я', name);
  const pass = passwordField('lp', 'Пароль');
  const submit = h('button', { class: 'btn btn-main btn-block', type: 'submit', text: 'Увійти' });
  const form = h('form', { novalidate: true }, fName, pass.el, submit);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    clearErrors(form);
    const n = name.value.trim();
    if (!n) { fail(fName, 'Введіть своє ім’я.'); return; }
    if (!pass.input.value) { fail(pass.el, 'Введіть пароль.'); return; }
    submit.disabled = true;
    try {
      const r = await api('/api/login', { method: 'POST', body: { name: n, password: pass.input.value, device: deviceName() }, auth: false, quiet: true });
      setToken(r.token);
      resetStore();
      setUser(r.user);
      if (r.user?.must_change_password) { rememberTempPassword(pass.input.value); go('#/password', { replace: true }); return; }
      go('#/', { replace: true });
    } catch (e) {
      submit.disabled = false;
      if (e.code === 'bad_credentials') fail(pass.el, 'Ім’я або пароль не підходять. Перевірте розкладку клавіатури і спробуйте ще раз.');
      else if (e.status === 429) formError(form, waitText(e));
      else if (e.status === 0) formError(form, 'Немає зв’язку із сервером. Перевірте інтернет.');
      else formError(form, 'Не вдалося увійти. Спробуйте ще раз.');
    }
  });
  root.append(h('div', { class: 'auth' }, authFrame(true),
    h('h1', { text: 'Вхід' }),
    h('p', { class: 'lead', text: 'Ім’я та пароль, які ви вибрали, коли створювали акаунт.' }),
    form,
    h('p', { class: 'alt' }, 'Є запрошення? ', h('a', { href: '#/join', text: 'Створити акаунт' })),
    h('p', { class: 'alt muted', text: 'Забули пароль? Попросіть того, хто вас запросив, скинути його.' })));
  name.focus();
}
