// Sheets: a <dialog> panel that slides up (a bottom sheet on phones, centred on wide screens),
// with the backdrop fading in. Esc, «Закрити» and a tap on the backdrop close it, after the exit
// animation. The PIN keypad is built on it.
import { h, icon } from './dom.js';
import { avatarEl } from './avatars.js';
import { closeAnimated, shake } from './motion.js';
import { pinStep, pinKey, PIN_LEN } from './entry.js';

const open = new Set();

/** Close every open sheet at once (route changes). */
export function closeAllSheets() { for (const d of [...open]) if (d.open) d.close('route'); }

/**
 * @param {{label: string, content: Node[]|Node, cls?: string, anchor?: Element|null, onClose?: (value: string) => void, closable?: boolean}} o
 * anchor: on wide screens the sheet opens as a small popover under that element (the account menu).
 */
export function openSheet({ label, content, cls = '', anchor = null, onClose = null, closable = true }) {
  const back = document.activeElement;
  const x = closable ? h('button', { class: 'sheet-x', type: 'button', 'aria-label': 'Закрити' }, icon('close')) : null;
  const inner = h('div', { class: 'sheet-in' }, x, content);
  const d = h('dialog', { class: `sheet ${cls}`.trim(), 'aria-label': label }, inner);
  const close = (v = 'close') => closeAnimated(d, v);
  x?.addEventListener('click', () => close('close'));
  d.addEventListener('cancel', (ev) => { ev.preventDefault(); if (closable) close('cancel'); });
  d.addEventListener('click', (ev) => { if (ev.target === d && closable) close('backdrop'); });
  d.addEventListener('close', () => {
    open.delete(d);
    d.remove();
    onClose?.(d.returnValue);
    if (d.returnValue !== 'route' && back?.isConnected) back.focus({ preventScroll: true });
  });
  if (anchor && matchMedia('(min-width: 900px)').matches) {
    const r = anchor.getBoundingClientRect();
    d.classList.add('pop');
    d.style.top = `${Math.round(r.bottom + 8)}px`;
    d.style.right = `${Math.round(document.documentElement.clientWidth - r.right)}px`;
  }
  if (closable && !d.classList.contains('pop')) {
    inner.prepend(h('span', { class: 'sheet-grab', 'aria-hidden': 'true' }));
    swipeToClose(d, (v) => d.open && d.close(v));
  }
  document.body.append(d);
  open.add(d);
  d.showModal();
  return { el: d, close };
}

/**
 * Phones: pull a bottom sheet down by its top edge to close it. The sheet follows the finger 1:1
 * (resists upward pulls), and on release it either leaves from where it is (far or fast enough)
 * or settles back. Only from the grab area, so keys and fields keep their taps.
 */
function swipeToClose(d, done) {
  const phone = matchMedia('(max-width: 899px)');
  let y0 = 0, t0 = 0, dy = 0, lastY = 0, lastT = 0, id = null;
  d.addEventListener('pointerdown', (ev) => {
    if (!phone.matches || ev.button !== 0 || d.classList.contains('closing')) return;
    const top = d.getBoundingClientRect().top;
    if (!ev.target.closest('.sheet-grab') || ev.clientY - top > 40) return;
    id = ev.pointerId; y0 = lastY = ev.clientY; t0 = lastT = ev.timeStamp; dy = 0;
    d.getAnimations().forEach((a) => a.finish());
    d.style.transition = 'none';
    d.setPointerCapture?.(id);
  });
  d.addEventListener('pointermove', (ev) => {
    if (ev.pointerId !== id) return;
    const raw = ev.clientY - y0;
    dy = raw > 0 ? raw : raw / 4; // a little give upwards, no more
    d.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
    lastY = ev.clientY; lastT = ev.timeStamp;
  });
  const end = (ev) => {
    if (ev.pointerId !== id) return;
    id = null;
    const v = (ev.clientY - lastY) / Math.max(1, ev.timeStamp - lastT) || (dy / Math.max(1, ev.timeStamp - t0));
    const leave = dy > Math.min(140, d.offsetHeight * 0.3) || (dy > 24 && v > 0.45);
    d.style.transition = `transform ${leave ? 200 : 260}ms cubic-bezier(.22, 1, .36, 1)`;
    d.style.transform = leave ? 'translate3d(0, 100%, 0)' : '';
    if (leave) setTimeout(() => done('swipe'), 200);
    else setTimeout(() => { if (!id) d.style.transition = ''; }, 280);
  };
  d.addEventListener('pointerup', end);
  d.addEventListener('pointercancel', end);
}

/**
 * The big PIN keypad. ask() resolves with four digits (or null when the sheet is closed);
 * fail() shakes and clears the dots; lock() disables the keys for a wait (429).
 * Typed digits, Backspace and pasted text work as well as the keys.
 */
export function pinPad({ title, avatar = null, sub = 'Введіть PIN', extra = null, onClose = null }) {
  let pin = '', busy = false, locked = false, failing = false, resolver = null;
  const dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' }, Array.from({ length: PIN_LEN }, () => h('span', { class: 'dot' })));
  const subEl = h('p', { class: 'pin-sub', text: sub });
  const titleEl = h('h2', { class: 'pin-title', text: title });
  const msg = h('p', { class: 'pin-msg', role: 'status', 'aria-live': 'polite' });
  const said = h('p', { class: 'vh', 'aria-live': 'polite' });
  const key = (label, input, aria) => h('button', { class: 'key', type: 'button', 'aria-label': aria || label, onclick: () => feed(input) }, label);
  const keys = h('div', { class: 'keys' },
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => key(String(n), { digit: String(n) })),
    h('span', { class: 'key-gap', 'aria-hidden': 'true' }),
    key('0', { digit: '0' }),
    h('button', { class: 'key key-back', type: 'button', 'aria-label': 'Стерти цифру', onclick: () => feed({ back: true }) }, icon('back')));
  const sheet = openSheet({
    label: title, cls: 'pin-sheet',
    content: [avatar ? avatarEl(avatar, 'av pin-av') : null, titleEl, subEl, dots, msg, said, keys, extra],
    onClose: (v) => { if (resolver) { const r = resolver; resolver = null; r(null); } onClose?.(v); },
  });
  const d = sheet.el;

  function draw(added) {
    [...dots.children].forEach((el, i) => {
      const on = i < pin.length;
      if (on && !el.classList.contains('on') && added) el.classList.add('pop');
      el.classList.toggle('on', on);
      if (!on) el.classList.remove('pop');
    });
    said.textContent = pin.length ? `Введено цифр: ${pin.length} з ${PIN_LEN}` : '';
  }
  function feed(input) {
    if (busy || locked || !resolver) return;
    const before = pin.length;
    const r = pinStep(pin, input);
    pin = r.pin;
    if (pin.length > before) msg.textContent = '';
    draw(pin.length > before);
    if (r.done) { busy = true; keys.classList.add('busy'); const res = resolver; resolver = null; res(pin); }
  }
  d.addEventListener('keydown', (ev) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const input = pinKey(ev.key);
    if (!input) return;
    ev.preventDefault();
    feed(input);
  });
  d.addEventListener('paste', (ev) => {
    const text = ev.clipboardData?.getData('text') || '';
    if (!text) return;
    ev.preventDefault();
    feed({ paste: text });
  });
  keys.querySelector('.key')?.focus();

  return {
    el: d,
    /** Wait for four digits. */
    ask({ title: t, sub: s } = {}) {
      if (t) titleEl.textContent = t;
      if (s) subEl.textContent = s;
      if (!failing) { pin = ''; busy = false; keys.classList.remove('busy'); draw(false); }
      return new Promise((resolve) => { resolver = resolve; });
    },
    /** Wrong PIN: shake the dots, say why, clear them for the next try. */
    fail(text, { clear = true } = {}) {
      msg.textContent = text;
      const a = shake(dots);
      failing = true;
      const reset = () => { failing = false; if (clear) { pin = ''; draw(false); } busy = false; if (!locked) keys.classList.remove('busy'); };
      if (a) a.finished.then(reset, reset); else reset();
    },
    /** A 429: keys off until the wait is over (at most 15 minutes shown live). */
    lock(text, seconds) {
      locked = true;
      keys.classList.add('busy');
      msg.textContent = text;
      pin = ''; draw(false);
      setTimeout(() => { locked = false; keys.classList.remove('busy'); if (d.open) msg.textContent = ''; }, Math.min(900, Math.max(1, Number(seconds) || 30)) * 1000);
    },
    message(text) { msg.textContent = text; },
    close: (v) => sheet.close(v),
  };
}
