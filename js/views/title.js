import { h, clear, icon, put, toast } from '../dom.js';
import { api, mediaToken, mediaUrl } from '../api.js';
import { posterObj, scoreLine, shelf } from '../components.js';
import { setInWatchlist, invalidateProgress, getCatalog } from '../store.js';
import { canResume, formatTime, formatRuntime, progressFraction } from '../util.js';
import { resumeAction, plainFacts, playHref, trailerEmbedUrl, shownSubs, episodeText, cleanOverview, similarTitles } from '../logic.js';
import { stitch, mountStitches } from '../stitch.js';
import { errorBox, goBack } from '../main.js';
import { openFrame, closeFrame } from '../frame.js';

export async function render(root, { args, me }) {
  const id = args[0];
  const page = h('div', { class: 't-wrap', 'aria-busy': 'true' }, h('div', { class: 't-back' }));
  root.append(page);
  await mediaToken().catch(() => null);
  let item;
  try {
    item = await api(`/api/items/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e.status === 404) {
      // A kids account gets 404 for adult titles too: do not claim the film is gone.
      const text = me?.user?.kids ? 'Цей фільм недоступний у дитячому акаунті.' : 'Цього фільму вже немає в бібліотеці.';
      clear(page).append(errorBox(text), h('p', { class: 'page' }, h('a', { class: 'btn btn-plain', href: '#/', text: 'На головну' })));
      return undefined;
    }
    throw e;
  }
  clear(page).removeAttribute('aria-busy');
  document.title = `${item.title} – FILMIX`;
  invalidateProgress(); // the home rows re-read progress after a visit here

  const isSeries = item.type === 'series';
  const eps = item.episodes || [];
  const progress = item.progress || [];
  const act = resumeAction(item, progress);
  const media = isSeries ? eps[0]?.media : item.media;
  const single = new Set(eps.map((e) => e.season)).size <= 1;

  // progress line above the buttons (B: stitched bar + «Зупинились на …»)
  let prog = null;
  if (act.mode === 'resume') {
    const p = act.progress;
    const ep = isSeries ? eps.find((e) => e.id === p.episode_id) : null;
    prog = h('div', { class: 't-prog' },
      stitch(progressFraction(p), { key: `${item.id}|${p.episode_id || ''}` }),
      h('p', { class: 'left', text: `${ep ? `${episodeText(ep.season, ep.episode, single)}. ` : ''}Зупинились на ${formatTime(p.position_s)} з ${formatTime(p.duration_s)}` }));
  }

  const playable = isSeries ? eps.length > 0 : !!item.media;
  const main = playable
    ? h('a', { class: 'btn btn-main', href: act.href }, icon('play'), h('span', { text: act.label }))
    : h('p', { class: 'muted', text: isSeries ? 'Серії ще готуються.' : 'Файл фільму ще готується.' });
  const listBtn = h('button', { class: 'btn btn-plain', type: 'button' });
  let inList = !!item.in_watchlist;
  const drawList = () => {
    listBtn.setAttribute('aria-pressed', String(inList));
    put(clear(listBtn), icon(inList ? 'check' : 'plus'), h('span', { text: inList ? 'У моєму списку' : 'У мій список' }));
  };
  drawList();
  listBtn.addEventListener('click', async () => {
    const want = !inList;
    inList = want; drawList(); // the label answers at once; the server confirms
    try {
      await setInWatchlist(item, want);
      toast(want ? 'Додано до списку' : 'Прибрано зі списку');
    } catch (e) {
      inList = !want; drawList();
      if (e.status !== 0) toast(e.code === 'limit' ? 'У списку вже 500 назв. Приберіть щось зі списку.' : 'Не вдалося змінити список.');
    }
  });
  const trailerSrc = trailerEmbedUrl(item.trailer);
  const trailerBtn = trailerSrc ? h('button', { class: 'btn btn-plain', type: 'button' }, icon('film'), h('span', { text: 'Трейлер' })) : null;
  trailerBtn?.addEventListener('click', () => openFrame({ src: trailerSrc, title: `Трейлер: ${item.title}`, opener: trailerBtn }));
  const restart = act.restart && playable ? h('a', { class: 'btn btn-plain', href: act.restart }, icon('restart'), h('span', { text: 'З початку' })) : null;
  const actions = h('div', { class: 't-act' }, main, h('div', { class: 'pair' }, restart, listBtn), trailerBtn);

  const runtime = item.runtime_min || (item.media?.duration_s ? item.media.duration_s / 60 : 0);
  const audio = (media?.audio || []).map((a) => a.name || a.lang).join(', ');
  const subs = shownSubs(media?.subtitles).map((s) => s.name || s.lang).join(', ');
  const facts = [
    ['Рік', item.year],
    isSeries ? ['Серій', eps.length || null] : ['Тривалість', formatRuntime(runtime)],
    ['Жанр', (item.genres || []).join(', ')],
    ['Звук', audio || null],
    ['Субтитри', media ? subs || 'Немає' : null],
    [(item.directors || []).length > 1 ? 'Режисери' : 'Режисер', (item.directors || []).join(', ') || null],
    ['У ролях', (item.cast || []).join(', ') || null],
  ].filter(([, v]) => v);
  const overview = cleanOverview(item.overview);
  const similar = similarTitles(item, await getCatalog().catch(() => []));

  const back = h('a', { class: 'round', href: '#/', 'aria-label': 'Назад' }, icon('back'));
  back.addEventListener('click', (ev) => { ev.preventDefault(); goBack('#/'); });
  const backdrop = mediaUrl(item.backdrop) || mediaUrl(item.poster);

  put(page,
    h('div', { class: 't-back' }, backdrop ? h('img', { src: backdrop, alt: '' }) : null, h('div', { class: 't-top' }, back)),
    h('div', { class: 't-main' }, posterObj(item, { alt: `Постер: ${item.title}`, eager: true }),
      h('div', null, h('h1', { text: item.title }),
        item.original_title && item.original_title !== item.title ? h('p', { class: 'orig', lang: item.original_language || null, text: item.original_title }) : null,
        scoreLine(item, 'score big'))),
    h('div', { class: 't-body' },
      h('p', { class: 't-facts', text: plainFacts(item) }),
      prog, actions,
      isSeries ? episodes(item, eps, progress, act, single) : null,
      overview ? h('p', { class: 'ov', text: overview }) : null,
      facts.length ? h('dl', { class: 'facts-dl' }, facts.map(([k, v]) => [h('dt', { text: k }), h('dd', { text: String(v) })])) : null,
      typeof item.credit === 'string' && item.credit.trim() ? h('p', { class: 'credit-line', text: item.credit.trim() }) : null),
    similar.length ? shelf('Схоже', similar, { more: null }) : null);
  mountStitches(page);
  return () => closeFrame();
}

function episodes(item, eps, progress, act, single) {
  const seasons = [...new Set(eps.map((e) => e.season))];
  const upEp = eps.find((e) => e.id === act.episodeId);
  let current = upEp ? upEp.season : seasons[0];
  const progOf = (e) => progress.find((p) => p.episode_id === e.id);
  const list = h('ol', { class: 'eps' });
  const heading = h('h2', { id: 'h-eps' });
  const tabs = seasons.length > 1 ? h('div', { class: 'seasons', role: 'group', 'aria-label': 'Сезони' }) : null;
  const draw = () => {
    heading.textContent = `Сезон ${current}`;
    if (tabs) tabs.replaceChildren(...seasons.map((s) => h('button', {
      class: 'chip', type: 'button', 'aria-pressed': String(s === current), text: `Сезон ${s}`,
      onclick: () => { current = s; draw(); },
    })));
    list.replaceChildren(...eps.filter((e) => e.season === current).map((e) => {
      const p = progOf(e);
      const part = canResume(p);
      const fin = !!p?.finished;
      const dur = e.media?.duration_s;
      return h('li', null, h('a', { class: 'ep-link', href: playHref(item.id, e.id, !part), 'aria-current': e.id === act.episodeId ? 'true' : null, 'aria-label': `${episodeText(e.season, e.episode, single)}${e.title ? `: ${e.title}` : ''}` },
        h('span', { class: 'ep-n', 'aria-hidden': 'true', text: String(e.episode) }),
        h('span', { class: 'ep-t', text: e.title || `Серія ${e.episode}` }),
        fin ? h('span', { class: 'tick' }, icon('check')) : null,
        h('span', { class: 'ep-s', text: fin ? 'Переглянуто' : part ? `Зупинились на ${formatTime(p.position_s)} з ${formatTime(p.duration_s)}` : dur ? formatRuntime(dur / 60) : '' }),
        part ? stitch(progressFraction(p), { key: `${item.id}|${e.id}` }) : null));
    }));
    if (list.isConnected) mountStitches(list);
  };
  draw();
  return h('section', { class: 't-sec', 'aria-labelledby': 'h-eps' }, heading, tabs, list);
}
