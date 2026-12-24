// Video player: hls.js (or native HLS), custom controls, resume, progress, tracks, next episode.
// v2.4: tap / double-tap gestures, auto-hide, seek bar with hover time and a big drag readout,
// delayed spinner, speed, picture-in-picture, Media Session, remembered volume, the «Серії»
// sheet, next-episode card and ring, subtitle look, keyboard help. Pure decisions live in
// js/player-logic.js (tested); this file wires them to the DOM.
import { h, svg, clear, put } from '../dom.js';
import { api, mediaToken, mediaUrl } from '../api.js';
import { getPrefs, savePrefs, invalidateProgress, getCatalog } from '../store.js';
import { formatTime, formatRuntime, canResume } from '../util.js';
import { chooseDefaultTracks, cueLineHeightPx, cueTextLines, defaultSubWhenReady, hlsPreferences, liftLine, placeCues } from '../tracks.js';
import { go, setHashSilently, canGoBack } from '../main.js';
import { motionTokens, MOTION, EASE } from '../motion.js';
import { isShownSubLang, shownSubs, resumeBannerTime, episodeText, missingTitleText, nextEpisodeText, similarTitles, playHref } from '../logic.js';
import {
  HIDE_AFTER_MS, SPINNER_DELAY_MS, SEEK_STEP_S, COUNTDOWN_S,
  tapZone, classifyTap, canAutoHide, focusinPokes, overBars, seekFraction, clampSeek, bufferedEnd, timeTexts, rippleSum, delayedFlag,
  SPEEDS, speedLabel, speedShort, readSpeed, saveSpeed, readVolume, saveVolume,
  CUE_SIZES, CUE_BGS, readSubStyle, saveSubStyle, subStyleClasses, ALL_SUB_CLASSES,
  nextCardVisible, countdownLeft, afterEpisode, countdownSpoken, mediaMetadata, mediaActions, positionState,
  keyAction, SHORTCUTS, episodeRows, neighbours,
} from '../player-logic.js';

// «Сезон 1, серія 2», or «Серія 2» for a one-season series (set per title in load()).
let singleSeason = false;
const episodeLabel = (ep) => episodeText(ep.season, ep.episode, singleSeason);
const epFull = (ep) => `${episodeLabel(ep)}${ep.title ? `. ${ep.title}` : ''}`;

const SAVE_EVERY_MS = 10000;
const MAX_NET_RETRIES = 5;
const reducedNow = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = (() => { try { return window.localStorage; } catch { return null; } })();

const LANG_NAMES = { uk: 'Українська', en: 'English', de: 'Deutsch', fr: 'Français', es: 'Español', it: 'Italiano', pl: 'Polski', ja: '日本語', und: 'Без назви' };

// Player icons on a 24 px grid, one stroke weight (2), round joins. "!" marks a filled path.
const P_ICONS = {
  play: ['!M8 5.6v12.8c0 .8.9 1.3 1.6.9l10-6.4c.6-.4.6-1.4 0-1.8l-10-6.4C8.9 4.3 8 4.8 8 5.6z'],
  pause: ['!M6.5 5.5c0-.6.4-1 1-1h2.5c.6 0 1 .4 1 1v13c0 .6-.4 1-1 1H7.5c-.6 0-1-.4-1-1z', '!M13 5.5c0-.6.4-1 1-1h2.5c.6 0 1 .4 1 1v13c0 .6-.4 1-1 1H14c-.6 0-1-.4-1-1z'],
  rew: ['M4.8 12.5A7.5 7.5 0 1 0 7 6.8', 'M7.4 3.2 7 6.8l3.6.4'],
  fwd: ['M19.2 12.5A7.5 7.5 0 1 1 17 6.8', 'M16.6 3.2l.4 3.6-3.6.4'],
  back: ['M15 5l-7 7 7 7'],
  volHi: ['M4 9.5v5h3.5l4.5 4v-13l-4.5 4z', 'M15.5 9a4 4 0 0 1 0 6', 'M18.2 6.3a8 8 0 0 1 0 11.4'],
  volLo: ['M4 9.5v5h3.5l4.5 4v-13l-4.5 4z', 'M15.5 9a4 4 0 0 1 0 6'],
  volOff: ['M4 9.5v5h3.5l4.5 4v-13l-4.5 4z', 'M16 9.5l5 5', 'M21 9.5l-5 5'],
  subs: ['M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M7 12.5h4M13.5 12.5H17M7 15.5h6.5M16 15.5h1'],
  // «Озвучення»: a speech bubble with sound bars (voices); not a microphone, which reads as voice input
  audio: ['M5 4.5h14A1.5 1.5 0 0 1 20.5 6v9a1.5 1.5 0 0 1-1.5 1.5h-8L6.5 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5z', 'M9 9.5v2.5M12 8v5.5M15 9.5v2.5'],
  speed: ['M4.6 17a8.5 8.5 0 1 1 14.8 0', 'M12 14.5 15.5 9'],
  eps: ['M3.5 9h17v10.5h-17z', 'M5.5 6h13', 'M7.5 3h9'],
  pip: ['M3.5 5.5h17v13h-17z', '!M12 11.5h6.5v5H12z'],
  fs: ['M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'],
  fsExit: ['M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5'],
  help: ['M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17z', 'M9.7 9.5a2.4 2.4 0 1 1 3.3 2.2c-.6.3-1 .8-1 1.5v.5', '!M12 17.7a1.15 1.15 0 1 0 0-2.3 1.15 1.15 0 0 0 0 2.3z'],
  next: ['!M5.5 6.1v11.8c0 .8.9 1.3 1.6.8l8.2-5.9c.6-.4.6-1.2 0-1.6L7.1 5.3c-.7-.5-1.6 0-1.6.8z', 'M18.5 5v14'],
  close: ['M6 6l12 12M18 6 6 18'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  alert: ['M12 4.2 2.9 19.5h18.2z', 'M12 10v4.2', '!M12 17.9a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2z'],
  hd: ['M3.5 6.5h17v11h-17z', 'M7.5 9.5v5M11 9.5v5M7.5 12h3.5M14 9.5h1.5a2 2 0 0 1 0 5H14z'],
};

function pIcon(name, cls = 'ico') {
  const s = svg('svg', { viewBox: '0 0 24 24', class: cls, 'aria-hidden': 'true', focusable: 'false' });
  for (const raw of P_ICONS[name] || []) {
    const filled = raw.startsWith('!');
    s.append(svg('path', filled
      ? { d: raw.slice(1), fill: 'currentColor' }
      : { d: raw, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }
  if (name === 'rew' || name === 'fwd') {
    const t = svg('text', { x: '12', y: '15.6', 'text-anchor': 'middle', 'font-size': '7.4', 'font-weight': '700', fill: 'currentColor' });
    t.textContent = '10';
    s.append(t);
  }
  return s;
}

let HlsPromise = null;
function loadHls() {
  if (!HlsPromise) HlsPromise = import('../../vendor/hls.esm.min.js').then((m) => m.default || m.Hls).catch(() => null);
  return HlsPromise;
}

const bridge = () => (typeof window.FilmixApp === 'object' && window.FilmixApp) || null;
function callBridge(fn, arg) {
  const b = bridge();
  try { if (b && typeof b[fn] === 'function') b[fn](arg); } catch { /* ignore */ }
}

export async function render(root, { args, query, me }) {
  const p = new Player(root, args[0], args[1] || null, query.get('from') === '0');
  p.kids = Boolean(me?.user?.kids);
  await p.init();
  return () => p.destroy();
}

class Player {
  constructor(root, itemId, epId, fromStart) {
    this.root = root;
    this.itemId = itemId;
    this.isOnline = itemId === 'online';
    this.online = null;
    this.nextOnline = null;
    this.prevOnline = null;
    this.qualityLocked = -1;
    this.qualityApplied = false;
    this.epId = epId;
    this.fromStart = fromStart;
    this.hls = null;
    this.Hls = null;
    this.item = null;
    this.media = null;
    this.timers = new Set();
    this.listeners = [];
    this.netRetries = 0;
    this.mediaRecoveries = 0;
    this.lastSaveAt = 0;
    this.lastSavedPos = -1;
    this.wakeLock = null;
    this.pseudoFs = false;
    this.destroyed = false;
    this.menuOpen = null;
    this.hoverBar = false;
    this.tapState = {};
    this.rippleState = null;
    this.autoRun = 0; // episodes started by the countdown in a row (kids limit)
    this.tracksApplied = { audio: false, sub: false };
    this.speed = readSpeed(store);
    this.subStyle = readSubStyle(store);
    this.build();
  }

  // ---------- DOM ----------
  /** A control button: icon, accessible name, desktop tooltip; `word` stays visible on phones. */
  btn(cls, iconName, label, { tip = label, word = null, attrs = {} } = {}) {
    const b = h('button', { type: 'button', class: `pl-btn ${cls}`, 'aria-label': label, 'data-tip': tip, ...attrs },
      h('span', { class: 'pl-ico' }, pIcon(iconName)),
      word ? h('span', { class: 'pl-word', 'aria-hidden': 'true', text: word }) : null);
    return b;
  }

  setIcon(button, name) { button.querySelector('.pl-ico').replaceChildren(pIcon(name)); }

  build() {
    const v = this.video = h('video', { class: 'pl-video', playsinline: true, 'webkit-playsinline': true, preload: 'auto', 'x-webkit-airplay': 'allow' });
    const vol = readVolume(store);
    try { v.volume = vol.volume; v.muted = vol.muted; } catch { /* iOS: read-only volume */ }
    v.defaultPlaybackRate = this.speed;
    v.playbackRate = this.speed;

    this.titleEl = h('div', { class: 'pl-title' });
    this.backBtn = this.btn('pl-back', 'back', 'Назад', { tip: 'Назад (Esc)' });

    // centre: −10, big play/pause (two stacked icons that morph), +10
    this.playBig = h('button', { type: 'button', class: 'pl-btn pl-play', 'aria-label': 'Відтворити' },
      h('span', { class: 'pl-pp pl-pp-play' }, pIcon('play')), h('span', { class: 'pl-pp pl-pp-pause' }, pIcon('pause')));
    this.rewBig = this.btn('pl-skip', 'rew', 'Назад на 10 секунд');
    this.fwdBig = this.btn('pl-skip', 'fwd', 'Вперед на 10 секунд');

    // bottom row (desktop has play and ±10 here too; phones use the centre ones)
    this.playSmall = h('button', { type: 'button', class: 'pl-btn pl-desk pl-play-sm', 'aria-label': 'Відтворити', 'data-tip': 'Відтворити (K)' },
      h('span', { class: 'pl-pp pl-pp-play' }, pIcon('play')), h('span', { class: 'pl-pp pl-pp-pause' }, pIcon('pause')));
    this.rewSmall = this.btn('pl-desk', 'rew', 'Назад на 10 секунд', { tip: 'Назад 10 с (←)' });
    this.fwdSmall = this.btn('pl-desk', 'fwd', 'Вперед на 10 секунд', { tip: 'Вперед 10 с (→)' });
    this.muteBtn = this.btn('pl-desk pl-mute', 'volHi', 'Вимкнути звук', { tip: 'Без звуку (M)', attrs: { 'aria-pressed': 'false' } });
    this.volEl = h('input', { type: 'range', class: 'pl-vol', min: '0', max: '1', step: '0.05', 'aria-label': 'Гучність', value: String(vol.muted ? 0 : vol.volume) });
    this.timeEl = h('span', { class: 'pl-time', 'aria-hidden': 'true', text: '0:00 / 0:00' });
    this.epsBtn = this.btn('pl-eps', 'eps', 'Серії', { word: 'Серії', attrs: { 'aria-haspopup': 'dialog', hidden: true } });
    this.qualityWord = h('span', { class: 'pl-speed-n', 'aria-hidden': 'true', text: 'Авто' });
    this.qualityBtn = h('button', { type: 'button', class: 'pl-btn pl-qual', 'aria-haspopup': 'dialog', 'aria-label': 'Якість відео', 'data-tip': 'Якість', hidden: true },
      h('span', { class: 'pl-ico' }, pIcon('hd')), this.qualityWord);
    this.audioBtn = this.btn('pl-audio', 'audio', 'Озвучення', { word: 'Озвучення', attrs: { 'aria-haspopup': 'dialog', hidden: true } });
    this.subBtn = this.btn('pl-sub', 'subs', 'Субтитри', { word: 'Субтитри', attrs: { 'aria-haspopup': 'dialog' } });
    this.speedWord = h('span', { class: 'pl-speed-n', 'aria-hidden': 'true', text: speedShort(this.speed) });
    this.speedBtn = h('button', { type: 'button', class: 'pl-btn pl-speed', 'aria-haspopup': 'dialog', 'aria-label': `Швидкість: ${speedLabel(this.speed)}`, 'data-tip': 'Швидкість' },
      h('span', { class: 'pl-ico' }, pIcon('speed')), this.speedWord);
    const pipOk = typeof document !== 'undefined' && document.pictureInPictureEnabled && typeof v.requestPictureInPicture === 'function';
    this.pipBtn = pipOk ? this.btn('pl-pip', 'pip', 'Картинка в картинці') : null;
    this.helpBtn = this.btn('pl-desk pl-help', 'help', 'Клавіші керування', { tip: 'Клавіші (?)', attrs: { 'aria-haspopup': 'dialog' } });
    this.fsBtn = this.btn('pl-fs', 'fs', 'Весь екран', { tip: 'Весь екран (F)' });

    // seek bar: 44 px hit area; buffered, hover and played fills scale on X; thumb and the
    // hover time ride on full-width carriers moved by translateX(%) (compositor only)
    this.bufEl = h('span', { class: 'pl-fill pl-seek-buf' });
    this.hoverEl = h('span', { class: 'pl-fill pl-seek-hover' });
    this.playedEl = h('span', { class: 'pl-fill pl-seek-played' });
    this.thumbCar = h('span', { class: 'pl-car' }, h('span', { class: 'pl-seek-thumb' }));
    this.previewText = h('span', { class: 'pl-tip-box' });
    this.previewCar = h('span', { class: 'pl-car pl-seek-preview' }, this.previewText);
    this.seekEl = h('div', {
      class: 'pl-seek', role: 'slider', tabindex: '0', 'aria-label': 'Перемотування',
      'aria-valuemin': '0', 'aria-valuemax': '0', 'aria-valuenow': '0', 'aria-valuetext': '0:00',
    }, h('span', { class: 'pl-seek-rail' }, this.bufEl, this.hoverEl, this.playedEl), this.thumbCar, this.previewCar);

    this.spinner = h('div', { class: 'pl-spinner', 'aria-hidden': 'true' }, h('span'));
    this.rippleL = h('div', { class: 'pl-ripple left', 'aria-hidden': 'true' }, h('span', { class: 'pl-ripple-in' }, pIcon('rew'), h('b', { text: '−10 с' })));
    this.rippleR = h('div', { class: 'pl-ripple right', 'aria-hidden': 'true' }, h('span', { class: 'pl-ripple-in' }, pIcon('fwd'), h('b', { text: '+10 с' })));
    this.flash = h('div', { class: 'pl-flash', 'aria-hidden': 'true' });
    this.scrubTime = h('b');
    this.scrubDur = h('span');
    this.scrub = h('div', { class: 'pl-scrub', 'aria-hidden': 'true' }, this.scrubTime, this.scrubDur);
    this.tap = h('div', { class: 'pl-tap' });
    this.notice = h('div', { class: 'pl-notice', role: 'status', 'aria-live': 'polite' });
    this.nextCard = h('div', { class: 'pl-nextcard', inert: true });
    this.overlay = h('div', { class: 'pl-overlay', hidden: true });
    this.menu = h('div', { class: 'pl-menu', role: 'dialog', 'aria-modal': 'false', inert: true });

    this.topBar = h('div', { class: 'pl-top' }, this.backBtn, this.titleEl);
    this.bottomBar = h('div', { class: 'pl-bottom' },
      this.seekEl,
      h('div', { class: 'pl-row' },
        this.playSmall, this.rewSmall, this.fwdSmall,
        h('span', { class: 'pl-volgrp pl-desk' }, this.muteBtn, this.volEl),
        this.timeEl,
        h('span', { class: 'pl-spacer' }),
        this.epsBtn, this.qualityBtn, this.audioBtn, this.subBtn, this.speedBtn, this.pipBtn, this.helpBtn, this.fsBtn));

    this.el = h('div', { class: 'player paused controls-on', tabindex: '-1' },
      v, this.tap, this.spinner, this.rippleL, this.rippleR, this.flash, this.scrub,
      this.topBar,
      h('div', { class: 'pl-center' }, this.rewBig, this.playBig, this.fwdBig),
      this.bottomBar,
      this.notice, this.nextCard, this.menu, this.overlay);
    this.el.classList.add(...subStyleClasses(this.subStyle));
    this.root.append(this.el);
    this.spinFlag = delayedFlag(SPINNER_DELAY_MS, (on) => this.el.classList.toggle('loading', on));
    this.spin(true);
    this.drawVolume();
  }

  on(target, ev, fn, opts) {
    target.addEventListener(ev, fn, opts);
    this.listeners.push(() => target.removeEventListener(ev, fn, opts));
  }

  later(fn, ms) {
    const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    this.timers.add(t);
    return t;
  }

  cancel(t) { if (t) { clearTimeout(t); this.timers.delete(t); } }

  // ---------- lifecycle ----------
  async init() {
    this.wire();
    if (this.isOnline) {
      let payload = null;
      try { payload = JSON.parse(sessionStorage.getItem('fx_online_play') || 'null'); } catch { payload = null; }
      if (!payload || !Array.isArray(payload.voices) || !payload.voices.length) {
        this.fail('Потік не обрано. Відкрийте фільм і натисніть «Дивитися».', false);
        return;
      }
      try {
        const [prefs, Hls] = await Promise.all([getPrefs(), loadHls(), mediaToken()]);
        if (this.destroyed) return;
        this.prefs = { ...(prefs || {}) };
        if (payload.wantQuality && payload.wantQuality !== 'auto') this.prefs.quality = payload.wantQuality;
        this.Hls = Hls;
        this.online = payload;
        this.item = { id: 'online', type: payload.type || 'movie', title: payload.title, poster: payload.poster, backdrop: payload.backdrop, genres: [] };
        await this.loadOnline(payload.voiceIdx || 0, payload.seasonIdx || 0, payload.epIdx || 0, 0);
      } catch (e) {
        if (this.destroyed) return;
        if (e.status === 401 || e.status === 0) return;
        this.fail('Не вдалося запустити відеопотік.');
      }
      return;
    }
    try {
      const [item, prefs, Hls] = await Promise.all([
        api(`/api/items/${encodeURIComponent(this.itemId)}`),
        getPrefs(),
        loadHls(),
        mediaToken(),
      ]);
      if (this.destroyed) return;
      this.item = item;
      this.prefs = prefs || {};
      this.Hls = Hls;
      await this.load(this.epId, this.fromStart);
    } catch (e) {
      if (this.destroyed) return;
      if (e.status === 401 || e.status === 0) return;
      this.fail(e.status === 404 ? missingTitleText(this.kids, 'video') : 'Не вдалося відкрити відео.');
    }
  }

  destroy() {
    if (this.destroyed) return;
    this.saveProgress('leave', true);
    this.destroyed = true;
    this.teardownSource();
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    clearInterval(this.tick);
    clearInterval(this.countT);
    this.spinFlag.cancel();
    for (const off of this.listeners) off();
    this.releaseWake();
    callBridge('keepScreenOn', false);
    if (this.isFs()) this.exitFs();
    callBridge('setLandscape', false);
    document.body.classList.remove('pseudo-fs');
    try { if (document.pictureInPictureElement === this.video) document.exitPictureInPicture(); } catch { /* ignore */ }
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = null;
        for (const a of Object.keys(mediaActions())) { try { navigator.mediaSession.setActionHandler(a, null); } catch { /* unsupported */ } }
      } catch { /* ignore */ }
    }
    document.title = 'FILMIX';
    invalidateProgress();
  }

  teardownSource() {
    if (this.hls) { try { this.hls.destroy(); } catch { /* ignore */ } this.hls = null; }
    for (const tr of [...this.video.querySelectorAll('track')]) tr.remove();
    try { this.video.removeAttribute('src'); this.video.load(); } catch { /* ignore */ }
  }

  /** Load an online proxied Ukrainian HLS stream (movie or series episode). */
  async loadOnline(voiceIdx = 0, seasonIdx = 0, epIdx = 0, startAt = 0) {
    const o = this.online;
    if (!o) return;
    const voices = o.voices || [];
    const vIdx = Math.max(0, Math.min(voiceIdx, voices.length - 1));
    const voice = voices[vIdx];
    o.voiceIdx = vIdx;

    let streamUrl = voice?.hls_url || null;
    let subs = voice?.subtitles || [];
    let epLabel = '';
    this.nextOnline = null;
    this.prevOnline = null;
    this.ep = null;
    this.epId = null;

    if (voice?.seasons?.length) {
      const sIdx = Math.max(0, Math.min(seasonIdx, voice.seasons.length - 1));
      const season = voice.seasons[sIdx];
      const eps = season?.episodes || [];
      const eIdx = Math.max(0, Math.min(epIdx, eps.length - 1));
      const ep = eps[eIdx];
      o.seasonIdx = sIdx;
      o.epIdx = eIdx;
      if (!ep) { this.fail('Серію не знайдено.'); return; }
      singleSeason = voice.seasons.length <= 1;
      this.ep = ep;
      this.epId = ep.id || `s${ep.season}e${ep.episode}`;
      const totalEps = voice.seasons.reduce((acc, s) => acc + (s.episodes?.length || 0), 0);
      this.epsBtn.hidden = totalEps < 2;

      if (!ep.hls_url && ep.resolve_page) {
        this.spin(true);
        try {
          const r = await api(`/api/online/uafix-episode/${encodeURIComponent(ep.resolve_page)}`);
          if (this.destroyed) return;
          const picked = (r.voices || [])[0];
          if (picked?.hls_url) {
            ep.hls_url = picked.hls_url;
            ep.stream_token = picked.stream_token;
            ep.subtitles = picked.subtitles || [];
          }
        } catch {
          this.fail('Не вдалося отримати потік серії.');
          return;
        }
      }
      streamUrl = ep.hls_url;
      subs = ep.subtitles || [];
      epLabel = `${voice.seasons.length > 1 ? `Сезон ${ep.season}, ` : ''}${ep.title || `Серія ${ep.episode}`}`;
      if (eIdx + 1 < eps.length) this.nextOnline = { voiceIdx: vIdx, seasonIdx: sIdx, epIdx: eIdx + 1, ep: eps[eIdx + 1] };
      else if (sIdx + 1 < voice.seasons.length && voice.seasons[sIdx + 1]?.episodes?.length) {
        this.nextOnline = { voiceIdx: vIdx, seasonIdx: sIdx + 1, epIdx: 0, ep: voice.seasons[sIdx + 1].episodes[0] };
      }
      if (eIdx > 0) this.prevOnline = { voiceIdx: vIdx, seasonIdx: sIdx, epIdx: eIdx - 1, ep: eps[eIdx - 1] };
      else if (sIdx > 0 && voice.seasons[sIdx - 1]?.episodes?.length) {
        const pe = voice.seasons[sIdx - 1].episodes;
        this.prevOnline = { voiceIdx: vIdx, seasonIdx: sIdx - 1, epIdx: pe.length - 1, ep: pe[pe.length - 1] };
      }
    } else {
      this.epsBtn.hidden = true;
    }

    if (!streamUrl) { this.fail('Потік недоступний для цієї озвучки.'); return; }
    try { sessionStorage.setItem('fx_online_play', JSON.stringify(o)); } catch { /* ignore */ }

    this.nextEp = this.nextOnline ? { season: this.nextOnline.ep.season, episode: this.nextOnline.ep.episode, title: this.nextOnline.ep.title } : null;
    this.prevEp = this.prevOnline ? { season: this.prevOnline.ep.season, episode: this.prevOnline.ep.episode, title: this.prevOnline.ep.title } : null;
    this.hideNextCard();
    this.drawNextCard();
    this.hideOverlay();
    if (this.menuOpen === 'eps') this.closeMenu(false);
    clearInterval(this.countT);
    this.netRetries = 0;
    this.mediaRecoveries = 0;
    this.qualityApplied = false;
    this.tracksApplied = { audio: false, sub: false };
    this.startAt = startAt;

    const subTitle = [epLabel, voice?.name].filter(Boolean).join(' · ');
    put(clear(this.titleEl), h('span', { class: 'pl-title-main', text: o.title }), subTitle ? h('span', { class: 'pl-title-ep', text: subTitle }) : null);
    document.title = `${o.title}${epLabel ? ` — ${epLabel}` : ''} | FILMIX`;

    await mediaToken().catch(() => null);
    if (this.destroyed) return;
    this.setMediaSession();
    const src = mediaUrl(streamUrl);
    this.teardownSource();
    this.spin(true);
    this.drawSeek(startAt);

    for (const s of subs) {
      const subUrl = mediaUrl(s.url);
      if (!subUrl) continue;
      this.video.append(h('track', { kind: 'subtitles', srclang: s.lang || 'uk', label: s.name || 'Українські', src: subUrl }));
    }

    const v = this.video;
    const Hls = this.Hls;
    if (Hls && Hls.isSupported()) {
      const hls = this.hls = new Hls({
        startPosition: startAt > 0 ? startAt : -1,
        startLevel: -1,
        abrEwmaDefaultEstimate: 8_000_000,
        capLevelToPlayerSize: false,
        maxBufferLength: 35,
        maxMaxBufferLength: 60,
        backBufferLength: 25,
        enableWorker: true,
        lowLatencyMode: false,
        manifestLoadingTimeOut: 22000,
        levelLoadingTimeOut: 22000,
        fragLoadingTimeOut: 26000,
        manifestLoadingMaxRetry: 4,
        levelLoadingMaxRetry: 5,
        fragLoadingMaxRetry: 8,
        renderTextTracksNatively: true,
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        this.applySavedQuality();
        this.refreshQualityButton();
        this.refreshTrackButtons();
        this.tryPlay();
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, () => this.refreshQualityButton());
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => this.refreshTrackButtons());
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => this.refreshTrackButtons());
      hls.on(Hls.Events.FRAG_LOADED, () => { this.netRetries = 0; });
      hls.on(Hls.Events.ERROR, (_, data) => this.onHlsError(data));
      hls.attachMedia(v);
      hls.loadSource(src);
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = src;
      v.addEventListener('loadedmetadata', () => {
        if (startAt > 0) { try { v.currentTime = startAt; } catch { /* ignore */ } }
        this.refreshTrackButtons();
        this.tryPlay();
      }, { once: true });
    } else {
      this.fail('Цей браузер не підтримує HLS.', false);
    }
    this.refreshTrackButtons();
  }

  /** Load the movie or one episode into the same <video>. */
  async load(epId, fromStart, atTime = null) {
    const item = this.item;
    const eps = item.episodes || [];
    singleSeason = new Set(eps.map((e) => e.season)).size <= 1;
    this.pendingResume = 0;
    let ep = null;
    if (item.type === 'series') {
      ep = eps.find((e) => e.id === epId) || eps[0] || null;
      if (!ep) { this.fail('У цьому серіалі ще немає серій.'); return; }
    }
    this.ep = ep;
    this.epId = ep?.id || null;
    this.media = ep ? ep.media : item.media;
    this.epsBtn.hidden = !(item.type === 'series' && eps.length > 1);
    if (!this.media?.url) { this.fail('Відео ще готується. Загляньте трохи згодом.'); return; }
    const nb = neighbours(eps, this.epId);
    this.prevEp = nb.prev;
    this.nextEp = nb.next;
    this.hideNextCard();
    this.drawNextCard();
    this.hideOverlay();
    if (this.menuOpen === 'eps') this.closeMenu(false);
    clearInterval(this.countT);
    this.netRetries = 0;
    this.mediaRecoveries = 0;
    this.qualityApplied = false;
    this.tracksApplied = { audio: false, sub: false };
    this.lastSavedPos = -1;

    put(clear(this.titleEl), h('span', { class: 'pl-title-main', text: item.title }), ep ? h('span', { class: 'pl-title-ep', text: epFull(ep) }) : null);
    document.title = `${item.title}${ep ? ` ${episodeLabel(ep)}` : ''} | FILMIX`;

    // Resume point
    const prog = (item.progress || []).find((p) => (p.episode_id || null) === (this.epId || null));
    let start = 0;
    if (atTime !== null) start = atTime;
    else if (!fromStart && canResume(prog)) start = prog.position_s;
    this.startAt = start;
    if (start > 0 && atTime === null) this.showResumeNotice(start);

    await mediaToken().catch(() => null);
    if (this.destroyed) return;
    this.setMediaSession();
    const src = mediaUrl(this.media.url);
    this.teardownSource();
    this.spin(true);
    this.drawSeek(start);

    const v = this.video;
    const Hls = this.Hls;
    if (Hls && Hls.isSupported()) {
      const hls = this.hls = new Hls({
        startPosition: start > 0 ? start : -1,
        startLevel: -1,
        capLevelToPlayerSize: true,
        capLevelOnFPSDrop: true,
        maxBufferLength: 40,
        maxMaxBufferLength: 60,
        backBufferLength: 30,
        maxBufferSize: 60 * 1000 * 1000,
        enableWorker: true,
        lowLatencyMode: false,
        manifestLoadingMaxRetry: 3,
        levelLoadingMaxRetry: 4,
        fragLoadingMaxRetry: 6,
        renderTextTracksNatively: true,
        // hls.js chooses these itself while it builds its track lists (see tracks.js).
        ...hlsPreferences(this.media?.audio || [], shownSubs(this.media?.subtitles), this.prefs),
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => { this.applySavedQuality(); this.refreshQualityButton(); this.applyDefaultTracks(); this.tryPlay(); });
      hls.on(Hls.Events.LEVEL_SWITCHED, () => this.refreshQualityButton());
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => { this.applyDefaultTracks(); this.refreshTrackButtons(); });
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => { this.applyDefaultTracks(); this.refreshTrackButtons(); });
      hls.on(Hls.Events.FRAG_LOADED, () => { this.netRetries = 0; });
      hls.on(Hls.Events.ERROR, (_, data) => this.onHlsError(data));
      hls.attachMedia(v);
      hls.loadSource(src);
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = src;
      const onMeta = () => {
        v.removeEventListener('loadedmetadata', onMeta);
        if (start > 0) { try { v.currentTime = start; } catch { /* ignore */ } }
        this.applyDefaultTracks();
        this.refreshTrackButtons();
        this.tryPlay();
      };
      v.addEventListener('loadedmetadata', onMeta);
      v.audioTracks?.addEventListener?.('addtrack', () => { this.applyDefaultTracks(); this.refreshTrackButtons(); });
      v.textTracks?.addEventListener?.('addtrack', () => { this.applyDefaultTracks(); this.refreshTrackButtons(); });
    } else {
      this.fail('Цей браузер не вміє показувати відео FILMIX. Відкрийте FILMIX у Chrome, Firefox, Edge або Safari.', false);
    }
  }

  async tryPlay() {
    try {
      await this.video.play();
    } catch {
      // Autoplay refused (no user gesture yet): stay paused with controls visible.
      this.spin(false);
      this.showControls();
    }
  }

  // ---------- events ----------
  wire() {
    const v = this.video;
    this.on(v, 'play', () => this.onPlayState());
    this.on(v, 'pause', () => { this.onPlayState(); this.saveProgress('pause'); });
    this.on(v, 'playing', () => { this.spin(false); this.onPlayState(); this.maybeShowResume(); });
    this.on(v, 'waiting', () => this.spin(true));
    this.on(v, 'seeking', () => this.spin(true));
    this.on(v, 'canplay', () => this.spin(false));
    this.on(v, 'seeked', () => { this.spin(v.readyState < 3); this.cancel(this.seekSaveT); this.seekSaveT = this.later(() => this.saveProgress('seek'), 1200); this.updatePosition(true); });
    this.on(v, 'timeupdate', () => this.onTime());
    this.on(v, 'loadedmetadata', () => { if (v.playbackRate !== this.speed) v.playbackRate = this.speed; });
    this.on(v, 'ratechange', () => this.drawSpeed());
    // Subtitles: lift every cue that becomes active, on every track, as soon as it is added.
    const watchTrack = (tr) => { if (tr) this.on(tr, 'cuechange', () => this.liftCues()); };
    if (v.textTracks) {
      Array.from(v.textTracks).forEach(watchTrack);
      this.on(v.textTracks, 'addtrack', (e) => { watchTrack(e.track); this.liftCues(); });
      this.on(v.textTracks, 'change', () => this.liftCues());
    }
    this.on(window, 'resize', () => this.liftCues());
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        this.el.style.setProperty('--pl-bar-h', `${this.bottomBar.offsetHeight - this.seekEl.offsetTop}px`);
      });
      ro.observe(this.bottomBar);
      this.listeners.push(() => ro.disconnect());
    }
    this.on(v, 'progress', () => this.drawSeek());
    this.on(v, 'durationchange', () => this.drawSeek());
    this.on(v, 'volumechange', () => { this.drawVolume(); saveVolume(store, v.volume, v.muted); });
    this.on(v, 'ended', () => this.onEnded());
    this.on(v, 'error', () => { if (!this.hls) this.fail('Відео не відтворюється. Перевірте інтернет і спробуйте ще раз.'); });
    this.on(v, 'enterpictureinpicture', () => this.drawPip());
    this.on(v, 'leavepictureinpicture', () => this.drawPip());

    for (const b of [this.playBig, this.playSmall]) this.on(b, 'click', () => this.togglePlay());
    for (const [b, s] of [[this.rewBig, -1], [this.rewSmall, -1], [this.fwdBig, 1], [this.fwdSmall, 1]]) {
      this.on(b, 'click', () => { this.seekBy(SEEK_STEP_S * s); this.ripple(s); });
    }
    this.on(this.backBtn, 'click', () => this.back());
    this.on(this.fsBtn, 'click', () => this.toggleFs());
    this.on(this.muteBtn, 'click', () => this.toggleMute());
    this.on(this.volEl, 'input', () => {
      const x = Number(this.volEl.value);
      v.volume = x;
      v.muted = x === 0;
      this.poke();
    });
    this.on(this.qualityBtn, 'click', () => this.openMenu('quality'));
    this.on(this.audioBtn, 'click', () => this.openMenu('audio'));
    this.on(this.subBtn, 'click', () => this.openMenu('sub'));
    this.on(this.speedBtn, 'click', () => this.openMenu('speed'));
    this.on(this.epsBtn, 'click', () => this.openMenu('eps'));
    this.on(this.helpBtn, 'click', () => this.openMenu('keys'));
    if (this.pipBtn) this.on(this.pipBtn, 'click', () => this.togglePip());

    // Gestures on the video surface. Touch: tap = controls, double-tap a side third = ±10 s.
    // Mouse: click = play/pause, double-click = fullscreen.
    this.on(this.tap, 'pointerdown', (ev) => {
      this.lastPointer = ev.pointerType || 'mouse';
      this.downAt = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
    });
    this.on(this.tap, 'pointerup', (ev) => this.onTapUp(ev));
    this.on(this.tap, 'click', () => this.onMouseClick());
    this.on(this.tap, 'dblclick', (ev) => { if (this.lastPointer === 'mouse') { ev.preventDefault(); this.toggleFs(); } });
    this.on(this.el, 'pointermove', (ev) => {
      if (ev.pointerType !== 'mouse') return;
      this.hoverBar = overBars(ev.clientY, this.topBar.getBoundingClientRect(), this.bottomBar.getBoundingClientRect());
      this.poke();
    });
    this.on(this.el, 'pointerleave', (ev) => { if (ev.pointerType === 'mouse') { this.hoverBar = false; this.poke(); } });
    this.on(this.el, 'focusin', (ev) => { if (focusinPokes(ev.target, this.el)) this.poke(); });

    this.wireSeek();
    this.on(document, 'keydown', (ev) => this.onKey(ev));
    this.on(document, 'fullscreenchange', () => this.onFsChange());
    this.on(document, 'webkitfullscreenchange', () => this.onFsChange());
    this.on(v, 'webkitendfullscreen', () => this.onFsChange());
    this.on(document, 'visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.saveProgress('hidden', true);
      else if (!v.paused) this.acquireWake();
    });
    this.on(window, 'pagehide', () => this.saveProgress('pagehide', true));

    this.tick = setInterval(() => {
      if (!v.paused && !v.ended && Date.now() - this.lastSaveAt >= SAVE_EVERY_MS) this.saveProgress('interval');
    }, 1000);
  }

  controlsOn() { return this.el.classList.contains('controls-on'); }

  onTapUp(ev) {
    if (ev.pointerType === 'mouse') return; // mouse goes through click / dblclick
    const d = this.downAt;
    // a finger that moved more than 10 px was not a tap
    if (!d || d.id !== ev.pointerId || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 10) return;
    if (this.menuOpen) { this.closeMenu(); return; }
    const r = this.tap.getBoundingClientRect();
    const side = tapZone(ev.clientX - r.left, r.width);
    const c = classifyTap(this.tapState, side, performance.now());
    this.tapState = c.state;
    if (c.action === 'seek') {
      if (c.undo) this.setControls(this.tapWasOn);
      this.seekBy(SEEK_STEP_S * side, { show: false });
      this.ripple(side);
      return;
    }
    this.tapWasOn = this.controlsOn();
    if (this.tapWasOn) this.hideControls(); else this.showControls();
  }

  onMouseClick() {
    if (this.lastPointer !== 'mouse') return;
    if (this.menuOpen) { this.closeMenu(); return; }
    const willPlay = this.video.paused || this.video.ended;
    this.togglePlay();
    this.flashIcon(willPlay ? 'play' : 'pause');
  }

  /** Restore the controls to `on` (used when a double-tap undoes the first tap's toggle). */
  setControls(on) { if (on) this.showControls(); else this.hideControls(); }

  /** Desktop click feedback: the new state's icon swells and fades in the middle. */
  flashIcon(name) {
    this.flash.replaceChildren(pIcon(name));
    this.flashAnim?.cancel();
    const t = motionTokens(reducedNow());
    if (!this.flash.animate) return;
    this.flashAnim = this.flash.animate(t.reduced
      ? [{ opacity: 0.9 }, { opacity: 0 }]
      : [{ opacity: 0.9, transform: 'scale(.9)' }, { opacity: 0, transform: 'scale(1.25)' }],
    { duration: t.reduced ? 150 : 480, easing: EASE.out });
  }

  /** ±10 s: a ripple on that side with the seconds; quick repeats add up («+30 с»). */
  ripple(side) {
    const el = side < 0 ? this.rippleL : this.rippleR;
    this.rippleState = rippleSum(this.rippleState, side, performance.now());
    el.querySelector('b').textContent = this.rippleState.text;
    if (!el.animate) return;
    // start from the opacity it has now, so a repeat never blinks
    const from = Number(getComputedStyle(el).opacity) || 0;
    this.rippleAnim?.cancel();
    const t = motionTokens(reducedNow());
    this.rippleAnim = el.animate(t.reduced
      ? [{ opacity: Math.max(from, 0.2) }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }]
      : [{ opacity: from, transform: from > 0.5 ? 'scale(1)' : 'scale(.94)' }, { opacity: 1, transform: 'scale(1)', offset: 0.15 }, { opacity: 1, offset: 0.55 }, { opacity: 0, transform: 'scale(1.03)' }],
    { duration: t.reduced ? 700 : MOTION.ripple + 200, easing: 'ease-out' });
  }

  onKey(ev) {
    if (this.destroyed || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const t = ev.target;
    if (t && (t.tagName === 'INPUT' && t !== this.volEl || t.tagName === 'TEXTAREA')) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      if (this.menuOpen) this.closeMenu();
      else if (this.isFs()) this.exitFs();
      else this.back();
      return;
    }
    if (this.menuOpen) {
      if (this.menuOpen === 'keys' && keyAction(ev)?.action === 'help') { ev.preventDefault(); this.closeMenu(); }
      return;
    }
    // the volume slider keeps its own arrows
    if (t === this.volEl && String(ev.key).startsWith('Arrow')) return;
    const a = keyAction(ev, { onSeekBar: t === this.seekEl, onButton: !!t && t.tagName === 'BUTTON' });
    if (!a) return;
    const v = this.video;
    switch (a.action) {
      case 'toggle': this.togglePlay(); break;
      case 'back10': this.seekBy(-SEEK_STEP_S); this.ripple(-1); break;
      case 'fwd10': this.seekBy(SEEK_STEP_S); this.ripple(1); break;
      case 'fullscreen': this.toggleFs(); break;
      case 'mute': this.toggleMute(); break;
      case 'volUp': v.muted = false; v.volume = Math.min(1, Math.round((v.volume + 0.1) * 100) / 100); break;
      case 'volDown': v.volume = Math.max(0, Math.round((v.volume - 0.1) * 100) / 100); break;
      case 'seekTo': this.seekTo(a.value); break;
      case 'seekEnd': this.seekTo(this.duration() - 1); break;
      case 'seekPercent': this.seekTo((this.duration() * a.value) / 100); break;
      case 'help': this.openMenu('keys'); break;
      default: return;
    }
    ev.preventDefault();
    this.poke();
  }

  // ---------- playback ----------
  duration() {
    const d = this.video.duration;
    return Number.isFinite(d) && d > 0 ? d : (this.media?.duration_s || 0);
  }

  togglePlay() {
    const v = this.video;
    if (v.paused || v.ended) this.tryPlay();
    else v.pause();
    this.poke();
  }

  toggleMute() {
    const v = this.video;
    if (v.muted || v.volume === 0) { v.muted = false; if (v.volume === 0) v.volume = 0.5; } else v.muted = true;
  }

  seekTo(t) {
    t = clampSeek(t, this.duration());
    try { this.video.currentTime = t; } catch { /* not seekable yet */ }
    this.drawSeek(t);
  }

  seekBy(dt, { show = true } = {}) {
    this.seekTo((this.video.currentTime || 0) + dt);
    if (show) this.poke();
  }

  onPlayState() {
    const playing = !this.video.paused && !this.video.ended;
    this.el.classList.toggle('paused', !playing);
    this.el.classList.toggle('playing', playing);
    const label = playing ? 'Пауза' : 'Відтворити';
    this.playBig.setAttribute('aria-label', label);
    this.playSmall.setAttribute('aria-label', label);
    this.playSmall.dataset.tip = `${label} (K)`;
    if (playing) {
      this.acquireWake();
      callBridge('keepScreenOn', true);
      this.poke();
    } else {
      this.releaseWake();
      callBridge('keepScreenOn', false);
      this.showControls();
    }
    if ('mediaSession' in navigator) { try { navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'; } catch { /* ignore */ } }
  }

  onTime() {
    this.drawSeek();
    this.liftCues();
    this.updatePosition();
    const shown = this.el.classList.contains('next-on');
    const want = nextCardVisible(this.video.currentTime, this.duration(), !!this.nextEp, shown);
    if (want && !shown && !this.nextDismissed) this.showNextCard();
    else if (!want && shown) this.hideNextCard();
    if (!want) this.nextDismissed = false;
  }

  // ---------- next episode ----------
  stillOf(ep) { return mediaUrl(ep?.still || this.item?.backdrop || this.item?.poster); }

  drawNextCard() {
    const n = this.nextEp;
    clear(this.nextCard);
    if (!n) return;
    const src = this.stillOf(n);
    const go2 = h('button', { type: 'button', class: 'pl-nc-main', 'aria-label': `Наступна серія: ${epFull(n)}` },
      h('span', { class: 'pl-nc-still' }, src ? h('img', { src, alt: '', loading: 'lazy', decoding: 'async' }) : null, h('span', { class: 'pl-nc-play' }, pIcon('play'))),
      h('span', { class: 'pl-nc-text' },
        h('span', { class: 'pl-nc-kicker', text: 'Наступна серія' }),
        h('span', { class: 'pl-nc-title', text: epFull(n) }),
        h('span', { class: 'pl-nc-meta', text: nextEpisodeText(n.media?.duration_s) })));
    go2.addEventListener('click', () => this.playNext());
    const x = h('button', { type: 'button', class: 'pl-nc-x', 'aria-label': 'Сховати наступну серію' }, pIcon('close'));
    x.addEventListener('click', () => { this.nextDismissed = true; this.hideNextCard(); });
    this.nextCard.append(go2, x);
  }

  showNextCard() { this.el.classList.add('next-on'); this.nextCard.toggleAttribute('inert', false); }

  hideNextCard() {
    const had = this.nextCard.contains(document.activeElement);
    this.el.classList.remove('next-on');
    this.nextCard.toggleAttribute('inert', true);
    if (had) this.el.focus({ preventScroll: true });
  }

  onEnded() {
    this.saveProgress('ended');
    this.hideNextCard();
    const next = afterEpisode({ hasNext: !!this.nextEp, kids: this.kids, autoRun: this.autoRun });
    if (next === 'countdown') { this.startCountdown(); return; }
    if (next === 'rest') { this.showRest(); return; }
    this.showEnd();
  }

  /** The end of a movie (or the last episode): three similar titles, no autoplay (UX audit 24). */
  showEnd() {
    const row = h('ul', { class: 'pl-similar', 'aria-label': 'Схоже' });
    const box = h('div', { class: 'pl-end pl-end-movie' },
      h('p', { class: 'pl-end-title', text: this.ep ? 'Це була остання серія.' : 'Фільм закінчився.' }),
      row,
      h('div', { class: 'pl-end-actions' },
        h('button', { type: 'button', class: 'btn btn-ghost btn-lg', onclick: () => this.back(), text: 'Назад' }),
        h('button', { type: 'button', class: 'btn btn-text', onclick: () => { this.hideOverlay(); this.seekTo(0); this.tryPlay(); }, text: 'Дивитися ще раз' })));
    this.showOverlay(box);
    box.querySelector('.btn-ghost')?.focus();
    getCatalog().catch(() => []).then((catalog) => {
      if (this.destroyed || !box.isConnected) return;
      const list = similarTitles(this.item, Array.isArray(catalog) ? catalog : (catalog?.items || []), 3);
      row.replaceChildren(...list.map((c) => {
        const src = mediaUrl(c.poster);
        const href = c.type === 'series' ? `#/title/${encodeURIComponent(c.id)}` : playHref(c.id);
        return h('li', { class: 'pl-sim' },
          h('span', { class: 'pl-sim-poster' }, src ? h('img', { src, alt: '', loading: 'lazy', decoding: 'async' }) : null),
          h('span', { class: 'pl-sim-t', text: c.title }),
          h('a', { class: 'btn btn-primary btn-sm', href, 'aria-label': `Дивитися: ${c.title}` }, pIcon('play'), h('span', { text: 'Дивитися' })));
      }));
      row.hidden = !list.length;
    });
  }

  /** Kids: after 3 episodes in a row, a pause with no countdown (UX audit 25). */
  showRest() {
    this.showOverlay(h('div', { class: 'pl-end' },
      h('p', { class: 'pl-end-title', text: 'Час відпочити?' }),
      h('p', { class: 'pl-end-sub', text: `Далі: ${epFull(this.nextEp)}` }),
      h('div', { class: 'pl-end-actions' },
        h('button', { type: 'button', class: 'btn btn-ghost btn-lg', onclick: () => this.back(), text: 'Назад' }),
        h('button', { type: 'button', class: 'btn btn-primary btn-lg', onclick: () => this.playNext() }, pIcon('play'), h('span', { text: 'Ще серія' })))));
  }

  startCountdown() {
    const n = h('span', { class: 'pl-count-n', text: String(COUNTDOWN_S) });
    const src = this.stillOf(this.nextEp);
    const go2 = h('button', { type: 'button', class: 'btn btn-primary btn-lg', onclick: () => this.playNext() }, pIcon('play'), h('span', { text: 'Дивитися зараз' }));
    const ring = h('span', { class: 'pl-ring', 'aria-hidden': 'true' },
      h('span', { class: 'pl-ring-half r' }, h('i')), h('span', { class: 'pl-ring-half l' }, h('i')), h('b', { text: String(COUNTDOWN_S) }));
    ring.style.setProperty('--half', `${COUNTDOWN_S / 2}s`);
    // a live region announces a change, not text it was born with: fill it a moment later
    const live = h('p', { class: 'vh', role: 'status' });
    this.later(() => { live.textContent = countdownSpoken(COUNTDOWN_S); }, 150);
    this.showOverlay(h('div', { class: 'pl-end pl-up' },
      src ? h('span', { class: 'pl-up-still' }, h('img', { src, alt: '', decoding: 'async' }), ring) : ring,
      h('p', { class: 'pl-end-title', text: `Далі: ${epFull(this.nextEp)}` }),
      // announced once; the ticking number is for the eyes only
      live,
      h('p', { class: 'pl-count', 'aria-hidden': 'true' }, 'Почнеться за ', n, ' с'),
      h('div', { class: 'pl-end-actions' },
        h('button', { type: 'button', class: 'btn btn-ghost btn-lg', onclick: () => { clearInterval(this.countT); this.hideOverlay(); this.showControls(); }, text: 'Скасувати' }),
        go2)));
    go2.focus();
    clearInterval(this.countT);
    const t0 = Date.now();
    let shownLeft = COUNTDOWN_S;
    this.countT = setInterval(() => {
      const left = countdownLeft(Date.now() - t0);
      if (left !== shownLeft) {
        shownLeft = left;
        n.textContent = String(left);
        ring.querySelector('b').textContent = String(left);
      }
      if (left <= 0) this.playNext({ auto: true });
    }, 250);
  }

  /** `auto`: started by the countdown (counts toward the kids limit); anything else is a choice. */
  async playNext({ auto = false } = {}) {
    clearInterval(this.countT);
    if (this.isOnline) {
      if (!this.nextOnline) return;
      this.autoRun = auto ? this.autoRun + 1 : 0;
      const nx = this.nextOnline;
      await this.loadOnline(nx.voiceIdx, nx.seasonIdx, nx.epIdx, 0);
      return;
    }
    if (!this.nextEp) return;
    await this.playEpisode(this.nextEp, true, { auto });
  }

  /** Load another episode into the same <video> (fullscreen survives); the URL follows. */
  async playEpisode(ep, fromStart, { auto = false } = {}) {
    if (this.isOnline) {
      if (this.prevOnline && ep === this.prevEp) {
        const pr = this.prevOnline;
        await this.loadOnline(pr.voiceIdx, pr.seasonIdx, pr.epIdx, 0);
      }
      return;
    }
    if (!ep) return;
    this.autoRun = auto ? this.autoRun + 1 : 0;
    this.saveProgress('switch');
    setHashSilently(`#/play/${encodeURIComponent(this.item.id)}/${encodeURIComponent(ep.id)}${fromStart ? '?from=0' : ''}`);
    await this.load(ep.id, fromStart);
  }

  back() {
    this.saveProgress('back');
    if (this.isFs()) this.exitFs();
    const fallback = this.isOnline && this.online?.provider && this.online?.itemPath
      ? `#/online/${encodeURIComponent(this.online.provider)}/${encodeURIComponent(this.online.itemPath)}`
      : `#/title/${encodeURIComponent(this.itemId)}`;
    if (canGoBack()) history.back();
    else go(fallback, { replace: true });
  }

  // ---------- progress ----------
  saveProgress(reason, keepalive = false) {
    if (this.isOnline || this.destroyed || !this.item || !this.media) return;
    const pos = this.video.currentTime || 0;
    const dur = this.duration();
    if (!dur || pos < 1) return;
    if (Math.abs(pos - this.lastSavedPos) < 1 && reason !== 'ended') return;
    this.lastSavedPos = pos;
    this.lastSaveAt = Date.now();
    const body = { item_id: this.item.id, position_s: Math.round(pos * 10) / 10, duration_s: Math.round(dur * 10) / 10 };
    if (this.epId) body.episode_id = this.epId;
    // Keep the local copy current so that switching episodes and coming back resumes correctly.
    const list = this.item.progress || (this.item.progress = []);
    const old = list.find((p) => (p.episode_id || null) === (this.epId || null));
    const now = new Date().toISOString();
    if (old) Object.assign(old, { position_s: body.position_s, duration_s: body.duration_s, updated_at: now, finished: false });
    else list.push({ ...body, episode_id: this.epId, updated_at: now, finished: false });
    invalidateProgress();
    api('/api/progress', { method: 'PUT', body, keepalive, quiet: true })
      .then((p) => { if (p && old) Object.assign(old, p); })
      .catch(() => {});
  }

  // ---------- quality & tracks ----------
  qualityOfLevel(lvl) {
    const w = lvl?.width || 0, ht = lvl?.height || 0, bw = lvl?.bitrate || 0;
    if (w >= 3800 || ht >= 2000) return { q: 2160, label: '4K' };
    if (w >= 1800 || ht >= 1000) return { q: 1080, label: '1080p' };
    if (w >= 1200 || ht >= 680) return { q: 720, label: '720p' };
    if (w >= 800 || ht >= 440) return { q: 480, label: '480p' };
    if (w >= 600 || ht >= 320) return { q: 360, label: '360p' };
    const q = ht || Math.round(bw / 1000) || 0;
    return { q, label: ht ? `${ht}p` : `${Math.max(1, Math.round(bw / 1000))}k` };
  }

  qualityLevels() {
    const levels = this.hls?.levels || [];
    const byQ = new Map();
    levels.forEach((lvl, i) => {
      const info = this.qualityOfLevel(lvl);
      const prev = byQ.get(info.q);
      if (!prev || (lvl.bitrate || 0) > prev.bw) {
        const mbps = lvl.bitrate ? `${(lvl.bitrate / 1e6).toFixed(1).replace('.', ',')} Мбіт/с` : '';
        byQ.set(info.q, { i, q: info.q, label: info.label, bw: lvl.bitrate || 0, detail: mbps });
      }
    });
    return [...byQ.values()].sort((a, b) => b.q - a.q);
  }

  applySavedQuality() {
    if (this.qualityApplied || !this.hls) return;
    this.qualityApplied = true;
    const pref = String(this.prefs?.quality || 'auto');
    if (pref === 'auto' || !/^\d+$/.test(pref)) {
      this.qualityLocked = -1;
      this.hls.currentLevel = -1;
      return;
    }
    const want = Number(pref);
    const lvls = this.qualityLevels();
    if (!lvls.length) return;
    const best = lvls.reduce((a, b) => (Math.abs(b.q - want) < Math.abs(a.q - want) ? b : a), lvls[0]);
    this.qualityLocked = best.i;
    this.hls.currentLevel = best.i;
  }

  setQuality(lvlIdx, prefStr) {
    if (!this.hls) return;
    this.qualityLocked = lvlIdx;
    this.hls.currentLevel = lvlIdx;
    if (prefStr) savePrefs({ quality: prefStr }).then((p) => { this.prefs = p; }).catch(() => {});
    this.refreshQualityButton();
  }

  refreshQualityButton() {
    const lvls = this.qualityLevels();
    this.qualityBtn.hidden = lvls.length < 1;
    if (this.qualityBtn.hidden) return;
    const hls = this.hls;
    const curIdx = hls && hls.currentLevel >= 0 ? hls.currentLevel : (hls?.loadLevel ?? -1);
    const activeLvl = curIdx >= 0 && hls?.levels?.[curIdx] ? this.qualityOfLevel(hls.levels[curIdx]).label : '';
    const auto = !hls || hls.autoLevelEnabled;
    this.qualityBtn.classList.toggle('on', !auto);
    this.qualityWord.textContent = auto ? (activeLvl || 'Авто') : (activeLvl || 'Якість');
    this.qualityBtn.setAttribute('aria-label', `Якість: ${auto ? `Авто (${activeLvl || 'найкраща'})` : activeLvl}`);
    if (this.menuOpen === 'quality') this.openMenu('quality', true);
  }

  audioTracks() {
    if (this.isOnline && this.online?.voices?.length > 1) {
      return this.online.voices.map((v, i) => ({ i, lang: 'uk', name: v.name || `Озвучка ${i + 1}`, default: i === 0 }));
    }
    const v = this.video;
    if (this.hls) return (this.hls.audioTracks || []).map((t, i) => ({ i, lang: t.lang, name: t.name, default: !!t.default }));
    const at = v.audioTracks;
    if (!at) return [];
    return Array.from({ length: at.length }, (_, i) => ({ i, lang: at[i].language, name: at[i].label, default: i === 0 }));
  }

  currentAudio() {
    if (this.isOnline && this.online?.voices?.length > 1) return this.online.voiceIdx || 0;
    if (this.hls) return this.hls.audioTrack;
    const at = this.video.audioTracks;
    if (!at) return -1;
    for (let i = 0; i < at.length; i++) if (at[i].enabled) return i;
    return -1;
  }

  setAudio(i) {
    if (this.isOnline && this.online?.voices?.length > 1) {
      if (i === (this.online.voiceIdx || 0)) return;
      const at = this.video.currentTime || 0;
      this.loadOnline(i, this.online.seasonIdx || 0, this.online.epIdx || 0, at);
      return;
    }
    if (this.hls) { this.hls.audioTrack = i; return; }
    const at = this.video.audioTracks;
    if (!at) return;
    for (let k = 0; k < at.length; k++) at[k].enabled = k === i;
  }

  nativeSubs() {
    const tt = this.video.textTracks;
    if (!tt) return [];
    return Array.from(tt).filter((t) => (t.kind === 'subtitles' || t.kind === 'captions') && isShownSubLang(t.language));
  }

  subTracks() {
    if (this.isOnline) return this.nativeSubs().map((t, i) => ({ i, lang: t.language || 'uk', name: t.label || 'Українські' }));
    // only uk and en subtitle tracks are offered (SPEC-v2 4); `i` stays the engine's own index
    if (this.hls) return (this.hls.subtitleTracks || []).map((t, i) => ({ i, lang: t.lang, name: t.name, forced: !!t.forced })).filter((t) => isShownSubLang(t.lang));
    return this.nativeSubs().map((t, i) => ({ i, lang: t.language, name: t.label }));
  }

  currentSub() {
    if (this.isOnline) return this.nativeSubs().findIndex((t) => t.mode === 'showing');
    if (this.hls) return this.hls.subtitleDisplay === false ? -1 : this.hls.subtitleTrack;
    return this.nativeSubs().findIndex((t) => t.mode === 'showing');
  }

  setSub(i) {
    if (this.isOnline) {
      this.nativeSubs().forEach((t, k) => { t.mode = k === i ? 'showing' : 'disabled'; });
      return;
    }
    if (this.hls) {
      this.hls.subtitleTrack = i;
      this.hls.subtitleDisplay = i >= 0;
      return;
    }
    this.nativeSubs().forEach((t, k) => { t.mode = k === i ? 'showing' : 'disabled'; });
  }

  applyDefaultTracks() {
    const audio = this.audioTracks();
    const subs = this.subTracks();
    if (!this.tracksApplied.audio && audio.length) {
      const c = chooseDefaultTracks(audio, subs, this.prefs);
      if (c.audio >= 0 && c.audio !== this.currentAudio()) this.setAudio(c.audio);
      this.tracksApplied.audio = true;
    }
    if (!this.tracksApplied.sub && subs.length) {
      // Subtitles depend on the audio choice: wait until it is known (hls.js can list subtitle
      // tracks before audio tracks), using the title's metadata audio list meanwhile.
      const d = defaultSubWhenReady(audio, this.currentAudio(), this.media?.audio || [], subs, this.prefs);
      if (d.ready) {
        const want = d.sub >= 0 ? subs[d.sub].i : -1; // index into the filtered list -> engine index
        this.setSub(want);
        this.tracksApplied.sub = true;
        // hls.js resets a selection made inside its own track events right after them:
        // assert it once more when the current event has finished.
        if (this.hls) setTimeout(() => { if (this.hls && this.hls.subtitleTrack !== want) this.setSub(want); this.refreshTrackButtons(); }, 0);
      }
    }
  }

  trackName(t, kind) {
    const fromMeta = (kind === 'audio' ? this.media?.audio : this.media?.subtitles) || [];
    const m = fromMeta.find((x) => x.lang && t.lang && x.lang === t.lang && (!t.name || x.name === t.name)) || fromMeta.find((x) => x.lang === t.lang);
    return t.name || m?.name || LANG_NAMES[t.lang] || t.lang || 'Доріжка';
  }

  refreshTrackButtons() {
    this.audioBtn.hidden = this.audioTracks().length < 2;
    // the subtitle menu also holds the look settings, so it stays even without tracks
    const on = this.currentSub() >= 0;
    this.subBtn.classList.toggle('on', on);
    this.subBtn.setAttribute('aria-label', on ? 'Субтитри: увімкнено' : 'Субтитри');
    if (this.menuOpen && this.menuOpen !== 'eps' && this.menuOpen !== 'keys') this.openMenu(this.menuOpen, true);
  }

  // ---------- menus (audio, subtitles + look, speed, episodes, keys) ----------
  menuTrigger(kind) {
    return { quality: this.qualityBtn, audio: this.audioBtn, sub: this.subBtn, speed: this.speedBtn, eps: this.epsBtn, keys: this.helpBtn }[kind];
  }

  /** One list of choices; `pick(o)` runs on a tap. */
  choiceList(label, opts, pick) {
    const ul = h('ul', { class: 'pl-menu-list', role: 'listbox', 'aria-label': label });
    for (const o of opts) {
      ul.append(h('li', null, h('button', {
        type: 'button', class: `pl-menu-item${o.on ? ' on' : ''}`, role: 'option', 'aria-selected': String(!!o.on),
        onclick: () => pick(o),
      }, h('span', { class: 'pl-menu-check' }, o.on ? pIcon('check') : null), h('span', { text: o.label }))));
    }
    return ul;
  }

  /** A row of segment buttons (subtitle size / background). */
  segments(label, entries, current, pick) {
    return h('div', { class: 'pl-seg-row' },
      h('span', { class: 'pl-seg-label', text: label }),
      h('div', { class: 'pl-seg', role: 'group', 'aria-label': label },
        entries.map(([k, text]) => h('button', {
          type: 'button', class: 'pl-seg-btn', 'aria-pressed': String(k === current), text,
          onclick: () => pick(k),
        }))));
  }

  menuBody(kind) {
    if (kind === 'quality') {
      const lvls = this.qualityLevels();
      const auto = !this.hls || this.hls.autoLevelEnabled;
      const curLvl = this.hls ? this.hls.currentLevel : -1;
      const opts = [
        { i: -1, pref: 'auto', label: 'Авто (найкраща)', on: auto },
        ...lvls.map((l) => ({ i: l.i, pref: String(l.q), label: `${l.label}${l.detail ? ` · ${l.detail}` : ''}`, on: !auto && curLvl === l.i })),
      ];
      return [this.choiceList('Якість відео', opts, (o) => { this.setQuality(o.i, o.pref); this.closeMenu(); })];
    }
    if (kind === 'audio') {
      const cur = this.currentAudio();
      return [this.choiceList('Озвучення', this.audioTracks().map((t) => ({ i: t.i, lang: t.lang, label: this.trackName(t, 'audio'), on: t.i === cur })), (o) => this.pickTrack('audio', o))];
    }
    if (kind === 'sub') {
      const cur = this.currentSub();
      const subs = this.subTracks();
      const opts = [{ i: -1, label: 'Вимкнено', on: cur < 0 }, ...subs.map((t) => ({ i: t.i, lang: t.lang, label: this.trackName(t, 'sub'), on: t.i === cur }))];
      return [
        subs.length ? this.choiceList('Субтитри', opts, (o) => this.pickTrack('sub', o)) : h('p', { class: 'pl-menu-note', text: 'У цього відео немає субтитрів.' }),
        h('div', { class: 'pl-look' },
          h('p', { class: 'pl-look-title', text: 'Вигляд субтитрів' }),
          this.segments('Розмір', Object.entries(CUE_SIZES).map(([k, s]) => [k, s.label]), this.subStyle.size, (k) => this.setSubStyle({ size: k })),
          this.segments('Фон', Object.entries(CUE_BGS), this.subStyle.bg, (k) => this.setSubStyle({ bg: k }))),
      ];
    }
    if (kind === 'speed') {
      return [this.choiceList('Швидкість', SPEEDS.map((s) => ({ s, label: speedLabel(s), on: s === this.speed })), (o) => { this.setSpeed(o.s); this.closeMenu(); })];
    }
    if (kind === 'keys') {
      return [h('dl', { class: 'pl-keys' }, SHORTCUTS.map(([k, what]) => [h('dt', null, h('kbd', { text: k })), h('dd', { text: what })]))];
    }
    return [this.episodesBody()];
  }

  episodesBody() {
    if (this.isOnline && this.online) {
      const vIdx = this.online.voiceIdx || 0;
      const voice = this.online.voices[vIdx];
      const seasons = voice?.seasons || [];
      let sIdx = Math.min(this.online.seasonIdx || 0, Math.max(0, seasons.length - 1));
      const list = h('ol', { class: 'pl-eps' });
      const tabs = seasons.length > 1 ? h('div', { class: 'pl-seasons', role: 'group', 'aria-label': 'Сезони' }) : null;
      const draw = () => {
        if (tabs) tabs.replaceChildren(...seasons.map((s, si) => h('button', {
          type: 'button', class: 'pl-seg-btn', 'aria-pressed': String(si === sIdx), text: s.title || `Сезон ${s.season}`,
          onclick: () => { sIdx = si; draw(); list.querySelector('button')?.focus(); },
        })));
        const curS = seasons[sIdx] || { episodes: [] };
        list.replaceChildren(...(curS.episodes || []).map((ep, ei) => {
          const isCur = sIdx === (this.online.seasonIdx || 0) && ei === (this.online.epIdx || 0);
          return h('li', null, h('button', {
            type: 'button', class: `pl-ep${isCur ? ' current' : ''}`, 'aria-current': isCur ? 'true' : null,
            onclick: () => { this.closeMenu(false); if (!isCur) this.loadOnline(vIdx, sIdx, ei, 0); },
          },
          h('span', { class: 'pl-ep-still no-still' }, h('span', { class: 'pl-ep-big', 'aria-hidden': 'true', text: String(ep.episode) })),
          h('span', { class: 'pl-ep-text' },
            h('span', { class: 'pl-ep-t' }, h('span', { class: 'pl-ep-n', text: `${ep.episode}.` }), ' ', ep.title || `Серія ${ep.episode}`),
            h('span', { class: 'pl-ep-m' }, isCur ? h('span', { class: 'pl-ep-here', text: 'Ви тут' }) : h('span', { text: voice.name || '' })))));
        }));
      };
      draw();
      return h('div', { class: 'pl-eps-wrap' }, tabs, list);
    }
    const groups = episodeRows(this.item.episodes || [], this.item.progress || [], this.epId, singleSeason);
    let season = (groups.find((g) => g.eps.some((e) => e.current)) || groups[0])?.season;
    const list = h('ol', { class: 'pl-eps' });
    const tabs = groups.length > 1 ? h('div', { class: 'pl-seasons', role: 'group', 'aria-label': 'Сезони' }) : null;
    const draw = () => {
      if (tabs) tabs.replaceChildren(...groups.map((g) => h('button', {
        type: 'button', class: 'pl-seg-btn', 'aria-pressed': String(g.season === season), text: `Сезон ${g.season}`,
        onclick: () => { season = g.season; draw(); list.querySelector('button')?.focus(); },
      })));
      const g = groups.find((x) => x.season === season) || { eps: [] };
      // UX audit 7: a 16:9 still when the episode has one (else its number on a tile), the
      // number and title, «22 хв», a 3 px progress line under the still; «Ви тут» on the current one
      list.replaceChildren(...g.eps.map((e) => {
        const ep = (this.item.episodes || []).find((x) => x.id === e.id);
        const src = e.still ? mediaUrl(e.still) : null;
        const len = e.durS ? formatRuntime(e.durS / 60) : '';
        const state = e.finished ? 'Переглянуто' : e.partial ? `Зупинились на ${formatTime(e.frac * e.durS)}` : '';
        return h('li', null, h('button', {
          type: 'button', class: `pl-ep${e.current ? ' current' : ''}`, 'aria-current': e.current ? 'true' : null,
          'aria-label': [`${e.label}: ${e.title}`, len, e.current ? 'Ви тут' : state].filter(Boolean).join('. '),
          onclick: () => { this.closeMenu(false); if (!e.current) this.playEpisode(ep, false); },
        },
        h('span', { class: `pl-ep-still${src ? '' : ' no-still'}` },
          src ? h('img', { src, alt: '', loading: 'lazy', decoding: 'async' }) : h('span', { class: 'pl-ep-big', 'aria-hidden': 'true', text: String(e.n) }),
          h('span', { class: 'pl-ep-bar' }, h('span', { style: { transform: `scaleX(${e.frac})` } }))),
        h('span', { class: 'pl-ep-text' },
          h('span', { class: 'pl-ep-t' }, h('span', { class: 'pl-ep-n', text: `${e.n}.` }), ' ', e.title),
          h('span', { class: 'pl-ep-m' },
            e.current ? h('span', { class: 'pl-ep-here', text: 'Ви тут' }) : null,
            len ? h('span', { text: len }) : null,
            !e.current && e.finished ? pIcon('check', 'ico tick') : null))));
      }));
    };
    draw();
    return h('div', { class: 'pl-eps-wrap' }, tabs, list);
  }

  openMenu(kind, redraw = false) {
    if (this.menuOpen === kind && !redraw) { this.closeMenu(); return; }
    const titles = { quality: 'Якість відео', audio: 'Озвучення', sub: 'Субтитри', speed: 'Швидкість', eps: 'Серії', keys: 'Клавіші керування' };
    for (const k of Object.keys(titles)) this.menuTrigger(k)?.setAttribute('aria-expanded', String(k === kind));
    this.menuOpen = kind;
    const head = h('div', { class: 'pl-menu-head' },
      h('h2', { class: 'pl-menu-title', id: 'pl-menu-title', text: titles[kind] }),
      h('button', { type: 'button', class: 'pl-btn pl-menu-x', 'aria-label': 'Закрити', onclick: () => this.closeMenu() }, pIcon('close')));
    clear(this.menu).append(head, h('div', { class: 'pl-menu-body' }, this.menuBody(kind)));
    this.menu.setAttribute('aria-labelledby', 'pl-menu-title');
    this.menu.className = `pl-menu pl-menu-${kind} open`;
    this.menu.toggleAttribute('inert', false);
    this.el.classList.add('menu-open');
    this.showControls();
    if (!redraw) {
      // first match by priority (querySelector with a list would take document order)
      const first = ['.pl-menu-item.on', '.pl-ep.current', '.pl-menu-item', '.pl-ep', '.pl-seg-btn', '.pl-menu-x']
        .map((s) => this.menu.querySelector(s)).find(Boolean);
      first?.focus({ preventScroll: true });
      if (kind === 'eps' && first) {
        // open scrolled to the current episode; scroll only the list (scrollIntoView could also
        // scroll the overflow-hidden player itself)
        const body = this.menu.querySelector('.pl-menu-body');
        body.scrollTop = first.offsetTop - body.offsetTop - (body.clientHeight - first.offsetHeight) / 2;
      }
    }
  }

  closeMenu(refocus = true) {
    const was = this.menuOpen;
    if (!was) return;
    this.menuOpen = null;
    this.menuTrigger(was)?.setAttribute('aria-expanded', 'false');
    // the exit is a transition from wherever the panel is (it can be reopened mid-way);
    // it stops taking input at once
    this.menu.classList.remove('open');
    this.menu.toggleAttribute('inert', true);
    this.el.classList.remove('menu-open');
    if (refocus) this.menuTrigger(was)?.focus({ preventScroll: true });
    this.poke();
  }

  pickTrack(kind, o) {
    if (kind === 'audio') {
      this.setAudio(o.i);
      if (!this.isOnline) savePrefs({ audio_lang: o.lang || 'und' }).then((p) => { this.prefs = p; }).catch(() => {});
      // Same rule as the default choice: non-Ukrainian audio brings Ukrainian subtitles when they are off.
      if (!this.isOnline && this.currentSub() < 0) {
        const subs = this.subTracks();
        const c = chooseDefaultTracks([{ lang: o.lang }], subs, { sub_lang: 'off' });
        if (c.sub >= 0) this.setSub(subs[c.sub].i);
      }
    } else {
      this.setSub(o.i);
      if (!this.isOnline) savePrefs({ sub_lang: o.i < 0 ? 'off' : (o.lang || 'und') }).then((p) => { this.prefs = p; }).catch(() => {});
    }
    this.closeMenu();
    this.refreshTrackButtons();
  }

  setSubStyle(change) {
    this.subStyle = { ...this.subStyle, ...change }; // values come from our own option lists
    saveSubStyle(store, this.subStyle);
    this.el.classList.remove(...ALL_SUB_CLASSES);
    this.el.classList.add(...subStyleClasses(this.subStyle));
    this.liftCues();
    if (this.menuOpen === 'sub') {
      // redraw in place and keep focus on the same setting
      const label = document.activeElement?.closest?.('.pl-seg')?.getAttribute('aria-label');
      this.openMenu('sub', true);
      if (label) this.menu.querySelector(`.pl-seg[aria-label="${label}"] [aria-pressed="true"]`)?.focus({ preventScroll: true });
    }
  }

  setSpeed(s) {
    this.speed = s;
    saveSpeed(store, s);
    this.video.defaultPlaybackRate = s;
    this.video.playbackRate = s;
    this.drawSpeed();
  }

  drawSpeed() {
    const r = this.video.playbackRate || 1;
    this.speedWord.textContent = speedShort(r);
    this.speedBtn.setAttribute('aria-label', `Швидкість: ${speedLabel(r)}`);
    this.speedBtn.classList.toggle('on', r !== 1);
    this.updatePosition(true);
  }

  // ---------- seek bar ----------
  wireSeek() {
    const bar = this.seekEl;
    const frac = (ev) => { const r = bar.getBoundingClientRect(); return seekFraction(ev.clientX, r.left, r.width); };
    const preview = (f) => {
      const d = this.duration();
      this.previewCar.hidden = !d;
      this.previewText.textContent = formatTime(f * d);
      this.previewCar.style.transform = `translateX(${(f * 100).toFixed(3)}%)`;
      this.hoverEl.style.transform = `scaleX(${f})`;
    };
    const endHover = () => { this.previewCar.hidden = true; this.el.classList.remove('seek-hover'); };
    endHover();
    this.on(bar, 'pointerdown', (ev) => {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      ev.preventDefault();
      this.dragging = true;
      bar.setPointerCapture?.(ev.pointerId);
      this.el.classList.add('seeking');
      const f = frac(ev);
      preview(f);
      this.drawSeek(f * this.duration(), true);
      this.showControls();
    });
    this.on(bar, 'pointermove', (ev) => {
      const f = frac(ev);
      if (this.dragging) { preview(f); this.drawSeek(f * this.duration(), true); }
      else if (ev.pointerType === 'mouse') { this.el.classList.add('seek-hover'); preview(f); }
    });
    const end = (ev) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.el.classList.remove('seeking');
      if (ev.pointerType !== 'mouse') endHover();
      this.seekTo(frac(ev) * this.duration());
      this.poke();
    };
    this.on(bar, 'pointerup', end);
    this.on(bar, 'pointercancel', () => { this.dragging = false; this.el.classList.remove('seeking'); endHover(); this.drawSeek(); this.poke(); });
    this.on(bar, 'pointerleave', (ev) => { if (!this.dragging && ev.pointerType === 'mouse') endHover(); });
  }

  /** Draw the bar at `at` (or the playing time). `scrub` also fills the big centre readout. */
  drawSeek(at = null, scrub = false) {
    const v = this.video;
    const d = this.duration();
    const t = at !== null ? at : (this.dragging ? null : v.currentTime || 0);
    if (t === null) return;
    const f = d ? Math.min(1, t / d) : 0;
    this.playedEl.style.transform = `scaleX(${f})`;
    this.thumbCar.style.transform = `translateX(${(f * 100).toFixed(3)}%)`;
    const b = v.buffered;
    const ranges = [];
    for (let i = 0; i < (b?.length || 0); i++) ranges.push([b.start(i), b.end(i)]);
    this.bufEl.style.transform = `scaleX(${d ? Math.min(1, bufferedEnd(ranges, v.currentTime || 0) / d) : 0})`;
    const tt = timeTexts(t, d);
    this.timeEl.textContent = tt.label;
    this.seekEl.setAttribute('aria-valuemax', String(Math.round(d)));
    this.seekEl.setAttribute('aria-valuenow', String(Math.round(t)));
    this.seekEl.setAttribute('aria-valuetext', tt.spoken);
    if (scrub) {
      this.scrubTime.textContent = formatTime(t);
      this.scrubDur.textContent = `з ${formatTime(d)}`;
    }
  }

  // ---------- controls visibility ----------
  /** Keep subtitles above the control bar while it is visible. */
  // Called on control visibility changes, every track's cuechange/addtrack/change, resize and
  // timeupdate. Sets the line on all cues of the showing track (see placeCues in tracks.js).
  liftCues(on = this.controlsOn()) {
    const v = this.video;
    if (!v) return;
    const tracks = this.nativeSubs().filter((t) => t.mode === 'showing');
    if (!tracks.length) return;
    let line = 'auto';
    let lineH = 0;
    if (on) {
      // Offsets, not rects: the bar slides in with a transform that must not count.
      const bar = this.seekEl;
      const barTop = bar.offsetTop + (bar.offsetParent?.offsetTop || 0);
      const barPx = v.offsetTop + v.clientHeight - barTop;
      lineH = cueLineHeightPx(window.innerWidth, window.innerHeight, this.subStyle.size);
      line = liftLine(barPx, lineH);
    }
    const linesOf = (c) => cueTextLines(c.text, v.clientWidth, lineH / 1.3);
    for (const t of tracks) placeCues(t, line, linesOf);
  }

  hideState() {
    return {
      playing: !this.video.paused && !this.video.ended,
      menuOpen: !!this.menuOpen,
      dragging: !!this.dragging,
      overlay: !this.overlay.hidden,
      hoverBar: this.hoverBar,
      keyboardFocus: this.keyboardInBars(),
    };
  }

  keyboardInBars() {
    try { return !!this.el.querySelector('.pl-top :focus-visible, .pl-bottom :focus-visible'); } catch { return false; }
  }

  showControls() {
    if (!this.controlsOn()) {
      this.el.classList.add('controls-on');
      this.liftCues(true);
    }
    this.scheduleHide();
  }

  /** Hide now (a tap); refused while paused, a menu is open or the bar is held. */
  hideControls() {
    if (!canAutoHide({ ...this.hideState(), hoverBar: false, keyboardFocus: false })) return;
    this.cancel(this.hideT);
    this.el.classList.remove('controls-on');
    this.liftCues(false);
    if (this.el.contains(document.activeElement) && document.activeElement !== this.el) this.el.focus({ preventScroll: true });
  }

  scheduleHide() {
    this.cancel(this.hideT);
    if (!canAutoHide(this.hideState())) return;
    this.hideT = this.later(() => { if (canAutoHide(this.hideState())) this.hideControls(); }, HIDE_AFTER_MS);
  }

  /** Any input: show the controls and restart the 2.5 s timer. */
  poke() { this.showControls(); }

  spin(on) { this.spinFlag.want(!!on); }

  drawVolume() {
    const v = this.video;
    const m = v.muted || v.volume === 0;
    this.setIcon(this.muteBtn, m ? 'volOff' : v.volume < 0.5 ? 'volLo' : 'volHi');
    this.muteBtn.setAttribute('aria-pressed', String(m));
    this.muteBtn.setAttribute('aria-label', m ? 'Увімкнути звук' : 'Вимкнути звук');
    this.muteBtn.dataset.tip = m ? 'Увімкнути звук (M)' : 'Без звуку (M)';
    const val = m ? 0 : v.volume;
    if (Number(this.volEl.value) !== val) this.volEl.value = String(val);
    this.volEl.style.setProperty('--vol', String(val));
    this.volEl.setAttribute('aria-valuetext', `${Math.round(val * 100)} %`);
  }

  /** Remember the resume point; the banner appears once playback really stands there. */
  showResumeNotice(t) {
    this.pendingResume = t;
  }

  /** Usability review: the banner shows the real position, sits at the top (never over the
   * subtitles) and goes after 4 s. */
  maybeShowResume() {
    const want = this.pendingResume;
    if (!want) return;
    this.pendingResume = 0;
    const at = resumeBannerTime(want, this.video.currentTime);
    if (at === null) return;
    clear(this.notice).append(
      h('span', { class: 'pl-notice-text', text: `Продовжуємо з ${formatTime(at)}` }),
      h('button', { type: 'button', class: 'pl-notice-btn', onclick: () => { this.seekTo(0); this.notice.classList.remove('on'); this.tryPlay(); }, text: 'З початку' }));
    this.notice.classList.add('on');
    this.cancel(this.noticeT);
    this.noticeT = this.later(() => this.notice.classList.remove('on'), 4000);
  }

  // ---------- fullscreen ----------
  isFs() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement || this.pseudoFs || this.video.webkitDisplayingFullscreen);
  }

  async toggleFs() {
    if (this.isFs()) this.exitFs();
    else await this.enterFs();
    this.poke();
  }

  async enterFs() {
    const el = this.el;
    let ok = false;
    try {
      if (el.requestFullscreen) { await el.requestFullscreen({ navigationUI: 'hide' }); ok = true; }
      else if (el.webkitRequestFullscreen) { el.webkitRequestFullscreen(); ok = true; }
    } catch { ok = false; }
    if (!ok && this.video.webkitEnterFullscreen && !bridge()) {
      try { this.video.webkitEnterFullscreen(); ok = true; } catch { ok = false; }
    }
    if (!ok) { this.pseudoFs = true; document.body.classList.add('pseudo-fs'); }
    try { await screen.orientation?.lock?.('landscape'); } catch { /* not allowed here */ }
    callBridge('setLandscape', true);
    this.drawFs();
  }

  exitFs() {
    if (this.pseudoFs) { this.pseudoFs = false; document.body.classList.remove('pseudo-fs'); }
    try {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else if (document.webkitFullscreenElement) document.webkitExitFullscreen?.();
    } catch { /* ignore */ }
    try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
    callBridge('setLandscape', false);
    this.drawFs();
  }

  onFsChange() {
    if (!document.fullscreenElement && !document.webkitFullscreenElement && !this.pseudoFs) {
      try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
      callBridge('setLandscape', false);
    }
    this.drawFs();
  }

  drawFs() {
    const on = this.isFs();
    this.setIcon(this.fsBtn, on ? 'fsExit' : 'fs');
    this.fsBtn.setAttribute('aria-label', on ? 'Вийти з повного екрана' : 'Весь екран');
    this.fsBtn.dataset.tip = on ? 'Згорнути (F)' : 'Весь екран (F)';
    this.el.classList.toggle('fs', on);
  }

  // ---------- picture-in-picture ----------
  async togglePip() {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await this.video.requestPictureInPicture();
    } catch { /* refused (no metadata yet, or the platform said no) */ }
    this.drawPip();
  }

  drawPip() {
    if (!this.pipBtn) return;
    const on = document.pictureInPictureElement === this.video;
    this.pipBtn.classList.toggle('on', on);
    this.pipBtn.setAttribute('aria-pressed', String(on));
    this.pipBtn.dataset.tip = on ? 'Повернути у вікно' : 'Картинка в картинці';
  }

  // ---------- wake lock ----------
  async acquireWake() {
    if (!('wakeLock' in navigator) || this.wakeLock || document.visibilityState !== 'visible') return;
    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
      this.wakeLock.addEventListener('release', () => { this.wakeLock = null; });
      if (this.destroyed || this.video.paused) this.releaseWake();
    } catch { this.wakeLock = null; }
  }

  releaseWake() {
    const w = this.wakeLock;
    this.wakeLock = null;
    if (w) w.release().catch(() => {});
  }

  // ---------- media session (Android notification, lock screen) ----------
  setMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      if (typeof window.MediaMetadata === 'function') {
        ms.metadata = new window.MediaMetadata(mediaMetadata(this.item, this.ep, singleSeason, mediaUrl(this.item.poster)));
      }
    } catch { /* ignore */ }
    const handlers = {
      play: () => this.tryPlay(),
      pause: () => this.video.pause(),
      seekbackward: (d) => this.seekBy(-(d?.seekOffset || SEEK_STEP_S), { show: false }),
      seekforward: (d) => this.seekBy(d?.seekOffset || SEEK_STEP_S, { show: false }),
      seekto: (d) => { if (Number.isFinite(d?.seekTime)) this.seekTo(d.seekTime); },
      previoustrack: () => this.playEpisode(this.prevEp, true),
      nexttrack: () => this.playNext(),
    };
    const on = mediaActions({ hasPrev: !!this.prevEp, hasNext: !!this.nextEp });
    for (const [a, yes] of Object.entries(on)) {
      try { ms.setActionHandler(a, yes ? handlers[a] : null); } catch { /* unsupported action */ }
    }
  }

  /** Position for the notification's progress bar; at most once a second unless forced. */
  updatePosition(force = false) {
    const ms = navigator.mediaSession;
    if (!ms?.setPositionState) return;
    const now = performance.now();
    if (!force && now - (this.posAt || 0) < 1000) return;
    this.posAt = now;
    const s = positionState(this.video.currentTime, this.duration(), this.video.playbackRate);
    if (s) { try { ms.setPositionState(s); } catch { /* ignore */ } }
  }

  // ---------- errors ----------
  onHlsError(data) {
    const Hls = this.Hls;
    if (!data?.fatal || this.destroyed) return;
    const hls = this.hls;
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      if (this.netRetries < MAX_NET_RETRIES) {
        const wait = 1000 * 2 ** this.netRetries;
        this.netRetries += 1;
        this.spin(true);
        this.cancel(this.retryT);
        this.retryT = this.later(() => {
          if (this.hls !== hls) return;
          // A manifest that never loaded cannot be resumed with startLoad; reload it.
          if (!hls.levels?.length) hls.loadSource(hls.url);
          else hls.startLoad(this.video.currentTime || this.startAt || -1);
        }, wait);
        return;
      }
      this.fail('Немає зв’язку з сервером. Перевірте інтернет.');
      return;
    }
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
      this.mediaRecoveries += 1;
      if (this.mediaRecoveries === 1) { hls.recoverMediaError(); return; }
      if (this.mediaRecoveries === 2) { hls.swapAudioCodec(); hls.recoverMediaError(); return; }
    }
    this.fail('Відео не вдалося відтворити.');
  }

  fail(text, retry = true) {
    this.spin(false);
    const at = this.video.currentTime || this.startAt || 0;
    if (this.hls) { try { this.hls.destroy(); } catch { /* ignore */ } this.hls = null; }
    this.showOverlay(h('div', { class: 'pl-end pl-error', role: 'alert' },
      h('span', { class: 'pl-error-ico' }, pIcon('alert')),
      h('p', { class: 'pl-end-title', text }),
      h('div', { class: 'pl-end-actions' },
        h('button', { type: 'button', class: 'btn btn-ghost btn-lg', onclick: () => this.back(), text: 'Назад' }),
        retry && this.item ? h('button', {
          type: 'button',
          class: 'btn btn-primary btn-lg',
          onclick: async () => {
            this.hideOverlay();
            await mediaToken(true).catch(() => null);
            if (this.isOnline && this.online) this.loadOnline(this.online.voiceIdx || 0, this.online.seasonIdx || 0, this.online.epIdx || 0, at);
            else this.load(this.epId, false, at);
          },
          text: 'Спробувати ще',
        }) : null)));
  }

  showOverlay(node) {
    if (this.menuOpen) this.closeMenu(false);
    clear(this.overlay).append(node);
    this.overlay.hidden = false;
    this.el.classList.add('overlay-on');
    this.showControls();
    this.overlay.querySelector('.btn-primary')?.focus();
  }

  hideOverlay() {
    this.overlay.hidden = true;
    clear(this.overlay);
    this.el.classList.remove('overlay-on');
    this.scheduleHide();
  }
}
