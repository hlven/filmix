// Watch progress: one thin bar that fills from where it was last drawn. Only new progress moves:
// a bar seen before in this session animates just the part added since (e.g. after the player),
// a bar that is new animates from 0 only when the caller asks (the continue row, once a session).
// The fill is a scaleX transform (compositor only), starts when the bar is 60 % in view, and any
// pointer/key/wheel input or a route change lands every bar at once. Reduced motion: drawn final.
// The pure part (barRange) loads in Node for the tests; DOM work is guarded.

const seen = new Map(); // key -> last fraction drawn in this session

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0));

/**
 * Where a bar starts and ends. `memo` is the session's key -> fraction map (updated here).
 * @returns {{from:number, to:number}} from <= to; from === to means no movement
 */
export function barRange(memo, key, fraction, animate = false) {
  const to = clamp01(fraction);
  const prev = key && memo.has(key) ? memo.get(key) : (animate ? 0 : to);
  if (key) memo.set(key, to);
  return { from: Math.min(prev, to), to };
}

/** How long a fill of `delta` (0..1) takes: short for a sliver, never past 900 ms. */
export function fillMs(delta) {
  const d = clamp01(delta);
  return d <= 0 ? 0 : Math.round(380 + 520 * Math.sqrt(d));
}

const hasDom = typeof document !== 'undefined' && typeof matchMedia === 'function';
const reduce = hasDom ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const running = new Set();

/**
 * A progressbar span (role=progressbar); call mountBars(root) once it is in the DOM.
 * @param {number} fraction 0..1
 * @param {{key?:string, label?:string, animate?:boolean}} opts
 */
export function progressBar(fraction, { key = '', label = 'Переглянуто', animate = false } = {}) {
  const { from, to } = barRange(seen, key, fraction, animate);
  const pct = Math.round(to * 100);
  const el = document.createElement('span');
  el.className = 'pbar';
  el.setAttribute('role', 'progressbar');
  el.setAttribute('aria-valuemin', '0');
  el.setAttribute('aria-valuemax', '100');
  el.setAttribute('aria-valuenow', String(pct));
  el.setAttribute('aria-label', `${label}: ${pct}%`);
  const fill = document.createElement('span');
  fill.className = 'pbar-fill';
  fill.style.transform = `scaleX(${to})`;
  el.append(fill);
  el.dataset.from = String(from);
  el.dataset.to = String(to);
  return el;
}

const io = hasDom && typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    io.unobserve(e.target);
    play(e.target);
  }
}, { threshold: 0.6 }) : null;

const pending = new Set(); // bars waiting (at their start) to come into view
const land = (el) => { el.firstElementChild.style.transform = `scaleX(${el.dataset.to})`; };

function play(el) {
  pending.delete(el);
  const fill = el.firstElementChild;
  const from = Number(el.dataset.from), to = Number(el.dataset.to);
  land(el);
  if (!fill?.animate || reduce?.matches || !(to > from)) return;
  const a = fill.animate([{ transform: `scaleX(${from})` }, { transform: `scaleX(${to})` }],
    { duration: fillMs(to - from), easing: 'cubic-bezier(.22, 1, .36, 1)' });
  running.add(a);
  a.finished.catch(() => {}).finally(() => running.delete(a));
}

/** Any input interrupts: every bar, running or still waiting, lands on its final state at once. */
export function finishBars() {
  for (const a of running) { try { a.finish(); } catch { /* gone */ } }
  running.clear();
  for (const el of pending) { io?.unobserve(el); land(el); }
  pending.clear();
}

/** Start every not-yet-mounted bar under root (the ones that grew fill once they are in view). */
export function mountBars(root) {
  root.querySelectorAll('.pbar:not([data-on])').forEach((el) => {
    el.dataset.on = '1';
    if (Number(el.dataset.to) > Number(el.dataset.from) && !reduce?.matches && io) {
      el.firstElementChild.style.transform = `scaleX(${el.dataset.from})`;
      pending.add(el);
      io.observe(el);
    }
  });
}

if (hasDom) {
  ['pointerdown', 'keydown', 'wheel'].forEach((ev) => addEventListener(ev, finishBars, { passive: true, capture: true }));
  reduce.addEventListener?.('change', () => { if (reduce.matches) finishBars(); });
}
