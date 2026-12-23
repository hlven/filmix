// Cross-stitched progress bar, the signature motion of design option B.
// One model per bar ({from, to} in cells); markup is built at its final state and the loop only
// animates the dash offsets. Time-based (dt from rAF, clamped to 1/30 s), starts when the bar is
// 60 % in view, any pointer/key/wheel input or a route change lands every bar at once, and
// prefers-reduced-motion draws the final state immediately.
import { svg } from './dom.js';

const LEG = 0.075, GAP = 0.03;            // seconds per leg, pause between the two legs of a cross
const LEG_LEN = Math.hypot(6.8, 6.8);
const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: true, addEventListener() {} };
const seen = new Map();                    // key -> last fraction drawn in this session
const bars = new Set();
let raf = 0, last = 0;

/**
 * A progressbar span; call mountStitches(root) once it is in the DOM.
 * @param {number} fraction 0..1
 * @param {{key?:string, label?:string, animate?:boolean}} opts animate: stitch from 0 when the bar is new this session
 */
export function stitch(fraction, { key = '', label = 'Переглянуто', animate = false } = {}) {
  const f = Math.min(1, Math.max(0, Number(fraction) || 0));
  const pct = Math.round(f * 100);
  const prev = key && seen.has(key) ? seen.get(key) : (animate ? 0 : f);
  if (key) seen.set(key, f);
  const el = document.createElement('span');
  el.className = 'stitch';
  el.setAttribute('role', 'progressbar');
  el.setAttribute('aria-valuemin', '0');
  el.setAttribute('aria-valuemax', '100');
  el.setAttribute('aria-valuenow', String(pct));
  el.setAttribute('aria-label', `${label}: ${pct}%`);
  el.dataset.p = String(f);
  el.dataset.from = String(Math.min(prev, f));
  return el;
}

function build(el, animate) {
  const w = el.clientWidth || 300, n = Math.max(8, Math.floor(w / 9)), cw = w / n;
  const to = Math.round(Number(el.dataset.p) * n);
  const from = animate ? Math.round(Number(el.dataset.from) * n) : to;
  const s = svg('svg', { viewBox: `0 0 ${w} 14`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const legs = [];
  for (let i = 0; i < n; i++) {
    const cx = i * cw + cw / 2;
    if (i >= to) { s.append(svg('circle', { class: 'h', cx: cx.toFixed(1), cy: 7, r: 1.3 })); continue; }
    const a = (cx - 3.4).toFixed(1), b = (cx + 3.4).toFixed(1);
    for (const d of [`M${a} 3.6 L${b} 10.4`, `M${b} 3.6 L${a} 10.4`]) {
      const p = svg('path', { class: 's', d });
      const hide = i >= from;
      p.style.strokeDasharray = String(LEG_LEN);
      p.style.strokeDashoffset = hide ? String(LEG_LEN) : '0';
      p.style.opacity = hide ? '0' : '1';
      legs.push(p);
      s.append(p);
    }
  }
  el.replaceChildren(s);
  const k = to - from;
  if (k <= 0 || reduce.matches) { land(legs); return; }
  // the whole run stays short: at most ~0.9 s however many crosses there are
  bars.add({ el, legs, from, to, t: 0, step: Math.min(0.045, 0.75 / k), waiting: true });
  io?.observe(el);
}

const land = (legs) => legs.forEach((l) => { l.style.strokeDashoffset = '0'; l.style.opacity = '1'; });

const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    for (const b of bars) if (b.el === e.target) b.waiting = false;
    io.unobserve(e.target);
    kick();
  }
}, { threshold: 0.6 }) : null;

function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }

function tick(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  let moving = false;
  for (const b of bars) {
    if (!b.el.isConnected) { bars.delete(b); continue; }
    if (b.waiting) continue;
    b.t += dt;
    let done = true;
    for (let i = b.from; i < b.to; i++) {
      const s0 = (i - b.from) * b.step;
      for (let leg = 0; leg < 2; leg++) {
        const x = Math.min(1, Math.max(0, (b.t - s0 - leg * (LEG + GAP)) / LEG));
        const e = 1 - (1 - x) * (1 - x);            // the needle slows as it pulls through
        const g = b.legs[i * 2 + leg];
        g.style.strokeDashoffset = (LEG_LEN * (1 - e)).toFixed(2);
        g.style.opacity = x > 0 ? '1' : '0';
        if (x < 1) done = false;
      }
    }
    if (done) bars.delete(b); else moving = true;
  }
  raf = moving ? requestAnimationFrame(tick) : 0;
}

/** Any input interrupts: every bar lands on its final state at once. */
export function finishStitches() {
  for (const b of bars) land(b.legs);
  bars.clear();
}

/** Draw every not-yet-drawn .stitch under root (animated where it grew). */
export function mountStitches(root) {
  root.querySelectorAll('.stitch:not([data-drawn])').forEach((el) => { el.dataset.drawn = '1'; build(el, true); });
}

if (typeof addEventListener === 'function') {
  ['pointerdown', 'keydown', 'wheel'].forEach((ev) => addEventListener(ev, finishStitches, { passive: true, capture: true }));
  reduce.addEventListener?.('change', () => { if (reduce.matches) finishStitches(); });
  let rz = 0;
  addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => { finishStitches(); document.querySelectorAll('.stitch[data-drawn]').forEach((el) => build(el, false)); }, 150);
  });
}
