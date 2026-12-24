import { h, clear, icon, put, toast, fadeIn, img } from '../dom.js';
import { api, mediaToken, mediaUrl } from '../api.js';
import { posterObj, metaLine, shelf } from '../components.js';
import { setInWatchlist, invalidateProgress, getCatalog } from '../store.js';
import { canResume, formatRuntime, progressFraction } from '../util.js';
import { episodeWindow } from '../rules.js';
import { resumeAction, leftText, playHref, trailerEmbedUrl, shownSubs, episodeText, cleanOverview, similarTitles } from '../logic.js';
import { progressBar, mountBars } from '../progress.js';
import { errorBox, goBack } from '../main.js';
import { openFrame, closeFrame } from '../frame.js';
import { isReduced } from '../motion.js';

export async function render(root, { args, me }) {
  const id = args[0];
  // a skeleton at once: backdrop block, poster, two lines, button outlines (audit fix 18)
  const page = h('div', { class: 't-wrap', 'aria-busy': 'true' }, h('div', { class: 't-skel', 'aria-hidden': 'true' },
    h('span', { class: 'skel t-skel-back' }), h('span', { class: 'skel t-skel-poster' }),
    h('span', { class: 'skel skel-line' }), h('span', { class: 'skel skel-line short' }),
    h('span', { class: 't-skel-btns' }, h('span', { class: 'skel' }), h('span', { class: 'skel' }))));
  root.append(page);
  let item, catalog;
  try {
    [, item, catalog] = await Promise.all([mediaToken().catch(() => null), api(`/api/items/${encodeURIComponent(id)}`), getCatalog().catch(() => [])]);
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

  // where this person stopped: a thin bar + «Зупинились на …»
  let prog = null;
  if (act.mode === 'resume') {
    const p = act.progress;
    const ep = isSeries ? eps.find((e) => e.id === p.episode_id) : null;
    const left = leftText(Number(p.duration_s) - Number(p.position_s));
    prog = h('div', { class: 't-prog' },
      progressBar(progressFraction(p), { key: `${item.id}|${p.episode_id || ''}` }),
      h('p', { class: 'left', text: `${ep ? `${episodeText(ep.season, ep.episode, single)} · ` : ''}${ep ? left.charAt(0).toLowerCase() + left.slice(1) : left}` }));
  }

  const playable = isSeries ? eps.length > 0 : !!item.media;
  const main = playable
    ? h('a', { class: 'btn btn-main btn-lg', href: act.href }, icon('play'), h('span', { text: act.label }))
    : h('p', { class: 't-wait', text: isSeries ? 'Серії ще копіюються на сервер. Зазвичай це до години.' : 'Фільм ще копіюється на сервер. Зазвичай це до години.' });
  // phones: the primary button full width, then icon buttons with a word under each (fix 8)
  const tool = (ico, label, attrs = {}) => h(attrs.href ? 'a' : 'button', { class: 'btn btn-plain btn-lg t-tool', type: attrs.href ? null : 'button', ...attrs }, icon(ico), h('span', { text: label }));
  const listBtn = tool('plus', 'Мій список');
  listBtn.classList.add('list-btn');
  let inList = !!item.in_watchlist;
  const drawList = () => {
    listBtn.setAttribute('aria-pressed', String(inList));
    put(clear(listBtn), icon(inList ? 'check' : 'plus'), h('span', { text: inList ? 'У списку' : 'Мій список' }));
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
  const trailerBtn = trailerSrc ? tool('film', 'Трейлер') : null;
  trailerBtn?.addEventListener('click', () => openFrame({ src: trailerSrc, title: `Трейлер: ${item.title}`, opener: trailerBtn }));
  const restart = act.restart && playable ? tool('restart', 'З початку', { href: act.restart }) : null;
  const actions = h('div', { class: 't-act' }, main, h('div', { class: 't-tools' }, listBtn, trailerBtn, restart));

  const audio = (media?.audio || []).map((a) => a.name || a.lang).join(', ');
  const subs = shownSubs(media?.subtitles).map((s) => s.name || s.lang).join(', ');
  const people = [
    [(item.directors || []).length > 1 ? 'Режисери' : 'Режисер', (item.directors || []).join(', ') || null],
    ['У ролях', (item.cast || []).join(', ') || null],
  ].filter(([, v]) => v);
  const facts = [
    // year and length are in the meta line already (fix 9)
    ['Жанр', (item.genres || []).join(', ')],
    ['Звук', audio || null],
    ['Субтитри', media ? subs || 'Немає' : null],
  ].filter(([, v]) => v);
  const overview = cleanOverview(item.overview);
  const similar = similarTitles(item, catalog);

  const back = h('a', { class: 'round t-backbtn', href: '#/', 'aria-label': 'Назад' }, icon('back'));
  back.addEventListener('click', (ev) => { ev.preventDefault(); goBack('#/'); });
  // no backdrop: a short band of the blurred poster instead of a tall flat block (fix 20)
  const backdrop = mediaUrl(item.backdrop) || mediaUrl(item.poster);
  const backImg = backdrop ? fadeIn(h('img', { src: backdrop, alt: '', decoding: 'async', class: item.backdrop ? null : 't-blur' })) : null;
  const ovEl = overview ? h('p', { class: 'ov clamp', text: overview }) : null;
  const moreOv = ovEl ? h('button', { class: 'btn btn-text ov-more', type: 'button', hidden: true, 'aria-expanded': 'false', text: 'Більше' }) : null;
  moreOv?.addEventListener('click', () => { const open = ovEl.classList.toggle('clamp'); moreOv.textContent = open ? 'Більше' : 'Менше'; moreOv.setAttribute('aria-expanded', String(!open)); });
  const dl = (rows) => h('dl', { class: 'facts-dl' }, rows.map(([k, v]) => h('div', null, h('dt', { text: k }), h('dd', { text: String(v) }))));

  put(page,
    h('section', { class: `t-hero${item.backdrop ? '' : ' no-back'}`, 'aria-labelledby': 't-title' },
      h('div', { class: 't-back', 'aria-hidden': 'true' }, backImg),
      h('div', { class: 't-scrim', 'aria-hidden': 'true' }),
      h('div', { class: 't-top' }, back),
      h('div', { class: 't-main' }, posterObj(item, { alt: `Постер: ${item.title}`, eager: true }),
        h('div', { class: 't-info' },
          h('h1', { id: 't-title', class: item.title.length > 24 ? 'long' : null, text: item.title }),
          item.original_title && item.original_title !== item.title ? h('p', { class: 'orig', lang: item.original_language || null, text: item.original_title }) : null,
          metaLine(item, 'meta t-meta'),
          prog, actions))),
    h('div', { class: 't-body' },
      h('div', { class: 't-text' },
        ovEl, moreOv,
        people.length ? dl(people) : null),
      facts.length ? h('div', { class: 't-side' }, dl(facts),
        typeof item.credit === 'string' && item.credit.trim() ? h('p', { class: 'credit-line', text: item.credit.trim() }) : null) : null),
    isSeries ? episodes(item, eps, progress, act, single) : null,
    similar.length ? shelf('Схоже', similar, { more: null }) : null);
  mountBars(page);
  // «Більше» only when the overview really runs past its 3 lines
  if (moreOv) requestAnimationFrame(() => { moreOv.hidden = ovEl.scrollHeight <= ovEl.clientHeight + 2; });
  const stopDrift = backImg && item.backdrop ? drift(backImg, page.querySelector('.t-hero')) : null;
  return () => { closeFrame(); stopDrift?.(); };
}

/** The backdrop drifts slower than the page while the hero scrolls away (transform only). */
function drift(img, hero) {
  if (isReduced()) return null;
  let raf = 0;
  const draw = () => {
    raf = 0;
    const y = Math.min(scrollY, hero.offsetHeight);
    img.style.transform = `translate3d(0, ${(y * 0.35).toFixed(1)}px, 0) scale(1.04)`;
  };
  const on = () => { if (!raf) raf = requestAnimationFrame(draw); };
  addEventListener('scroll', on, { passive: true });
  draw();
  return () => { removeEventListener('scroll', on); cancelAnimationFrame(raf); };
}

function episodes(item, eps, progress, act, single) {
  const seasons = [...new Set(eps.map((e) => e.season))];
  const upEp = eps.find((e) => e.id === act.episodeId);
  let current = upEp ? upEp.season : seasons[0];
  const progOf = (e) => progress.find((p) => p.episode_id === e.id);
  const list = h('ol', { class: 'eps' });
  const many = seasons.length > 1;
  // one season: a heading; several: the season chips are the heading (fix 7)
  const heading = many ? null : h('h2', { id: 'h-eps', text: `Серії · ${eps.length}` });
  const tabs = many ? h('div', { class: 'seasons', role: 'group', 'aria-label': 'Сезони' }) : null;
  const all = h('button', { class: 'btn btn-plain eps-all', type: 'button' });
  let expanded = false;
  const draw = () => {
    if (tabs) tabs.replaceChildren(...seasons.map((s) => h('button', {
      class: 'chip', type: 'button', 'aria-pressed': String(s === current), text: `Сезон ${s}`,
      onclick: () => { current = s; expanded = false; draw(); },
    })));
    const season = eps.filter((e) => e.season === current);
    const win = expanded ? { list: season, hidden: 0 } : episodeWindow(season, act.episodeId);
    all.hidden = !win.hidden;
    all.textContent = `Усі серії сезону (${season.length})`;
    list.replaceChildren(...win.list.map((e) => {
      const p = progOf(e);
      const part = canResume(p);
      const fin = !!p?.finished;
      const here = e.id === act.episodeId;
      const dur = e.media?.duration_s;
      const still = mediaUrl(e.still || e.thumb); // the server has no stills yet: the number tile stands in
      return h('li', null, h('a', { class: 'ep-link', href: playHref(item.id, e.id, !part), 'aria-current': here ? 'true' : null },
        h('span', { class: 'ep-still', 'aria-hidden': 'true' },
          still ? img(still, '', '', () => h('span', { class: 'ep-n', text: String(e.episode) })) : h('span', { class: 'ep-n', text: String(e.episode) }),
          h('span', { class: 'ep-play' }, icon('play')),
          part ? progressBar(progressFraction(p), { key: `${item.id}|${e.id}` }) : null,
          fin ? h('span', { class: 'ep-done' }, icon('check')) : null),
        h('span', { class: 'ep-txt' },
          h('span', { class: 'ep-t' }, h('span', { class: 'vh', text: `${episodeText(e.season, e.episode, single)}: ` }), `${e.episode}. ${e.title || `Серія ${e.episode}`}`),
          h('span', { class: 'ep-s' }, here ? h('b', { class: 'ep-here', text: 'Ви тут' }) : null,
            fin ? 'Переглянуто' : part ? leftText(Number(p.duration_s) - Number(p.position_s)) : dur ? formatRuntime(Math.round(dur / 60)) : ''))));
    }));
    if (list.isConnected) mountBars(list);
  };
  all.addEventListener('click', () => { expanded = true; draw(); list.querySelector('[aria-current="true"]')?.focus(); });
  draw();
  return h('section', { class: 'sec t-eps', 'aria-labelledby': many ? null : 'h-eps', 'aria-label': many ? 'Серії' : null }, heading ? h('div', { class: 'sec-head' }, heading) : null, tabs, list, h('div', { class: 'eps-more' }, all));
}
