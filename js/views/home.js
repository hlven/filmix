import { h, clear, icon, put } from '../dom.js';
import { getCatalog, getContinue, getWatchlist, getHistory, getMe } from '../store.js';
import { contRow, shelf, emptyState, skeletonHome, stillImg, scoreLine } from '../components.js';
import { topGenres } from '../util.js';
import { resumeAction, plainFacts, cleanOverview } from '../logic.js';
import { mountStitches } from '../stitch.js';

let seenHome = false; // the continue row stitches in from 0 once per session

export async function render(root, { me }) {
  document.title = 'FILMIX';
  const page = h('div', { class: 'home' }, skeletonHome());
  root.append(page);
  const [items, cont, watch, hist, fresh] = await Promise.all([
    getCatalog(), getContinue().catch(() => []), getWatchlist().catch(() => []), getHistory().catch(() => ({ items: [] })),
    getMe(true).catch(() => me), // fresh requests_unread
  ]);
  me = fresh || me;
  clear(page);
  if (!items.length) {
    page.append(emptyState('Тут поки порожньо',
      me?.user?.is_admin ? 'Додайте фільми через імпорт на комп’ютері, і вони з’являться тут.' : 'Фільми з’являться тут, щойно їх додадуть. Можна попросити додати фільм.',
      h('a', { class: 'btn btn-main', href: '#/requests', text: 'Попросити фільм' })));
    return undefined;
  }
  // An answer to one of my requests: say so on Головна (the requests page marks it seen).
  const unread = Number(me?.requests_unread ?? me?.user?.requests_unread) || 0;
  const notice = unread ? h('a', { class: 'notice', href: '#/requests' }, icon('bell'),
    h('span', { text: unread === 1 ? 'Є відповідь на ваше прохання.' : `Є відповіді на ваші прохання: ${unread}.` }),
    h('span', { class: 'notice-go', text: 'Переглянути' })) : null;

  const rowsByItem = new Map();
  for (const c of cont) rowsByItem.set(c.item_id, [c]);
  for (const r of hist.items) { if (!rowsByItem.has(r.item_id)) rowsByItem.set(r.item_id, []); rowsByItem.get(r.item_id).push(r); }
  const rowsFor = (id) => rowsByItem.get(id) || null;

  const animate = !seenHome;
  seenHome = true;
  const movies = items.filter((i) => i.type === 'movie');
  const series = items.filter((i) => i.type === 'series');
  const kids = items.filter((i) => i.kids);
  const heroItems = items.filter((i) => i.backdrop).slice(0, 4);
  const lead = !cont.length && !watch.length;
  const heroCtl = heroItems.length ? hero(heroItems, rowsFor, lead) : null;

  put(page,
    notice,
    contRow(cont, { animate }),
    shelf('Мій список', watch, { more: '#/list', rowsFor, first: !cont.length }),
    heroCtl?.el,
    shelf('Нове', items.slice(0, 12), { more: '#/catalog', rowsFor, first: !heroCtl && lead }),
    shelf('Фільми', movies, { more: '#/catalog?type=movie', rowsFor }),
    shelf('Серіали', series, { more: '#/catalog?type=series', rowsFor }),
    me?.user?.kids ? null : shelf('Для дітей', kids, { more: '#/catalog?type=kids', rowsFor }),
    topGenres(items, 3).map((g) => shelf(g, items.filter((i) => (i.genres || []).includes(g)), { more: `#/catalog?genre=${encodeURIComponent(g)}`, rowsFor })));
  mountStitches(page);
  return () => heroCtl?.stop();
}

// Hero «Нове»: crossfades every 8 s only while nobody is reading it (hover, focus, hidden tab,
// out of view, paused, reduced motion). Dots and the pause button stop it.
function hero(list, rowsFor, first) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let i = 0, paused = reduce.matches, hold = false, inView = true;
  const slides = list.map((it, k) => h('div', { class: `slide${k === 0 ? ' on' : ''}`, 'aria-hidden': 'true' }, stillImg(it, k === 0)));
  const title = h('h2', { id: 'hero-t' });
  const what = h('p', { class: 'what' });
  const ov = h('p', { class: 'ov' });
  const play = h('a', { class: 'btn btn-main' });
  const more = h('a', { class: 'btn btn-plain' });
  const dots = list.map((it, k) => h('button', { type: 'button', 'aria-label': `Показати: ${it.title}`, onclick: () => { show(k); setPaused(true); } }, h('span')));
  const pp = h('button', { type: 'button', class: 'pp' });
  const body = h('div', { class: 'hero-body', 'aria-live': 'polite' }, title, what, ov,
    h('div', { class: 'hero-act' }, play, more, list.length > 1 ? h('div', { class: 'hero-dots' }, dots, pp) : null));
  const el = h('section', { class: `hero${first ? ' first' : ''}`, 'aria-roledescription': 'карусель', 'aria-label': 'Нове' }, slides, body);

  function show(n) {
    i = (n + list.length) % list.length;
    const it = list[i];
    slides.forEach((s, k) => s.classList.toggle('on', k === i));
    dots.forEach((d, k) => d.setAttribute('aria-current', String(k === i)));
    title.textContent = it.title;
    put(clear(what), plainFacts(it), scoreLine(it, 'score inline'));
    ov.textContent = cleanOverview(it.overview);
    ov.hidden = !ov.textContent;
    const act = resumeAction(it, rowsFor(it.id) || []);
    put(clear(play), icon('play'), act.label);
    play.href = act.href;
    more.textContent = it.type === 'series' ? 'Про серіал' : 'Про фільм';
    more.href = `#/title/${encodeURIComponent(it.id)}`;
  }
  function setPaused(p) {
    paused = p;
    pp.replaceChildren(icon(p ? 'play' : 'pause'));
    pp.setAttribute('aria-label', p ? 'Продовжити зміну' : 'Зупинити зміну');
  }
  pp.addEventListener('click', () => setPaused(!paused));
  el.addEventListener('pointerenter', () => { hold = true; });
  el.addEventListener('pointerleave', () => { hold = false; });
  el.addEventListener('focusin', () => { hold = true; });
  el.addEventListener('focusout', () => { hold = false; });
  const onReduce = () => { if (reduce.matches) setPaused(true); };
  reduce.addEventListener('change', onReduce);
  const io = new IntersectionObserver((es) => { inView = es[es.length - 1].isIntersecting; });
  io.observe(el);
  show(0);
  setPaused(paused);
  const timer = list.length > 1 ? setInterval(() => { if (!paused && !hold && inView && !document.hidden) show(i + 1); }, 8000) : 0;
  return { el, stop: () => { clearInterval(timer); io.disconnect(); reduce.removeEventListener('change', onReduce); } };
}
