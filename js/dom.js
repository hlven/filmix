// Tiny DOM helpers. No innerHTML with data: everything goes through text nodes.
import { closeAnimated } from './motion.js';

export function h(tag, attrs = null, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') setStyle(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'value' && (tag === 'input' || tag === 'textarea' || tag === 'select')) el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

/** Style object onto a CSSStyleDeclaration. Custom properties ('--r') exist only through setProperty. */
export function setStyle(style, props) {
  for (const [p, x] of Object.entries(props)) {
    if (x === null || x === undefined) continue;
    if (p.startsWith('--')) style.setProperty(p, String(x));
    else style[p] = x;
  }
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** Like el.append(), but skips null/false (native append would print "null"). */
export function put(el, ...children) {
  append(el, children);
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export const SVG_NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

// Stroke icons on a 24 px grid (design option B). A leading "!" marks a filled path.
const PATHS = {
  home: ['M3.5 10.5 12 4l8.5 6.5', 'M5.5 9v10.5h4.5v-6h4v6h4.5V9'],
  search: ['M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0z', 'm15 15 5 5'],
  list: ['M6.5 3.5h11v17l-5.5-4-5.5 4z'],
  listOn: ['!M6.5 3.5h11v17l-5.5-4-5.5 4z'],
  history: ['M4 12a8 8 0 1 0 2.4-5.7', 'M4 4.5v4h4', 'M12 8v4.5l3 2'],
  grid: ['M4 4h6.5v6.5H4z', 'M13.5 4H20v6.5h-6.5z', 'M4 13.5h6.5V20H4z', 'M13.5 13.5H20V20h-6.5z'],
  tv: ['M3.5 7h17v12h-17z', 'M8.5 3 12 7l3.5-4'],
  play: ['!M8 5.5v13l10.5-6.5z'],
  pause: ['M8 5.5v13M16 5.5v13'],
  plus: ['M12 5v14M5 12h14'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  back: ['M15 5l-7 7 7 7'],
  chev: ['m9 5 7 7-7 7'],
  next: ['!M6 5.5v13l9-6.5z', 'M17.5 5v14'],
  restart: ['M5 12a7 7 0 1 0 2-4.9', 'M5 4v4h4'],
  rew: ['M4.5 12a7.5 7.5 0 1 0 2.2-5.3', 'M4.5 4v4h4'],
  fwd: ['M19.5 12a7.5 7.5 0 1 1-2.2-5.3', 'M19.5 4v4h-4'],
  subs: ['M3 5.5h18v13H3z', 'M10.5 10.2a2.2 2.2 0 1 0 0 3.6M17 10.2a2.2 2.2 0 1 0 0 3.6'],
  fs: ['M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'],
  fsExit: ['M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5'],
  eye: ['M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z', 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z'],
  eyeoff: ['M4 4l16 16', 'M9.9 6A10 10 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.8 3.6M6.4 7.6A16 16 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4-.9', 'M10 10a3 3 0 0 0 4 4'],
  close: ['M6 6l12 12M18 6 6 18'],
  audio: ['M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z', 'M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11'],
  mute: ['M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z', 'M16 9.5l5 5M21 9.5l-5 5'],
  voice: ['M4.5 5h15v10.5H10L5.5 19.5v-4h-1z', 'M8 9h8M8 12h5'],
  trash: ['M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13'],
  edit: ['M5 19h3.5L19 8.5 15.5 5 5 15.5z', 'M13.5 7l3.5 3.5'],
  copy: ['M8.5 8.5h11v11h-11z', 'M15.5 8.5v-4h-11v11h4'],
  film: ['M4 4.5h16v15H4z', 'M8 4.5v15M16 4.5v15M4 9h4M4 15h4M16 9h4M16 15h4'],
  ask: ['M12 20.5a8.5 8.5 0 1 0-7.4-4.3L3.5 20.5l4.3-1.1a8.5 8.5 0 0 0 4.2 1.1z', 'M12 8.5v7M8.5 12h7'],
  gear: ['M4 7h9M17 7h3M15 4.5v5M4 17h3M11 17h9M9 14.5v5'],
  key: ['M14.5 9.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0z', 'm13.5 12.5 7 7M17.5 16.5l2-2'],
  out: ['M14 4.5H5v15h9', 'M10 12h10M16.5 8.5 20 12l-3.5 3.5'],
  user: ['M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0z', 'M4.5 20c.8-3.6 3.9-6 7.5-6s6.7 2.4 7.5 6'],
  compass: ['M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z', 'm15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z'],
  star: ['!M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z'],
  share: ['M12 15V3.5', 'M8 7l4-4 4 4', 'M6 11H4.5v9.5h15V11H18'],
  bell: ['M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z', 'M10 20.5a2 2 0 0 0 4 0'],
  external: ['M14 4.5h5.5V10', 'M19.5 4.5 11 13', 'M17 13.5v6H4.5V7h6'],
  refresh: ['M19.5 12A7.5 7.5 0 1 1 17 6.5', 'M19.5 4v4h-4'],
  more: ['!M5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM19 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z'],
  download: ['M12 4v11', 'M7.5 10.5 12 15l4.5-4.5', 'M4.5 18.5h15'],
  shield: ['M12 3.5 5 6.5v5.5c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6.5l-7-3z', 'm9.2 12 2 2 3.8-4'],
  hd: ['M3.5 6.5h17v11h-17z', 'M7.5 9.5v5M11 9.5v5M7.5 12h3.5M14 9.5h1.5a2 2 0 0 1 0 5H14z'],
};

export function icon(name, cls = 'ico') {
  const s = svg('svg', { viewBox: '0 0 24 24', class: cls, 'aria-hidden': 'true', focusable: 'false' });
  for (const raw of PATHS[name] || []) {
    const filled = raw.startsWith('!');
    s.append(svg('path', filled
      ? { d: raw.slice(1), fill: 'currentColor' }
      : { d: raw, fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'pause' ? 3 : 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }
  return s;
}

let toastTimer;
/**
 * A short message at the bottom. `opts` is the time in ms, or {ms, action: {label, run}} for a
 * toast with one button («Повернути»); the button runs once and hides the toast.
 */
export function toast(msg, opts = 3000) {
  const { ms = opts.action ? 5000 : 3000, action = null } = typeof opts === 'number' ? { ms: opts } : opts;
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(el);
  }
  const hide = () => el.classList.remove('show');
  el.replaceChildren(h('span', { text: msg }));
  if (action) {
    el.append(h('button', { class: 'toast-act', type: 'button', text: action.label, onclick: () => { hide(); clearTimeout(toastTimer); action.run(); } }));
  }
  el.classList.toggle('has-act', !!action);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, ms);
}

/** Modal confirm built on <dialog> when available, else window.confirm. */
export function confirmDialog({ title, text, ok = 'Так', cancel = 'Скасувати', danger = false, extra = null }) {
  return new Promise((resolve) => {
    if (typeof HTMLDialogElement !== 'function') { resolve(window.confirm(`${title}\n\n${text || ''}`)); return; }
    const back = document.activeElement;
    // Plain buttons instead of <form method="dialog">: CSP form-action 'none' stays out of the way.
    const okBtn = h('button', { type: 'button', class: danger ? 'btn btn-danger' : 'btn btn-main', text: ok, onclick: () => closeAnimated(d, 'ok') });
    const cancelBtn = h('button', { type: 'button', class: 'btn btn-plain', text: cancel, onclick: () => closeAnimated(d, 'cancel') });
    const d = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-title' },
      h('h2', { id: 'dlg-title', text: title }),
      text ? h('p', { text }) : null,
      extra,
      h('div', { class: 'dialog-actions' }, cancelBtn, okBtn));
    d.addEventListener('cancel', (ev) => { ev.preventDefault(); closeAnimated(d, 'cancel'); });
    d.addEventListener('close', () => { resolve(d.returnValue === 'ok'); d.remove(); back?.focus?.({ preventScroll: true }); });
    document.body.append(d);
    d.showModal();
    cancelBtn.focus();
  });
}

/** Dialog that shows information once (a temporary password); resolves when closed. */
export function infoDialog({ title, text, big, ok = 'Готово', copy = false }) {
  return new Promise((resolve) => {
    const back = document.activeElement;
    const okBtn = h('button', { type: 'button', class: 'btn btn-main', text: ok, onclick: () => closeAnimated(d, 'ok') });
    const bigEl = big ? h('p', { class: 'temp-pass', text: big }) : null;
    const status = h('p', { class: 'copy-status', role: 'status', 'aria-live': 'polite' });
    const copyBtn = copy && big ? h('button', { type: 'button', class: 'btn btn-plain' }, icon('copy'), 'Копіювати пароль') : null;
    copyBtn?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(big); status.textContent = 'Скопійовано.'; } catch {
        const r = document.createRange(); r.selectNodeContents(bigEl); getSelection().removeAllRanges(); getSelection().addRange(r);
        status.textContent = 'Пароль виділено: натисніть «Копіювати» в меню телефону.';
      }
    });
    const d = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-title' },
      h('h2', { id: 'dlg-title', text: title }),
      text ? h('p', { text }) : null,
      bigEl, status,
      h('div', { class: 'dialog-actions' }, copyBtn, okBtn));
    d.addEventListener('close', () => { resolve(); d.remove(); back?.focus?.({ preventScroll: true }); });
    document.body.append(d);
    d.showModal();
    okBtn.focus();
  });
}

/**
 * Posters and backdrops fade in once loaded, over the shimmering skeleton of their frame
 * (CSS: img.fx-img / .ld). An image already in the memory cache shows at once.
 */
export function fadeIn(el) {
  if (el.complete && el.naturalWidth) return el;
  el.classList.add('fx-img');
  const done = () => el.classList.add('ld');
  el.addEventListener('load', done, { once: true });
  el.addEventListener('error', done, { once: true });
  return el;
}

/** <img> that falls back to a node when it fails. */
export function img(src, alt, cls, fallback, eager = false) {
  if (!src) return fallback ? fallback() : null;
  const el = fadeIn(h('img', { class: cls, alt: alt || '', loading: eager ? 'eager' : 'lazy', decoding: 'async', src }));
  el.addEventListener('error', () => {
    if (fallback) el.replaceWith(fallback());
    else el.remove();
  });
  return el;
}
