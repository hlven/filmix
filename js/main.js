// Boot, routing, navigation, offline screen.
import { applyOverride } from './discovery.js';
import { storage, discover, setHandlers, hasToken, setToken, api, ApiError, getBase } from './api.js';
import { getMe, peekMe, resetStore, setMe } from './store.js';
import { h, clear, icon, toast } from './dom.js';

const views = {
  login: () => import('./views/login.js'),
  profiles: () => import('./views/profiles.js'),
  home: () => import('./views/home.js'),
  title: () => import('./views/title.js'),
  search: () => import('./views/search.js'),
  admin: () => import('./views/admin.js'),
  play: () => import('./views/player.js'),
};

const root = document.getElementById('app');
const nav = h('nav', { class: 'nav', 'aria-label': 'Головне меню' });
const view = h('main', { class: 'view', id: 'view', tabindex: '-1' });
root.replaceChildren(nav, view);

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

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, qs] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return p; }
  });
  return { name: parts[0] || 'home', args: parts.slice(1), query: new URLSearchParams(qs || '') };
}

function renderNav(name, me) {
  clear(nav);
  const hidden = name === 'login' || name === 'play' || (name === 'profiles' && !me?.profile);
  nav.hidden = hidden;
  document.body.classList.toggle('has-nav', !hidden);
  if (hidden) return;
  const link = (href, ico, label, active, extra) => h('a', {
    href, class: `nav-link${active ? ' active' : ''}`, 'aria-current': active ? 'page' : null,
  }, extra || icon(ico), h('span', { class: 'nav-label', text: label }));
  const p = me?.profile;
  nav.append(
    h('a', { href: '#/', class: 'brand', 'aria-label': 'FILMIX, на головну' }, h('span', { class: 'brand-mark', text: 'FILMIX' })),
    h('div', { class: 'nav-links' },
      link('#/', 'home', 'Головна', name === 'home'),
      link('#/search', 'search', 'Пошук', name === 'search'),
      me?.is_admin ? link('#/admin', 'gear', 'Керування', name === 'admin') : null,
      link('#/profiles', 'user', p ? p.name : 'Профіль', name === 'profiles',
        p ? h('span', { class: 'nav-avatar', 'aria-hidden': 'true', text: p.avatar || '🙂' }) : null),
    ),
  );
}

export async function route() {
  if (router.silent) return;
  const seq = ++renderSeq;
  const r = parseHash();
  if (offline) return;

  // Guards
  if (!hasToken() && r.name !== 'login') { go('#/login', { replace: true }); return; }
  let me = null;
  if (hasToken()) {
    try { me = await getMe(); } catch (e) {
      if (e instanceof ApiError && e.status === 401) return; // handler already redirected
      if (e.status === 0) return; // offline screen shown
      me = peekMe();
    }
    if (seq !== renderSeq) return;
    if (r.name === 'login') { go(me?.profile ? '#/' : '#/profiles', { replace: true }); return; }
    if (!me?.profile && r.name !== 'profiles' && r.name !== 'admin') { go('#/profiles', { replace: true }); return; }
    if (r.name === 'admin' && !me?.is_admin) { go('#/', { replace: true }); return; }
  }
  const load = views[r.name] || views.home;

  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  renderNav(r.name, me);
  document.body.dataset.route = r.name;
  clear(view);
  window.scrollTo(0, 0);
  try {
    const mod = await load();
    if (seq !== renderSeq) return;
    const c = await mod.render(view, { ...r, me });
    if (seq !== renderSeq) { if (typeof c === 'function') c(); return; }
    cleanup = typeof c === 'function' ? c : null;
  } catch (e) {
    if (seq !== renderSeq) return;
    if (e instanceof ApiError && (e.status === 401 || e.status === 0)) return;
    console.error(e);
    clear(view).append(errorBox('Щось пішло не так. Спробуйте ще раз.', () => route()));
  }
}

export function errorBox(text, retry) {
  return h('div', { class: 'empty' },
    h('p', { class: 'empty-title', text }),
    retry ? h('button', { class: 'btn btn-primary', onclick: retry, text: 'Спробувати ще' }) : null);
}

// ----- offline screen (SPEC 2) -----
let offlineTimer = null;
function showOffline() {
  if (offline) return;
  offline = true;
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  nav.hidden = true;
  document.body.classList.remove('has-nav');
  document.body.dataset.route = 'offline';
  const status = h('p', { class: 'offline-status', 'aria-live': 'polite', text: 'Спробуємо ще раз за 15 секунд.' });
  const btn = h('button', { class: 'btn btn-primary btn-lg', text: 'Спробувати зараз' });
  clear(view).append(h('section', { class: 'offline' },
    h('div', { class: 'offline-lamp', 'aria-hidden': 'true' }),
    h('h1', { class: 'offline-title', text: 'Сервер FILMIX зараз недоступний' }),
    h('p', { class: 'offline-text', text: 'Можливо, домашній комп’ютер вимкнений або перезавантажується. Ми перевіряємо самі, нічого робити не треба.' }),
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

function deviceName() {
  const ua = navigator.userAgent;
  if (window.FilmixApp) return 'Android (застосунок)';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone / iPad';
  return 'Комп’ютер';
}

export async function login(password) {
  const r = await api('/api/login', { method: 'POST', body: { password, device: deviceName() }, auth: false });
  setToken(r.token);
  resetStore();
  const me = await getMe(true);
  setMe(me);
  return me;
}

async function boot() {
  setHandlers({
    onUnauthorized: () => { resetStore(); if (!location.hash.startsWith('#/login')) go('#/login', { replace: true }); },
    onOffline: () => showOffline(),
  });

  if (applyOverride(location.href, storage)) {
    const u = new URL(location.href);
    u.searchParams.delete('api');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }

  const invite = takeInvite();

  clear(view).append(h('div', { class: 'splash', 'aria-label': 'Завантаження' }, h('span', { class: 'brand-mark big', text: 'FILMIX' })));
  nav.hidden = true;

  const base = await discover();
  if (!base) { showOffline(); return; }

  if (invite) await useInvite(invite);
  window.addEventListener('hashchange', onHashChange);
  route();
}

/** Read "#k=<password>" and remove it from the address bar (and history) at once. */
function takeInvite() {
  const m = /^#k=(.+)$/.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, '', `${location.pathname}${location.search}#/`);
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

async function useInvite(password) {
  try {
    await login(password);
    toast('Ласкаво просимо до FILMIX!');
    history.replaceState(null, '', `${location.pathname}${location.search}#/profiles`);
  } catch (e) {
    if (e.status === 0) return;
    toast(e.code === 'too_many_attempts' ? 'Забагато спроб. Зачекайте трохи.' : 'Посилання застаріло. Введіть пароль.');
    history.replaceState(null, '', `${location.pathname}${location.search}#/login`);
  }
}

// An invite link opened while the app is already running arrives as a plain hash change.
async function onHashChange() {
  const invite = takeInvite();
  if (invite) await useInvite(invite);
  route();
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}

// Exposed for debugging in the console only.
window.__filmix = { getBase };

boot();
