// Player decisions with no DOM (v2.4): tap zones and double-tap, auto-hide, seek math, the speed
// list, device settings (speed, volume, subtitle look), the buffering delay, next-episode timing,
// Media Session metadata, the keyboard map and the episode sheet rows.
// Tested by tests/player-logic.test.js. Loads in Node: imports pure modules only.
import { canResume, progressFraction, formatTime } from './util.js';
import { episodeText } from './logic.js';
import { CUE_SIZES } from './tracks.js';

// ---------- timings ----------
export const HIDE_AFTER_MS = 2500;   // controls and cursor hide after this long without input
export const DOUBLE_TAP_MS = 300;    // a second tap on the same side inside this window seeks
export const SEEK_STREAK_MS = 700;   // after a double-tap, single taps on that side keep seeking
export const SPINNER_DELAY_MS = 400; // waiting shorter than this shows no spinner
export const SEEK_STEP_S = 10;
export const NEXT_SHOW_S = 30;       // the next-episode card shows in the last 30 s
export const COUNTDOWN_S = 10;       // autoplay countdown after `ended`

// ---------- taps ----------
/** -1 left third, 0 middle, 1 right third of a surface `width` wide. */
export function tapZone(x, width) {
  if (!(width > 0)) return 0;
  if (x < width / 3) return -1;
  if (x > (2 * width) / 3) return 1;
  return 0;
}

/**
 * One touch tap. Every first tap toggles the controls at once (no waiting for a possible
 * second tap). A second tap on the same side third within DOUBLE_TAP_MS seeks and undoes that
 * toggle; further taps on that side within SEEK_STREAK_MS of the last seek keep seeking, so
 * the seconds add up. The middle third never seeks.
 * @param {{lastT?:number, lastSide?:number, streakSide?:number, streakUntil?:number}} s
 * @returns {{state:object, action:'toggle'|'seek', side:number, undo:boolean}}
 */
export function classifyTap(s = {}, side, t) {
  if (side !== 0 && s.streakSide === side && t <= (s.streakUntil ?? -Infinity)) {
    return { state: { lastT: t, lastSide: side, streakSide: side, streakUntil: t + SEEK_STREAK_MS }, action: 'seek', side, undo: false };
  }
  if (side !== 0 && s.lastSide === side && t - (s.lastT ?? -Infinity) <= DOUBLE_TAP_MS) {
    return { state: { lastT: t, lastSide: side, streakSide: side, streakUntil: t + SEEK_STREAK_MS }, action: 'seek', side, undo: true };
  }
  return { state: { lastT: t, lastSide: side, streakSide: 0, streakUntil: -Infinity }, action: 'toggle', side, undo: false };
}

// ---------- controls visibility ----------
/**
 * Is a mouse at clientY over the top or the bottom bar (their padding and the gaps between buttons
 * included)? The bars are pointer-events: none (review M-1), so enter/leave events on them only see
 * the buttons; the player decides from the bar boxes instead (second review, minor 2).
 */
export function overBars(y, top, bottom) {
  return Boolean((top && y <= top.bottom) || (bottom && y >= bottom.top));
}

/**
 * Controls may hide only while playing with nothing open, held or hovered, and not while a
 * control in the bars has keyboard focus (:focus-visible), so a keyboard user keeps their place.
 * Touch and mouse focus is not :focus-visible on buttons, so those keep the auto-hide.
 */
export function canAutoHide({ playing = false, menuOpen = false, dragging = false, overlay = false, hoverBar = false, keyboardFocus = false } = {}) {
  return playing && !menuOpen && !dragging && !overlay && !hoverBar && !keyboardFocus;
}

/** A focusin shows the controls unless it is the player itself taking focus (hideControls does that). */
export const focusinPokes = (target, playerEl) => target !== playerEl;

/**
 * A flag that turns on only after `delayMs` of being wanted and off at once (the buffering
 * spinner: a stall shorter than 400 ms shows nothing). `apply(on)` runs on every real change.
 * Timers are injectable for the tests.
 */
// The defaults wrap the globals: a bare `{ set: setTimeout }` makes the browser call it with
// the object as `this`, which throws «Illegal invocation» and broke the whole player.
export function delayedFlag(delayMs, apply, timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) }) {
  let t = null;
  let on = false;
  return {
    want(v) {
      if (v) {
        if (on || t !== null) return;
        t = timers.set(() => { t = null; on = true; apply(true); }, delayMs);
      } else {
        if (t !== null) { timers.clear(t); t = null; }
        if (on) { on = false; apply(false); }
      }
    },
    /** Show now (an error retry, a fresh source): no delay. */
    now() { if (t !== null) { timers.clear(t); t = null; } if (!on) { on = true; apply(true); } },
    get on() { return on; },
    cancel() { if (t !== null) { timers.clear(t); t = null; } },
  };
}

// ---------- seeking ----------
export const clamp01 = (f) => (Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : 0);

/** Fraction of the bar under clientX. */
export function seekFraction(clientX, left, width) {
  if (!(width > 0)) return 0;
  return clamp01((clientX - left) / width);
}

/** Seek target in range: never before 0, never closer than 0.5 s to the end. */
export function clampSeek(t, duration) {
  const x = Number.isFinite(t) ? t : 0;
  if (!(duration > 0)) return Math.max(0, x);
  return Math.max(0, Math.min(x, duration - 0.5));
}

/**
 * End of the buffered range that holds `t` (ranges as [start, end] pairs); 0 when none does.
 * A range starting up to 0.5 s after `t` still counts (playback is about to enter it).
 */
export function bufferedEnd(ranges, t) {
  let end = 0;
  for (const [a, b] of ranges || []) if (a <= t + 0.5 && b >= t) end = Math.max(end, b);
  return end;
}

/** «0:12 / 22:00» and the slider's spoken value «0:12 з 22:00». */
export function timeTexts(t, d) {
  return { label: `${formatTime(t)} / ${formatTime(d)}`, spoken: `${formatTime(t)} з ${formatTime(d)}` };
}

/** Running ±10 s total for the ripple: repeats on the same side within `windowMs` add up. */
export function rippleSum(prev, side, now, windowMs = 900) {
  const sum = prev && prev.side === side && now - prev.at < windowMs ? prev.sum + SEEK_STEP_S : SEEK_STEP_S;
  return { side, at: now, sum, text: `${side < 0 ? '−' : '+'}${sum} с` };
}

// ---------- device settings (localStorage) ----------
const read = (storage, key) => { try { return storage?.getItem(key) ?? null; } catch { return null; } };
const write = (storage, key, v) => { try { storage?.setItem(key, v); } catch { /* private mode, full */ } };

export const SPEEDS = Object.freeze([0.75, 1, 1.25, 1.5, 2]);
export const SPEED_KEY = 'fx_speed';
/** «0,75×», «Звичайна» for 1, «1,5×». */
export const speedLabel = (v) => (v === 1 ? 'Звичайна' : `${String(v).replace('.', ',')}×`);
/** Short form for the button: «1×», «1,25×». */
export const speedShort = (v) => `${String(v).replace('.', ',')}×`;
export function readSpeed(storage) {
  const v = Number(read(storage, SPEED_KEY));
  return SPEEDS.includes(v) ? v : 1;
}
export function saveSpeed(storage, v) {
  if (SPEEDS.includes(v)) write(storage, SPEED_KEY, String(v));
}

export const VOLUME_KEY = 'fx_volume';
/** {volume 0..1, muted}; defaults to full volume, not muted. */
export function readVolume(storage) {
  try {
    const o = JSON.parse(read(storage, VOLUME_KEY) || 'null');
    const v = Number(o?.volume);
    return { volume: Number.isFinite(v) ? clamp01(v) : 1, muted: o?.muted === true };
  } catch { return { volume: 1, muted: false }; }
}
export function saveVolume(storage, volume, muted) {
  write(storage, VOLUME_KEY, JSON.stringify({ volume: Math.round(clamp01(volume) * 100) / 100, muted: !!muted }));
}

// Subtitle look: sizes live in tracks.js (CUE_SIZES, mirrored by the ::cue rules in css/player.css).
export { CUE_SIZES };
export const CUE_BGS = Object.freeze({ none: 'Без фону', shadow: 'Тінь', box: 'Підкладка' });
export const SUB_STYLE_KEY = 'fx_sub_style';
export const SUB_STYLE_DEFAULT = Object.freeze({ size: 'm', bg: 'box' });
export function readSubStyle(storage) {
  try {
    const o = JSON.parse(read(storage, SUB_STYLE_KEY) || 'null') || {};
    return { size: o.size in CUE_SIZES ? o.size : SUB_STYLE_DEFAULT.size, bg: o.bg in CUE_BGS ? o.bg : SUB_STYLE_DEFAULT.bg };
  } catch { return { ...SUB_STYLE_DEFAULT }; }
}
export function saveSubStyle(storage, style) {
  const s = readSubStyle(storage);
  if (style?.size in CUE_SIZES) s.size = style.size;
  if (style?.bg in CUE_BGS) s.bg = style.bg;
  write(storage, SUB_STYLE_KEY, JSON.stringify(s));
}
/** Classes on .player for a subtitle look, e.g. ['sub-m', 'sub-bg-box']. */
export function subStyleClasses(style) {
  const size = style?.size in CUE_SIZES ? style.size : SUB_STYLE_DEFAULT.size;
  const bg = style?.bg in CUE_BGS ? style.bg : SUB_STYLE_DEFAULT.bg;
  return [`sub-${size}`, `sub-bg-${bg}`];
}
export const ALL_SUB_CLASSES = Object.freeze([...Object.keys(CUE_SIZES).map((k) => `sub-${k}`), ...Object.keys(CUE_BGS).map((k) => `sub-bg-${k}`)]);

// ---------- next episode ----------
/** Whether the next-episode card shows: in the last 30 s, gone again 2 s above that (hysteresis). */
export function nextCardVisible(t, d, hasNext, shownNow) {
  if (!hasNext || !(d > 0) || !Number.isFinite(t)) return false;
  const left = d - t;
  if (shownNow) return left <= NEXT_SHOW_S + 2;
  return left <= NEXT_SHOW_S;
}

/** Kids accounts: at most this many episodes start on their own in a row (UX audit fix 25). */
export const KIDS_AUTOPLAY_MAX = 3;

/**
 * What `ended` shows. `autoRun` = episodes that started on their own in a row since the player
 * opened (any episode the person picks resets it to 0).
 * @returns {'end'|'countdown'|'rest'} end screen, 10 s countdown, or «Час відпочити?» (no countdown)
 */
export function afterEpisode({ hasNext = false, kids = false, autoRun = 0 } = {}) {
  if (!hasNext) return 'end';
  if (kids && autoRun >= KIDS_AUTOPLAY_MAX) return 'rest';
  return 'countdown';
}

/** The one spoken line for the countdown (the ticking number itself is aria-hidden). */
export const countdownSpoken = (s = COUNTDOWN_S) => `Наступна серія почнеться за ${s} секунд`;

/** Seconds left in the countdown after `elapsedMs`; 0 = play the next episode. */
export function countdownLeft(elapsedMs, total = COUNTDOWN_S) {
  return Math.max(0, total - Math.floor(Math.max(0, elapsedMs) / 1000));
}

// ---------- Media Session ----------
/**
 * Metadata for the Android notification and the lock screen.
 * Series: title = the episode («Сезон 1, серія 2. Назва»), artist = the series, album = FILMIX.
 */
export function mediaMetadata(item, ep, singleSeason, posterUrl) {
  const epText = ep ? `${episodeText(ep.season, ep.episode, singleSeason)}${ep.title ? `. ${ep.title}` : ''}` : '';
  return {
    title: ep ? epText : (item?.title || 'FILMIX'),
    artist: ep ? (item?.title || '') : 'FILMIX',
    album: 'FILMIX',
    artwork: posterUrl ? [{ src: posterUrl, sizes: '500x750', type: 'image/jpeg' }] : [],
  };
}

/** Action handlers to register; previous/next only when that episode exists (null clears it). */
export function mediaActions({ hasPrev = false, hasNext = false } = {}) {
  return {
    play: true, pause: true, seekbackward: true, seekforward: true, seekto: true,
    previoustrack: hasPrev, nexttrack: hasNext,
  };
}

/** setPositionState() argument, or null when the numbers are not usable. */
export function positionState(t, d, rate) {
  if (!(d > 0) || !Number.isFinite(d) || !Number.isFinite(t)) return null;
  return { duration: d, position: Math.min(Math.max(0, t), d), playbackRate: rate > 0 ? rate : 1 };
}

// ---------- keyboard ----------
// Physical-key fallback (ev.code) makes every layout work; the Ukrainian letters are listed
// too because some keyboards report no code.
const KEYS = {
  toggle: [' ', 'Spacebar', 'k', 'K', 'л', 'Л'],
  back10: ['ArrowLeft', 'j', 'J', 'о', 'О'],
  fwd10: ['ArrowRight', 'l', 'L', 'д', 'Д'],
  fullscreen: ['f', 'F', 'а', 'А'],
  mute: ['m', 'M', 'ь', 'Ь'],
  volUp: ['ArrowUp'],
  volDown: ['ArrowDown'],
  help: ['?'],
};
const CODES = { KeyK: 'toggle', KeyJ: 'back10', KeyL: 'fwd10', KeyF: 'fullscreen', KeyM: 'mute' };

/**
 * Keyboard action for a keydown, or null. Esc is handled by the caller (it depends on what is open).
 * @param {{key:string, code?:string, shiftKey?:boolean}} ev
 * @param {{onSeekBar?:boolean, onButton?:boolean}} ctx
 * @returns {null|{action:string, value?:number}}
 */
export function keyAction(ev, { onSeekBar = false, onButton = false } = {}) {
  const k = ev?.key;
  if ((k === ' ' || k === 'Spacebar') && onButton) return null; // the focused button acts
  if (onSeekBar && (k === 'ArrowUp' || k === 'ArrowDown')) return null;
  if (onSeekBar && k === 'Home') return { action: 'seekTo', value: 0 };
  if (onSeekBar && k === 'End') return { action: 'seekEnd' };
  for (const [action, keys] of Object.entries(KEYS)) if (keys.includes(k)) return { action };
  if (ev?.code === 'Slash' && ev.shiftKey) return { action: 'help' }; // «?» on any layout
  if (/^[0-9]$/.test(k || '')) return { action: 'seekPercent', value: Number(k) * 10 };
  const byCode = CODES[ev?.code];
  return byCode ? { action: byCode } : null;
}

/** The «?» overlay rows: [keys, what they do]. */
export const SHORTCUTS = Object.freeze([
  ['Пробіл або K', 'Пауза / відтворення'],
  ['← / →  або J / L', 'Назад / вперед на 10 секунд'],
  ['↑ / ↓', 'Гучніше / тихіше'],
  ['M', 'Вимкнути / увімкнути звук'],
  ['F', 'Весь екран'],
  ['0 … 9', 'Перейти до 0 % … 90 %'],
  ['Подвійний клік', 'Весь екран'],
  ['?', 'Ця підказка'],
  ['Esc', 'Закрити меню / вийти'],
]);

// ---------- episode sheet ----------
/**
 * Seasons and episodes for the «Серії» sheet.
 * @returns {{season:number, eps:{id:string, n:number, title:string, label:string, durS:number, frac:number, finished:boolean, partial:boolean, current:boolean}[]}[]}
 */
export function episodeRows(eps = [], progress = [], currentId = null, singleSeason = false) {
  const bySeason = new Map();
  for (const e of eps) {
    const p = progress.find((x) => x.episode_id === e.id);
    const row = {
      id: e.id, n: e.episode, title: e.title || `Серія ${e.episode}`, still: e.still || null,
      label: episodeText(e.season, e.episode, singleSeason),
      durS: Number(e.media?.duration_s) || 0,
      frac: progressFraction(p), finished: !!p?.finished, partial: canResume(p), current: e.id === currentId,
    };
    if (!bySeason.has(e.season)) bySeason.set(e.season, []);
    bySeason.get(e.season).push(row);
  }
  return [...bySeason.entries()].sort((a, b) => a[0] - b[0]).map(([season, list]) => ({ season, eps: list }));
}

/** Previous and next episode around `epId` in list order (null at the ends or for a movie). */
export function neighbours(eps = [], epId = null) {
  const i = eps.findIndex((e) => e.id === epId);
  if (i < 0) return { prev: null, next: null };
  return { prev: eps[i - 1] || null, next: eps[i + 1] || null };
}
