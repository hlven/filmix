import { h, clear, icon, put } from '../dom.js';
import { api, mediaToken } from '../api.js';
import { backdropImg, posterImg, progressBar } from '../components.js';
import { canResume, formatRuntime, formatTime, seriesNextUp, episodeLabel } from '../util.js';
import { errorBox, canGoBack } from '../main.js';

const playHref = (id, ep, fromStart) =>
  `#/play/${encodeURIComponent(id)}${ep ? `/${encodeURIComponent(ep)}` : ''}${fromStart ? '?from=0' : ''}`;

export async function render(root, { args }) {
  const id = args[0];
  const page = h('div', { class: 'title-page', 'aria-busy': 'true' },
    h('div', { class: 'tp-backdrop skel' }),
    h('div', { class: 'tp-body' }, h('span', { class: 'skel skel-hero-title' }), h('span', { class: 'skel skel-line' })));
  root.append(page);
  await mediaToken().catch(() => null);
  let item;
  try {
    item = await api(`/api/items/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e.status === 404) { clear(page).append(errorBox('Такого фільму вже немає в бібліотеці.')); page.append(h('p', { class: 'center' }, h('a', { class: 'btn btn-ghost', href: '#/', text: 'На головну' }))); return; }
    throw e;
  }
  clear(page);
  page.removeAttribute('aria-busy');
  document.title = `${item.title} | FILMIX`;

  const progress = item.progress || [];
  const isSeries = item.type === 'series';
  const eps = item.episodes || [];
  const media = isSeries ? eps[0]?.media : item.media;
  const runtime = item.runtime_min || (item.media?.duration_s ? item.media.duration_s / 60 : 0);
  const meta = [
    item.year,
    isSeries ? `${eps.length} ${eps.length === 1 ? 'серія' : eps.length < 5 ? 'серії' : 'серій'}` : formatRuntime(runtime),
    (item.genres || []).join(', '),
  ].filter(Boolean).join(' · ');

  const actions = h('div', { class: 'tp-actions' });
  if (!isSeries) {
    const p = progress.find((x) => !x.episode_id);
    if (!item.media) actions.append(h('p', { class: 'muted', text: 'Файл фільму ще готується.' }));
    else if (canResume(p)) {
      actions.append(
        h('a', { class: 'btn btn-primary btn-lg', href: playHref(item.id) }, icon('play'), h('span', { text: `Продовжити з ${formatTime(p.position_s)}` })),
        h('a', { class: 'btn btn-ghost btn-lg', href: playHref(item.id, null, true), text: 'З початку' }));
    } else {
      actions.append(h('a', { class: 'btn btn-primary btn-lg', href: playHref(item.id, null, true) }, icon('play'), h('span', { text: 'Дивитися' })));
    }
  } else {
    const up = seriesNextUp(eps, progress);
    if (up) {
      const label = episodeLabel(up.episode);
      const text = up.mode === 'resume' ? `Продовжити ${label} з ${formatTime(up.progress.position_s)}`
        : up.mode === 'next' ? `Далі: ${label}` : `Дивитися ${label}`;
      actions.append(h('a', { class: 'btn btn-primary btn-lg', href: playHref(item.id, up.episode.id, up.mode !== 'resume') }, icon('play'), h('span', { text })));
      if (up.mode === 'resume') actions.append(h('a', { class: 'btn btn-ghost btn-lg', href: playHref(item.id, up.episode.id, true), text: 'З початку' }));
    }
  }

  const langs = media ? h('dl', { class: 'tp-langs' },
    h('dt', { text: 'Озвучення' }), h('dd', { text: (media.audio || []).map((a) => a.name || a.lang).join(', ') || 'одна доріжка' }),
    h('dt', { text: 'Субтитри' }), h('dd', { text: (media.subtitles || []).map((s) => s.name || s.lang).join(', ') || 'немає' })) : null;

  put(page,
    h('div', { class: 'tp-backdrop' }, backdropImg(item, 'tp-backdrop-img')),
    h('div', { class: 'tp-body' },
      h('a', { class: 'icon-btn tp-back', href: '#/', 'aria-label': 'Назад', onclick: (ev) => { if (canGoBack()) { ev.preventDefault(); history.back(); } } }, icon('back')),
      h('div', { class: 'tp-poster' }, posterImg(item)),
      h('div', { class: 'tp-info' },
        h('h1', { class: 'tp-title', text: item.title }),
        item.original_title && item.original_title !== item.title ? h('p', { class: 'tp-original', lang: item.original_language || null, text: item.original_title }) : null,
        meta ? h('p', { class: 'tp-meta', text: meta }) : null,
        actions,
        item.overview ? h('p', { class: 'tp-overview', text: item.overview }) : null,
        langs)),
    isSeries ? seasons(item, eps, progress) : null);
}

function seasons(item, eps, progress) {
  const bySeason = new Map();
  for (const e of eps) {
    if (!bySeason.has(e.season)) bySeason.set(e.season, []);
    bySeason.get(e.season).push(e);
  }
  const progOf = (e) => progress.find((p) => p.episode_id === e.id);
  const up = seriesNextUp(eps, progress);
  let current = up ? up.episode.season : [...bySeason.keys()][0];
  const list = h('ol', { class: 'ep-list' });
  const tabs = h('div', { class: 'season-tabs', role: 'tablist', 'aria-label': 'Сезони' });

  const draw = () => {
    clear(tabs);
    for (const s of bySeason.keys()) {
      tabs.append(h('button', {
        class: `chip${s === current ? ' on' : ''}`, role: 'tab', 'aria-selected': String(s === current),
        onclick: () => { current = s; draw(); }, text: `Сезон ${s}`,
      }));
    }
    clear(list);
    for (const e of bySeason.get(current) || []) {
      const p = progOf(e);
      const dur = e.media?.duration_s;
      list.append(h('li', null, h('a', {
        class: `ep${up?.episode.id === e.id ? ' next-up' : ''}`,
        href: playHref(item.id, e.id, !canResume(p)),
      },
      h('span', { class: 'ep-num', text: String(e.episode) }),
      h('span', { class: 'ep-main' },
        h('span', { class: 'ep-title', text: e.title || `Серія ${e.episode}` }),
        h('span', { class: 'ep-sub', text: [dur ? formatRuntime(dur / 60) : '', p?.finished ? 'переглянуто' : canResume(p) ? `зупинились на ${formatTime(p.position_s)}` : ''].filter(Boolean).join(' · ') }),
        e.overview ? h('span', { class: 'ep-overview', text: e.overview }) : null,
        progressBar(p, 'pbar')),
      h('span', { class: 'ep-play', 'aria-hidden': 'true' }, icon('play')))));
    }
  };
  draw();
  return h('section', { class: 'tp-episodes' },
    h('h2', { class: 'row-title', text: 'Серії' }),
    bySeason.size > 1 ? tabs : null,
    list);
}
