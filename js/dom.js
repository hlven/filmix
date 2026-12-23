// Tiny DOM helpers. No innerHTML with data: everything goes through text nodes.

export function h(tag, attrs = null, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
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

const SVG = 'http://www.w3.org/2000/svg';
const PATHS = {
  play: 'M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  back: 'M15.5 4.5 8 12l7.5 7.5',
  close: 'M6 6l12 12M18 6 6 18',
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5 20 20',
  home: 'M4 11 12 4l8 7v8.5a.5.5 0 0 1-.5.5H15v-6H9v6H4.5a.5.5 0 0 1-.5-.5z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.8-3.6 3.9-6 7.5-6s6.7 2.4 7.5 6',
  gear: 'M4 7h9M17 7h3M15 4.5v5M4 17h3M11 17h9M9 14.5v5',
  rew: 'M11 7V3.5L6 8l5 4.5V9a5.5 5.5 0 1 1-5.4 6.5',
  fwd: 'M13 7V3.5L18 8l-5 4.5V9a5.5 5.5 0 1 0 5.4 6.5',
  fs: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  fsExit: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  audio: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  subs: 'M3.5 6h17v12h-17zM7 13.5h4M13 13.5h4M7 10.5h10',
  check: 'M5 12.5 10 17.5 19.5 7',
  mute: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5',
  trash: 'M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13',
  edit: 'M5 19h3.5L19 8.5 15.5 5 5 15.5zM13.5 7l3.5 3.5',
  next: 'M6 5.5v13l9-6.5zM17 5v14',
  plus: 'M12 5v14M5 12h14',
  voice: 'M4.5 5h15v10.5H10L5.5 19.5v-4h-1zM8 9h8M8 12h5',
};
const FILLED = new Set(['play', 'pause', 'next']);

export function icon(name, cls = 'ic') {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('focusable', 'false');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', PATHS[name] || '');
  if (FILLED.has(name)) { p.setAttribute('fill', 'currentColor'); }
  else {
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '2');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
  }
  s.append(p);
  return s;
}

let toastTimer;
export function toast(msg, ms = 3500) {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/** Modal confirm built on <dialog> when available, else window.confirm. */
export function confirmDialog({ title, text, ok = 'Так', cancel = 'Скасувати', danger = false }) {
  return new Promise((resolve) => {
    if (typeof HTMLDialogElement !== 'function') { resolve(window.confirm(`${title}\n\n${text || ''}`)); return; }
    // Plain buttons instead of <form method="dialog">: CSP form-action 'none' stays out of the way.
    const okBtn = h('button', { type: 'button', class: danger ? 'btn btn-danger' : 'btn btn-primary', text: ok, onclick: () => d.close('ok') });
    const cancelBtn = h('button', { type: 'button', class: 'btn btn-quiet', text: cancel, onclick: () => d.close('cancel') });
    const d = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-title' },
      h('h2', { class: 'dialog-title', id: 'dlg-title', text: title }),
      text ? h('p', { class: 'dialog-text', text }) : null,
      h('div', { class: 'dialog-actions' }, cancelBtn, okBtn));
    d.addEventListener('close', () => { resolve(d.returnValue === 'ok'); d.remove(); });
    document.body.append(d);
    d.showModal();
    cancelBtn.focus();
  });
}

/** <img> that fades in and falls back to a node when it fails. */
export function img(src, alt, cls, fallback) {
  if (!src) return fallback ? fallback() : null;
  const el = h('img', { class: cls, alt: alt || '', loading: 'lazy', decoding: 'async', src });
  el.addEventListener('load', () => el.classList.add('loaded'));
  el.addEventListener('error', () => {
    if (fallback) el.replaceWith(fallback());
    else el.remove();
  });
  return el;
}
