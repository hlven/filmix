import { h, clear, icon, put, toast, img, fadeIn } from '../dom.js';
import { api, mediaUrl, hasDevice, storage } from '../api.js';
import { getCatalog, getContinue, getWatchlist, getHistory, getMe, setInWatchlist, invalidateProgress, onlineKnownOn, getOnlineHome } from '../store.js';
import { contRow, shelf, posterGrid, emptyState, skeletonHome, stillImg, metaLine } from '../components.js';
import { oShelf, onlineHref, resolveImg } from './online.js';
import { resumeAction, cleanOverview } from '../logic.js';
import { homeShelves, continueRows, pinNudge, requestNoticeKind } from '../rules.js';
import { pickerAccounts } from '../device.js';
import { mountBars } from '../progress.js';
import { pushIn, isReduced, tokens } from '../motion.js';
import { openSheet } from '../sheet.js';

let seenHome = false;
const K_NUDGE = 'fx_pin_nudge_';

export async function render(root, { me }) {
  document.title = 'FILMIX';
  const page = h('div', { class: 'home' }, skeletonHome());
  root.append(page);

  const onlineOn = onlineKnownOn();
  const [items, contAll, watch, hist, fresh, reqs, onlineHome] = await Promise.all([
    getCatalog().catch(() => []),
    getContinue().catch(() => []),
    getWatchlist().catch(() => []),
    getHistory().catch(() => ({ items: [] })),
    getMe(true).catch(() => me),
    api('/api/requests', { quiet: true }).then((r) => r.items || []).catch(() => []),
    onlineOn ? getOnlineHome().catch(() => null) : Promise.resolve(null),
  ]);
  me = fresh || me;
  const user = me?.user;
  clear(page);

  const byId = new Map(items.map((i) => [i.id, i]));
  const cont = continueRows(contAll);
  const rowsByItem = new Map();
  for (const c of cont) rowsByItem.set(c.item_id, [c]);
  for (const r of hist.items) { if (!rowsByItem.has(r.item_id)) rowsByItem.set(r.item_id, []); rowsByItem.get(r.item_id).push(r); }
  const rowsFor = (id) => rowsByItem.get(id) || null;
  const animate = !seenHome;
  seenHome = true;

  // Unified v2.4 «Кінозал» Home with online sources + local continue/watchlist/library
  if (onlineOn) {
    const oRows = onlineHome?.rows || [];
    const oHero = onlineHome?.hero || [];
    const heroCtl = oHero.length ? onlineHero(oHero) : null;
    document.body.classList.toggle('over', !!heroCtl);
    page.classList.toggle('no-hero', !heroCtl);

    if (!oRows.length && !items.length) {
      document.body.classList.remove('over');
      page.append(emptyState('Каталог завантажується',
        'Зачекайте кілька секунд і натисніть «Оновити».',
        h('button', {
          class: 'btn btn-main', type: 'button', text: 'Оновити',
          onclick: async () => {
            clear(page).append(skeletonHome());
            await getOnlineHome(true).catch(() => null);
            clear(page);
            render(root, { me });
          },
        })));
      return undefined;
    }

    const contEl = contRow(cont, { animate });
    if (contEl) wireContinue(contEl, cont);

    put(page,
      user?.kids ? null : h('nav', { class: 'home-chips', 'aria-label': 'Що дивитися' },
        h('a', { href: '#/catalog?type=movie', text: 'Фільми' }),
        h('a', { href: '#/catalog?type=series', text: 'Серіали' }),
        h('a', { href: '#/catalog?type=kids', text: 'Мультфільми' })),
      heroCtl?.el,
      contEl,
      requestNotice(reqs, byId, me),
      shelf('Мій список', watch, { more: '#/list', rowsFor }),
      oRows.map((r) => oShelf(r.title, r.items, { more: r.more })),
      items.length ? shelf('У бібліотеці на сервері', items.slice(0, 16), { more: '#/catalog', rowsFor }) : null);
    mountBars(page);
    nudgeCard(user).then((card) => { if (card && page.isConnected) (contEl || heroCtl?.el || page.firstChild)?.after(card); });
    return () => heroCtl?.stop();
  }

  // Pure local-library mode
  if (!items.length) {
    document.body.classList.remove('over');
    page.append(user?.kids
      ? emptyState('Тут поки немає мультфільмів', 'Попросіть дорослих додати.')
      : emptyState('Тут поки порожньо',
        user?.is_admin ? 'Покладіть файли в D:\\FILMIX\\inbox і двічі клацніть «Додати фільми.cmd».' : 'Фільми з’являться тут, щойно їх додадуть. Можна попросити додати фільм.',
        h('a', { class: 'btn btn-main', href: '#/requests', text: 'Попросити фільм' })));
    return undefined;
  }

  const lead = cont[0] && byId.get(cont[0].item_id);
  const withBack = items.filter((i) => i.backdrop);
  let heroItems = [lead, ...withBack.filter((i) => i !== lead)].filter(Boolean).slice(0, 4);
  if (!withBack.length) heroItems = [lead, ...items.filter((i) => i.poster && i !== lead)].filter(Boolean).slice(0, 4);
  const inList = new Set(watch.map((w) => w.id));
  const heroCtl = heroItems.length ? hero(heroItems, rowsFor, inList) : null;
  document.body.classList.toggle('over', !!heroCtl);
  page.classList.toggle('no-hero', !heroCtl);

  const shelves = homeShelves(items, { kids: !!user?.kids }).map((s) => (s.grid
    ? h('section', { class: 'sec', 'aria-labelledby': 'h-all' }, h('div', { class: 'sec-head' }, h('h2', { id: 'h-all', text: `${s.title} · ${s.items.length}` })), posterGrid(s.items, rowsFor))
    : shelf(s.title, s.items, { more: s.more, rowsFor })));

  const contEl = contRow(cont, { animate });
  if (contEl) wireContinue(contEl, cont);
  put(page,
    user?.kids ? null : h('nav', { class: 'home-chips', 'aria-label': 'Що дивитися' },
      h('a', { href: '#/catalog?type=movie', text: 'Фільми' }), h('a', { href: '#/catalog?type=series', text: 'Серіали' }),
      h('a', { href: '#/catalog?type=kids', text: 'Мультфільми' })),
    heroCtl?.el,
    contEl,
    requestNotice(reqs, byId, me),
    shelf('Мій список', watch, { more: '#/list', rowsFor }),
    shelves);
  mountBars(page);
  nudgeCard(user).then((card) => { if (card && page.isConnected) (contEl || heroCtl?.el || page.firstChild)?.after(card); });
  return () => heroCtl?.stop();
}

/** v2.4 review M-3 fixed: clicking «Дивитися» or «Сховати» marks the reply seen so the banner clears. */
function requestNotice(reqs, byId, me) {
  const kind = requestNoticeKind(reqs, me?.requests_unread ?? me?.user?.requests_unread);
  if (!kind) return null;
  const count = kind.count;
  const added = kind.kind === 'added' ? kind.req : null;
  if (added) {
    const it = byId.get(added.item_id);
    const seen = () => api('/api/requests/seen', { method: 'POST', quiet: true }).catch(() => {});
    const card = h('div', { class: 'notice notice-added' },
      it ? h('span', { class: 'notice-poster', 'aria-hidden': 'true' }, img(mediaUrl(it.poster), '', '', () => null)) : null,
      h('p', { text: `Додали «${it?.title || added.title}», як ви просили` }),
      h('div', { class: 'notice-acts' },
        h('a', { class: 'btn btn-main btn-sm', href: `#/title/${encodeURIComponent(added.item_id)}`, onclick: seen }, icon('play'), 'Дивитися'),
        h('button', { class: 'btn btn-plain btn-sm', type: 'button', text: 'Сховати', 'aria-label': 'Сховати повідомлення', onclick: () => { seen(); hideNotice(card); } })));
    return card;
  }
  return h('a', { class: 'notice', href: '#/requests' }, icon('bell'),
    h('span', { text: count === 1 ? 'Є відповідь на ваше прохання.' : `Нових відповідей на прохання: ${count}` }),
    h('span', { class: 'notice-go', text: 'Переглянути' }));
}

function hideNotice(card) {
  const t = tokens();
  const next = card.nextElementSibling;
  const done = () => { card.remove(); next?.querySelector?.('a, button')?.focus({ preventScroll: true }); };
  if (!card.animate) { done(); return; }
  const cs = getComputedStyle(card);
  const from = { opacity: 1, height: `${card.offsetHeight}px`, marginTop: cs.marginTop, marginBottom: cs.marginBottom, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom };
  const frames = t.reduced
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [from, { opacity: 0, height: '0px', marginTop: '0px', marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px' }];
  card.style.overflow = 'hidden';
  card.animate(frames, { duration: t.reduced ? 120 : 220, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards' }).finished.catch(() => {}).then(done);
}

async function nudgeCard(user) {
  if (!user || !hasDevice()) return null;
  const key = K_NUDGE + user.id;
  if (!pinNudge({ user, accounts: [{ kids: true }], dismissed: storage.getItem(key) === '1' })) return null;
  const accounts = await pickerAccounts().catch(() => []);
  if (!pinNudge({ user, accounts, dismissed: storage.getItem(key) === '1' })) return null;
  const card = h('div', { class: 'notice notice-pin' }, icon('key'),
    h('p', { text: 'На цьому пристрої є дитячий акаунт. Задайте PIN, щоб дитина не зайшла у ваш.' }),
    h('div', { class: 'notice-acts' },
      h('a', { class: 'btn btn-main btn-sm', href: '#/me', text: 'Задати PIN' }),
      h('button', { class: 'btn btn-plain btn-sm', type: 'button', text: 'Не треба', onclick: () => { storage.setItem(key, '1'); card.remove(); } })));
  return card;
}

function wireContinue(sec, entries) {
  const row = sec.querySelector('.cont-row');
  [...row.children].forEach((card, k) => {
    const e = entries[k];
    const more = h('button', { class: 'cont-more', type: 'button', 'aria-haspopup': 'dialog', 'aria-label': `Більше: ${e.title}` }, icon('more'));
    card.append(more);
    const open = () => menu(e, card, more);
    more.addEventListener('click', open);
    let t = 0;
    const a = card.querySelector('a.card');
    a.addEventListener('pointerdown', (ev) => { if (ev.pointerType !== 'mouse') t = setTimeout(() => { t = -1; open(); }, 500); });
    const cancel = () => { if (t > 0) clearTimeout(t); };
    a.addEventListener('pointerup', cancel); a.addEventListener('pointercancel', cancel); a.addEventListener('pointermove', (ev) => { if (Math.abs(ev.movementY) + Math.abs(ev.movementX) > 6) cancel(); });
    a.addEventListener('click', (ev) => { if (t === -1) { ev.preventDefault(); t = 0; } });
    a.addEventListener('contextmenu', (ev) => { if (t === -1) ev.preventDefault(); });
  });

  function menu(e, card, opener) {
    const rm = h('button', { class: 'menu-item', type: 'button' }, icon('close'), h('span', { text: 'Прибрати з «Продовжити»' }));
    const sheet = openSheet({
      label: e.title, cls: 'menu-sheet', anchor: opener,
      content: [h('div', { class: 'menu-head' }, h('b', { text: e.title })), rm,
        h('a', { class: 'menu-item', href: `#/title/${encodeURIComponent(e.item_id)}` }, icon('film'), h('span', { text: e.type === 'series' ? 'Про серіал' : 'Про фільм' }))],
    });
    rm.addEventListener('click', () => { sheet.close('remove'); remove(e, card); });
    rm.focus();
  }

  async function remove(e, card) {
    try { await api('/api/continue/hide', { method: 'POST', body: { item_id: e.item_id } }); } catch (err) {
      if (err.status !== 0) toast('Не вдалося прибрати. Спробуйте ще раз.');
      return;
    }
    invalidateProgress();
    const next = card.nextElementSibling;
    const parent = card.parentElement;
    await collapse(card);
    toast(`Прибрано: ${e.title}`, {
      action: {
        label: 'Повернути',
        run: async () => {
          try { await api('/api/continue/unhide', { method: 'POST', body: { item_id: e.item_id } }); } catch { return; }
          invalidateProgress();
          card.style.opacity = ''; card.style.transform = '';
          if (next?.isConnected) parent.insertBefore(card, next); else parent.append(card);
          card.animate?.([{ opacity: 0, transform: 'scale(.92)' }, { opacity: 1, transform: 'none' }], { duration: tokens().reduced ? 120 : 240, easing: 'cubic-bezier(.22, 1, .36, 1)' });
          sec.hidden = false;
        },
      },
    });
    if (!parent.children.length) sec.hidden = true;
  }
}

async function collapse(card) {
  const t = tokens();
  const after = [];
  for (let n = card.nextElementSibling; n; n = n.nextElementSibling) after.push(n);
  if (card.animate && !t.reduced) await card.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.9)' }], { duration: 160, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {});
  const before = after.map((n) => n.getBoundingClientRect().left);
  card.remove();
  card.getAnimations?.().forEach((a) => a.cancel());
  if (t.reduced) return;
  after.forEach((n, i) => {
    const dx = before[i] - n.getBoundingClientRect().left;
    if (dx) n.animate?.([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  });
}

// v2.4 full-bleed Hero for unified online items
function onlineHero(list) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let i = 0, paused = isReduced(), hold = false, inView = true;
  const slides = list.map((it, k) => {
    const backSrc = resolveImg(it.backdrop);
    const postSrc = resolveImg(it.poster);
    return h('div', { class: `slide${k === 0 ? ' on' : ''}${backSrc ? '' : ' poster-slide'}`, 'aria-hidden': 'true' },
      backSrc
        ? fadeIn(h('img', { src: backSrc, alt: '', loading: k === 0 ? 'eager' : 'lazy', decoding: 'async' }))
        : (postSrc ? [
          fadeIn(h('img', { src: postSrc, alt: '', class: 'slide-blur', loading: k === 0 ? 'eager' : 'lazy', decoding: 'async' })),
          fadeIn(h('img', { src: postSrc, alt: '', class: 'slide-poster', loading: k === 0 ? 'eager' : 'lazy', decoding: 'async' })),
        ] : null));
  });
  const title = h('h2', { class: 'hero-t', id: 'hero-t' });
  const meta = h('div', { class: 'hero-meta' });
  const ov = h('p', { class: 'ov' });
  const said = h('p', { class: 'vh', role: 'status', 'aria-live': 'polite' });
  const play = h('a', { class: 'btn btn-main btn-lg' });
  const segs = list.map((it, k) => h('button', { type: 'button', class: 'seg', 'aria-label': `Показати: ${it.title}`, onclick: () => { show(k); setPaused(true); said.textContent = it.title; } }, h('span', { class: 'seg-bar' }, h('i'))));
  const pp = h('button', { type: 'button', class: 'pp' });
  const body = h('div', { class: 'hero-body' }, title, meta, ov, said, h('div', { class: 'hero-act' }, play));
  const ind = list.length > 1 ? h('div', { class: 'hero-ind' }, h('div', { class: 'segs' }, segs), isReduced() ? null : pp) : null;
  const el = h('section', { class: 'hero', 'aria-roledescription': 'карусель', 'aria-label': 'Що подивитися' }, slides, h('div', { class: 'hero-scrim', 'aria-hidden': 'true' }), body, ind);

  const pushes = [];
  const running = () => !paused && !hold && inView && !document.hidden;
  const sync = () => el.classList.toggle('held', !running());
  function show(n) {
    const was = i;
    i = (n + list.length) % list.length;
    const it = list[i];
    slides.forEach((s, k) => s.classList.toggle('on', k === i));
    if (was !== i) pushes[was]?.pause();
    pushes[i]?.cancel();
    if (it.backdrop) pushes[i] = pushIn(slides[i].querySelector('img'));
    segs.forEach((d, k) => { d.setAttribute('aria-current', String(k === i)); d.classList.remove('on'); });
    void segs[i]?.offsetWidth;
    segs[i]?.classList.add('on');
    title.textContent = it.title;
    title.classList.toggle('long', it.title.length > 28);
    title.title = it.title;
    put(clear(meta), metaLine({ ...it, age_rating: null }, 'meta'));
    ov.textContent = it.overview || '';
    ov.hidden = !ov.textContent;
    put(clear(play), icon('play'), h('span', { text: 'Дивитися' }));
    play.href = onlineHref(it);
  }
  function setPaused(p) {
    paused = p;
    pp.replaceChildren(icon(p ? 'play' : 'pause'));
    pp.setAttribute('aria-label', p ? 'Продовжити показ' : 'Зупинити показ');
    sync();
  }
  segs.forEach((s, k) => s.querySelector('i').addEventListener('animationend', () => { if (k === i && running()) show(i + 1); }));
  pp.addEventListener('click', () => setPaused(!paused));
  el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hold = true; sync(); } });
  el.addEventListener('pointerleave', () => { hold = false; sync(); });
  el.addEventListener('focusin', () => { hold = true; sync(); });
  el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget)) { hold = false; sync(); } });
  const onVis = () => sync();
  document.addEventListener('visibilitychange', onVis);
  const onReduce = () => { if (reduce.matches) setPaused(true); };
  reduce.addEventListener('change', onReduce);
  const io = new IntersectionObserver((es) => { inView = es[es.length - 1].isIntersecting; sync(); }, { threshold: 0.35 });
  io.observe(el);
  show(0);
  setPaused(paused);
  return {
    el,
    stop: () => {
      io.disconnect(); reduce.removeEventListener('change', onReduce); document.removeEventListener('visibilitychange', onVis);
      pushes.forEach((a) => a?.cancel());
    },
  };
}

function hero(list, rowsFor, inList) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let i = 0, paused = isReduced(), hold = false, inView = true;
  const slides = list.map((it, k) => h('div', { class: `slide${k === 0 ? ' on' : ''}${it.backdrop ? '' : ' poster-slide'}`, 'aria-hidden': 'true' },
    it.backdrop ? stillImg(it, k === 0) : [
      img(mediaUrl(it.poster), '', 'slide-blur', () => null, k === 0),
      img(mediaUrl(it.poster), '', 'slide-poster', () => null, k === 0)]));
  const title = h('h2', { class: 'hero-t', id: 'hero-t' });
  const meta = h('div', { class: 'hero-meta' });
  const ov = h('p', { class: 'ov' });
  const said = h('p', { class: 'vh', role: 'status', 'aria-live': 'polite' });
  const play = h('a', { class: 'btn btn-main btn-lg' });
  const more = h('a', { class: 'btn btn-plain btn-lg' });
  const listBtn = h('button', { class: 'btn btn-plain btn-lg list-btn', type: 'button' });
  const segs = list.map((it, k) => h('button', { type: 'button', class: 'seg', 'aria-label': `Показати: ${it.title}`, onclick: () => { show(k); setPaused(true); said.textContent = it.title; } }, h('span', { class: 'seg-bar' }, h('i'))));
  const pp = h('button', { type: 'button', class: 'pp' });
  const body = h('div', { class: 'hero-body' }, title, meta, ov, said,
    h('div', { class: 'hero-act' }, play, more, listBtn));
  const ind = list.length > 1 ? h('div', { class: 'hero-ind' }, h('div', { class: 'segs' }, segs), isReduced() ? null : pp) : null;
  const el = h('section', { class: 'hero', 'aria-roledescription': 'карусель', 'aria-label': 'Що подивитися' }, slides, h('div', { class: 'hero-scrim', 'aria-hidden': 'true' }), body, ind);

  const drawList = (it) => {
    const on = inList.has(it.id);
    listBtn.setAttribute('aria-pressed', String(on));
    put(clear(listBtn), icon(on ? 'check' : 'plus'), h('span', { text: on ? 'У моєму списку' : 'Мій список' }));
  };
  listBtn.addEventListener('click', async () => {
    const it = list[i];
    const want = !inList.has(it.id);
    if (want) inList.add(it.id); else inList.delete(it.id);
    drawList(it);
    try {
      await setInWatchlist(it, want);
      toast(want ? 'Додано до списку' : 'Прибрано зі списку');
    } catch (e) {
      if (want) inList.delete(it.id); else inList.add(it.id);
      if (list[i] === it) drawList(it);
      if (e.status !== 0) toast(e.code === 'limit' ? 'У списку вже 500 назв. Приберіть щось зі списку.' : 'Не вдалося змінити список.');
    }
  });

  const pushes = [];
  const running = () => !paused && !hold && inView && !document.hidden;
  const sync = () => el.classList.toggle('held', !running());
  function show(n) {
    const was = i;
    i = (n + list.length) % list.length;
    const it = list[i];
    slides.forEach((s, k) => s.classList.toggle('on', k === i));
    if (was !== i) pushes[was]?.pause();
    pushes[i]?.cancel();
    pushes[i] = pushIn(slides[i].querySelector('img'));
    segs.forEach((d, k) => { d.setAttribute('aria-current', String(k === i)); d.classList.remove('on'); });
    void segs[i]?.offsetWidth;
    segs[i]?.classList.add('on');
    title.textContent = it.title;
    title.classList.toggle('long', it.title.length > 28);
    title.title = it.title;
    put(clear(meta), metaLine(it, 'meta'));
    ov.textContent = cleanOverview(it.overview);
    ov.hidden = !ov.textContent;
    const act = resumeAction(it, rowsFor(it.id) || []);
    put(clear(play), icon('play'), h('span', { text: act.label }));
    play.href = act.href;
    more.textContent = 'Детальніше';
    more.href = `#/title/${encodeURIComponent(it.id)}`;
    more.setAttribute('aria-label', `Детальніше: ${it.title}`);
    drawList(it);
  }
  function setPaused(p) {
    paused = p;
    pp.replaceChildren(icon(p ? 'play' : 'pause'));
    pp.setAttribute('aria-label', p ? 'Продовжити показ' : 'Зупинити показ');
    sync();
  }
  segs.forEach((s, k) => s.querySelector('i').addEventListener('animationend', () => { if (k === i && running()) show(i + 1); }));
  pp.addEventListener('click', () => setPaused(!paused));
  el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hold = true; sync(); } });
  el.addEventListener('pointerleave', () => { hold = false; sync(); });
  el.addEventListener('focusin', () => { hold = true; sync(); });
  el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget)) { hold = false; sync(); } });
  const onVis = () => sync();
  document.addEventListener('visibilitychange', onVis);
  const onReduce = () => { if (reduce.matches) setPaused(true); };
  reduce.addEventListener('change', onReduce);
  const io = new IntersectionObserver((es) => { inView = es[es.length - 1].isIntersecting; sync(); }, { threshold: 0.35 });
  io.observe(el);
  show(0);
  setPaused(paused);
  return {
    el,
    stop: () => {
      io.disconnect(); reduce.removeEventListener('change', onReduce); document.removeEventListener('visibilitychange', onVis);
      pushes.forEach((a) => a?.cancel());
    },
  };
}
