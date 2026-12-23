// «ТБ»: Ukrainian channels that stream live for free on their own YouTube channels (SPEC-v2.1 4).
// The list is owned by the TV agent (js/tv-channels.js); this view only reads CHANNELS and GROUPS.
import { h, icon } from '../dom.js';
import { CHANNELS, GROUPS } from '../tv-channels.js';
import { liveEmbedUrl, liveYoutubeUrl, tvMode, tvMark, embedFrameAttrs } from '../logic.js';
import { emptyState } from '../components.js';
import { goBack } from '../main.js';

const usable = () => (Array.isArray(CHANNELS) ? CHANNELS : []).filter((c) => c && c.id && c.name && liveEmbedUrl(c.youtube_channel_id));

export async function render(root, { args }) {
  if (args[0]) return player(root, args[0]);
  document.title = 'ТБ – FILMIX';
  const list = usable();
  root.append(h('div', { class: 'page' }, h('h1', { text: 'ТБ' }),
    h('p', { class: 'lead', text: 'Українські канали, які самі безкоштовно транслюють ефір на YouTube.' }),
    h('p', { class: 'tv-how' }, 'Канали «Дивитися наживо» грають тут, у FILMIX. Канали зі значком ', icon('external', 'ico inline-ico'),
      ' відкриваються в YouTube, бо показують кілька ефірів одразу.')));
  if (!list.length) {
    root.append(emptyState('Каналів поки немає', 'Список каналів ще готується. Загляньте трохи згодом.'));
    return undefined;
  }
  const groups = [...(Array.isArray(GROUPS) ? GROUPS : []), ...new Set(list.map((c) => c.group))]
    .filter((g, i, a) => a.indexOf(g) === i && list.some((c) => c.group === g));
  const tile = (c) => {
    const mode = tvMode(c);
    const mark = h('span', { class: 'tv-mark', 'aria-hidden': 'true', text: tvMark(c.name) });
    if (mode === 'youtube') {
      // Several live streams at once: YouTube refuses the embed, so the channel opens on YouTube.
      const url = liveYoutubeUrl(c.youtube_channel_id);
      return h('li', null, h('a', {
        class: 'tv-tile ext', href: url, target: '_blank', rel: 'noopener noreferrer',
        'aria-label': `${c.name}: дивитися на YouTube, відкриється окремо`,
        onclick: (ev) => { ev.preventDefault(); openOutside(url); },
      }, mark, h('b', { text: c.name }), h('small', null, 'Дивитися на YouTube', icon('external', 'ico ext-ico'))));
    }
    return h('li', null,
      h('a', { class: `tv-tile${mode === 'off' ? ' off' : ''}`, href: `#/tv/${encodeURIComponent(c.id)}` },
        mark, h('b', { text: c.name }),
        h('small', { text: mode === 'off' ? 'Зараз не в ефірі' : 'Дивитися наживо' })));
  };
  const group = (g, gi) => h('section', { class: 'tv-group', 'aria-labelledby': `tvg${gi}` },
    h('h2', { id: `tvg${gi}`, text: g }),
    h('ul', { class: 'tv-grid' }, list.filter((c) => c.group === g).map(tile)));
  root.append(h('div', { class: 'page' }, groups.map(group)));
  return undefined;
}

/** Open a URL outside FILMIX: the Android app's bridge when present, else a new tab. */
function openOutside(url) {
  const app = typeof window.FilmixApp === 'object' && window.FilmixApp;
  try { if (app && typeof app.openExternal === 'function') { app.openExternal(url); return; } } catch { /* fall through */ }
  window.open(url, '_blank', 'noopener');
}

/** Full-screen live frame with our own back button (only channels that can be embedded). */
function player(root, id) {
  const ch = usable().find((c) => c.id === id);
  if (ch && tvMode(ch) === 'youtube') {
    // An old link to #/tv/<id> of a multi-stream channel: offer YouTube instead of a broken embed.
    const url = liveYoutubeUrl(ch.youtube_channel_id);
    const open = h('a', { class: 'btn btn-main', href: url, target: '_blank', rel: 'noopener noreferrer', onclick: (ev) => { ev.preventDefault(); openOutside(url); } }, icon('external'), 'Дивитися на YouTube');
    root.append(emptyState(ch.name, 'Цей канал показує кілька ефірів одночасно, тому його можна дивитися тільки на YouTube.',
      h('div', { class: 'form-row' }, open, h('a', { class: 'btn btn-plain', href: '#/tv', text: 'До каналів' }))));
    return undefined;
  }
  if (!ch) {
    root.append(emptyState('Такого каналу немає', 'Можливо, його прибрали зі списку.', h('a', { class: 'btn btn-main', href: '#/tv', text: 'До каналів' })));
    return undefined;
  }
  document.title = `${ch.name} – FILMIX`;
  const back = h('button', { class: 'round', type: 'button', 'aria-label': 'Назад до каналів' }, icon('back'));
  back.addEventListener('click', () => goBack('#/tv'));
  const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); goBack('#/tv'); } };
  document.addEventListener('keydown', onKey);
  // Always visible: when YouTube says «Це відео недоступне» inside the frame, this is the way out.
  const yt = liveYoutubeUrl(ch.youtube_channel_id);
  const out = h('a', { class: 'btn btn-plain fm-out', href: yt, target: '_blank', rel: 'noopener noreferrer', onclick: (ev) => { ev.preventDefault(); openOutside(yt); } },
    icon('external'), 'Не показує? Відкрити на YouTube');
  root.append(h('div', { class: 'frame-modal full', role: 'region', 'aria-label': `${ch.name}, прямий ефір` },
    h('div', { class: 'fm-bar' }, back, h('p', { class: 'fm-name', text: ch.name }), out),
    h('div', { class: 'fm-box' }, h('iframe', { src: liveEmbedUrl(ch.youtube_channel_id), ...embedFrameAttrs(`${ch.name}, прямий ефір`) }))));
  back.focus();
  return () => document.removeEventListener('keydown', onKey);
}
