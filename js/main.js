// Boot, routing, navigation, invite links, offline screen, the entry flow (SPEC-v2.3 1) and
// route transitions (SPEC-v2.3 2).
import { applyOverride } from './discovery.js';
import { storage, discover, setHandlers, hasToken, hasDevice, ApiError, getBase } from './api.js';
import { getMe, peekMe, resetStore, getPrefs, getDiscoverHome, getOnlineStatus } from './store.js';
import { h, clear, icon, toast } from './dom.js';
import { avatarEl } from './avatars.js';
import { logoFull, logoMark } from './brand.js';
import { tabKeys } from './rules.js';
import { inviteToKeep, canSeeTv, placeOf } from './logic.js';
import { finishBars } from './progress.js';
import { entryDecision, ENTRY_ROUTES } from './entry.js';
import { deviceName as devName, deviceFromSession, switchAccount } from './device.js';
import { swap, soon, navDirection, tabIndicator, revealShelves } from './motion.js';
import { closeAllSheets, openSheet } from './sheet.js';

const views = {
  welcome: () => import('./views/welcome.js'),
  who: () => import('./views/who.js'),
  login: () => import('./views/login.js'),
  join: () => import('./views/join.js'),
  home: () => import('./views/home.js'),
  catalog: () => import('./views/catalog.js'),
  search: () => import('./views/search.js'),
  title: () => import('./views/title.js'),
  history: () => import('./views/history.js'),
  list: () => import('./views/list.js'),
  requests: () => import('./views/requests.js'),
  tv: () => import('./views/tv.js'),
  me: () => import('./views/me.js'),
  admin: () => import('./views/admin.js'),
  play: () => import('./views/player.js'),
  password: () => import('./views/password.js'),
  discover: () => import('./views/discover.js'),
  online: () => import('./views/online.js'),
};
const NO_CHROME = new Set(['welcome', 'who', 'login', 'join', 'play', 'password']);

const root = document.getElementById('app');
const top = h('header', { class: 'top' });
const view = h('main', { class: 'view', id: 'main', tabindex: '-1' });
const tabs = h('nav', { class: 'tabs', 'aria-label': 'Розділи' });
root.replaceChildren(h('a', { class: 'skip', href: '#main', text: 'До вмісту', onclick: (e) => { e.preventDefault(); view.focus(); } }), top, view, tabs);
const tabInd = tabIndicator(tabs);

let cleanup = null;
let offline = false;
let renderSeq = 0;
export const router = { silent: false };

// navigation bookkeeping for transitions: our own stack of hashes, the next shared element, scroll memory
let navStack = [];
let nextNav = null;      // {replace, dir} set by go() for the route() it triggers
let nextShared = [];     // [{name, from, to}] for the next swap
let posterBack = null;   // the poster tapped last: {hash, href, index}, to morph back into it
const scrollMemo = new Map();

export function go(hash, { replace = false, dir = null } = {}) {
  nextNav = { replace, dir };
  if (replace) {
    history.replaceState(null, '', hash);
    route();
  } else if (location.hash === hash) {
    route();
  } else {
    location.hash = hash;
  }
}

// We restore scroll ourselves inside the transition; the browser's own restore would jump the old page first.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

let inAppNavs = 0;
window.addEventListener('hashchange', () => { inAppNavs += 1; });
/** True when the previous history entry is (probably) a FILMIX screen. */
export const canGoBack = () => inAppNavs > 0 && history.length > 1;

/** Change the URL without re-rendering (player switching episodes in place). */
export function setHashSilently(hash) {
  history.replaceState(null, '', hash);
  if (navStack.length) navStack[navStack.length - 1] = hashKey(hash);
}

/** Back to the previous FILMIX screen, else to `fallback`. */
export function goBack(fallback = '#/') {
  if (canGoBack()) history.back();
  else go(fallback, { replace: true, dir: 'back' });
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, qs] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return p; }
  });
  return { name: parts[0] || 'home', args: parts.slice(1), query: new URLSearchParams(qs || '') };
}
const hashKey = (hash) => (String(hash || '').replace(/^#?\/?/, '#/') || '#/');

// ----- «Великий текст» (prefs.text_size) -----
const K_TEXT = 'fx_text';
export function applyTextSize(size) {
  const large = size === 'large';
  document.documentElement.classList.toggle('large', large);
  storage.setItem(K_TEXT, large ? 'large' : 'normal');
}
applyTextSize(storage.getItem(K_TEXT));

// ----- navigation -----
/**
 * The one FILMIX logo component (js/brand.js «Beam F»): the full lockup by default, the mark alone
 * with `mark: true`. `animate` plays the intro (once per session; welcome and splash only).
 */
// Heights are the lockup's height; since the mark became the F (one F, caps 700/737.5 of the
// height) they are 0.93 of the old ones, so each logo keeps its width.
export function logoSlot({ height = 22, mark = false, animate = false, cls = '' } = {}) {
  const svg = mark ? logoMark({ size: height, animate }) : logoFull({ height, animate });
  return h('span', { class: `logo-slot${cls ? ` ${cls}` : ''}` }, svg);
}

let tabState = { idx: -1, count: 5 };
let lastDiscoverOn = false;
let lastOnlineOn = false;
function renderChrome(name, me, args = [], discoverOn = false, query = null, onlineOn = false) {
  const hidden = NO_CHROME.has(name) || (name === 'tv' && args.length > 0) || offline;
  top.hidden = hidden;
  tabs.hidden = hidden;
  document.body.classList.toggle('has-tabs', !hidden);
  if (hidden) return;
  lastDiscoverOn = discoverOn;
  lastOnlineOn = onlineOn;
  const place = (name === 'online' && args[0] === 'downloads') ? 'account' : placeOf(name, query);
  const cur = (k) => (k === place ? 'page' : null);
  const user = me?.user;
  const tv = canSeeTv(user);
  const isCartoons = name === 'catalog' && query?.get?.('type') === 'kids';
  const nav = [
    ['home', '#/', 'Головна'],
    ['movies', '#/catalog?type=movie', 'Фільми'],
    ['series', '#/catalog?type=series', 'Серіали'],
    ['cartoons', '#/catalog?type=kids', 'Мультфільми'],
    ['list', '#/list', 'Мій список'],
    tv ? ['tv', '#/tv', 'ТБ'] : null,
  ].filter(Boolean).map(([k, href, label]) => h('a', { href, 'aria-current': (k === 'cartoons' ? (isCartoons ? 'page' : null) : cur(k)), text: label }));
  const meBtn = user ? h('button', { class: 'me', type: 'button', 'aria-haspopup': 'dialog', 'aria-current': cur('account'), title: `Акаунт: ${user.name}` },
    avatarEl(user.avatar), h('span', { class: 'vh', text: `Акаунт: ${user.name}` })) : null;
  meBtn?.addEventListener('click', () => accountMenu(user, meBtn));
  top.replaceChildren(
    h('span', { class: 'top-bg', 'aria-hidden': 'true' }),
    h('a', { class: 'brand-link', href: '#/', 'aria-label': 'FILMIX, головна' }, logoSlot({ height: 24, cls: 'top-logo' })),
    h('nav', { class: 'top-nav', 'aria-label': 'Розділи' }, nav),
    h('div', { class: 'top-right' },
      h('a', { class: 'icon-btn top-search', href: '#/search', 'aria-label': 'Пошук', 'aria-current': cur('search') }, icon('search')),
      meBtn));
  // Phone tab bar: Головна · Пошук · ТБ · Мій список · the avatar (the same account sheet).
  const tabBtn = user ? h('button', { type: 'button', 'aria-haspopup': 'dialog', 'aria-current': cur('account') },
    avatarEl(user.avatar), h('span', { text: 'Акаунт' })) : null;
  tabBtn?.addEventListener('click', () => accountMenu(user, tabBtn));
  const TAB = { home: ['#/', 'home', 'Головна'], search: ['#/search', 'search', 'Пошук'], tv: ['#/tv', 'tv', 'ТБ'], list: ['#/list', 'list', 'Мій список'] };
  const keys = tabKeys(user); // as many cells as tabs (a kids account has no ТБ)
  const tabSecs = keys.filter((k) => TAB[k]).map((k) => [k, ...TAB[k]]);
  tabs.replaceChildren(...tabSecs.map(([k, href, ico, label]) =>
    h('a', { href, 'aria-current': cur(k) }, icon(ico), h('span', { text: label }))), ...(tabBtn ? [tabBtn] : []));
  tabState = { idx: keys.indexOf(place), count: keys.length };
  tabInd.to(tabState.idx, tabState.count);
}
window.addEventListener('resize', () => { tabInd.to(tabState.idx, tabState.count); tabInd.jump(); });

// The header turns solid once the page scrolls (it starts transparent over a picture).
let solid = false;
const syncTop = () => { const s = scrollY > 24; if (s !== solid) { solid = s; top.classList.toggle('solid', s); } };
window.addEventListener('scroll', syncTop, { passive: true });
window.addEventListener('hashchange', () => requestAnimationFrame(syncTop));

/** The account menu (the avatar in the header and in the tab bar). */
function accountMenu(user, anchor) {
  anchor.setAttribute('aria-expanded', 'true');
  const swapBtn = h('button', { class: 'menu-item', type: 'button' }, icon('user'), h('span', { text: 'Змінити акаунт' }));
  const sheet = openSheet({
    label: 'Акаунт', cls: 'menu-sheet', anchor,
    onClose: () => anchor.setAttribute('aria-expanded', 'false'),
    content: [
      h('div', { class: 'menu-head' }, avatarEl(user.avatar), h('b', { text: user.name })),
      h('a', { class: 'menu-item', href: '#/me' }, icon('gear'), h('span', { text: 'Мій акаунт' })),
      lastOnlineOn ? h('a', { class: 'menu-item', href: '#/online/downloads' }, icon('download'), h('span', { text: 'Завантаження' })) : null,
      h('a', { class: 'menu-item', href: '#/history' }, icon('history'), h('span', { text: 'Переглянуте' })),
      h('a', { class: 'menu-item', href: '#/requests' }, icon('ask'), h('span', { text: 'Попросити фільм' })),
      lastDiscoverOn ? h('a', { class: 'menu-item', href: '#/discover' }, icon('compass'), h('span', { text: 'Фільми поза FILMIX' })) : null,
      user.is_admin ? h('a', { class: 'menu-item', href: '#/admin' }, icon('key'), h('span', { text: 'Керування' })) : null,
      h('div', { class: 'menu-sep', role: 'separator' }),
      swapBtn,
    ],
  });
  swapBtn.addEventListener('click', async () => {
    swapBtn.disabled = true;
    sheet.close('swap');
    await switchAccount();
    go(hasDevice() ? '#/who' : '#/welcome', { dir: 'back' });
  });
  sheet.el.querySelector('.menu-item')?.focus();
}

/** After entering an account on the picker: Головна, with the tapped avatar morphing into the header one. */
export function enterHome(avEl) {
  if (avEl?.isConnected) nextShared = [{ name: 'me-av', from: () => avEl.querySelector('.av') || avEl, to: () => top.querySelector('.me .av') }];
  go('#/', { replace: true, dir: 'forward' });
}

// The tapped poster morphs into the title page poster (and back, when the title page goes back).
view.addEventListener('click', (ev) => {
  const a = ev.target.closest?.('a.item[href^="#/title/"], a.item[href^="#/online/"]');
  if (!a || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
  const href = a.getAttribute('href');
  const same = [...view.querySelectorAll('a.item')].filter((x) => x.getAttribute('href') === href);
  posterBack = { hash: hashKey(location.hash), href, index: same.indexOf(a) };
  nextShared = [{ name: 'poster', from: () => a.querySelector('.obj'), to: () => view.querySelector('.t-main .obj') }];
});

const inViewport = (el) => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
};

function backShared(fromHash, toHash) {
  if (!posterBack || fromHash !== hashKey(posterBack.href) || toHash !== posterBack.hash) return [];
  const { href, index } = posterBack;
  return [{
    name: 'poster',
    from: () => view.querySelector('.t-main .obj'),
    to: () => {
      const el = [...view.querySelectorAll('a.item')].filter((x) => x.getAttribute('href') === href)[index]?.querySelector('.obj');
      return inViewport(el) ? el : null;
    },
  }];
}

function rememberScroll(hash) {
  scrollMemo.set(hash, { y: scrollY, rows: [...view.querySelectorAll('.row')].map((r) => r.scrollLeft) });
  if (scrollMemo.size > 30) scrollMemo.delete(scrollMemo.keys().next().value);
}
function restoreScroll(hash) {
  const m = scrollMemo.get(hash);
  if (!m) return;
  view.querySelectorAll('.row').forEach((r, i) => { if (m.rows[i]) r.scrollTo({ left: m.rows[i], behavior: 'instant' }); });
  if (m.y) window.scrollTo({ top: m.y, behavior: 'instant' });
}

const ENTRY_WAIT_MS = 350; // how long a transition waits for the new screen's data before it plays

export async function route() {
  if (router.silent || offline) return;
  const seq = ++renderSeq;
  const r = parseHash();
  const nav = nextNav || {};
  nextNav = null;
  finishBars();
  closeAllSheets();

  const redirect = entryDecision({ route: r.name, token: hasToken(), device: hasDevice(), joinCode: !!takeJoinCode() });
  if (redirect && hashKey(redirect) !== hashKey(location.hash)) { nextShared = []; go(redirect, { replace: true, dir: nav.dir || 'fade' }); return; }
  let me = null;
  if (hasToken()) {
    try { me = await getMe(); } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 0)) return; // handlers took over
      me = peekMe();
    }
    if (seq !== renderSeq) return;
    // A temporary password from the admin: set a new one before anything else.
    if (me?.user?.must_change_password && r.name !== 'password') { go('#/password', { replace: true }); return; }
    if (r.name === 'password' && !me?.user?.must_change_password) { go('#/', { replace: true }); return; }
    if (r.name === 'admin' && !me?.user?.is_admin) { go('#/', { replace: true }); return; }
    if (r.name === 'tv' && !canSeeTv(me?.user)) { go('#/', { replace: true }); return; }
    getPrefs().then((p) => { if (p?.text_size) applyTextSize(p.text_size); }).catch(() => {});
  }
  const needFeat = hasToken() && r.name !== 'password' && !ENTRY_ROUTES.has(r.name);
  const [discRows, onlineSt] = needFeat
    ? await Promise.all([getDiscoverHome(), getOnlineStatus()])
    : [null, null];
  const discoverOn = !!discRows;
  const onlineOn = !!onlineSt;
  if (seq !== renderSeq) return;
  if (r.name === 'discover' && !discoverOn) { go('#/', { replace: true }); return; }
  if (r.name === 'online' && !onlineOn) { go('#/', { replace: true }); return; }
  const name = views[r.name] ? r.name : 'home';
  let mod;
  try { mod = await (views[r.name] || views.home)(); } catch (e) { console.error(e); }
  if (seq !== renderSeq) return;

  const toHash = hashKey(location.hash);
  const fromHash = navStack[navStack.length - 1];
  const nd = navDirection(navStack, toHash, { replace: !!nav.replace });
  navStack = nd.stack;
  const dir = nav.dir && nd.dir !== 'none' ? nav.dir : nd.dir;
  const shared = dir === 'back' ? backShared(fromHash, toHash) : nextShared;
  nextShared = [];
  if (fromHash && fromHash !== toHash) rememberScroll(fromHash);

  const hadFocus = view.contains(document.activeElement);
  let renderP = null, restored = false;
  const update = async () => {
    if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
    renderChrome(name, me, r.args, discoverOn, r.query, onlineOn);
    document.body.dataset.route = name;
    // the header lies transparent over a full-bleed picture (Головна's hero, the title backdrop)
    document.body.classList.toggle('over', name === 'home' || name === 'title' || (name === 'online' && r.args.length >= 2));
    clear(view);
    window.scrollTo({ top: 0, behavior: 'instant' });
    renderP = mod ? Promise.resolve().then(() => mod.render(view, { ...r, me })) : Promise.reject(new Error('module'));
    const done = await soon(renderP, ENTRY_WAIT_MS);
    if (done && dir === 'back') { restoreScroll(toHash); restored = true; }
  };
  await swap(update, { dir, fadeEl: view, shared });
  if (seq !== renderSeq) return;
  try {
    const c = await renderP;
    if (seq !== renderSeq) { if (typeof c === 'function') c(); return; }
    cleanup = typeof c === 'function' ? c : null;
    if (dir === 'back' && !restored) restoreScroll(toHash);
    revealShelves(view, toHash);
    if (hadFocus && !view.contains(document.activeElement)) view.focus({ preventScroll: true });
  } catch (e) {
    if (seq !== renderSeq) return;
    if (e instanceof ApiError && (e.status === 401 || e.status === 0)) return;
    console.error(e);
    clear(view).append(errorBox('Не вдалося відкрити сторінку.', () => route(), true));
  }
}

export function errorBox(text, retry, home = false) {
  return h('div', { class: 'empty' },
    h('h2', { text }),
    h('div', { class: 'form-row' },
      retry ? h('button', { class: 'btn btn-main', type: 'button', onclick: retry, text: 'Спробувати ще' }) : null,
      home ? h('a', { class: 'btn btn-plain', href: '#/', text: 'На головну' }) : null));
}

// ----- offline screen (SPEC 2) -----
let offlineTimer = null;
function showOffline() {
  if (offline) return;
  offline = true;
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  closeAllSheets();
  top.hidden = true;
  tabs.hidden = true;
  document.body.classList.remove('has-tabs');
  document.body.dataset.route = 'offline';
  const status = h('p', { 'aria-live': 'polite', text: 'Спробуємо ще раз за 15 секунд.' });
  const btn = h('button', { class: 'btn btn-main', type: 'button', text: 'Спробувати зараз' });
  clear(view).append(h('section', { class: 'offline' },
    logoSlot({ height: 28 }),
    h('h1', { text: 'Сервер FILMIX зараз недоступний' }),
    h('p', { text: 'Мабуть, домашній комп’ютер вимкнений. Ми спробуємо знову самі.' }),
    btn, status));
  let left = 15;
  const attempt = async () => {
    btn.disabled = true;
    status.textContent = 'Шукаємо сервер…';
    const base = await discover();
    if (base) {
      clearInterval(offlineTimer);
      offlineTimer = null;
      offline = false;
      route();
      return;
    }
    btn.disabled = false;
    left = 15;
    status.textContent = 'Спробуємо ще раз за 15 секунд.';
  };
  btn.addEventListener('click', attempt);
  clearInterval(offlineTimer);
  offlineTimer = setInterval(() => {
    if (btn.disabled) return;
    left -= 1;
    if (left <= 0) attempt();
    else status.textContent = `Спробуємо ще раз за ${left} с.`;
  }, 1000);
  btn.focus();
}

export const deviceName = devName;

// ----- invite links: #join=<code> (v2) and #k=<code> (v1) -----
const K_JOIN = 'fx_join';
export function takeJoinCode() {
  try { return sessionStorage.getItem(K_JOIN) || ''; } catch { return ''; }
}
export function dropJoinCode() {
  try { sessionStorage.removeItem(K_JOIN); } catch { /* ignore */ }
}
/** Move an invite code out of the address bar (and history) into this tab's session. */
function catchInvite() {
  if (!/^#(join|k)=/.test(location.hash)) return false;
  // Security L4: a signed-in user does not need the code, so it is not kept at all.
  const code = inviteToKeep(location.hash, hasToken());
  try { if (code) sessionStorage.setItem(K_JOIN, code); } catch { /* private mode */ }
  history.replaceState(null, '', `${location.pathname}${location.search}${hasToken() ? '#/' : '#/join'}`);
  return true;
}

async function boot() {
  setHandlers({
    onUnauthorized: () => { resetStore(); route(); },
    onOffline: () => showOffline(),
    onNetworkToast: () => toast('Немає зв’язку. Спробуйте ще раз.'),
  });

  if (applyOverride(location.href, storage)) {
    const u = new URL(location.href);
    u.searchParams.delete('api');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }
  catchInvite();

  const wait = h('p', { class: 'splash-wait', role: 'status', 'aria-live': 'polite' });
  clear(view).append(h('div', { class: 'splash', 'aria-label': 'Завантаження' }, logoSlot({ mark: true, height: 96, animate: true }), wait));
  top.hidden = true;
  tabs.hidden = true;
  // a slow discovery says what it is doing (pointer fetches can take several seconds each)
  const t3 = setTimeout(() => { wait.textContent = 'Шукаємо домашній сервер…'; }, 3000);
  const t10 = setTimeout(() => { wait.textContent = 'Шукаємо домашній сервер… Це може тривати до хвилини.'; }, 10000);

  const base = await discover();
  clearTimeout(t3); clearTimeout(t10);
  if (!base) { showOffline(); return; }
  window.addEventListener('hashchange', () => { catchInvite(); route(); });
  // A v2 session from before devices: keep this browser unlocked for the picker.
  if (hasToken() && !hasDevice()) deviceFromSession();
  route();
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}

// Exposed for debugging in the console only.
window.__filmix = { getBase };

boot();
