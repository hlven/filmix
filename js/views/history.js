import { h, clear, icon, toast, confirmDialog, put } from '../dom.js';
import { api } from '../api.js';
import { getHistory, invalidateProgress } from '../store.js';
import { posterObj, emptyState, listTabs } from '../components.js';
import { canResume, progressFraction, plural } from '../util.js';
import { groupByDay, clockTime, playHref, episodeTextFromId, leftText } from '../logic.js';
import { groupHistory, delayedAction } from '../rules.js';
import { progressBar, mountBars } from '../progress.js';

const PAGE = 100;

export async function render(root) {
  document.title = 'Переглянуте – FILMIX';
  const page = h('div', { class: 'page' }, listTabs('history'), h('p', { class: 'lead', text: 'Бачите тільки ви.' }));
  const body = h('div');
  page.append(body);
  root.append(page);
  const first = await getHistory(true);
  let entries = first.items.slice();
  let total = first.total;

  const more = h('button', { class: 'btn btn-plain', type: 'button', text: 'Показати ще' });
  more.addEventListener('click', async () => {
    more.disabled = true;
    try {
      const r = await api(`/api/history?limit=${PAGE}&offset=${entries.length}`);
      entries = entries.concat(r.items || []);
      total = r.total;
      draw();
    } catch { toast('Не вдалося завантажити.'); }
    more.disabled = false;
  });
  const clearBtn = h('button', { class: 'btn btn-plain', type: 'button' }, icon('close'), h('span', { text: 'Очистити історію' }));
  clearBtn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Очистити історію?', text: 'Зникнуть усі записи і місця, де ви зупинились. Повернути їх не вийде.', ok: 'Очистити', cancel: 'Залишити', danger: true });
    if (!ok) return;
    try {
      await api('/api/history', { method: 'DELETE' });
      invalidateProgress();
      entries = []; total = 0;
      draw();
      toast('Історію очищено');
    } catch { toast('Не вдалося очистити історію.'); }
  });

  // «Прибрати» hides the row at once; the DELETE goes after 5 s unless «Повернути» (audit fix 13).
  const pending = new Set();
  function remove(e, li) {
    const next = li.nextElementSibling || li.previousElementSibling;
    entries = entries.filter((x) => x !== e);
    total = Math.max(0, total - 1);
    const job = delayedAction({
      ms: 5000,
      run: async ({ keepalive = false } = {}) => {
        pending.delete(job);
        try {
          await api(`/api/history/${encodeURIComponent(e.item_id)}${e.episode_id ? `?episode_id=${encodeURIComponent(e.episode_id)}` : ''}`, { method: 'DELETE', keepalive, quiet: keepalive });
          invalidateProgress();
        } catch {
          toast('Не вдалося прибрати. Запис повернувся.');
          restore();
        }
      },
    });
    pending.add(job);
    const restore = () => { if (!entries.includes(e)) { entries.push(e); entries.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))); total += 1; draw(); } };
    toast(`Прибрано: ${e.title}`, { action: { label: 'Повернути', run: () => { if (job.undo()) { pending.delete(job); restore(); } } } });
    const done = () => { draw(); (document.querySelector(`[data-k="${CSS.escape(keyOf(next?.__e))}"] .rm`) || document.querySelector('.h-item .rm') || clearBtn).focus?.({ preventScroll: true }); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return; }
    li.classList.add('gone');
    setTimeout(done, 200);
  }

  function acts(e) {
    return h('div', { class: 'h-acts' },
      canResume(e) ? h('a', { class: 'btn btn-main btn-sm', href: playHref(e.item_id, e.episode_id) }, icon('play'), 'Продовжити') : null,
      h('a', { class: 'btn btn-plain btn-sm', href: playHref(e.item_id, e.episode_id, true) }, icon('restart'), e.finished ? 'Дивитися ще раз' : 'З початку'));
  }

  function where(e) {
    return e.finished
      ? h('p', { class: 'where fin' }, icon('check'), 'Переглянуто')
      : [h('p', { class: 'where', text: leftText(Number(e.duration_s) - Number(e.position_s)) }),
        progressBar(progressFraction(e), { key: `${e.item_id}|${e.episode_id || ''}` })];
  }

  function row(e) {
    const label = episodeTextFromId(e.episode_id);
    const li = h('li', { class: 'h-item', 'data-k': keyOf(e) },
      posterObj(e),
      h('div', null,
        h('h3', null, h('a', { href: `#/title/${encodeURIComponent(e.item_id)}`, text: e.title })),
        e.episode_id ? h('p', { class: 'ep', text: `${label}${e.episode_title ? `. ${e.episode_title}` : ''}` }) : null,
        where(e),
        h('p', { class: 'when', text: clockTime(e.updated_at) })),
      h('button', { class: 'rm', type: 'button', 'aria-label': `Прибрати з історії: ${e.title}${label ? `, ${label}` : ''}`, title: 'Прибрати' }, icon('close')),
      acts(e));
    li.__e = e;
    li.querySelector('.rm').addEventListener('click', () => remove(e, li));
    return li;
  }

  /** A series watched that day: one card with its newest episode, the rest behind «Показати серії». */
  function seriesCard(card) {
    const e = card.latest;
    const n = card.entries.length;
    const inner = h('ul', { class: 'h-sub', hidden: true }, card.entries.map(row));
    const toggle = h('button', { class: 'btn btn-text', type: 'button', 'aria-expanded': 'false', text: 'Показати серії' });
    toggle.addEventListener('click', () => {
      inner.hidden = !inner.hidden;
      toggle.setAttribute('aria-expanded', String(!inner.hidden));
      toggle.textContent = inner.hidden ? 'Показати серії' : 'Сховати серії';
      if (!inner.hidden) mountBars(inner);
    });
    const label = episodeTextFromId(e.episode_id);
    return h('li', { class: 'h-item h-series', 'data-k': `${e.item_id}|*` },
      posterObj(e),
      h('div', null,
        h('h3', null, h('a', { href: `#/title/${encodeURIComponent(e.item_id)}`, text: e.title })),
        h('p', { class: 'ep', text: `${n} ${plural(n, ['серія', 'серії', 'серій'])} · остання: ${label}` }),
        where(e),
        h('p', { class: 'when', text: clockTime(e.updated_at) })),
      acts(e),
      h('div', { class: 'h-more' }, toggle, inner));
  }

  function draw() {
    clear(body);
    if (!entries.length) {
      body.append(emptyState('Тут поки порожньо', 'Тут буде все, що ви почали дивитися.',
        h('a', { class: 'btn btn-main', href: '#/catalog?type=movie', text: 'Дивитися фільми' })));
      return;
    }
    for (const g of groupByDay(entries)) {
      put(body, h('h2', { class: 'day', text: g.label }), h('ul', { class: 'h-list' }, groupHistory(g.items).map((c) => (c.kind === 'series' ? seriesCard(c) : row(c.latest)))));
    }
    put(body, entries.length < total ? h('p', { class: 'h-clear' }, more) : null, h('p', { class: 'h-clear' }, clearBtn));
    mountBars(body);
  }
  draw();
  // leaving the page sends the removals that are still waiting; closing the tab too (keepalive
  // lets the DELETE outlive the page, review Minor 7)
  const onHide = () => { for (const j of [...pending]) j.flush({ keepalive: true }); };
  addEventListener('pagehide', onHide);
  return () => { removeEventListener('pagehide', onHide); for (const j of [...pending]) j.flush(); };
}

const keyOf = (e) => (e ? `${e.item_id}|${e.episode_id || ''}` : '');
