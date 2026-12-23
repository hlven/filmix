// Boot, routing, navigation, invite links, offline screen.
import { applyOverride } from './discovery.js';
import { storage, discover, setHandlers, hasToken, ApiError, getBase } from './api.js';
import { getMe, peekMe, resetStore, getPrefs, getDiscoverHome } from './store.js';
import { h, clear, icon } from './dom.js';
import { avatarEl } from './avatars.js';
import { inviteToKeep, canSeeTv } from './logic.js';
import { finishStitches } from './stitch.js';

const views = {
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
};
const PUBLIC = new Set(['login', 'join']);
const NO_CHROME = new Set(['login', 'join', 'play', 'password']);

const root = document.getElementById('app');
const top = h('header', { class: 'top' });
const view = h('main', { class: 'view', id: 'main', tabindex: '-1' });
const tabs = h('nav', { class: 'tabs', 'aria-label': 'Розділи' });
root.replaceChildren(h('a', { class: 'skip', href: '#main', text: 'До вмісту', onclick: (e) => { e.preventDefault(); view.focus(); } }), top, view, tabs);

let cleanup = null;
let offline = false;
let renderSeq = 0;
export const router = { silent: false };

export function go(hash, { replace = false } = {}) {
  if (replace) {
    history.replaceState(null, '', hash);
    route();
  } else if (location.hash === hash) {
    route();
  } else {
    location.hash = hash;
  }
}

let inAppNavs = 0;
window.addEventListener('hashchange', () => { inAppNavs += 1; });
/** True when the previous history entry is (probably) a FILMIX screen. */
export const canGoBack = () => inAppNavs > 0 && history.length > 1;

/** Change the URL without re-rendering (player switching episodes in place). */
export function setHashSilently(hash) {
  history.replaceState(null, '', hash);
}

/** Back to the previous FILMIX screen, else to `fallback`. */
export function goBack(fallback = '#/') {
  if (canGoBack()) history.back();
  else go(fallback, { replace: true });
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, qs] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return p; }
  });
  return { name: parts[0] || 'home', args: parts.slice(1), query: new URLSearchParams(qs || '') };
}

// ----- «Великий текст» (prefs.text_size) -----
const K_TEXT = 'fx_text';
export function applyTextSize(size) {
  const large = size === 'large';
  document.documentElement.classList.toggle('large', large);
  storage.setItem(K_TEXT, large ? 'large' : 'normal');
}
applyTextSize(storage.getItem(K_TEXT));

// ----- navigation -----
const SECTIONS = [
  ['home', '#/', 'home', 'Головна'],
  ['catalog', '#/catalog', 'grid', 'Каталог'],
  ['search', '#/search', 'search', 'Пошук'],
  ['discover', '#/discover', 'compass', 'Відкрити'],
  ['tv', '#/tv', 'tv', 'ТБ'],
  ['list', '#/list', 'list', 'Мій список'],
  ['history', '#/history', 'history', 'Історія'],
];

/** Sections this account sees: no ТБ for kids, «Відкрити» only when the server has it. */
function sectionsFor(user, discoverOn) {
  return SECTIONS.filter(([k]) => (k !== 'tv' || canSeeTv(user)) && (k !== 'discover' || discoverOn));
}

function renderChrome(name, me, args = [], discoverOn = false) {
  const hidden = NO_CHROME.has(name) || (name === 'tv' && args.length > 0) || offline;
  top.hidden = hidden;
  tabs.hidden = hidden;
  document.body.classList.toggle('has-tabs', !hidden);
  if (hidden) return;
  const cur = (k) => (k === name ? 'page' : null);
  const user = me?.user;
  const secs = sectionsFor(user, discoverOn);
  const nav = secs.map(([k, href, , label]) => h('a', { href, 'aria-current': cur(k), text: label }));
  if (user?.is_admin) nav.push(h('a', { href: '#/admin', 'aria-current': cur('admin'), text: 'Керування' }));
  top.replaceChildren(
    h('a', { class: 'wordmark', href: '#/', 'aria-label': 'FILMIX, головна', text: 'FILMIX' }),
    h('nav', { class: 'top-nav', 'aria-label': 'Розділи' }, nav),
    h('a', { class: 'icon-btn top-search', href: '#/search', 'aria-label': 'Пошук', 'aria-current': cur('search') }, icon('search')),
    user ? h('a', { class: 'me', href: '#/me', 'aria-current': cur('me') },
      avatarEl(user.avatar), h('span', { class: 'me-label', text: 'Мій акаунт' })) : null);
  // Phone tabs: at most five. With «Відкрити», «Мій список» leaves the bar (it stays on Головна and in «Мій акаунт»).
  let tabSecs = secs.filter(([k]) => k !== 'search');
  if (tabSecs.length > 5) tabSecs = tabSecs.filter(([k]) => k !== 'list');
  tabs.replaceChildren(...tabSecs.map(([k, href, ico, label]) =>
    h('a', { href, 'aria-current': cur(k) }, icon(ico), h('span', { text: label }))));
}

export async function route() {
  if (router.silent || offline) return;
  const seq = ++renderSeq;
  const r = parseHash();
  finishStitches();

  if (!hasToken() && !PUBLIC.has(r.name)) { go('#/login', { replace: true }); return; }
  let me = null;
  if (hasToken()) {
    try { me = await getMe(); } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 0)) return; // handlers took over
      me = peekMe();
    }
    if (seq !== renderSeq) return;
    if (PUBLIC.has(r.name)) { go('#/', { replace: true }); return; }
    // A temporary password from the admin: set a new one before anything else.
    if (me?.user?.must_change_password && r.name !== 'password') { go('#/password', { replace: true }); return; }
    if (r.name === 'password' && !me?.user?.must_change_password) { go('#/', { replace: true }); return; }
    if (r.name === 'admin' && !me?.user?.is_admin) { go('#/', { replace: true }); return; }
    if (r.name === 'tv' && !canSeeTv(me?.user)) { go('#/', { replace: true }); return; }
    getPrefs().then((p) => { if (p?.text_size) applyTextSize(p.text_size); }).catch(() => {});
  }
  const discoverOn = hasToken() && r.name !== 'password' ? !!(await getDiscoverHome()) : false;
  if (seq !== renderSeq) return;
  if (r.name === 'discover' && !discoverOn) { go('#/', { replace: true }); return; }
  const load = views[r.name] || views.home;

  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  const name = views[r.name] ? r.name : 'home';
  renderChrome(name, me, r.args, discoverOn);
  document.body.dataset.route = name;
  const hadFocus = view.contains(document.activeElement);
  clear(view);
  window.scrollTo(0, 0);
  try {
    const mod = await load();
    if (seq !== renderSeq) return;
    const c = await mod.render(view, { ...r, me });
    if (seq !== renderSeq) { if (typeof c === 'function') c(); return; }
    cleanup = typeof c === 'function' ? c : null;
    if (hadFocus && !view.contains(document.activeElement)) view.focus({ preventScroll: true });
  } catch (e) {
    if (seq !== renderSeq) return;
    if (e instanceof ApiError && (e.status === 401 || e.status === 0)) return;
    console.error(e);
    clear(view).append(errorBox('Щось пішло не так. Спробуйте ще раз.', () => route()));
  }
}

export function errorBox(text, retry) {
  return h('div', { class: 'empty' },
    h('h2', { text }),
    retry ? h('button', { class: 'btn btn-main', type: 'button', onclick: retry, text: 'Спробувати ще' }) : null);
}

// ----- offline screen (SPEC 2) -----
let offlineTimer = null;
function showOffline() {
  if (offline) return;
  offline = true;
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  top.hidden = true;
  tabs.hidden = true;
  document.body.classList.remove('has-tabs');
  document.body.dataset.route = 'offline';
  const status = h('p', { 'aria-live': 'polite', text: 'Спробуємо ще раз за 15 секунд.' });
  const btn = h('button', { class: 'btn btn-main', type: 'button', text: 'Спробувати зараз' });
  clear(view).append(h('section', { class: 'offline' },
    h('span', { class: 'wordmark', text: 'FILMIX' }),
    h('h1', { text: 'Сервер FILMIX зараз недоступний' }),
    h('p', { text: 'Можливо, домашній комп’ютер вимкнений або перезавантажується. Ми перевіряємо самі, нічого робити не треба.' }),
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

export function deviceName() {
  const ua = navigator.userAgent;
  if (window.FilmixApp) return 'Android (застосунок)';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone / iPad';
  return 'Комп’ютер';
}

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
    onUnauthorized: () => { resetStore(); if (!PUBLIC.has(parseHash().name)) go('#/login', { replace: true }); },
    onOffline: () => showOffline(),
  });

  if (applyOverride(location.href, storage)) {
    const u = new URL(location.href);
    u.searchParams.delete('api');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }
  catchInvite();

  clear(view).append(h('div', { class: 'splash', 'aria-label': 'Завантаження' }, h('span', { class: 'wordmark', text: 'FILMIX' })));
  top.hidden = true;
  tabs.hidden = true;

  const base = await discover();
  if (!base) { showOffline(); return; }
  window.addEventListener('hashchange', () => { catchInvite(); route(); });
  route();
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}

// Exposed for debugging in the console only.
window.__filmix = { getBase };

boot();
