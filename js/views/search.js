// One unified search (v2.4 «Кінозал»): library (title/actor/genre/«мультик» + wrong keyboard layout)
// merged seamlessly with online Ukrainian sources + optional Toloka 4K/torrents tab.
import { h, icon, clear, toast } from '../dom.js';
import { api, mediaToken, mediaUrl } from '../api.js';
import { getCatalog, discoverKnownOn, onlineKnownOn } from '../store.js';
import { posterItem, emptyState } from '../components.js';
import { oCard } from './online.js';
import { plural } from '../util.js';
import { searchLibrary, layoutSwap } from '../rules.js';
import { setHashSilently } from '../main.js';

export async function render(root, { query, me }) {
  document.title = 'Пошук – FILMIX';
  const kids = !!me?.user?.kids;
  const onlineOn = onlineKnownOn();
  const input = h('input', {
    id: 'q', type: 'search', autocomplete: 'off', enterkeyhint: 'search', spellcheck: 'false', maxlength: '100',
    placeholder: 'Наприклад: Дюна, Декстер, Шрек, Матриця…',
  });
  const status = h('p', { class: 'count', role: 'status', 'aria-live': 'polite' });
  const results = h('div', { class: 'sec' });
  root.append(
    h('div', { class: 'page' },
      h('h1', { text: 'Пошук' }),
      h('div', { class: 'field' },
        h('label', { for: 'q', text: 'Назва, актор або жанр' }),
        h('div', { class: 'field-box search-box' }, icon('search'), input))),
    status, results);

  await mediaToken().catch(() => null);
  const localItems = await getCatalog().catch(() => []);
  let timer = 0, seq = 0;

  async function run() {
    const q = input.value.trim();
    const my = ++seq;
    clear(results);
    if (!q) {
      status.textContent = '';
      if (localItems.length) {
        results.append(h('div', { class: 'sec-head' }, h('h2', { text: `У бібліотеці · ${localItems.length}` })),
          h('div', { class: 'grid', role: 'list' }, localItems.map((it) => { const a = posterItem(it); a.setAttribute('role', 'listitem'); return a; })));
      } else {
        results.append(h('p', { class: 'page muted', text: 'Почніть вводити назву фільму, серіалу чи мультфільму.' }));
      }
      return;
    }

    const { hits: localRaw, swapped: localSwapped } = searchLibrary(localItems, q);
    const localHits = localRaw.map((x) => ({ ...x, _local: true }));

    if (!onlineOn || q.length < 2) {
      drawCombined(q, localHits, [], [], localSwapped);
      return;
    }

    status.textContent = 'Шукаємо…';
    if (localHits.length) drawCombined(q, localHits, [], [], localSwapped);
    else results.append(h('p', { class: 'page muted', text: 'Шукаємо фільми та серіали…' }));

    try {
      let r = await api(`/api/online/search?q=${encodeURIComponent(q)}`, { quiet: true });
      if (my !== seq) return;
      let onlineHits = r.items || [];
      let torrents = kids ? [] : (r.torrents || []);
      let swappedUsed = localSwapped;
      // Retry with Ukrainian keyboard layout if user typed Latin by mistake and got 0 results
      if (!onlineHits.length && !torrents.length && /[a-z]/i.test(q)) {
        const sw = layoutSwap(q);
        if (sw && sw !== q) {
          const r2 = await api(`/api/online/search?q=${encodeURIComponent(sw)}`, { quiet: true }).catch(() => null);
          if (my !== seq) return;
          if (r2 && ((r2.items || []).length || (r2.torrents || []).length)) {
            onlineHits = r2.items || [];
            torrents = kids ? [] : (r2.torrents || []);
            swappedUsed = sw;
          }
        }
      }
      drawCombined(q, localHits, onlineHits, torrents, swappedUsed);
    } catch {
      if (my !== seq) return;
      drawCombined(q, localHits, [], [], localSwapped);
    }
  }

  function drawCombined(q, localHits, onlineHits, torrents, swapped) {
    const merged = [];
    const seen = new Set();
    for (const it of localHits) {
      const k = `${String(it.title || '').toLowerCase().trim()}:${it.year || ''}`;
      seen.add(k);
      merged.push(it);
    }
    for (const it of onlineHits) {
      const k = `${String(it.title || '').toLowerCase().trim()}:${it.year || ''}`;
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push(it);
    }

    clear(results);
    status.textContent = merged.length || torrents.length
      ? `Знайдено: ${merged.length} ${plural(merged.length, ['назву', 'назви', 'назв'])}${torrents.length ? ` · торрентів: ${torrents.length}` : ''}`
      : '';

    if (swapped) results.append(h('p', { class: 'page swap-note', text: `Показуємо знайдене за запитом «${swapped}»` }));

    if (!merged.length && !torrents.length) {
      const ask = `#/requests?title=${encodeURIComponent(q)}`;
      results.append(h('div', { class: 'page miss' },
        h('h2', { text: `Нічого не знайшли за «${q}»` }),
        kids
          ? h('p', { class: 'muted', text: 'У дитячому акаунті є тільки дитячі фільми.' })
          : h('div', { class: 'form-row' },
            h('a', { class: 'btn btn-main', href: ask, text: 'Попросити додати' }),
            discoverKnownOn() ? h('a', { class: 'btn btn-plain', href: `#/discover?q=${encodeURIComponent(q)}`, text: 'Шукати поза FILMIX' }) : null)));
      return;
    }

    const renderGrid = () => h('div', { class: 'grid', role: 'list' }, merged.map((it) => {
      if (it._local) {
        const a = posterItem(it);
        a.setAttribute('role', 'listitem');
        return a;
      }
      return oCard(it);
    }));

    if (!torrents.length) {
      results.append(renderGrid());
      return;
    }

    const tabMain = h('button', { class: 'chip', type: 'button', 'aria-pressed': 'true', text: `Дивитися онлайн (${merged.length})` });
    const tabTor = h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false', text: `Толока · 4K/торренти (${torrents.length})` });
    const pane = h('div');

    const showMain = () => {
      tabMain.setAttribute('aria-pressed', 'true');
      tabTor.setAttribute('aria-pressed', 'false');
      pane.replaceChildren(merged.length ? renderGrid() : emptyState('Онлайн-версію не знайдено', 'Перевірте вкладку «Толока».'));
    };

    const showTor = () => {
      tabMain.setAttribute('aria-pressed', 'false');
      tabTor.setAttribute('aria-pressed', 'true');
      const list = h('ul', { class: 'tor-list' }, torrents.map((t) => {
        const acts = [];
        if (t.can_download_torrent) {
          acts.push(h('a', {
            class: 'btn btn-main btn-sm',
            href: mediaUrl(`/api/online/toloka/${encodeURIComponent(t.id)}/torrent`),
            download: `toloka-${t.id}.torrent`,
          }, icon('download'), '.torrent'));
        }
        acts.push(h('button', {
          class: 'btn btn-plain btn-sm', type: 'button',
          onclick: async () => {
            try { await navigator.clipboard.writeText(t.link); toast('Посилання скопійовано'); }
            catch { toast(t.link); }
          },
        }, icon('copy'), 'Посилання'));
        return h('li', { class: 'tor-item' },
          h('div', { class: 'tor-main' },
            h('strong', { text: t.title }),
            h('p', { class: 'muted', text: `${t.quality} · ${t.size || '—'} · сідів: ${t.seeders} · ${t.forum}` })),
          h('div', { class: 'tor-acts' }, acts));
      }));
      pane.replaceChildren(h('div', { class: 'page' }, list));
    };

    tabMain.addEventListener('click', showMain);
    tabTor.addEventListener('click', showTor);
    results.append(h('div', { class: 'page on-tabs' }, tabMain, tabTor), pane);
    if (merged.length) showMain();
    else showTor();
  }

  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { clearTimeout(timer); run(); } });
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const q = input.value.trim();
      setHashSilently(q ? `#/search?q=${encodeURIComponent(q)}` : '#/search');
      run();
    }, 450);
  });
  input.value = (query.get('q') || '').slice(0, 100);
  await run();
  input.focus();
  return () => clearTimeout(timer);
}
