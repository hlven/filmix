// Unified v2.4 «Кінозал» Catalog: merges local library + paginated /api/online/catalog seamlessly.
import { h, clear } from '../dom.js';
import { api, mediaToken } from '../api.js';
import { getCatalog, getContinue, getHistory, onlineKnownOn } from '../store.js';
import { posterItem, emptyState } from '../components.js';
import { oCard } from './online.js';
import { field } from '../forms.js';
import { plural } from '../util.js';
import { parseCatalogQuery, catalogHash, filterCatalog } from '../logic.js';
import { genreChips } from '../rules.js';
import { setHashSilently } from '../main.js';

const TYPES = [['', 'Усе'], ['movie', 'Фільми'], ['series', 'Серіали'], ['kids', 'Мультфільми']];
const SORTS = [['new', 'Нові спершу'], ['rating', 'За рейтингом'], ['year', 'За роком'], ['az', 'За назвою, А–Я']];
const TITLES = { movie: 'Фільми', series: 'Серіали', kids: 'Мультфільми', '': 'Каталог' };

export async function render(root, { query, me }) {
  const state = parseCatalogQuery(query);
  if (query.get('sort') === 'rating') state.sort = 'rating';
  if (me?.user?.kids) state.type = 'kids';

  const h1 = h('h1');
  const syncTitle = () => {
    const heading = state.genre === 'Анімація' && !state.type ? 'Мультфільми' : (TITLES[state.type] ?? 'Каталог');
    h1.textContent = heading;
    document.title = `${heading} – FILMIX`;
  };
  syncTitle();
  root.append(h('div', { class: 'page wide' }, h1));

  const onlineOn = onlineKnownOn();
  await mediaToken().catch(() => null);
  const [localItems, cont, hist] = await Promise.all([
    getCatalog().catch(() => []),
    getContinue().catch(() => []),
    getHistory().catch(() => ({ items: [] })),
  ]);
  const rowsFor = (id) => {
    const r = [...cont.filter((c) => c.item_id === id), ...hist.items.filter((x) => x.item_id === id)];
    return r.length ? r : null;
  };

  const typeChips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Розділ' });
  const genreRow = h('div', { class: 'chips', role: 'group', 'aria-label': 'Жанр' });
  const sort = h('select', { name: 'sort' }, SORTS.map(([v, t]) => h('option', { value: v, text: t })));
  const count = h('p', { class: 'count', role: 'status', 'aria-live': 'polite' });
  const results = h('div');
  const moreWrap = h('div', { class: 'cat-more' });
  const reset = h('button', { class: 'btn btn-plain', type: 'button', text: 'Скинути фільтри' });

  root.append(
    h('div', { class: 'filters' },
      typeChips,
      genreRow,
      h('div', { class: 'selects' }, field('c-sort', 'Порядок', sort, { select: true }))),
    count, results, moreWrap);

  let onlineItems = [];
  let onlinePage = 0;
  let onlineHasMore = false;
  let onlineKindLoaded = null;
  let loading = false;
  let seq = 0;

  function mergedAll() {
    const out = [];
    const seen = new Set();
    for (const it of localItems) {
      const k = `${String(it.title || '').toLowerCase().trim()}:${it.year || ''}`;
      seen.add(k);
      out.push({ ...it, _local: true });
    }
    for (const it of onlineItems) {
      const k = `${String(it.title || '').toLowerCase().trim()}:${it.year || ''}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(it);
    }
    return out;
  }

  function filterAndSort(all) {
    let list;
    if (onlineOn) {
      list = all.filter((it) => {
        if (state.type === 'movie' && it.type !== 'movie') return false;
        if (state.type === 'series' && it.type !== 'series') return false;
        if (state.type === 'kids' && !it.kids && it.type !== 'cartoon') return false;
        if (state.genre && !(it.genres || []).includes(state.genre)) return false;
        return true;
      });
      if (state.sort === 'az') list.sort((a, b) => String(a.title).localeCompare(String(b.title), 'uk'));
      else if (state.sort === 'year') list.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0) || String(a.title).localeCompare(String(b.title), 'uk'));
      else if (state.sort === 'rating') list.sort((a, b) => (Number(b.rating?.value) || 0) - (Number(a.rating?.value) || 0) || (Number(b.year) || 0) - (Number(a.year) || 0));
    } else {
      const baseState = { ...state, sort: state.sort === 'rating' ? 'new' : state.sort };
      list = filterCatalog(all, baseState);
      if (state.sort === 'rating') list.sort((a, b) => (Number(b.rating?.value) || 0) - (Number(a.rating?.value) || 0));
    }
    return list;
  }

  function draw() {
    syncTitle();
    const allowedTypes = me?.user?.kids ? [['kids', 'Мультфільми']] : TYPES;
    typeChips.replaceChildren(...allowedTypes.map(([v, t]) => h('button', {
      class: 'chip', type: 'button', 'aria-pressed': String(state.type === v), text: t,
      onclick: () => {
        if (state.type === v) return;
        state.type = v;
        state.genre = '';
        apply(true);
      },
    })));
    sort.value = state.sort;

    const all = mergedAll();
    const genres = genreChips(all, 2);
    if (state.genre && !genres.includes(state.genre)) genres.unshift(state.genre);
    genreRow.hidden = !genres.length;
    if (genres.length) {
      genreRow.replaceChildren(...[['', 'Усі жанри'], ...genres.map((g) => [g, g])].map(([v, t]) => h('button', {
        class: 'chip', type: 'button', 'aria-pressed': String(state.genre === v), text: t,
        onclick: () => { state.genre = v; apply(false); },
      })));
    }

    const list = filterAndSort(all);
    const n = list.length;

    if (loading && !n) {
      count.textContent = 'Завантажуємо…';
      clear(results);
      clear(moreWrap);
      return;
    }

    count.textContent = n ? `${n} ${plural(n, ['назва', 'назви', 'назв'])}` : '';
    clear(results);
    clear(moreWrap);
    if (!n) {
      results.append(emptyState('Нічого не знайшли', 'Спробуйте інший розділ або жанр.', reset));
    } else {
      results.append(h('div', { class: 'grid', role: 'list' }, list.map((it) => {
        if (it._local) {
          const a = posterItem(it, rowsFor(it.id));
          a.setAttribute('role', 'listitem');
          return a;
        }
        return oCard(it);
      })));
    }
    if (onlineOn && onlineHasMore) {
      moreWrap.append(h('button', {
        class: 'btn btn-plain', type: 'button', disabled: loading,
        text: loading ? 'Завантажуємо ще…' : 'Показати ще',
        onclick: () => loadOnlinePage(onlinePage + 1),
      }));
    }
  }

  async function loadOnlinePage(pageNum, resetList = false) {
    if (!onlineOn) return;
    const my = ++seq;
    loading = true;
    if (resetList) {
      onlineItems = [];
      onlinePage = 0;
      onlineHasMore = false;
    }
    draw();
    try {
      const r = await api(`/api/online/catalog?type=${encodeURIComponent(state.type || '')}&page=${pageNum}`, { quiet: true });
      if (my !== seq) return;
      const seen = new Set(onlineItems.map((x) => `${x.provider}:${x.id}`));
      for (const it of r.items || []) {
        const k = `${it.provider}:${it.id}`;
        if (!seen.has(k)) { seen.add(k); onlineItems.push(it); }
      }
      onlinePage = r.page || pageNum;
      onlineHasMore = !!r.has_more;
      onlineKindLoaded = state.type;
    } catch {
      if (my !== seq) return;
      onlineHasMore = false;
    } finally {
      if (my === seq) {
        loading = false;
        draw();
      }
    }
  }

  const apply = (refetch = false) => {
    const hashBase = catalogHash({ ...state, sort: state.sort === 'rating' ? 'new' : state.sort });
    const fullHash = state.sort === 'rating' ? `${hashBase}${hashBase.includes('?') ? '&' : '?'}sort=rating` : hashBase;
    setHashSilently(fullHash);
    if (onlineOn && (refetch || onlineKindLoaded !== state.type)) loadOnlinePage(1, true);
    else draw();
  };

  sort.addEventListener('change', () => { state.sort = sort.value; apply(false); });
  reset.addEventListener('click', () => {
    Object.assign(state, parseCatalogQuery(''));
    if (me?.user?.kids) state.type = 'kids';
    apply(true);
  });

  if (onlineOn) await loadOnlinePage(1, true);
  else draw();
}
