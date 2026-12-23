import { h, clear, icon, toast, confirmDialog, put } from '../dom.js';
import { api } from '../api.js';
import { getHistory, invalidateProgress } from '../store.js';
import { posterObj, emptyState } from '../components.js';
import { canResume, formatTime, progressFraction } from '../util.js';
import { groupByDay, clockTime, playHref, episodeTextFromId } from '../logic.js';
import { stitch, mountStitches } from '../stitch.js';

const PAGE = 100;

export async function render(root) {
  document.title = 'Історія – FILMIX';
  const page = h('div', { class: 'page' }, h('h1', { text: 'Історія' }), h('p', { class: 'lead', text: 'Її бачите тільки ви.' }));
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

  async function remove(e, li) {
    try {
      await api(`/api/history/${encodeURIComponent(e.item_id)}${e.episode_id ? `?episode_id=${encodeURIComponent(e.episode_id)}` : ''}`, { method: 'DELETE' });
    } catch { toast('Не вдалося прибрати.'); return; }
    invalidateProgress();
    entries = entries.filter((x) => x !== e);
    total = Math.max(0, total - 1);
    toast(`Прибрано: ${e.title}`);
    const next = li.nextElementSibling || li.previousElementSibling;
    const done = () => { draw(); (document.querySelector(`[data-k="${CSS.escape(keyOf(next?.__e))}"] .rm`) || document.querySelector('.h-item .rm') || clearBtn).focus?.({ preventScroll: true }); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return; }
    li.classList.add('gone');
    setTimeout(done, 200);
  }

  function row(e) {
    const label = episodeTextFromId(e.episode_id);
    const resumable = canResume(e);
    const li = h('li', { class: 'h-item', 'data-k': keyOf(e) },
      posterObj(e),
      h('div', null,
        h('h3', null, h('a', { href: `#/title/${encodeURIComponent(e.item_id)}`, text: e.title })),
        e.episode_id ? h('p', { class: 'ep', text: `${label}${e.episode_title ? `. ${e.episode_title}` : ''}` }) : null,
        e.finished
          ? h('p', { class: 'where fin' }, icon('check'), 'Переглянуто')
          : [h('p', { class: 'where', text: `Зупинились на ${formatTime(e.position_s)} з ${formatTime(e.duration_s)}` }),
            stitch(progressFraction(e), { key: `${e.item_id}|${e.episode_id || ''}` })],
        h('p', { class: 'when', text: `о ${clockTime(e.updated_at)}` })),
      h('button', { class: 'rm', type: 'button', 'aria-label': `Прибрати з історії: ${e.title}${label ? `, ${label}` : ''}`, title: 'Прибрати' }, icon('close')),
      h('div', { class: 'h-acts' },
        resumable
          ? h('a', { class: 'btn btn-main btn-sm', href: playHref(e.item_id, e.episode_id) }, icon('play'), 'Продовжити')
          : null,
        h('a', { class: 'btn btn-plain btn-sm', href: playHref(e.item_id, e.episode_id, true) }, icon('restart'), e.finished ? 'Дивитися ще раз' : 'З початку')));
    li.__e = e;
    li.querySelector('.rm').addEventListener('click', () => remove(e, li));
    return li;
  }

  function draw() {
    clear(body);
    if (!entries.length) {
      body.append(emptyState('Історія порожня', 'Тут з’являться фільми і серії, які ви почнете дивитися, з місцем, де ви зупинились.',
        h('a', { class: 'btn btn-main', href: '#/catalog', text: 'Відкрити каталог' })));
      return;
    }
    for (const g of groupByDay(entries)) {
      put(body, h('h2', { class: 'day', text: g.label }), h('ul', { class: 'h-list' }, g.items.map(row)));
    }
    put(body, entries.length < total ? h('p', { class: 'h-clear' }, more) : null, h('p', { class: 'h-clear' }, clearBtn));
    mountStitches(body);
  }
  draw();
}

const keyOf = (e) => (e ? `${e.item_id}|${e.episode_id || ''}` : '');
