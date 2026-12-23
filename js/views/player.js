// Video player: hls.js (or native HLS), custom controls, resume, progress, tracks, next episode.
import { h, icon, clear, put } from '../dom.js';
import { api, mediaToken, mediaUrl } from '../api.js';
import { getPrefs, savePrefs, invalidateProgress } from '../store.js';
import { formatTime, canResume } from '../util.js';
import { chooseDefaultTracks, cueLineHeightPx, cueTextLines, defaultSubWhenReady, hlsPreferences, liftLine, placeCues } from '../tracks.js';
import { go, setHashSilently, canGoBack } from '../main.js';
import { isShownSubLang, shownSubs, resumeBannerTime, episodeText, missingTitleText } from '../logic.js';

// «Сезон 1, серія 2», or «Серія 2» for a one-season series (set per title in load()).
let singleSeason = false;
const episodeLabel = (ep) => episodeText(ep.season, ep.episode, singleSeason);

const HIDE_AFTER_MS = 3000;
const SAVE_EVERY_MS = 10000;
const NEXT_SHOW_S = 30;
const COUNTDOWN_S = 10;
const MAX_NET_RETRIES = 5;

const LANG_NAMES = { uk: 'Українська', en: 'English', de: 'Deutsch', fr: 'Français', es: 'Español', it: 'Italiano', pl: 'Polski', ja: '日本語', und: 'Без назви' };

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
    this.tracksApplied = { audio: false, sub: false };
    this.build();
  }

  // ---------- DOM ----------
  build() {
    const v = this.video = h('video', { class: 'pl-video', playsinline: true, 'webkit-playsinline': true, preload: 'auto', 'x-webkit-airplay': 'allow' });
    this.titleEl = h('div', { class: 'pl-title' });
    this.playBtn = h('button', { class: 'pl-btn pl-play', 'aria-label': 'Відтворити' }, icon('play'));
    this.rewBtn = h('button', { class: 'pl-btn pl-skip', 'aria-label': 'Назад на 10 секунд' }, icon('rew'), h('span', { class: 'pl-skip-n', text: '−10 с' }));
    this.fwdBtn = h('button', { class: 'pl-btn pl-skip', 'aria-label': 'Вперед на 10 секунд' }, icon('fwd'), h('span', { class: 'pl-skip-n', text: '+10 с' }));
    this.backBtn = h('button', { class: 'pl-btn pl-back', 'aria-label': 'Назад' }, icon('back'));
    // Usability review: every control has a visible word; «Озвучення» gets the speaker icon.
    const lab = (text) => h('span', { class: 'pl-btn-label', text });
    this.audioBtn = h('button', { class: 'pl-btn pl-small', 'aria-haspopup': 'true', hidden: true }, icon('audio'), lab('Озвучення'));
    this.subBtn = h('button', { class: 'pl-btn pl-small', 'aria-haspopup': 'true', hidden: true }, icon('subs'), lab('Субтитри'));
    this.muteLab = lab('Без звуку');
    this.muteBtn = h('button', { class: 'pl-btn pl-small pl-mute', 'aria-pressed': 'false' }, h('span', { class: 'pl-ico' }, icon('mute')), this.muteLab);
    this.fsLab = lab('Весь екран');
    this.fsBtn = h('button', { class: 'pl-btn pl-small' }, h('span', { class: 'pl-ico' }, icon('fs')), this.fsLab);
    this.timeEl = h('span', { class: 'pl-time', 'aria-hidden': 'true', text: '0:00 / 0:00' });

    this.bufEl = h('span', { class: 'pl-seek-buf' });
    this.playedEl = h('span', { class: 'pl-seek-played' });
    this.thumbEl = h('span', { class: 'pl-seek-thumb' });
    this.previewEl = h('span', { class: 'pl-seek-preview', hidden: true });
    this.seekEl = h('div', {
      class: 'pl-seek', role: 'slider', tabindex: '0', 'aria-label': 'Перемотування',
      'aria-valuemin': '0', 'aria-valuemax': '0', 'aria-valuenow': '0', 'aria-valuetext': '0:00',
    }, h('span', { class: 'pl-seek-rail' }, this.bufEl, this.playedEl), this.thumbEl, this.previewEl);

    this.spinner = h('div', { class: 'pl-spinner', 'aria-hidden': 'true' });
    this.rippleL = h('div', { class: 'pl-ripple left', 'aria-hidden': 'true' }, icon('rew'), h('span', { text: '−10 с' }));
    this.rippleR = h('div', { class: 'pl-ripple right', 'aria-hidden': 'true' }, icon('fwd'), h('span', { text: '+10 с' }));
    this.tap = h('div', { class: 'pl-tap' });
    this.notice = h('div', { class: 'pl-notice', role: 'status', 'aria-live': 'polite' });
    this.nextBtn = h('button', { class: 'btn btn-primary pl-next', hidden: true }, icon('next'), h('span', { text: 'Наступна серія' }));
    this.overlay = h('div', { class: 'pl-overlay', hidden: true });
    this.menu = h('div', { class: 'pl-menu', role: 'dialog', 'aria-modal': 'false', hidden: true });

    this.el = h('div', { class: 'player paused controls-on', tabindex: '-1' },
      v, this.tap, this.spinner, this.rippleL, this.rippleR,
      h('div', { class: 'pl-top' }, this.backBtn, this.titleEl),
      h('div', { class: 'pl-center' }, this.rewBtn, this.playBtn, this.fwdBtn),
      h('div', { class: 'pl-bottom' },
        this.seekEl,
        h('div', { class: 'pl-row' }, this.timeEl, h('span', { class: 'pl-spacer' }), this.audioBtn, this.subBtn, this.muteBtn, this.fsBtn)),
      this.notice, this.nextBtn, this.menu, this.overlay);
    this.root.append(this.el);
    this.spin(true);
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
    for (const off of this.listeners) off();
    this.releaseWake();
    callBridge('keepScreenOn', false);
    if (this.isFs()) this.exitFs();
    callBridge('setLandscape', false);
    document.body.classList.remove('pseudo-fs');
    if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = null; } catch { /* ignore */ } }
    document.title = 'FILMIX';
    invalidateProgress();
  }

  teardownSource() {
    if (this.hls) { try { this.hls.destroy(); } catch { /* ignore */ } this.hls = null; }
    try { this.video.removeAttribute('src'); this.video.load(); } catch { /* ignore */ }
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
    if (!this.media?.url) { this.fail('Відео ще готується. Загляньте трохи згодом.'); return; }
    const idx = ep ? eps.indexOf(ep) : -1;
    this.nextEp = ep && idx + 1 < eps.length ? eps[idx + 1] : null;
    this.nextShown = false;
    this.nextBtn.hidden = true;
    this.hideOverlay();
    this.netRetries = 0;
    this.mediaRecoveries = 0;
    this.tracksApplied = { audio: false, sub: false };
    this.lastSavedPos = -1;

    const label = ep ? `${episodeLabel(ep)}${ep.title ? `. ${ep.title}` : ''}` : '';
    put(clear(this.titleEl), h('span', { class: 'pl-title-main', text: item.title }), label ? h('span', { class: 'pl-title-ep', text: label }) : null);
    document.title = `${item.title}${ep ? ` ${episodeLabel(ep)}` : ''} | FILMIX`;
    this.setMediaSession();

    // Resume point
    const prog = (item.progress || []).find((p) => (p.episode_id || null) === (this.epId || null));
    let start = 0;
    if (atTime !== null) start = atTime;
    else if (!fromStart && canResume(prog)) start = prog.position_s;
    this.startAt = start;
    if (start > 0 && atTime === null) this.showResumeNotice(start);

    await mediaToken().catch(() => null);
    const src = mediaUrl(this.media.url);
    this.teardownSource();
    this.spin(true);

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
      hls.on(Hls.Events.MANIFEST_PARSED, () => { this.applyDefaultTracks(); this.tryPlay(); });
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
      this.showControls(true);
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
    this.on(v, 'seeked', () => { this.spin(v.readyState < 3); this.cancel(this.seekSaveT); this.seekSaveT = this.later(() => this.saveProgress('seek'), 1200); });
    this.on(v, 'timeupdate', () => this.onTime());
    // Subtitles: lift every cue that becomes active, on every track, as soon as it is added.
    const watchTrack = (tr) => { if (tr) this.on(tr, 'cuechange', () => this.liftCues()); };
    if (v.textTracks) {
      Array.from(v.textTracks).forEach(watchTrack);
      this.on(v.textTracks, 'addtrack', (e) => { watchTrack(e.track); this.liftCues(); });
      this.on(v.textTracks, 'change', () => this.liftCues());
    }
    this.on(window, 'resize', () => this.liftCues());
    this.on(v, 'progress', () => this.drawSeek());
    this.on(v, 'durationchange', () => this.drawSeek());
    this.on(v, 'volumechange', () => this.drawMute());
    this.on(v, 'ended', () => this.onEnded());
    this.on(v, 'error', () => { if (!this.hls) this.fail('Відео не відтворюється. Перевірте інтернет і спробуйте ще раз.'); });

    this.on(this.playBtn, 'click', () => this.togglePlay());
    this.on(this.rewBtn, 'click', () => this.seekBy(-10));
    this.on(this.fwdBtn, 'click', () => this.seekBy(10));
    this.on(this.backBtn, 'click', () => this.back());
    this.on(this.fsBtn, 'click', () => this.toggleFs());
    this.on(this.muteBtn, 'click', () => { v.muted = !v.muted; });
    this.on(this.audioBtn, 'click', () => this.openMenu('audio'));
    this.on(this.subBtn, 'click', () => this.openMenu('sub'));
    this.on(this.nextBtn, 'click', () => this.playNext());

    // Gestures on the video surface
    this.lastTap = 0;
    this.lastSide = 0;
    this.on(this.tap, 'pointerup', (ev) => this.onTap(ev));
    this.on(this.tap, 'dblclick', (ev) => { if (this.lastPointer === 'mouse') { ev.preventDefault(); this.toggleFs(); } });
    this.on(this.el, 'pointermove', (ev) => { if (ev.pointerType === 'mouse') this.poke(); });
    this.on(this.el, 'focusin', () => this.poke());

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

  onTap(ev) {
    this.lastPointer = ev.pointerType;
    if (ev.pointerType === 'mouse') {
      if (ev.button !== 0) return;
      this.cancel(this.clickT);
      // Delay so that a double click (fullscreen) does not also toggle play twice.
      this.clickT = this.later(() => this.togglePlay(), 220);
      if (ev.detail >= 2) this.cancel(this.clickT);
      return;
    }
    const r = this.tap.getBoundingClientRect();
    const x = ev.clientX - r.left;
    const side = x < r.width / 3 ? -1 : x > (2 * r.width) / 3 ? 1 : 0;
    const now = Date.now();
    if (side !== 0 && side === this.lastSide && now - this.lastTap < 320) {
      this.cancel(this.singleT);
      this.seekBy(10 * side);
      this.ripple(side);
      this.lastTap = now;
      return;
    }
    this.lastTap = now;
    this.lastSide = side;
    this.cancel(this.singleT);
    this.singleT = this.later(() => {
      if (this.el.classList.contains('controls-on')) this.hideControls();
      else this.showControls();
    }, side === 0 ? 0 : 260);
  }

  ripple(side) {
    const el = side < 0 ? this.rippleL : this.rippleR;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
  }

  onKey(ev) {
    if (this.destroyed || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const onButton = t && t.tagName === 'BUTTON';
    const k = ev.key;
    if (k === 'Escape') {
      ev.preventDefault();
      if (this.menuOpen) this.closeMenu();
      else if (this.isFs()) this.exitFs();
      else this.back();
      return;
    }
    if (this.menuOpen) return;
    if ((k === ' ' || k === 'Spacebar') && onButton) return; // let the focused button act
    let handled = true;
    switch (k) {
      case ' ': case 'Spacebar': case 'k': case 'K': case 'л': case 'Л': this.togglePlay(); break;
      case 'ArrowLeft': case 'j': case 'J': this.seekBy(-10); break;
      case 'ArrowRight': case 'l': case 'L': this.seekBy(10); break;
      case 'f': case 'F': case 'а': case 'А': this.toggleFs(); break;
      case 'm': case 'M': case 'ь': case 'Ь': this.video.muted = !this.video.muted; break;
      case 'ArrowUp': if (t === this.seekEl) handled = false; else this.video.volume = Math.min(1, this.video.volume + 0.1); break;
      case 'ArrowDown': if (t === this.seekEl) handled = false; else this.video.volume = Math.max(0, this.video.volume - 0.1); break;
      case 'Home': if (t === this.seekEl) this.seekTo(0); else handled = false; break;
      case 'End': if (t === this.seekEl) this.seekTo(this.duration() - 1); else handled = false; break;
      default: handled = false;
    }
    if (handled) { ev.preventDefault(); this.poke(); }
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

  seekTo(t) {
    const d = this.duration();
    t = Math.max(0, d ? Math.min(t, d - 0.5) : t);
    try { this.video.currentTime = t; } catch { /* not seekable yet */ }
    this.drawSeek(t);
  }

  seekBy(dt) {
    this.seekTo((this.video.currentTime || 0) + dt);
    this.poke();
  }

  onPlayState() {
    const playing = !this.video.paused && !this.video.ended;
    this.el.classList.toggle('paused', !playing);
    this.el.classList.toggle('playing', playing);
    this.playBtn.replaceChildren(icon(playing ? 'pause' : 'play'));
    this.playBtn.setAttribute('aria-label', playing ? 'Пауза' : 'Відтворити');
    if (playing) {
      this.acquireWake();
      callBridge('keepScreenOn', true);
      this.poke();
    } else {
      this.releaseWake();
      callBridge('keepScreenOn', false);
      this.showControls(true);
    }
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  }

  onTime() {
    this.drawSeek();
    this.liftCues();
    const d = this.duration();
    const t = this.video.currentTime;
    if (this.nextEp && d && d - t <= NEXT_SHOW_S && !this.nextShown) {
      this.nextShown = true;
      this.nextBtn.hidden = false;
    } else if (this.nextShown && d - t > NEXT_SHOW_S + 2) {
      this.nextShown = false;
      this.nextBtn.hidden = true;
    }
  }

  onEnded() {
    this.saveProgress('ended');
    this.nextBtn.hidden = true;
    if (this.nextEp) { this.startCountdown(); return; }
    this.showOverlay(h('div', { class: 'pl-end' },
      h('p', { class: 'pl-end-title', text: this.ep ? 'Це була остання серія.' : 'Фільм закінчився.' }),
      h('div', { class: 'pl-end-actions' },
        h('button', { class: 'btn btn-ghost btn-lg', onclick: () => { this.hideOverlay(); this.seekTo(0); this.tryPlay(); }, text: 'Дивитися ще раз' }),
        h('button', { class: 'btn btn-primary btn-lg', onclick: () => this.back(), text: 'Назад' }))));
  }

  startCountdown() {
    let left = COUNTDOWN_S;
    const n = h('span', { class: 'pl-count-n', text: String(left) });
    const nextLabel = `${episodeLabel(this.nextEp)}${this.nextEp.title ? `. ${this.nextEp.title}` : ''}`;
    const go2 = h('button', { class: 'btn btn-primary btn-lg', onclick: () => this.playNext() }, icon('play'), h('span', { text: 'Дивитися зараз' }));
    this.showOverlay(h('div', { class: 'pl-end' },
      h('p', { class: 'pl-end-title', text: `Далі: ${nextLabel}` }),
      h('p', { class: 'pl-count', 'aria-live': 'polite' }, 'Почнеться за ', n, ' с'),
      h('div', { class: 'pl-end-actions' },
        h('button', { class: 'btn btn-ghost btn-lg', onclick: () => { clearInterval(this.countT); this.hideOverlay(); this.showControls(true); }, text: 'Скасувати' }),
        go2)));
    go2.focus();
    clearInterval(this.countT);
    this.countT = setInterval(() => {
      left -= 1;
      n.textContent = String(left);
      if (left <= 0) this.playNext();
    }, 1000);
    this.listeners.push(() => clearInterval(this.countT));
  }

  async playNext() {
    clearInterval(this.countT);
    if (!this.nextEp) return;
    this.saveProgress('next');
    const next = this.nextEp;
    setHashSilently(`#/play/${encodeURIComponent(this.item.id)}/${encodeURIComponent(next.id)}?from=0`);
    await this.load(next.id, true);
  }

  back() {
    this.saveProgress('back');
    if (this.isFs()) this.exitFs();
    const fallback = `#/title/${encodeURIComponent(this.itemId)}`;
    if (canGoBack()) history.back();
    else go(fallback, { replace: true });
  }

  // ---------- progress ----------
  saveProgress(reason, keepalive = false) {
    if (this.destroyed || !this.item || !this.media) return;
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

  // ---------- tracks ----------
  audioTracks() {
    const v = this.video;
    if (this.hls) return (this.hls.audioTracks || []).map((t, i) => ({ i, lang: t.lang, name: t.name, default: !!t.default }));
    const at = v.audioTracks;
    if (!at) return [];
    return Array.from({ length: at.length }, (_, i) => ({ i, lang: at[i].language, name: at[i].label, default: i === 0 }));
  }

  currentAudio() {
    if (this.hls) return this.hls.audioTrack;
    const at = this.video.audioTracks;
    if (!at) return -1;
    for (let i = 0; i < at.length; i++) if (at[i].enabled) return i;
    return -1;
  }

  setAudio(i) {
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
    // only uk and en subtitle tracks are offered (SPEC-v2 4); `i` stays the engine's own index
    if (this.hls) return (this.hls.subtitleTracks || []).map((t, i) => ({ i, lang: t.lang, name: t.name, forced: !!t.forced })).filter((t) => isShownSubLang(t.lang));
    return this.nativeSubs().map((t, i) => ({ i, lang: t.language, name: t.label }));
  }

  currentSub() {
    if (this.hls) return this.hls.subtitleDisplay === false ? -1 : this.hls.subtitleTrack;
    return this.nativeSubs().findIndex((t) => t.mode === 'showing');
  }

  setSub(i) {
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
        if (this.hls) setTimeout(() => { if (this.hls && this.hls.subtitleTrack !== want) this.setSub(want); }, 0);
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
    this.subBtn.hidden = this.subTracks().length < 1;
    this.subBtn.classList.toggle('on', this.currentSub() >= 0);
    if (this.menuOpen) this.openMenu(this.menuOpen, true);
  }

  openMenu(kind, redraw = false) {
    if (this.menuOpen === kind && !redraw) { this.closeMenu(); return; }
    this.menuOpen = kind;
    const isAudio = kind === 'audio';
    const list = isAudio ? this.audioTracks() : this.subTracks();
    const cur = isAudio ? this.currentAudio() : this.currentSub();
    const opts = isAudio ? [] : [{ i: -1, label: 'Вимкнено' }];
    for (const t of list) opts.push({ i: t.i, label: this.trackName(t, kind), lang: t.lang });
    const ul = h('ul', { class: 'pl-menu-list', role: 'listbox', 'aria-label': isAudio ? 'Озвучення' : 'Субтитри' });
    for (const o of opts) {
      const on = o.i === cur;
      ul.append(h('li', null, h('button', {
        class: `pl-menu-item${on ? ' on' : ''}`, role: 'option', 'aria-selected': String(on),
        onclick: () => this.pickTrack(kind, o),
      }, h('span', { class: 'pl-menu-check' }, on ? icon('check') : null), h('span', { text: o.label }))));
    }
    clear(this.menu).append(
      h('div', { class: 'pl-menu-head' },
        h('span', { class: 'pl-menu-title', text: isAudio ? 'Озвучення' : 'Субтитри' }),
        h('button', { class: 'pl-btn pl-small', 'aria-label': 'Закрити', onclick: () => this.closeMenu() }, icon('close'))),
      ul);
    this.menu.hidden = false;
    this.el.classList.add('menu-open');
    this.showControls(true);
    if (!redraw) (ul.querySelector('.on') || ul.querySelector('button'))?.focus();
  }

  closeMenu() {
    const was = this.menuOpen;
    this.menuOpen = null;
    this.menu.hidden = true;
    this.el.classList.remove('menu-open');
    (was === 'audio' ? this.audioBtn : this.subBtn).focus({ preventScroll: true });
    this.poke();
  }

  pickTrack(kind, o) {
    if (kind === 'audio') {
      this.setAudio(o.i);
      savePrefs({ audio_lang: o.lang || 'und' }).then((p) => { this.prefs = p; });
      // Same rule as the default choice: non-Ukrainian audio brings Ukrainian subtitles when they are off.
      if (this.currentSub() < 0) {
        const subs = this.subTracks();
        const c = chooseDefaultTracks([{ lang: o.lang }], subs, { sub_lang: 'off' });
        if (c.sub >= 0) this.setSub(subs[c.sub].i);
      }
    } else {
      this.setSub(o.i);
      savePrefs({ sub_lang: o.i < 0 ? 'off' : (o.lang || 'und') }).then((p) => { this.prefs = p; });
    }
    this.closeMenu();
    this.refreshTrackButtons();
  }

  // ---------- seek bar ----------
  wireSeek() {
    const bar = this.seekEl;
    const frac = (ev) => {
      const r = bar.getBoundingClientRect();
      return Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
    };
    const preview = (f) => {
      const d = this.duration();
      this.previewEl.hidden = !d;
      this.previewEl.textContent = formatTime(f * d);
      this.previewEl.style.left = `${f * 100}%`;
    };
    this.on(bar, 'pointerdown', (ev) => {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      ev.preventDefault();
      this.dragging = true;
      bar.setPointerCapture?.(ev.pointerId);
      this.el.classList.add('seeking');
      const f = frac(ev);
      preview(f);
      this.drawSeek(f * this.duration());
      this.showControls(true);
    });
    this.on(bar, 'pointermove', (ev) => {
      const f = frac(ev);
      if (this.dragging) { preview(f); this.drawSeek(f * this.duration()); }
      else if (ev.pointerType === 'mouse') preview(f);
    });
    const end = (ev) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.el.classList.remove('seeking');
      this.previewEl.hidden = true;
      this.seekTo(frac(ev) * this.duration());
      this.poke();
    };
    this.on(bar, 'pointerup', end);
    this.on(bar, 'pointercancel', () => { this.dragging = false; this.el.classList.remove('seeking'); this.previewEl.hidden = true; });
    this.on(bar, 'pointerleave', (ev) => { if (!this.dragging && ev.pointerType === 'mouse') this.previewEl.hidden = true; });
  }

  drawSeek(at = null) {
    const v = this.video;
    const d = this.duration();
    const t = at !== null ? at : (this.dragging ? null : v.currentTime || 0);
    if (t === null) return;
    const f = d ? Math.min(1, t / d) : 0;
    this.playedEl.style.width = `${f * 100}%`;
    this.thumbEl.style.left = `${f * 100}%`;
    let bufEnd = 0;
    const b = v.buffered;
    for (let i = 0; i < b.length; i++) {
      if (b.start(i) <= v.currentTime + 0.5 && b.end(i) >= v.currentTime) bufEnd = Math.max(bufEnd, b.end(i));
    }
    this.bufEl.style.width = d ? `${Math.min(100, (bufEnd / d) * 100)}%` : '0';
    this.timeEl.textContent = `${formatTime(t)} / ${formatTime(d)}`;
    this.seekEl.setAttribute('aria-valuemax', String(Math.round(d)));
    this.seekEl.setAttribute('aria-valuenow', String(Math.round(t)));
    this.seekEl.setAttribute('aria-valuetext', `${formatTime(t)} з ${formatTime(d)}`);
  }

  // ---------- controls visibility ----------
  /** Keep subtitles above the control bar while it is visible. */
  // Called on control visibility changes, every track's cuechange/addtrack/change, resize and
  // timeupdate. Sets the line on all cues of the showing track (see placeCues in tracks.js).
  liftCues(on = this.el.classList.contains('controls-on')) {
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
      lineH = cueLineHeightPx(window.innerWidth, window.innerHeight);
      line = liftLine(barPx, lineH);
    }
    const linesOf = (c) => cueTextLines(c.text, v.clientWidth, lineH / 1.3);
    for (const t of tracks) placeCues(t, line, linesOf);
  }

  showControls(sticky = false) {
    this.el.classList.add('controls-on');
    this.liftCues(true);
    this.cancel(this.hideT);
    if (!sticky) this.scheduleHide();
  }

  hideControls() {
    if (this.video.paused || this.menuOpen || this.dragging) return;
    this.el.classList.remove('controls-on');
    this.liftCues(false);
    if (this.el.contains(document.activeElement) && document.activeElement !== this.el) this.el.focus({ preventScroll: true });
  }

  scheduleHide() {
    this.cancel(this.hideT);
    this.hideT = this.later(() => this.hideControls(), HIDE_AFTER_MS);
  }

  poke() {
    this.el.classList.add('controls-on');
    this.liftCues(true);
    if (!this.video.paused) this.scheduleHide();
  }

  spin(on) { this.el.classList.toggle('loading', !!on); }

  drawMute() {
    const m = this.video.muted || this.video.volume === 0;
    this.muteBtn.querySelector('.pl-ico').replaceChildren(icon('mute'));
    this.muteBtn.setAttribute('aria-pressed', String(m));
    this.muteLab.textContent = m ? 'Звук вимкнено' : 'Без звуку';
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
      h('span', { text: `Продовжуємо з ${formatTime(at)}` }),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { this.seekTo(0); this.notice.classList.remove('on'); this.tryPlay(); }, text: 'З початку' }));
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
    this.fsBtn.querySelector('.pl-ico').replaceChildren(icon(on ? 'fsExit' : 'fs'));
    this.fsLab.textContent = on ? 'Згорнути' : 'Весь екран';
    this.el.classList.toggle('fs', on);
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

  // ---------- media session ----------
  setMediaSession() {
    if (!('mediaSession' in navigator) || typeof window.MediaMetadata !== 'function') return;
    try {
      const art = mediaUrl(this.item.poster);
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: this.ep ? `${episodeLabel(this.ep)}${this.ep.title ? `. ${this.ep.title}` : ''}` : this.item.title,
        artist: this.ep ? this.item.title : 'FILMIX',
        album: 'FILMIX',
        artwork: art ? [{ src: art, sizes: '500x750', type: 'image/jpeg' }] : [],
      });
      const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch { /* unsupported */ } };
      set('play', () => this.tryPlay());
      set('pause', () => this.video.pause());
      set('seekbackward', () => this.seekBy(-10));
      set('seekforward', () => this.seekBy(10));
      set('nexttrack', this.nextEp ? () => this.playNext() : null);
    } catch { /* ignore */ }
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
      h('p', { class: 'pl-end-title', text }),
      h('div', { class: 'pl-end-actions' },
        h('button', { class: 'btn btn-ghost btn-lg', onclick: () => this.back(), text: 'Назад' }),
        retry && this.item ? h('button', {
          class: 'btn btn-primary btn-lg',
          onclick: async () => {
            this.hideOverlay();
            await mediaToken(true).catch(() => null);
            this.load(this.epId, false, at);
          },
          text: 'Спробувати ще',
        }) : null)));
  }

  showOverlay(node) {
    clear(this.overlay).append(node);
    this.overlay.hidden = false;
    this.el.classList.add('overlay-on');
    this.overlay.querySelector('.btn-primary')?.focus();
  }

  hideOverlay() {
    this.overlay.hidden = true;
    clear(this.overlay);
    this.el.classList.remove('overlay-on');
  }
}
