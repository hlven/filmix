// After an admin reset: the person signs in with the temporary password and sets their own first.
import { h, toast } from '../dom.js';
import { api, logout } from '../api.js';
import { getMe, resetStore, peekTempPassword, clearTempPassword } from '../store.js';
import { passwordField, fail, clearErrors, formError, waitText } from '../forms.js';
import { go } from '../main.js';
import { authFrame } from './login.js';

export async function render(root, { me }) {
  document.title = 'Новий пароль – FILMIX';
  const temp = peekTempPassword();
  const cur = temp ? null : passwordField('np-c', 'Тимчасовий пароль');
  const nw = passwordField('np-n', 'Новий пароль', { autocomplete: 'new-password', hint: 'Щонайменше 6 знаків. Запам’ятайте його або запишіть.' });
  const submit = h('button', { class: 'btn btn-main btn-block', type: 'submit', text: 'Зберегти пароль' });
  const form = h('form', { novalidate: true }, cur?.el, nw.el, submit);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    clearErrors(form);
    const current = temp || cur.input.value;
    if (!current) { fail(cur.el, 'Введіть тимчасовий пароль.'); return; }
    if (nw.input.value.length < 6) { fail(nw.el, 'Пароль закороткий: потрібно щонайменше 6 знаків.'); return; }
    if (nw.input.value === current) { fail(nw.el, 'Придумайте інший пароль, не тимчасовий.'); return; }
    submit.disabled = true;
    try {
      await api('/api/me/password', { method: 'POST', body: { current, new: nw.input.value } });
      clearTempPassword();
      await getMe(true);
      toast('Пароль збережено');
      go('#/', { replace: true });
    } catch (e) {
      submit.disabled = false;
      if (e.code === 'bad_password') {
        if (cur) fail(cur.el, 'Тимчасовий пароль не підходить.');
        else { formError(form, 'Тимчасовий пароль уже не діє. Увійдіть знову.'); }
      } else if (e.code === 'weak_password') fail(nw.el, 'Пароль має бути від 6 до 128 знаків.');
      else if (e.status === 429) formError(form, waitText(e));
      else if (e.status !== 0) formError(form, 'Не вдалося зберегти пароль. Спробуйте ще раз.');
    }
  });
  const out = h('button', { class: 'btn btn-text', type: 'button', text: 'Вийти' });
  out.addEventListener('click', async () => { clearTempPassword(); await logout(); resetStore(); go('#/login', { replace: true }); });
  root.append(h('div', { class: 'auth' }, authFrame(false),
    h('h1', { text: 'Придумайте новий пароль' }),
    h('p', { class: 'lead', text: `${me?.user?.name ? `${me.user.name}, ви` : 'Ви'} увійшли з тимчасовим паролем. Щоб продовжити, задайте свій.` }),
    form, h('p', { class: 'alt' }, out)));
  (cur ? cur.input : nw.input).focus();
}
