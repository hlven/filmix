// «ТБ»: 25 прямих українських HLS-каналів без YouTube і реклами + вбудований плеєр з миттєвим перемиканням.
import { h, clear, icon, put } from '../dom.js';
import { api, mediaToken, mediaUrl } from '../api.js';
import { tvMark } from '../logic.js';
import { emptyState } from '../components.js';
import { goBack, setHashSilently } from '../main.js';

let HlsPromise = null;
function loadHls() {
  if (!HlsPromise) HlsPromise = import('../../vendor/hls.esm.min.js').then((m) => m.default || m.Hls).catch(() => null);
  return HlsPromise;
}

let cachedList = null;
async function fetchChannels() {
  if (cachedList) return cachedList;
  const r = await api('/api/tv/channels', { quiet: true });
  cachedList = { groups: r.groups || [], channels: r.channels || [] };
  return cachedList;
}

export async function render(root, { args }) {
  await mediaToken().catch(() => null);
  let data;
  try {
    data = await fetchChannels();
  } catch {
    root.append(emptyState('ТБ зараз недоступне', 'Не вдалося завантажити список каналів.',
      h('a', { class: 'btn btn-main', href: '#/', text: 'На головну' })));
    return undefined;
  }
  const channels = data.channels || [];
  if (args[0]) return livePlayer(root, channels, data.groups || [], args[0]);
  return channelGrid(root, channels, data.groups || []);
}

function channelGrid(root, channels, groups) {
  document.title = 'ТБ – FILMIX';
  const search = h('input', {
    type: 'search', autocomplete: 'off', spellcheck: 'false',
    placeholder: 'Знайти канал…', 'aria-label': 'Знайти телеканал',
  });
  const body = h('div', { class: 'page' });
  root.append(
    h('div', { class: 'page' },
      h('h1', { text: 'ТБ' }),
      h('p', { class: 'lead', text: 'Українські телеканали наживо без реклами, із перемиканням прямо у плеєрі.' }),
      h('div', { class: 'field tv-find' }, h('div', { class: 'field-box' }, icon('search'), search))),
    body);

  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const filtered = q ? channels.filter((c) => c.name.toLowerCase().includes(q) || c.group.toLowerCase().includes(q)) : channels;
    clear(body);
    if (!filtered.length) {
      body.append(emptyState('Канал не знайдено', 'Спробуйте іншу назву.'));
      return;
    }
    const grps = [...groups, ...new Set(filtered.map((c) => c.group))]
      .filter((g, i, a) => a.indexOf(g) === i && filtered.some((c) => c.group === g));
    for (const [gi, g] of grps.entries()) {
      const list = filtered.filter((c) => c.group === g);
      body.append(h('section', { class: 'tv-group', 'aria-labelledby': `tvg${gi}` },
        h('h2', { id: `tvg${gi}`, text: g }),
        h('ul', { class: 'tv-grid' }, list.map((c) => h('li', null,
          h('a', { class: 'tv-tile', href: `#/tv/${encodeURIComponent(c.id)}` },
            h('span', { class: 'tv-mark', 'aria-hidden': 'true', text: tvMark(c.name) }),
            h('b', { text: c.name }),
            h('small', { class: 'tv-live-tag' }, h('i', { class: 'tv-live-dot', 'aria-hidden': 'true' }), 'Наживо')))))));
    }
  };
  search.addEventListener('input', draw);
  draw();
  return undefined;
}

// ---------------------------------------------------------------- Native Fullscreen HLS TV Player + Zapping Drawer

function livePlayer(root, channels, groups, startId) {
  let idx = channels.findIndex((c) => c.id === startId);
  if (idx < 0) {
    root.append(emptyState('Такого каналу немає', 'Оберіть інший канал зі списку.',
      h('a', { class: 'btn btn-main', href: '#/tv', text: 'До каналів' })));
    return undefined;
  }

  let hls = null;
  let HlsCls = null;
  let destroyed = false;
  let drawerOpen = false;
  let hideTimer = 0;
  let retries = 0;

  const video = h('video', { class: 'tv-video', playsinline: true, 'webkit-playsinline': true, autoplay: true });
  const spinner = h('div', { class: 'pl-spinner', 'aria-hidden': 'true' }, h('span'));
  const errBox = h('div', { class: 'tv-err', hidden: true });

  const backBtn = h('button', { class: 'tv-btn', type: 'button', 'aria-label': 'До каналів' }, icon('back'));
  const chNameEl = h('span', { class: 'tv-ch-name' });
  const chGroupEl = h('span', { class: 'tv-ch-group' });
  const prevBtn = h('button', { class: 'tv-btn', type: 'button', 'aria-label': 'Попередній канал (↑)' }, icon('back'), h('span', { text: 'Попер.' }));
  const nextBtn = h('button', { class: 'tv-btn', type: 'button', 'aria-label': 'Наступний канал (↓)' }, h('span', { text: 'Наст.' }), icon('chev'));
  const listBtn = h('button', { class: 'tv-btn', type: 'button', 'aria-expanded': 'false' }, icon('list'), h('span', { text: 'Канали' }));
  const qualBtn = h('button', { class: 'tv-btn', type: 'button', hidden: true }, icon('hd'), h('span', { text: 'Авто' }));
  const muteBtn = h('button', { class: 'tv-btn', type: 'button', 'aria-pressed': 'false' }, icon('audio'), h('span', { text: 'Звук' }));
  const fsBtn = h('button', { class: 'tv-btn', type: 'button' }, icon('fs'), h('span', { text: 'Весь екран' }));

  const qualMenu = h('div', { class: 'tv-qmenu', hidden: true });
  const drawerSearch = h('input', { type: 'search', placeholder: 'Фільтр каналів…', 'aria-label': 'Фільтр каналів' });
  const drawerList = h('div', { class: 'tv-drawer-list' });
  const drawerClose = h('button', { class: 'tv-btn', type: 'button', 'aria-label': 'Закрити список' }, icon('close'));
  const drawer = h('aside', { class: 'tv-drawer', 'aria-label': 'Список каналів', hidden: true },
    h('div', { class: 'tv-drawer-head' }, h('strong', { text: 'Канали' }), drawerClose),
    h('div', { class: 'tv-drawer-search' }, drawerSearch),
    drawerList);

  const stage = h('div', { class: 'tv-player controls-on loading', tabindex: '-1' },
    video,
    spinner,
    errBox,
    h('div', { class: 'tv-bar top' },
      backBtn,
      h('div', { class: 'tv-title-box' },
        h('span', { class: 'tv-live-pill' }, h('i', { class: 'tv-live-dot', 'aria-hidden': 'true' }), 'НАЖИВО'),
        chNameEl,
        chGroupEl),
      listBtn),
    h('div', { class: 'tv-bar bottom' },
      prevBtn,
      nextBtn,
      h('span', { class: 'pl-spacer' }),
      qualBtn,
      muteBtn,
      fsBtn),
    qualMenu,
    drawer);

  root.append(stage);

  const showControls = (keep = false) => {
    stage.classList.add('controls-on');
    clearTimeout(hideTimer);
    if (!keep && !drawerOpen && qualMenu.hidden && !video.paused) {
      hideTimer = setTimeout(() => {
        if (!drawerOpen && qualMenu.hidden && !video.paused) stage.classList.remove('controls-on');
      }, 3200);
    }
  };

  const setDrawer = (open) => {
    drawerOpen = open;
    drawer.hidden = !open;
    listBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      qualMenu.hidden = true;
      showControls(true);
      drawDrawer();
      const active = drawerList.querySelector('[aria-current="true"]');
      active?.scrollIntoView?.({ block: 'nearest' });
    } else {
      showControls();
    }
  };

  const drawDrawer = () => {
    const q = drawerSearch.value.trim().toLowerCase();
    const curId = channels[idx]?.id;
    clear(drawerList);
    const list = q ? channels.filter((c) => c.name.toLowerCase().includes(q) || c.group.toLowerCase().includes(q)) : channels;
    const grps = [...groups, ...new Set(list.map((c) => c.group))]
      .filter((g, i, a) => a.indexOf(g) === i && list.some((c) => c.group === g));
    for (const g of grps) {
      drawerList.append(h('p', { class: 'tv-drawer-grp', text: g }));
      for (const ch of list.filter((c) => c.group === g)) {
        const ci = channels.indexOf(ch);
        const on = ch.id === curId;
        drawerList.append(h('button', {
          class: `tv-drawer-item${on ? ' on' : ''}`, type: 'button',
          'aria-current': on ? 'true' : null,
          onclick: () => { switchTo(ci); setDrawer(false); },
        }, h('span', { class: 'tv-mark sm', 'aria-hidden': 'true', text: tvMark(ch.name) }),
          h('span', { class: 'tv-drawer-name', text: ch.name }),
          on ? h('i', { class: 'tv-live-dot', 'aria-hidden': 'true' }) : null));
      }
    }
  };
  drawerSearch.addEventListener('input', drawDrawer);

  const refreshQualBtn = () => {
    const lvls = hls?.levels || [];
    qualBtn.hidden = lvls.length < 2;
    if (qualBtn.hidden) return;
    const cur = hls.currentLevel >= 0 ? hls.currentLevel : hls.loadLevel;
    const l = cur >= 0 ? lvls[cur] : null;
    const tag = l?.height ? `${l.height}p` : '';
    qualBtn.lastChild.textContent = hls.autoLevelEnabled ? (tag ? `Авто (${tag})` : 'Авто') : (tag || 'Якість');
  };

  const toggleQualMenu = () => {
    if (!qualMenu.hidden) { qualMenu.hidden = true; showControls(); return; }
    const lvls = hls?.levels || [];
    if (lvls.length < 2) return;
    clear(qualMenu);
    const addOpt = (label, lvlIdx, active) => {
      qualMenu.append(h('button', {
        class: `pl-menu-item${active ? ' on' : ''}`, type: 'button',
        onclick: () => {
          if (hls) hls.currentLevel = lvlIdx;
          qualMenu.hidden = true;
          refreshQualBtn();
          showControls();
        },
      }, h('span', { class: 'pl-menu-check' }, active ? icon('check') : null), h('span', { text: label })));
    };
    addOpt('Авто (найкраща)', -1, hls.autoLevelEnabled);
    const seenH = new Set();
    [...lvls.map((l, i) => ({ l, i })).sort((a, b) => (b.l.height || 0) - (a.l.height || 0) || (b.l.bitrate || 0) - (a.l.bitrate || 0))].forEach(({ l, i }) => {
      const hVal = l.height || Math.round((l.bitrate || 0) / 1000);
      if (seenH.has(hVal)) return;
      seenH.add(hVal);
      const mbps = l.bitrate ? ` · ${(l.bitrate / 1e6).toFixed(1).replace('.', ',')} Мбіт/с` : '';
      addOpt(`${l.height ? `${l.height}p` : `${hVal}k`}${mbps}`, i, !hls.autoLevelEnabled && hls.currentLevel === i);
    });
    qualMenu.hidden = false;
    showControls(true);
  };

  const showErr = (msg) => {
    stage.classList.remove('loading');
    errBox.hidden = false;
    put(clear(errBox),
      h('p', { text: msg }),
      h('div', { class: 'form-row' },
        h('button', { class: 'btn btn-main btn-sm', type: 'button', onclick: () => switchTo(idx), text: 'Повторити' }),
        h('button', { class: 'btn btn-plain btn-sm', type: 'button', onclick: () => switchTo((idx + 1) % channels.length), text: 'Наступний канал' })));
  };

  async function switchTo(newIdx) {
    if (destroyed) return;
    idx = ((newIdx % channels.length) + channels.length) % channels.length;
    const ch = channels[idx];
    document.title = `${ch.name} – ТБ · FILMIX`;
    setHashSilently(`#/tv/${encodeURIComponent(ch.id)}`);
    chNameEl.textContent = ch.name;
    chGroupEl.textContent = ch.group;
    errBox.hidden = true;
    qualMenu.hidden = true;
    qualBtn.hidden = true;
    retries = 0;
    stage.classList.add('loading');
    showControls();
    if (drawerOpen) drawDrawer();

    if (hls) { try { hls.destroy(); } catch { /* ignore */ } hls = null; }
    try { video.pause(); video.removeAttribute('src'); video.load(); } catch { /* ignore */ }

    await mediaToken().catch(() => null);
    if (!HlsCls) HlsCls = await loadHls();
    if (destroyed) return;
    const src = mediaUrl(ch.hls_url);

    if (HlsCls && HlsCls.isSupported()) {
      hls = new HlsCls({
        startLevel: -1,
        abrEwmaDefaultEstimate: 6_000_000,
        enableWorker: true,
        lowLatencyMode: false,
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 8,
        manifestLoadingTimeOut: 18000,
        levelLoadingTimeOut: 18000,
        fragLoadingTimeOut: 22000,
        manifestLoadingMaxRetry: 4,
        levelLoadingMaxRetry: 4,
        fragLoadingMaxRetry: 6,
      });
      hls.on(HlsCls.Events.MANIFEST_PARSED, () => {
        refreshQualBtn();
        video.play().catch(() => {
          video.muted = true;
          syncMute();
          video.play().catch(() => {});
        });
      });
      hls.on(HlsCls.Events.LEVEL_SWITCHED, refreshQualBtn);
      hls.on(HlsCls.Events.FRAG_LOADED, () => { retries = 0; });
      hls.on(HlsCls.Events.ERROR, (_, data) => {
        if (!data.fatal || destroyed) return;
        if (data.type === HlsCls.ErrorTypes.MEDIA_ERROR && retries < 3) {
          retries += 1;
          hls.recoverMediaError();
          return;
        }
        if (data.type === HlsCls.ErrorTypes.NETWORK_ERROR && retries < 3) {
          retries += 1;
          setTimeout(() => { if (!destroyed && hls) hls.startLoad(); }, 1000 * retries);
          return;
        }
        showErr(`Канал «${ch.name}» тимчасово не відповідає.`);
      });
      hls.attachMedia(video);
      hls.loadSource(src);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
      video.play().catch(() => {});
    } else {
      showErr('Браузер не підтримує HLS.');
    }
  }

  const syncMute = () => {
    const m = video.muted || video.volume === 0;
    muteBtn.setAttribute('aria-pressed', String(m));
    muteBtn.firstChild.replaceWith(icon(m ? 'mute' : 'audio'));
    muteBtn.lastChild.textContent = m ? 'Увімк. звук' : 'Звук';
  };
  const toggleFs = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch { /* ignore */ }
  };
  const syncFs = () => {
    const on = document.fullscreenElement === stage;
    fsBtn.firstChild.replaceWith(icon(on ? 'fsExit' : 'fs'));
    fsBtn.lastChild.textContent = on ? 'Вийти' : 'Весь екран';
  };

  video.addEventListener('playing', () => { stage.classList.remove('loading'); errBox.hidden = true; showControls(); });
  video.addEventListener('waiting', () => stage.classList.add('loading'));
  video.addEventListener('pause', () => showControls(true));
  video.addEventListener('click', () => {
    if (drawerOpen) { setDrawer(false); return; }
    if (!qualMenu.hidden) { qualMenu.hidden = true; return; }
    if (stage.classList.contains('controls-on')) stage.classList.remove('controls-on');
    else showControls();
  });

  backBtn.addEventListener('click', () => goBack('#/tv'));
  prevBtn.addEventListener('click', () => switchTo(idx - 1));
  nextBtn.addEventListener('click', () => switchTo(idx + 1));
  listBtn.addEventListener('click', () => setDrawer(!drawerOpen));
  drawerClose.addEventListener('click', () => setDrawer(false));
  qualBtn.addEventListener('click', toggleQualMenu);
  muteBtn.addEventListener('click', () => { video.muted = !video.muted; syncMute(); showControls(); });
  fsBtn.addEventListener('click', toggleFs);
  stage.addEventListener('pointermove', () => showControls());
  document.addEventListener('fullscreenchange', syncFs);

  const onKey = (ev) => {
    if (ev.target && ['INPUT', 'TEXTAREA'].includes(ev.target.tagName)) {
      if (ev.key === 'Escape') { ev.preventDefault(); setDrawer(false); }
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      if (!qualMenu.hidden) { qualMenu.hidden = true; return; }
      if (drawerOpen) { setDrawer(false); return; }
      goBack('#/tv');
    } else if (ev.key === 'ArrowUp' || ev.key === 'PageUp' || ev.key === 'ChannelUp') {
      ev.preventDefault();
      switchTo(idx - 1);
    } else if (ev.key === 'ArrowDown' || ev.key === 'PageDown' || ev.key === 'ChannelDown') {
      ev.preventDefault();
      switchTo(idx + 1);
    } else if (ev.key === 'c' || ev.key === 'C' || ev.key === 'l' || ev.key === 'L') {
      ev.preventDefault();
      setDrawer(!drawerOpen);
    } else if (ev.key === 'm' || ev.key === 'M') {
      ev.preventDefault();
      video.muted = !video.muted; syncMute(); showControls();
    } else if (ev.key === 'f' || ev.key === 'F') {
      ev.preventDefault();
      toggleFs();
    } else if (ev.key === ' ' || ev.key === 'k' || ev.key === 'K') {
      ev.preventDefault();
      if (video.paused) video.play().catch(() => {}); else video.pause();
    }
  };
  document.addEventListener('keydown', onKey);

  switchTo(idx);
  stage.focus({ preventScroll: true });

  return () => {
    destroyed = true;
    clearTimeout(hideTimer);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('fullscreenchange', syncFs);
    if (document.fullscreenElement === stage) document.exitFullscreen().catch(() => {});
    if (hls) { try { hls.destroy(); } catch { /* ignore */ } hls = null; }
    try { video.pause(); video.removeAttribute('src'); video.load(); } catch { /* ignore */ }
  };
}
