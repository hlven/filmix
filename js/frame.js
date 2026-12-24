// A modal with one YouTube (nocookie) iframe: the trailer player. Opens only from a tap, closes with
// our button, Esc or the system back button, and returns focus to the button that opened it.
import { h, icon } from './dom.js';
import { embedFrameAttrs } from './logic.js';
import { tokens } from './motion.js';

let open = null;

/** @returns {() => void} close function (safe to call twice) */
export function openFrame({ src, title, opener = null }) {
  closeFrame();
  const closeBtn = h('button', { class: 'round', type: 'button', 'aria-label': 'Закрити' }, icon('close'));
  const frame = h('iframe', { src, ...embedFrameAttrs(title) });
  const el = h('div', { class: 'frame-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    closeBtn, h('p', { class: 'fm-title', 'aria-hidden': 'true', text: title }), h('div', { class: 'fm-box' }, frame));
  let pushed = false;
  const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); close(); } };
  const onPop = () => { pushed = false; close(); };
  // Keep keyboard focus inside the dialog (close button <-> iframe).
  const onFocus = (ev) => { if (!el.contains(ev.target)) closeBtn.focus(); };
  function close() {
    if (!el.isConnected || el.classList.contains('closing')) return;
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusin', onFocus, true);
    window.removeEventListener('popstate', onPop);
    el.classList.add('closing'); // backdrop fades, panel drops: 200 ms, then gone
    setTimeout(() => el.remove(), tokens().sheetOut);
    document.body.style.overflow = '';
    open = null;
    if (pushed) { pushed = false; history.back(); }
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }
  closeBtn.addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('focusin', onFocus, true);
  // The phone's back button closes the trailer instead of leaving the title page.
  history.pushState({ fxFrame: 1 }, '', location.href);
  pushed = true;
  window.addEventListener('popstate', onPop);
  document.body.append(el);
  document.body.style.overflow = 'hidden';
  closeBtn.focus();
  open = close;
  return close;
}

export function closeFrame() { if (open) open(); }
