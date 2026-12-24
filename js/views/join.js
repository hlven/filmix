// «Маю запрошення»: type or paste the invite code (or it came from a #join= link), unlock this
// device once, then «Хто дивиться?».
import { h, icon } from '../dom.js';
import { go, takeJoinCode, dropJoinCode } from '../main.js';
import { field, fail, clearErrors, formError, waitText } from '../forms.js';
import { codeFromInput } from '../entry.js';
import { unlock } from '../device.js';
import { authScreen } from './login.js';

export async function render(root) {
  document.title = 'Запрошення – FILMIX';
  const fromLink = takeJoinCode();
  const code = h('input', { name: 'code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '64' });
  const fCode = field('jc', 'Код запрошення', code, { hint: 'Наприклад: sonce-kalyna-mlyn-sova-482193. Можна вставити все посилання.' });
  const submit = h('button', { class: 'btn btn-main btn-block', type: 'submit', text: 'Далі' });
  const form = h('form', { novalidate: true, hidden: !!fromLink }, fCode, submit);
  const status = h('p', { class: 'code-note', role: 'status', hidden: !fromLink }, icon('check'), h('span', { text: 'Перевіряємо запрошення з посилання…' }));

  async function send(c, viaLink) {
    clearErrors(form);
    submit.disabled = true;
    try {
      await unlock(c);
      dropJoinCode();
      go('#/who', { replace: true });
    } catch (e) {
      submit.disabled = false;
      status.hidden = true;
      form.hidden = false;
      if (viaLink) dropJoinCode();
      if (e.code === 'bad_code' || e.status === 403) {
        if (viaLink) formError(form, 'Це запрошення вже не діє. Попросіть нове посилання або введіть код.');
        else fail(fCode, 'Такого коду немає. Перевірте його або попросіть нове запрошення.');
      } else if (e.status === 429) formError(form, waitText(e));
      else if (e.status === 0) formError(form, 'Немає зв’язку із сервером. Перевірте інтернет.');
      else formError(form, 'Не вдалося перевірити запрошення. Спробуйте ще раз.');
    }
  }

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const c = codeFromInput(code.value);
    if (!c) { fail(fCode, 'Введіть код із повідомлення або вставте посилання.'); return; }
    send(c, false);
  });

  root.append(authScreen(
    h('h1', { text: 'Запрошення' }),
    h('p', { class: 'lead', text: 'Код потрібен один раз: потім цей пристрій покаже акаунти родини.' }),
    status, form,
    h('p', { class: 'alt' }, 'Немає запрошення? ', h('a', { href: '#/login', text: 'Увійти з паролем' }))));
  if (fromLink) send(fromLink, true);
  else code.focus();
}
