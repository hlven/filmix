import { h } from '../dom.js';
import { login, go } from '../main.js';

export async function render(root) {
  const input = h('input', {
    id: 'pw', class: 'field-input', type: 'password', autocomplete: 'current-password',
    autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', required: true, enterkeyhint: 'go',
  });
  const show = h('button', { type: 'button', class: 'btn btn-quiet btn-sm', 'aria-pressed': 'false', text: 'Показати' });
  show.addEventListener('click', () => {
    const on = input.type === 'password';
    input.type = on ? 'text' : 'password';
    show.textContent = on ? 'Сховати' : 'Показати';
    show.setAttribute('aria-pressed', String(on));
    input.focus();
  });
  const msg = h('p', { class: 'form-msg', role: 'alert' });
  const submit = h('button', { class: 'btn btn-primary btn-lg btn-block', type: 'submit', text: 'Увійти' });

  const form = h('form', { class: 'login-form', novalidate: true },
    h('label', { class: 'field-label', for: 'pw', text: 'Сімейний пароль' }),
    h('div', { class: 'field-row' }, input, show),
    msg, submit);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pw = input.value.trim();
    if (!pw) { msg.textContent = 'Введіть пароль.'; input.focus(); return; }
    submit.disabled = true;
    submit.textContent = 'Входимо…';
    msg.textContent = '';
    try {
      const me = await login(pw);
      go(me.profile ? '#/' : '#/profiles', { replace: true });
    } catch (e) {
      submit.disabled = false;
      submit.textContent = 'Увійти';
      if (e.code === 'bad_password') msg.textContent = 'Пароль не підходить. Перевірте й спробуйте ще раз.';
      else if (e.code === 'too_many_attempts') {
        const min = Math.max(1, Math.ceil((e.data.retry_after_s || 60) / 60));
        msg.textContent = `Забагато спроб. Спробуйте через ${min} хв.`;
      } else if (e.status === 0) msg.textContent = 'Немає зв’язку із сервером.';
      else msg.textContent = 'Не вдалося увійти. Спробуйте ще раз.';
      input.select();
    }
  });

  root.append(h('section', { class: 'login' },
    h('div', { class: 'login-glow', 'aria-hidden': 'true' }),
    h('h1', { class: 'login-brand' }, h('span', { class: 'brand-mark big', text: 'FILMIX' })),
    h('p', { class: 'login-lead', text: 'Наше сімейне кіно. Пароль вам надіслали рідні.' }),
    form));
  setTimeout(() => input.focus(), 50);
}
