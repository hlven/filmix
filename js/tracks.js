// Default audio / subtitle choice and subtitle lifting (pure). Tested by tests/tracks.test.js.
//
// audio: prefs.audio_lang, else Ukrainian, else the track marked default, else the first.
// subs:  prefs.sub_lang when it exists and is not "off"; otherwise off, except that
//        Ukrainian subtitles are switched on when the chosen audio is not Ukrainian.

const norm = (l) => String(l || '').toLowerCase().split(/[-_]/)[0];

/**
 * @param {{lang?:string, default?:boolean}[]} audio
 * @param {{lang?:string, forced?:boolean}[]} subs
 * @param {{audio_lang?:string, sub_lang?:string}} prefs
 * @returns {{audio:number, sub:number}} indexes; sub -1 = off, audio -1 = none
 */
export function chooseDefaultTracks(audio = [], subs = [], prefs = {}) {
  const find = (list, lang) => (lang ? list.findIndex((t) => norm(t.lang) === norm(lang)) : -1);

  let a = -1;
  if (audio.length) {
    a = find(audio, prefs?.audio_lang);
    if (a < 0) a = find(audio, 'uk');
    if (a < 0) a = audio.findIndex((t) => t.default);
    if (a < 0) a = 0;
  }

  let s = -1;
  const pref = norm(prefs?.sub_lang);
  if (pref && pref !== 'off') s = find(subs, pref);
  if (s < 0 && a >= 0 && norm(audio[a].lang) !== 'uk') s = find(subs, 'uk');
  return { audio: a, sub: s };
}

/**
 * The default subtitle track, decided only once the audio choice is known, because the rule
 * depends on it. hls.js may announce subtitle tracks before audio tracks: then the audio list of
 * the title's metadata (same languages as the master playlist) stands in for it.
 * @param {{lang?:string, default?:boolean}[]} hlsAudio audio tracks the player knows now
 * @param {number} currentIdx index of the audio track playing now, -1 when unknown
 * @param {{lang?:string, default?:boolean}[]} metaAudio `media.audio` from the item
 * @returns {{ready:boolean, sub:number}} ready=false: decide later; sub -1 = off
 */
export function defaultSubWhenReady(hlsAudio = [], currentIdx = -1, metaAudio = [], subs = [], prefs = {}) {
  let chosen = null;
  if (hlsAudio.length) {
    chosen = hlsAudio[currentIdx] || hlsAudio[chooseDefaultTracks(hlsAudio, [], prefs).audio] || null;
  } else if (metaAudio.length) {
    chosen = metaAudio[chooseDefaultTracks(metaAudio, [], prefs).audio] || null;
  }
  if (!chosen) return { ready: false, sub: -1 };
  return { ready: true, sub: chooseDefaultTracks([chosen], subs, prefs).sub };
}

/**
 * hls.js start preferences, computed from the title's metadata before hls.js is created.
 * hls.js picks matching tracks itself while it builds its track lists; a subtitle track set
 * from inside its SUBTITLE_TRACKS_UPDATED event is switched back to -1 right after the event
 * (traced in production with hls.js 1.7.5), so preferences are the reliable way.
 * @returns {{audioPreference?:{lang:string}, subtitlePreference?:{lang:string}}}
 */
export function hlsPreferences(metaAudio = [], metaSubs = [], prefs = {}) {
  const c = chooseDefaultTracks(metaAudio, metaSubs, prefs);
  const out = {};
  if (c.audio >= 0 && metaAudio[c.audio]?.lang) out.audioPreference = { lang: metaAudio[c.audio].lang };
  if (c.sub >= 0 && metaSubs[c.sub]?.lang) out.subtitlePreference = { lang: metaSubs[c.sub].lang };
  return out;
}

// ---------- lifting subtitles above the control bar ----------
// Chrome ignores a line change on a cue that is already shown, and a cue whose line is set
// while it is inactive is drawn at that line when it becomes active. So the player sets the
// line on every cue of the showing track and re-adds the active ones that changed.

/**
 * Subtitle sizes (the player's «Розмір» setting). Each is `font-size: clamp(<min>px, <vmin>vmin,
 * <max>px)` with line-height CUE_LINE_HEIGHT, and mirrors one `::cue` rule in css/player.css
 * (`.player.sub-s|sub-m|sub-l .pl-video::cue`). Keep the two in sync (tests/tracks.test.js).
 */
export const CUE_SIZES = Object.freeze({
  s: Object.freeze({ label: 'Малий', min: 14.4, vmin: 3.36, max: 32 }),
  m: Object.freeze({ label: 'Середній', min: 18, vmin: 4.2, max: 40 }),
  l: Object.freeze({ label: 'Великий', min: 22.5, vmin: 5.25, max: 50 }),
});
export const CUE_LINE_HEIGHT = 1.3;

/** Height in px of one snapped cue line at subtitle size `size` (default medium). */
export function cueLineHeightPx(viewportW, viewportH, size = 'm') {
  const s = CUE_SIZES[size] || CUE_SIZES.m;
  const vmin = Math.min(viewportW, viewportH) / 100;
  return Math.min(s.max, Math.max(s.min, s.vmin * vmin)) * CUE_LINE_HEIGHT;
}

/**
 * Snapped line (negative = counted from the bottom) whose box ends at least `gapPx` above a
 * control bar `barPx` tall. 'auto' when there is nothing to clear or no usable size.
 */
export function liftLine(barPx, lineHeightPx, gapPx = 8) {
  if (!(barPx > 0) || !(lineHeightPx > 0)) return 'auto';
  return -(Math.ceil((barPx + gapPx) / lineHeightPx) + 1);
}

/**
 * Lines a cue takes on screen: explicit line breaks plus wrapping, estimated on the safe side
 * (a cue that is lifted one line too far is fine; one that is too low hides under the bar).
 * shortcut: average glyph width 0.6 em over 90% of the width; measure the box if it ever matters.
 */
export function cueTextLines(text, widthPx, fontPx) {
  const parts = String(text || '').replace(/<[^>]*>/g, '').split('\n');
  if (!(widthPx > 0) || !(fontPx > 0)) return Math.max(1, parts.length);
  const perLine = Math.max(1, Math.floor((widthPx * 0.9) / (fontPx * 0.6)));
  return parts.reduce((n, p) => n + Math.max(1, Math.ceil(p.length / perLine)), 0);
}

const lifted = new WeakSet();

/**
 * Put every cue of `track` on snapped `line` ('auto' restores the cues this function moved).
 * Multi-line cues go up by their extra lines, because a snapped box grows downwards.
 * Cues the subtitle file positioned itself are left alone. Returns the number of cues changed.
 * @param {TextTrack} track
 * @param {number|'auto'} line
 * @param {(cue: VTTCue) => number} [linesOf]
 */
export function placeCues(track, line, linesOf = () => 1) {
  const cues = track?.cues;
  if (!cues) return 0;
  const active = new Set(Array.from(track.activeCues || []));
  let changed = 0;
  for (const c of Array.from(cues)) {
    if (!('line' in c)) continue;
    const ours = lifted.has(c);
    if (!ours && (c.snapToLines === false || c.line !== 'auto')) continue;
    const want = line === 'auto' ? 'auto' : line - (Math.max(1, linesOf(c)) - 1);
    if (c.line === want) continue;
    try { c.line = want; } catch { continue; /* read-only on some engines */ }
    if (want === 'auto') lifted.delete(c); else lifted.add(c);
    changed += 1;
    if (active.has(c)) {
      try { track.removeCue(c); track.addCue(c); } catch { /* ignore */ }
    }
  }
  return changed;
}