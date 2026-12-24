import { h } from '../dom.js';
import { api, setToken } from '../api.js';
import { resetStore, setUser, rememberTempPassword } from '../store.js';
import { go, logoSlot } from '../main.js';
import { deviceName, deviceFromSession } from '../device.js';
import { field, passwordField, fail, clearErrors, formError, waitText } from '../forms.js';
import { posterWall } from './welcome.js';

/** The sign-in screens share the logo. */
export function authFrame() {
  return [h('div', { class: 'auth-top' }, h('a', { class: 'brand-link', href: '#/', 'aria-label': 'FILMIX' }, logoSlot()))];
}

/**
 * Join and password sign-in: the welcome screen's poster wall, dimmer, behind the form on a solid
 * dark panel, so every entry screen looks like one product (static under reduced motion).
 */
export function authScreen(...children) {
  return h('div', { class: 'auth-screen' },
    posterWall(),
    h('div', { class: 'wall-scrim auth-scrim', 'aria-hidden': 'true' }),
    h('div', { class: 'auth auth-panel' }, authFrame(), children));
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
      await deviceFromSession(); // SPEC-v2.3: a password sign-in unlocks this device too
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
  root.append(authScreen(
    h('h1', { text: 'Увійти з паролем' }),
    h('p', { class: 'lead', text: 'Ім’я та пароль вашого акаунта. Після входу цей пристрій покаже акаунти родини.' }),
    form,
    h('p', { class: 'alt' }, 'Є запрошення? ', h('a', { href: '#/join', text: 'Ввести код' })),
    h('p', { class: 'alt muted', text: 'Забули пароль? Попросіть того, хто вас запросив, скинути його.' })));
  name.focus();
}
