// Motion (SPEC-v2.3 2): every timing and easing lives here as a token, and the CSS reads the same
// tokens as custom properties (--m-*), so one table drives both. Only transform and opacity move.
// Reduced motion: no slides, zooms, staggers, shakes or push-ins; opacity fades of at most 150 ms.
// The pure parts (tokens, navDirection) load in Node for the tests; DOM work is guarded.
import { LivingUI } from './living-ui.js';

/** Durations in ms (and the few distances in px) at full motion. */
export const MOTION = Object.freeze({
  pressIn: 90, pressOut: 160, hover: 200,
  route: 280, routeOut: 170, routeFallback: 200, morph: 340,
  img: 240, shelfItem: 320, stagger: 40,
  heroPush: 7000, heroFade: 900,
  sheetIn: 300, sheetOut: 200, toastIn: 240, toastOut: 160,
  avatarPop: 380, avatarStagger: 50, dot: 200, shake: 300, controls: 200, ripple: 600,
  slide: 24, lift: 4, rise: 14, sheetRise: 28,
});

export const EASE = Object.freeze({
  out: 'cubic-bezier(.22, 1, .36, 1)',      // ease-out-quint: arrivals
  in: 'cubic-bezier(.55, 0, .85, .35)',      // exits accelerate away
  spring: 'cubic-bezier(.34, 1.45, .64, 1)', // press release, pops: one small overshoot
  std: 'cubic-bezier(.2, .7, .2, 1)',
});

/**
 * Timers drawn as a bar (the hero's slide indicator): not motion, so reduced motion keeps their
 * length (review Minor 3: a 0 ms fill ended at once and un-pausing did nothing). CSS: --t-*.
 */
export const TIMERS = Object.freeze({ heroSlide: 7000 });

const DISTANCES = new Set(['slide', 'lift', 'rise', 'sheetRise']);
const NO_STAGGER = new Set(['stagger', 'avatarStagger', 'heroPush', 'shake']);
export const REDUCED_FADE_MAX = 150;

/**
 * Token table for the current setting. Reduced: distances 0, staggers/push-in/shake 0,
 * every other duration capped at 150 ms (state changes still read as a short fade).
 */
export function motionTokens(reduced = false) {
  if (!reduced) return { ...MOTION, reduced: false, press: 0.96 };
  const out = { reduced: true, press: 1 };
  for (const [k, v] of Object.entries(MOTION)) {
    if (DISTANCES.has(k) || NO_STAGGER.has(k)) out[k] = 0;
    else out[k] = Math.min(v, REDUCED_FADE_MAX);
  }
  return out;
}

/** The custom properties the stylesheet reads, from a token table. */
export function cssVars(t) {
  const v = {};
  for (const k of Object.keys(MOTION)) v[`--m-${k}`] = DISTANCES.has(k) ? `${t[k]}px` : `${t[k]}ms`;
  v['--m-press'] = String(t.press);
  for (const [k, ms] of Object.entries(TIMERS)) v[`--t-${k}`] = `${ms}ms`;
  for (const [k, e] of Object.entries(EASE)) v[`--e-${k}`] = e;
  return v;
}

/** Top-level sections: moving between them is lateral (a fade), not forward or back. */
export const TAB_ROUTES = new Set(['home', 'catalog', 'search', 'discover', 'tv', 'list', 'history']);
const routeOf = (hash) => (String(hash || '').replace(/^#\/?/, '').split(/[/?]/)[0] || 'home');

/**
 * Direction of a navigation from our own stack of visited hashes.
 * @returns {{dir: 'forward'|'back'|'fade'|'none', stack: string[]}}
 */
export function navDirection(stack, to, { replace = false, max = 50 } = {}) {
  const prev = stack[stack.length - 1];
  if (prev === to) return { dir: 'none', stack };
  if (replace) return { dir: 'fade', stack: [...stack.slice(0, -1), to] };
  if (stack.length > 1 && stack[stack.length - 2] === to) return { dir: 'back', stack: stack.slice(0, -1) };
  const next = [...stack, to].slice(-max);
  if (prev === undefined) return { dir: 'none', stack: next };
  const a = routeOf(prev), b = routeOf(to);
  if ((TAB_ROUTES.has(a) && TAB_ROUTES.has(b)) || a === 'play' || b === 'play') return { dir: 'fade', stack: next };
  return { dir: 'forward', stack: next };
}

// ---------------- DOM side ----------------
const hasDom = typeof document !== 'undefined' && typeof matchMedia === 'function';
const rm = hasDom ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const isReduced = () => !!rm?.matches;
export const tokens = () => motionTokens(isReduced());

function applyCss() {
  const s = document.documentElement.style;
  for (const [k, v] of Object.entries(cssVars(tokens()))) s.setProperty(k, v);
  document.documentElement.classList.toggle('calm', isReduced());
}
if (hasDom) {
  applyCss();
  rm.addEventListener?.('change', applyCss);
  // iOS Safari applies :active only when some touch listener exists.
  document.addEventListener('touchstart', () => {}, { passive: true });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Swap the page inside a View Transition (forward = in from the right, back = the reverse,
 * fade = lateral). `update` changes the DOM and resolves when the new state may be captured.
 * Without the API: run update, then a 200 ms fade on `fadeEl`. Any pointer or key input
 * skips a running transition, so nothing waits on it.
 */
export async function swap(update, { dir = 'fade', fadeEl = null, shared = [] } = {}) {
  const t = tokens();
  const root = document.documentElement;
  if (dir === 'none' || typeof document.startViewTransition !== 'function' || document.visibilityState !== 'visible') {
    await update();
    if (dir !== 'none' && fadeEl?.animate) fadeEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: t.routeFallback, easing: EASE.out });
    return;
  }
  root.dataset.nav = t.reduced ? 'fade' : dir;
  const named = [];
  const name = (el, n) => { if (el && !t.reduced) { el.style.viewTransitionName = n; named.push(el); } };
  for (const s of shared) name(s.from?.(), s.name);
  let vt;
  try {
    vt = document.startViewTransition(async () => {
      await update();
      for (const s of shared) name(s.to?.(), s.name);
    });
  } catch {
    named.forEach((el) => { el.style.viewTransitionName = ''; });
    delete root.dataset.nav;
    await update();
    return;
  }
  const skip = () => { try { vt.skipTransition(); } catch { /* finished */ } };
  addEventListener('pointerdown', skip, { capture: true, once: true });
  addEventListener('keydown', skip, { capture: true, once: true });
  vt.finished.catch(() => {}).finally(() => {
    removeEventListener('pointerdown', skip, { capture: true });
    removeEventListener('keydown', skip, { capture: true });
    named.forEach((el) => { el.style.viewTransitionName = ''; });
    if (root.dataset.nav) delete root.dataset.nav;
  });
  await vt.updateCallbackDone.catch(() => {});
}

/** Resolve when `p` settles or after `ms`, whichever is first (never rejects). */
export const soon = (p, ms) => Promise.race([Promise.resolve(p).then(() => true, () => true), wait(ms).then(() => false)]);

// ----- shelves: cards stagger in once per shelf, the first time it enters the viewport -----
const seenShelves = new Set();
const shelfIo = hasDom && typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    shelfIo.unobserve(e.target);
    playShelf(e.target);
  }
}, { threshold: 0.15 }) : null;

function playShelf(row) {
  const t = tokens();
  const kids = [...row.children].filter((c) => !c.classList.contains('fill'));
  // Only the cards a person can see get a delay; the rest arrive with the last visible one.
  const vis = Math.max(1, Math.ceil(row.clientWidth / Math.max(1, kids[0]?.offsetWidth || 160)));
  kids.forEach((c, i) => c.style.setProperty('--i', String(Math.min(i, vis))));
  row.classList.add('in');
  setTimeout(() => { row.classList.remove('stg', 'in'); kids.forEach((c) => c.style.removeProperty('--i')); },
    t.shelfItem * 1.6 + t.stagger * 1.5 * (vis + 1) + 60); // keep in sync with .row.stg.in in app.css
}

/** Mark every not-yet-seen shelf row under root to stagger in when it first shows. */
export function revealShelves(root, scope = '') {
  if (!shelfIo) return;
  root.querySelectorAll('.row[data-shelf]').forEach((row) => {
    const key = `${scope}|${row.dataset.shelf}`;
    if (seenShelves.has(key)) return;
    seenShelves.add(key);
    row.classList.add('stg');
    shelfIo.observe(row);
  });
}

// ----- hero: slow push-in on the shown backdrop -----
/** Start the push-in on img (frozen when the slide leaves). Returns the Animation or null. */
export function pushIn(img) {
  const t = tokens();
  if (!img?.animate || !t.heroPush) return null;
  return img.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }], { duration: t.heroPush, easing: 'linear', fill: 'forwards' });
}

// ----- one-shot feedback -----
/** Wrong PIN: three cycles in 300 ms, then rest. Reduced motion: no movement. */
export function shake(el) {
  const t = tokens();
  if (!el?.animate || !t.shake) return null;
  const x = [0, -9, 8, -7, 6, -4, 2, 0];
  return el.animate(x.map((v) => ({ transform: `translateX(${v}px)` })), { duration: t.shake, easing: 'linear' });
}

/** A short scale-up of the tapped element before it morphs (picker avatar). */
export function grow(el) {
  const t = tokens();
  if (!el?.animate || t.reduced) return null;
  return el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }], { duration: 140, easing: EASE.out, fill: 'forwards' });
}

// ----- dialogs and sheets: backdrop fade + panel slide-up; closing runs the exit first -----
/** Close a <dialog> after its exit animation (state does not depend on animationend). */
export function closeAnimated(d, value = '') {
  if (!d.open || d.classList.contains('closing')) return;
  const ms = tokens().sheetOut;
  d.classList.add('closing');
  setTimeout(() => { d.classList.remove('closing'); if (d.open) d.close(value); }, ms);
}

// ----- tab bar: the active indicator follows the current tab (critically damped, no overshoot) -----
export function tabIndicator(bar) {
  const ind = document.createElement('span');
  ind.className = 'tab-ind';
  ind.setAttribute('aria-hidden', 'true');
  const s = { x: 0, v: 0 };
  let target = 0, placed = false;
  const draw = () => { ind.style.transform = `translate3d(${s.x.toFixed(2)}px,0,0)`; };
  const run = LivingUI.loop(bar, (dt, calm) => {
    const moving = LivingUI.settle(s, target, dt, 0.32, calm);
    draw();
    return moving;
  });
  return {
    el: ind,
    /** index of the current tab among `count`, or -1 for none (indicator fades out, keeps its place) */
    to(index, count) {
      if (!ind.isConnected) bar.append(ind);
      bar.style.setProperty('--tabs', String(count || 1));
      ind.classList.toggle('off', index < 0);
      if (index < 0) return;
      target = (bar.clientWidth / (count || 1)) * index;
      if (!placed || bar.hidden) { s.x = target; s.v = 0; placed = !bar.hidden; draw(); return; }
      run.kick();
    },
    jump() { s.x = target; s.v = 0; draw(); },
  };
}
