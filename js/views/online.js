// Unified Ukrainian cinema cards, scrollable shelves, v2.4 «Кінозал» full-bleed Title page
// (HD backdrop + parallax drift, film stills gallery + lightbox, YouTube & native HLS trailers,
// multi-source auto-best bitrate playback), and MP4 downloads.
import { h, clear, icon, toast, fadeIn, confirmDialog } from '../dom.js';
import { api, mediaToken, mediaUrl } from '../api.js';
import { emptyState, metaLine, attachRowScroll } from '../components.js';
import { field } from '../forms.js';
import { formatBytes } from '../util.js';
import { trailerEmbedUrl, ratingText } from '../logic.js';
import { openFrame, closeFrame } from '../frame.js';
import { isReduced } from '../motion.js';
import { go, goBack } from '../main.js';
import { invalidateCatalog } from '../store.js';

const QUALITY_OPTS = [
  ['auto', 'Авто (найкраща)'],
  ['2160', '4K (2160p)'],
  ['1080', '1080p Full HD'],
  ['720', '720p HD'],
  ['480', '480p SD'],
];

let HlsPromise = null;
function loadHls() {
  if (!HlsPromise) HlsPromise = import('../../vendor/hls.esm.min.js').then((m) => m.default || m.Hls).catch(() => null);
  return HlsPromise;
}

export function onlineHref(item) {
  return `#/online/${encodeURIComponent(item.provider)}/${encodeURIComponent(item.id)}`;
}

/** Resolve either a proxied `/api/online/img/...` path or a direct TMDB `https://image.tmdb.org/...` URL. */
export function resolveImg(url) {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  return mediaUrl(url);
}

export function oPoster(item, eager = false) {
  const src = resolveImg(item.poster);
  const ph = h('span', { class: 'ph', 'aria-hidden': 'true' },
    h('b', { text: item.title || '' }), item.year ? h('small', { text: String(item.year) }) : null);
  if (!src) return h('span', { class: 'obj' }, ph);
  const img = fadeIn(h('img', { src, alt: '', loading: eager ? 'eager' : 'lazy', decoding: 'async' }));
  img.addEventListener('error', () => img.replaceWith(ph));
  return h('span', { class: 'obj' }, img);
}

/** Clean v2.4 «Кінозал» poster card: Poster + gold star rating corner chip + Title + Year.
 * ZERO provider names, ZERO quality labels, ZERO age badges. */
export function oCard(item) {
  const href = item._local ? `#/title/${encodeURIComponent(item.id)}` : onlineHref(item);
  const r = ratingText(item.rating);
  const kindTxt = item.type === 'series' ? 'Серіал' : (item.kids || item.type === 'cartoon' ? 'Мультфільм' : 'Фільм');
  const hoverMeta = [item.year, kindTxt].filter(Boolean).join(' · ');
  const aria = [item.title, item.year, r].filter(Boolean).join(', ');
  return h('a', { class: 'item', href, role: 'listitem', 'aria-label': aria, title: item.title },
    h('span', { class: 'stand' },
      oPoster(item),
      r ? h('span', { class: 'chips', 'aria-hidden': 'true' }, h('span', { class: 'chip-r' }, icon('star', 'ico star'), r)) : null,
      h('span', { class: 'p-info', 'aria-hidden': 'true' }, icon('play'), h('span', { text: hoverMeta }))),
    h('span', { class: 'name', text: item.title }),
    item.year ? h('span', { class: 'facts', text: String(item.year) }) : null);
}

let rid = 0;
export function oShelf(title, items, { more = null, first = false } = {}) {
  const cards = (items || []).map(oCard);
  if (!cards.length) return null;
  const id = `or${++rid}`;
  const row = h('div', { class: 'row', id, role: 'list', dataset: { shelf: title } }, cards);
  const [prev, next] = attachRowScroll(row);
  return h('section', { class: `sec${first ? ' sec-first' : ''}`, 'aria-labelledby': `${id}h` },
    h('div', { class: 'sec-head' },
      h('h2', { id: `${id}h`, text: title }),
      more ? h('a', { href: more, 'aria-label': `${title}: усі` }, 'Усі', icon('chev', 'ico more-ico')) : null),
    h('div', { class: 'row-wrap' }, prev, row, next));
}

export async function render(root, { args, query, me }) {
  await mediaToken().catch(() => null);
  if (args[0] === 'downloads') return downloadsPage(root);
  if (args.length >= 2) {
    const provider = args[0];
    const itemPath = args.slice(1).join('/');
    return titlePage(root, provider, itemPath, me);
  }
  const q = (query.get('q') || '').trim();
  if (q) {
    go(`#/search?q=${encodeURIComponent(q)}`, { replace: true });
    return undefined;
  }
  go('#/', { replace: true });
  return undefined;
}

// ---------------------------------------------------------------- Native HLS Trailer Modal & Lightbox

function openHlsTrailerModal(hlsPath, title, opener) {
  let hls = null;
  const video = h('video', { class: 'trailer-hls-video', controls: true, autoplay: true, playsinline: true });
  const closeBtn = h('button', { class: 'round', type: 'button', 'aria-label': 'Закрити трейлер' }, icon('close'));
  const box = h('div', { class: 'fm-box trailer-hls-box' },
    h('div', { class: 'fm-head' },
      h('p', { class: 'fm-name', text: `Трейлер: ${title}` }),
      closeBtn),
    video);
  const modal = h('div', { class: 'frame-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Трейлер: ${title}` }, box);

  const destroy = () => {
    document.removeEventListener('keydown', onKey);
    if (hls) { try { hls.destroy(); } catch { /* ignore */ } hls = null; }
    try { video.pause(); video.removeAttribute('src'); video.load(); } catch { /* ignore */ }
    modal.remove();
    opener?.focus?.({ preventScroll: true });
  };
  const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); destroy(); } };
  closeBtn.addEventListener('click', destroy);
  modal.addEventListener('click', (ev) => { if (ev.target === modal) destroy(); });
  document.addEventListener('keydown', onKey);
  document.body.append(modal);
  closeBtn.focus();

  (async () => {
    await mediaToken().catch(() => null);
    const src = mediaUrl(hlsPath);
    const Hls = await loadHls();
    if (!modal.isConnected) return;
    if (Hls && Hls.isSupported()) {
      hls = new Hls({ startLevel: -1, abrEwmaDefaultEstimate: 6_000_000 });
      hls.attachMedia(video);
      hls.loadSource(src);
      hls.on(Hls.Events.MANIFEST_PARSED, () => { video.play().catch(() => {}); });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
      video.play().catch(() => {});
    }
  })();

  return destroy;
}

function openStillLightbox(stills, startIdx, title) {
  let idx = startIdx;
  const img = h('img', { class: 'lb-img', alt: `${title} — кадр` });
  const counter = h('span', { class: 'lb-count' });
  const prev = h('button', { class: 'round lb-nav prev', type: 'button', 'aria-label': 'Попередній кадр' }, icon('back'));
  const next = h('button', { class: 'round lb-nav next', type: 'button', 'aria-label': 'Наступний кадр' }, icon('chev'));
  const closeBtn = h('button', { class: 'round lb-close', type: 'button', 'aria-label': 'Закрити' }, icon('close'));
  const modal = h('div', { class: 'frame-modal lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Кадри: ${title}` },
    closeBtn, prev, h('div', { class: 'lb-stage' }, img, counter), next);

  const show = (n) => {
    idx = (n + stills.length) % stills.length;
    img.src = resolveImg(stills[idx]) || '';
    counter.textContent = `${idx + 1} / ${stills.length}`;
    prev.hidden = stills.length < 2;
    next.hidden = stills.length < 2;
  };
  const close = () => { document.removeEventListener('keydown', onKey); modal.remove(); };
  const onKey = (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); close(); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); show(idx - 1); }
    else if (ev.key === 'ArrowRight') { ev.preventDefault(); show(idx + 1); }
  };
  prev.addEventListener('click', (e) => { e.stopPropagation(); show(idx - 1); });
  next.addEventListener('click', (e) => { e.stopPropagation(); show(idx + 1); });
  closeBtn.addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(modal);
  show(startIdx);
  closeBtn.focus();
  return close;
}

function drift(imgEl, hero) {
  if (isReduced()) return null;
  let raf = 0;
  const draw = () => {
    raf = 0;
    const y = Math.min(scrollY, hero.offsetHeight);
    imgEl.style.transform = `translate3d(0, ${(y * 0.35).toFixed(1)}px, 0) scale(1.04)`;
  };
  const on = () => { if (!raf) raf = requestAnimationFrame(draw); };
  addEventListener('scroll', on, { passive: true });
  draw();
  return () => { removeEventListener('scroll', on); cancelAnimationFrame(raf); };
}

// ---------------------------------------------------------------- v2.4 «Кінозал» Full-Bleed Title Page

async function titlePage(root, provider, itemPath, me) {
  const page = h('div', { class: 't-wrap', 'aria-busy': 'true' },
    h('div', { class: 't-skel', 'aria-hidden': 'true' },
      h('span', { class: 'skel t-skel-back' }),
      h('span', { class: 'skel t-skel-poster' }),
      h('span', { class: 'skel skel-line' }),
      h('span', { class: 'skel skel-line short' }),
      h('span', { class: 't-skel-btns' }, h('span', { class: 'skel' }), h('span', { class: 'skel' }))));
  root.append(page);

  let d;
  try {
    d = await api(`/api/online/title/${encodeURIComponent(provider)}/${itemPath.split('/').map(encodeURIComponent).join('/')}`, { quiet: true });
  } catch (e) {
    document.body.classList.remove('over');
    clear(page).append(emptyState(
      e.status === 503 ? 'Не вдалося з’єднатися зараз' : 'Не вдалося відкрити сторінку',
      e.status === 503 ? 'Спробуйте ще раз за кілька секунд.' : 'Можливо, фільм тимчасово недоступний.',
      h('a', { class: 'btn btn-plain', href: '#/', text: 'На головну' })));
    return undefined;
  }

  clear(page).removeAttribute('aria-busy');
  document.title = `${d.title} – FILMIX`;

  const voices = d.voices || [];
  let voiceIdx = 0; // voices[0] is auto-sorted by highest resolution & bitrate across all merged sources
  let seasonIdx = 0;
  let wantQuality = 'auto';
  const isAdmin = !!me?.user?.is_admin;
  let closeModal = null;

  const qualSelect = h('select', { id: 'on-qual' }, QUALITY_OPTS.map(([v, t]) => h('option', { value: v, text: t })));
  qualSelect.addEventListener('change', () => { wantQuality = qualSelect.value; });

  async function probeQualities(streamToken) {
    if (!streamToken) return;
    try {
      const r = await api(`/api/online/qualities/${encodeURIComponent(streamToken)}`, { quiet: true });
      const qs = r.qualities || [];
      if (!qs.length) return;
      const cur = qualSelect.value;
      qualSelect.replaceChildren(
        h('option', { value: 'auto', text: `Авто (${qs[0].label})` }),
        ...qs.map((x) => {
          const mbps = x.bandwidth ? ` · ${(x.bandwidth / 1e6).toFixed(1).replace('.', ',')} Мбіт/с` : '';
          return h('option', { value: String(x.quality), text: `${x.label}${mbps}` });
        }),
      );
      if ([...qualSelect.options].some((o) => o.value === cur)) qualSelect.value = cur;
      wantQuality = qualSelect.value;
    } catch { /* defaults stay */ }
  }

  function launchPlayer(vIdx, sIdx = 0, eIdx = 0) {
    const payload = {
      title: d.title,
      provider: d.provider,
      itemPath: d.id,
      poster: d.poster,
      backdrop: d.backdrop,
      type: d.type,
      voices,
      voiceIdx: vIdx,
      seasonIdx: sIdx,
      epIdx: eIdx,
      wantQuality,
    };
    try { sessionStorage.setItem('fx_online_play', JSON.stringify(payload)); } catch { /* ignore */ }
    go('#/play/online');
  }

  async function triggerDownload(streamToken, title, voiceName, subs = [], saveToLibrary = false) {
    if (!streamToken) { toast('Потік не готовий для завантаження.'); return; }
    try {
      const job = await api('/api/online/downloads', {
        method: 'POST',
        body: {
          stream_token: streamToken,
          title,
          quality: wantQuality === 'auto' ? 'best' : `${wantQuality}p`,
          voice: voiceName || '',
          subtitle_token: subs?.[0]?.token || null,
          poster_token: d.poster_raw_token || null,
          year: d.year || null,
          overview: d.overview || '',
          genres: d.genres || [],
          save_to_library: saveToLibrary,
        },
      });
      toast(saveToLibrary
        ? `Зберігаємо «${title}» у бібліотеку (${job.quality})…`
        : `Завантажуємо MP4 (${job.quality})… Перевірте «Завантаження».`);
      if (saveToLibrary) invalidateCatalog();
    } catch (e) {
      toast(e.status === 503 ? 'Тимчасово немає зв’язку. Спробуйте за кілька секунд.' : 'Не вдалося почати завантаження.');
    }
  }

  const tool = (ico, label, onclick) => h('button', { class: 'btn btn-plain btn-lg t-tool', type: 'button', onclick }, icon(ico), h('span', { text: label }));

  let trailerBtn = null;
  if (d.trailer?.type === 'youtube' && trailerEmbedUrl(d.trailer)) {
    const src = trailerEmbedUrl(d.trailer);
    trailerBtn = tool('film', 'Трейлер', () => openFrame({ src, title: `Трейлер: ${d.title}`, opener: trailerBtn }));
  } else if (d.trailer?.type === 'hls' && d.trailer.hls_url) {
    trailerBtn = tool('film', 'Трейлер', () => {
      closeModal?.();
      closeModal = openHlsTrailerModal(d.trailer.hls_url, d.title, trailerBtn);
    });
  }

  const heroActions = h('div', { class: 't-act' });
  const extraControls = h('div', { class: 'on-meta-bar' });
  const epsWrap = h('div');

  function renderControls() {
    clear(heroActions);
    clear(extraControls);
    clear(epsWrap);

    if (!voices.length) {
      heroActions.append(
        h('p', { class: 't-wait', text: 'Відеопотік для цієї назви ще не з’явився.' }),
        h('div', { class: 't-tools' }, trailerBtn));
      return;
    }

    const v = voices[voiceIdx] || voices[0];

    if (!v.seasons?.length && v.hls_url) {
      probeQualities(v.stream_token);
      const playBtn = h('button', { class: 'btn btn-main btn-lg', type: 'button', onclick: () => launchPlayer(voiceIdx, 0, 0) },
        icon('play'), h('span', { text: 'Дивитися' }));
      const dlBtn = tool('download', 'Завантажити MP4', () => triggerDownload(v.stream_token, d.title, v.name, v.subtitles, false));
      const libBtn = isAdmin ? tool('plus', 'У бібліотеку', () => triggerDownload(v.stream_token, d.title, v.name, v.subtitles, true)) : null;
      heroActions.append(playBtn, h('div', { class: 't-tools' }, trailerBtn, dlBtn, libBtn));
    } else {
      const seasons = v.seasons || [];
      const curS = seasons[Math.min(seasonIdx, seasons.length - 1)] || seasons[0];
      if (curS?.episodes?.[0]?.stream_token) probeQualities(curS.episodes[0].stream_token);

      const playFirst = h('button', {
        class: 'btn btn-main btn-lg', type: 'button',
        onclick: () => launchPlayer(voiceIdx, seasonIdx, 0),
      }, icon('play'), h('span', { text: `Дивитися: ${curS.title}, серія ${curS.episodes?.[0]?.episode ?? 1}` }));
      heroActions.append(playFirst, h('div', { class: 't-tools' }, trailerBtn));

      // Series episode section (v2.4 .t-eps grid)
      const tabs = seasons.length > 1
        ? h('div', { class: 'seasons', role: 'group', 'aria-label': 'Сезони' }, seasons.map((s, i) => h('button', {
          class: 'chip', type: 'button', 'aria-pressed': String(i === seasonIdx), text: s.title,
          onclick: () => { seasonIdx = i; renderControls(); },
        })))
        : null;
      const list = h('ol', { class: 'eps' }, (curS.episodes || []).map((ep, ei) => {
        const epTitle = `${d.title} — С${ep.season}Е${String(ep.episode).padStart(2, '0')}`;
        const dlEp = h('button', {
          class: 'btn btn-plain btn-sm on-ep-dl', type: 'button', 'aria-label': `Завантажити ${ep.title}`,
          onclick: async (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            let tok = ep.stream_token, subs = ep.subtitles || [];
            if (!tok && ep.resolve_page) {
              dlEp.disabled = true;
              try {
                const r = await api(`/api/online/uafix-episode/${encodeURIComponent(ep.resolve_page)}`);
                tok = r.voices?.[0]?.stream_token;
                subs = r.voices?.[0]?.subtitles || [];
              } catch { toast('Не вдалося отримати потік серії.'); dlEp.disabled = false; return; }
              dlEp.disabled = false;
            }
            await triggerDownload(tok, epTitle, v.name, subs, false);
          },
        }, icon('download'), 'MP4');

        return h('li', { class: 'on-ep-row' },
          h('button', { class: 'ep-link on-ep-btn', type: 'button', onclick: () => launchPlayer(voiceIdx, seasonIdx, ei) },
            h('span', { class: 'ep-still', 'aria-hidden': 'true' },
              h('span', { class: 'ep-n', text: String(ep.episode) }),
              h('span', { class: 'ep-play' }, icon('play'))),
            h('span', { class: 'ep-txt' },
              h('span', { class: 'ep-t', text: `${ep.episode}. ${ep.title || `Серія ${ep.episode}`}` }),
              h('span', { class: 'ep-s', text: v.name }))),
          dlEp);
      }));
      epsWrap.append(h('section', { class: 'sec t-eps', 'aria-label': 'Серії' },
        !tabs ? h('div', { class: 'sec-head' }, h('h2', { text: `${curS.title} · ${(curS.episodes || []).length}` })) : null,
        tabs,
        list));
    }

    // Dubbing chips (only when >1 studio) + quality preference
    if (voices.length > 1) {
      extraControls.append(
        h('div', { class: 'on-dubs' },
          h('span', { class: 'on-label', text: 'Озвучення' }),
          h('div', { class: 'seasons', role: 'group', 'aria-label': 'Озвучення' }, voices.map((vo, i) => h('button', {
            class: 'chip', type: 'button', 'aria-pressed': String(i === voiceIdx), text: vo.name,
            onclick: () => { voiceIdx = i; seasonIdx = 0; renderControls(); },
          })))));
    }
    extraControls.append(h('div', { class: 'on-qual-row' }, field('on-qual', 'Якість відео', qualSelect, { select: true })));
  }

  renderControls();

  const back = h('a', { class: 'round t-backbtn', href: '#/', 'aria-label': 'Назад' }, icon('back'));
  back.addEventListener('click', (ev) => { ev.preventDefault(); goBack('#/'); });

  const hasWideBackdrop = !!d.backdrop;
  const backdropSrc = resolveImg(d.backdrop || d.poster);
  const backImg = backdropSrc
    ? fadeIn(h('img', { src: backdropSrc, alt: '', decoding: 'async', class: hasWideBackdrop ? null : 't-blur' }))
    : null;

  const people = [
    [(d.directors || []).length > 1 ? 'Режисери' : 'Режисер', (d.directors || []).join(', ') || null],
    ['У ролях', (d.cast || []).join(', ') || null],
  ].filter(([, v]) => v);
  const sideFacts = [
    ['Жанр', (d.genres || []).join(', ') || null],
  ].filter(([, v]) => v);
  const dl = (rows) => h('dl', { class: 'facts-dl' }, rows.map(([k, v]) => h('div', null, h('dt', { text: k }), h('dd', { text: String(v) }))));

  const ovEl = d.overview ? h('p', { class: 'ov clamp', text: d.overview }) : null;
  const moreOv = ovEl ? h('button', { class: 'btn btn-text ov-more', type: 'button', hidden: true, 'aria-expanded': 'false', text: 'Більше' }) : null;
  moreOv?.addEventListener('click', () => {
    const open = ovEl.classList.toggle('clamp');
    moreOv.textContent = open ? 'Більше' : 'Менше';
    moreOv.setAttribute('aria-expanded', String(!open));
  });

  // Film stills gallery (horizontal scrollable strip + fullscreen lightbox)
  let stillsSec = null;
  if (Array.isArray(d.stills) && d.stills.length) {
    const sRow = h('div', { class: 'row stills-row', role: 'list' }, d.stills.map((st, idx) => {
      const sSrc = resolveImg(st);
      if (!sSrc) return null;
      return h('button', {
        class: 'still-thumb', type: 'button', role: 'listitem',
        'aria-label': `Кадр ${idx + 1} з ${d.stills.length}`,
        onclick: () => { closeModal?.(); closeModal = openStillLightbox(d.stills, idx, d.title); },
      }, fadeIn(h('img', { src: sSrc, alt: '', loading: 'lazy', decoding: 'async' })));
    }));
    const [sprev, snext] = attachRowScroll(sRow);
    stillsSec = h('section', { class: 'sec stills-sec', 'aria-labelledby': 'h-stills' },
      h('div', { class: 'sec-head' }, h('h2', { id: 'h-stills', text: 'Кадри з фільму' })),
      h('div', { class: 'row-wrap' }, sprev, sRow, snext));
  }

  // Strip age_rating before metaLine
  const cleanMetaItem = { ...d, age_rating: null };

  page.append(
    h('section', { class: `t-hero${hasWideBackdrop ? '' : ' no-back'}`, 'aria-labelledby': 't-title' },
      h('div', { class: 't-back', 'aria-hidden': 'true' }, backImg),
      h('div', { class: 't-scrim', 'aria-hidden': 'true' }),
      h('div', { class: 't-top' }, back),
      h('div', { class: 't-main' }, oPoster(d, true),
        h('div', { class: 't-info' },
          h('h1', { id: 't-title', class: d.title.length > 24 ? 'long' : null, text: d.title }),
          d.original_title && d.original_title !== d.title ? h('p', { class: 'orig', text: d.original_title }) : null,
          metaLine(cleanMetaItem, 'meta t-meta'),
          heroActions))),
    h('div', { class: 't-body' },
      h('div', { class: 't-text' },
        extraControls,
        ovEl, moreOv,
        people.length ? dl(people) : null),
      sideFacts.length ? h('div', { class: 't-side' }, dl(sideFacts)) : null),
    epsWrap,
    stillsSec);

  if (moreOv) requestAnimationFrame(() => { moreOv.hidden = ovEl.scrollHeight <= ovEl.clientHeight + 2; });
  const stopDrift = backImg && hasWideBackdrop ? drift(backImg, page.querySelector('.t-hero')) : null;

  return () => { closeFrame(); closeModal?.(); stopDrift?.(); };
}

// ---------------------------------------------------------------- Downloads Manager

const DL_STATUS = {
  queued: 'У черзі…',
  downloading: 'Завантажується…',
  muxing: 'Збираємо MP4…',
  done: 'Готово',
  error: 'Помилка',
  cancelled: 'Скасовано',
};

async function downloadsPage(root) {
  document.title = 'Завантаження – FILMIX';
  const list = h('div', { class: 'on-dl-list' }, h('p', { class: 'muted', text: 'Завантаження списку…' }));
  const back = h('a', { class: 'btn btn-plain btn-sm', href: '#/' }, icon('back'), 'На головну');
  root.append(h('div', { class: 'page' },
    h('div', { class: 'on-head' },
      h('div', null,
        h('h1', { text: 'Завантаження' }),
        h('p', { class: 'lead', text: 'Збережені відео у форматі MP4 на сервері.' })),
      back),
    list));

  let dead = false;
  let pollT = 0;

  async function refresh() {
    if (dead) return;
    try {
      const r = await api('/api/online/downloads', { quiet: true });
      if (dead) return;
      const items = r.items || [];
      clear(list);
      if (!items.length) {
        list.append(emptyState('Завантажень поки немає', 'Відкрийте будь-який фільм чи серіал і натисніть «Завантажити MP4».'));
        return;
      }
      let hasActive = false;
      for (const j of items) {
        if (j.status === 'queued' || j.status === 'downloading' || j.status === 'muxing') hasActive = true;
        const speedTxt = j.speed_kbs > 0 ? (j.speed_kbs >= 1024 ? `${(j.speed_kbs / 1024).toFixed(1).replace('.', ',')} МБ/с` : `${Math.round(j.speed_kbs)} КБ/с`) : '';
        const meta = [
          DL_STATUS[j.status] || j.status,
          j.quality,
          j.voice,
          j.total_segments ? `${j.done_segments}/${j.total_segments} сегм.` : null,
          j.bytes_downloaded ? formatBytes(j.bytes_downloaded) : null,
          j.status === 'downloading' && speedTxt ? speedTxt : null,
        ].filter(Boolean).join(' · ');

        const acts = [];
        if (j.status === 'done' && j.download_url) {
          acts.push(h('a', { class: 'btn btn-main btn-sm', href: mediaUrl(j.download_url), download: j.file_name || 'video.mp4' },
            icon('download'), `Зберегти MP4 (${formatBytes(j.file_size)})`));
        }
        if (j.library_id) {
          acts.push(h('a', { class: 'btn btn-plain btn-sm', href: `#/title/${encodeURIComponent(j.library_id)}` }, icon('play'), 'У бібліотеці'));
        }
        acts.push(h('button', {
          class: 'btn btn-danger-quiet btn-sm', type: 'button',
          onclick: async () => {
            const ok = await confirmDialog({
              title: j.status === 'done' ? `Видалити «${j.title}»?` : `Скасувати «${j.title}»?`,
              text: j.status === 'done' ? 'Файл буде видалено з папки завантажень.' : 'Завантаження зупиниться.',
              ok: j.status === 'done' ? 'Видалити' : 'Скасувати',
              danger: true,
            });
            if (!ok) return;
            await api(`/api/online/downloads/${encodeURIComponent(j.id)}`, { method: 'DELETE' }).catch(() => {});
            refresh();
          },
        }, icon('trash'), j.status === 'done' ? 'Видалити' : 'Скасувати'));

        list.append(h('article', { class: 'on-dl-card' },
          h('div', { class: 'on-dl-top' },
            h('strong', { text: j.title }),
            h('span', { class: 'muted', text: meta })),
          j.status !== 'done' ? h('div', { class: 'on-prog' }, h('span', { style: { width: `${Math.min(100, j.progress_pct || 0)}%` } })) : null,
          j.error ? h('p', { class: 'form-err', text: j.error }) : null,
          h('div', { class: 'adm-actions' }, acts)));
      }
      if (hasActive && !dead) pollT = setTimeout(refresh, 2000);
    } catch {
      if (!dead) pollT = setTimeout(refresh, 4000);
    }
  }

  await refresh();
  return () => { dead = true; clearTimeout(pollT); };
}
