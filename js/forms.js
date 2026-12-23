// Form pieces: labelled fields, password with show/hide, inline errors, the avatar picker.
import { h, icon } from './dom.js';
import { AVATAR_IDS, avatarEl } from './avatars.js';

/** Labelled field. `control` is an input/select/textarea; `hint` sits under it. */
export function field(id, label, control, { hint = null, select = false } = {}) {
  control.id = id;
  const hintEl = hint ? h('p', { class: 'hint', id: `${id}-h`, text: hint }) : null;
  if (hintEl) control.setAttribute('aria-describedby', hintEl.id);
  return h('div', { class: 'field', id: `f-${id}` },
    h('label', { for: id, text: label }),
    h('div', { class: `field-box${select ? ' sel' : ''}` }, control),
    hintEl);
}

/** Password field with a show/hide button. Paste is never blocked. */
export function passwordField(id, label, { autocomplete = 'current-password', hint = null } = {}) {
  const input = h('input', { type: 'password', name: id, autocomplete, autocapitalize: 'none', spellcheck: 'false', maxlength: '128' });
  const f = field(id, label, input, { hint });
  const btn = h('button', { class: 'reveal', type: 'button', 'aria-label': 'Показати пароль', 'aria-pressed': 'false' }, icon('eye'));
  btn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'Сховати пароль' : 'Показати пароль');
    btn.replaceChildren(icon(show ? 'eyeoff' : 'eye'));
  });
  f.querySelector('.field-box').append(btn);
  return { el: f, input };
}

/** Show an error next to a field and move focus there. */
export function fail(fieldEl, msg) {
  fieldEl.classList.add('bad');
  fieldEl.querySelector('.err')?.remove();
  const input = fieldEl.querySelector('input, select, textarea');
  const p = h('p', { class: 'err', id: `${fieldEl.id}-e`, text: msg });
  fieldEl.append(p);
  if (input) {
    const hint = fieldEl.querySelector('.hint');
    input.setAttribute('aria-describedby', [hint?.id, p.id].filter(Boolean).join(' '));
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  }
}

export function clearErrors(form) {
  form.querySelectorAll('.bad').forEach((b) => {
    b.classList.remove('bad');
    b.querySelector('.err')?.remove();
    const input = b.querySelector('input, select, textarea');
    if (input) {
      input.removeAttribute('aria-invalid');
      const hint = b.querySelector('.hint');
      if (hint) input.setAttribute('aria-describedby', hint.id); else input.removeAttribute('aria-describedby');
    }
  });
  form.querySelector('.form-err')?.remove();
}

/** Error for the whole form (network, rate limit), placed before the submit button. */
export function formError(form, msg) {
  form.querySelector('.form-err')?.remove();
  const p = h('p', { class: 'form-err', role: 'alert', text: msg });
  const btn = form.querySelector('[type="submit"]');
  if (btn) btn.before(p); else form.append(p);
}

/** 4 x 4 radio grid of the a1..a16 avatars. Read the choice with `picker.value()`. */
export function avatarPicker(name, current = 'a5', legend = 'Ваш значок') {
  const grid = h('div', { class: 'avatars' }, AVATAR_IDS.map((id, i) => h('label', null,
    h('input', { type: 'radio', name, value: id, checked: id === current, 'aria-label': `Значок ${i + 1}` }),
    avatarEl(id))));
  const el = h('fieldset', { class: 'field' }, h('legend', { class: 'lab', text: legend }), grid);
  return { el, value: () => grid.querySelector('input:checked')?.value || current };
}

/** "Зачекайте" text for a 429 answer. */
export function waitText(e) {
  const s = Number(e?.data?.retry_after_s) || 0;
  if (s > 90) return `Забагато спроб. Спробуйте знову за ${Math.ceil(s / 60)} хв.`;
  if (s > 0) return `Забагато спроб. Спробуйте знову за ${s} с.`;
  return 'Забагато спроб. Зачекайте трохи.';
}
