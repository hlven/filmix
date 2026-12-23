// «Відкрити» (SPEC-v2.2 3, 4): the wider world of films and series through the server's TMDB proxy.
// Nothing here plays: a title in the library opens our own page, anything else can be requested.
import { h, icon, toast } from '../dom.js';
import { api } from '../api.js';
import { getDiscoverHome } from '../store.js';
import { emptyState, ratingEl, ageEl, scoreLine } from '../components.js';
import { field } from '../forms.js';
import { discoverHref, trailerEmbedUrl, plainFacts, cleanOverview } from '../logic.js';
import { formatRuntime, plural } from '../util.js';
import { setHashSilently, goBack } from '../main.js';
import { openFrame, closeFrame } from '../frame.js';

const attribution = () => h('p', { class: 'tmdb' },
  h('img', { src: 'img/tmdb.svg', alt: 'TMDB', width: '120', height: '16' }),
  'Дані про фільми: TMDB. FILMIX використовує API TMDB, але TMDB не підтримує і не схвалює FILMIX.');

/** A TMDB poster on our shelf (the URL is absolute https://image.tmdb.org/...). */
function dPoster(d) {
  const img = d.poster ? h('img', { src: d.poster, alt: '', loading: 'lazy', decoding: 'async' }) : null;
  const ph = h('span', { class: 'ph', 'aria-hidden': 'true' }, d.title || '', d.year ? h('small', { text: String(d.year) }) : null);
  img?.addEventListener('error', () => img.replaceWith(ph));
  return h('span', { class: 'obj' }, img || ph);
}

function dItem(d) {
  const href = discoverHref(d);
  if (!href) return null;
  return h('a', { class: 'item', href, role: 'listitem' },
    h('span', { class: 'stand' }, dPoster(d)),
    h('span', { class: 'plank', 'aria-hidden': 'true' }),
    h('span', { class: 'name', text: d.title }),
    d.in_library_id ? h('span', { class: 'facts go', text: 'Є у FILMIX' }) : (d.year ? h('span', { class: 'facts', text: String(d.year) }) : null),
    scoreLine(d));
}

let rid = 0;
function dShelf(title, items) {
  const cards = (items || []).map(dItem).filter(Boolean);
  if (!cards.length) return null;
  const id = `dr${++rid}`;
  return h('section', { class: 'sec', 'aria-labelledby': `${id}h` },
    h('div', { class: 'sec-head' }, h('h2', { id: `${id}h`, text: title })),
    h('div', { class: 'row-wrap' }, h('div', { class: 'row', role: 'list' }, cards,
      h('span', { class: 'item fill', 'aria-hidden': 'true' }, h('span', { class: 'stand' }, h('span', { class: 'obj' })), h('span', { class: 'plank' })))));
}

export async function render(root, { args, query }) {
  if (args[0] === 'movie' || args[0] === 'tv') return titlePage(root, args[0], args[1]);
  document.title = 'Відкрити – FILMIX';
  const q = h('input', { type: 'search', autocomplete: 'off', enterkeyhint: 'search', maxlength: '80', spellcheck: 'false' });
  const results = h('div');
  const status = h('p', { class: 'count', role: 'status', 'aria-live': 'polite' });
  root.append(h('div', { class: 'page' }, h('h1', { text: 'Відкрити' }),
    h('p', { class: 'lead', text: 'Фільми й серіали, яких у FILMIX ще немає. Сподобався? Попросіть додати.' }),
    field('d-q', 'Пошук фільму чи серіалу', q)), status, results);
  const rows = (await getDiscoverHome()) || [];
  const home = h('div', null, rows.map((r) => dShelf(r.title, r.items)));
  let t = 0, seq = 0;
  const search = async () => {
    const text = q.value.trim();
    setHashSilently(text ? `#/discover?q=${encodeURIComponent(text)}` : '#/discover');
    const my = ++seq;
    if (text.length < 2) { status.textContent = ''; results.replaceChildren(home); return; }
    status.textContent = 'Шукаємо…';
    try {
      const r = await api(`/api/discover/search?q=${encodeURIComponent(text)}`, { quiet: true });
      if (my !== seq) return;
      const items = r.items || [];
      status.textContent = items.length ? `Знайдено ${items.length} ${plural(items.length, ['назву', 'назви', 'назв'])}` : '';
      results.replaceChildren(items.length
        ? h('div', { class: 'grid', role: 'list' }, items.map(dItem).filter(Boolean))
        : emptyState('Нічого не знайшли', `За «${text}» нічого немає. Спробуйте іншу назву або оригінальну, англійською.`,
          h('a', { class: 'btn btn-main', href: `#/requests?title=${encodeURIComponent(text)}`, text: 'Попросити фільм' })));
    } catch (e) {
      if (my !== seq) return;
      status.textContent = '';
      results.replaceChildren(emptyState('Пошук зараз не працює', e.status === 503 ? 'Сервіс TMDB не відповідає. Спробуйте за кілька хвилин.' : 'Спробуйте ще раз трохи згодом.'));
    }
  };
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(search, 350); });
  q.value = (query.get('q') || '').slice(0, 80);
  if (q.value.trim().length >= 2) await search(); else results.append(home);
  root.append(attribution());
  return () => clearTimeout(t);
}

async function titlePage(root, kind, rawId) {
  if (!/^[1-9]\d{0,9}$/.test(String(rawId))) { root.append(emptyState('Такого фільму немає', '')); return undefined; }
  let d;
  try {
    d = await api(`/api/discover/title/${kind}/${rawId}`, { quiet: true });
  } catch (e) {
    root.append(emptyState(e.status === 404 ? 'Цієї назви немає' : 'Не вдалося відкрити',
      e.status === 404 ? 'Можливо, її прибрали, або вона недоступна в цьому акаунті.' : 'Спробуйте ще раз трохи згодом.',
      h('a', { class: 'btn btn-plain', href: '#/discover', text: 'До «Відкрити»' })));
    return undefined;
  }
  document.title = `${d.title} – FILMIX`;
  const tv = kind === 'tv';
  const facts = [
    ['Рік', d.year],
    tv ? ['Сезонів', d.seasons_count || null] : ['Тривалість', d.runtime_min ? formatRuntime(d.runtime_min) : null],
    ['Жанр', (d.genres || []).join(', ') || null],
    [(d.directors || []).length > 1 ? (tv ? 'Автори' : 'Режисери') : (tv ? 'Автор' : 'Режисер'), (d.directors || []).join(', ') || null],
    ['У ролях', (d.cast || []).join(', ') || null],
  ].filter(([, v]) => v);

  let act;
  if (d.in_library_id) {
    act = h('a', { class: 'btn btn-main', href: `#/title/${encodeURIComponent(d.in_library_id)}` }, icon('play'), 'Дивитися');
  } else {
    act = h('button', { class: 'btn btn-main', type: 'button' }, icon('ask'), 'Попросити фільм');
    const done = () => { act.disabled = true; act.replaceChildren(icon('check'), 'Ви вже попросили'); };
    if (d.requested) done();
    act.addEventListener('click', async () => {
      act.disabled = true;
      try {
        await api('/api/requests', { method: 'POST', body: { title: d.title.slice(0, 120), year: d.year || null, note: null, tmdb_id: d.tmdb_id, type: kind } });
        done();
        toast('Прохання надіслано. Відповідь з’явиться в «Попросити фільм».');
      } catch (e) {
        act.disabled = false;
        if (e.status !== 0) toast(e.code === 'limit' ? 'Забагато прохань за день. Спробуйте завтра.' : 'Не вдалося надіслати прохання.');
      }
    });
  }
  const trailerSrc = trailerEmbedUrl(d.trailer);
  const trailerBtn = trailerSrc ? h('button', { class: 'btn btn-plain', type: 'button' }, icon('film'), 'Трейлер') : null;
  trailerBtn?.addEventListener('click', () => openFrame({ src: trailerSrc, title: `Трейлер: ${d.title}`, opener: trailerBtn }));
  const back = h('a', { class: 'round', href: '#/discover', 'aria-label': 'Назад' }, icon('back'));
  back.addEventListener('click', (ev) => { ev.preventDefault(); goBack('#/discover'); });
  const sentence = plainFacts({ type: tv ? 'series' : 'movie', year: d.year, runtime_min: d.runtime_min, genres: d.genres, episodes_count: 0 });

  root.append(h('div', { class: 't-wrap' },
    h('div', { class: 't-back' }, d.backdrop ? h('img', { src: d.backdrop, alt: '' }) : null, h('div', { class: 't-top' }, back)),
    h('div', { class: 't-main' }, dPoster(d),
      h('div', null, h('h1', { text: d.title }),
        d.original_title && d.original_title !== d.title ? h('p', { class: 'orig', text: d.original_title }) : null,
        h('p', { class: 'score big' }, ratingEl(d.rating), ageEl(d.age_rating)))),
    h('div', { class: 't-body' },
      h('p', { class: 't-facts', text: sentence }),
      h('p', { class: 'muted', text: d.in_library_id ? 'Цей фільм уже є у FILMIX.' : 'Цього поки немає у FILMIX: його можна попросити додати.' }),
      h('div', { class: 't-act' }, act, trailerBtn),
      d.overview ? h('p', { class: 'ov', text: cleanOverview(d.overview) }) : null,
      facts.length ? h('dl', { class: 'facts-dl' }, facts.map(([k, v]) => [h('dt', { text: k }), h('dd', { text: String(v) })])) : null),
    attribution()));
  return () => closeFrame();
}
