'use strict';

const $ = id => document.getElementById(id);
const main = $('main');
const PAGE = 24;

let all = [];                 // every devotion, newest first
const byId = new Map();
const bySeries = new Map();   // name -> devotions, oldest first
const byTheme = new Map();    // name -> devotions, newest first

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const fmt = (iso, opts) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'UTC', ...opts });
const longDate = iso => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = iso => fmt(iso, { day: 'numeric', month: 'short', year: 'numeric' });
const img = (d, width) => d.image ? `${esc(d.image)}?format=${width}w` : '';
const normal = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const ICON = {
  read: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4.5C6 3.6 9 4 11.2 5.5v14C9 18 6 17.600 3 18.500zM21 4.500C18 3.600 15 4 12.800 5.500v14c2.200-1.500 5.200-1.900 8.200-1z"/></svg>',
  watch: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18v14H3zm7 3.500v7l6-3.500z" fill-rule="evenodd"/></svg>',
  listen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0-9 9v6a3 3 0 0 0 3 3h2v-8H5v-1a7 7 0 0 1 14 0v1h-3v8h2a3 3 0 0 0 3-3v-6a9 9 0 0 0-9-9z"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>'
};

const seriesOf = d => d.series[0] || '';
const partOf = d => {
  const s = bySeries.get(seriesOf(d));
  return s && s.length > 1 ? s.indexOf(d) + 1 : 0;
};

function itemHtml(d, { showSeries = true, current = false } = {}) {
  const part = partOf(d);
  const bits = [shortDate(d.date)];
  if (showSeries && seriesOf(d)) bits.push(esc(seriesOf(d)));
  if (!showSeries && part) bits.push(`Part ${part}`);
  return `<li><a class="item" href="#/d/${d.id}"${current ? ' aria-current="page"' : ''}>
    ${d.image ? `<img src="${img(d, 300)}" alt="" loading="lazy">` : '<span class="blank"></span>'}
    <span><strong>${esc(d.title)}</strong><small>${bits.join(' · ')}</small></span></a></li>`;
}

// Fills `box` with a list, a page at a time.
function pagedList(box, items, opts) {
  box.innerHTML = '<ul class="list"></ul>';
  const ul = box.firstChild;
  let shown = 0;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'more'; btn.textContent = 'Show more';
  const add = () => {
    ul.insertAdjacentHTML('beforeend', items.slice(shown, shown + PAGE).map(d => itemHtml(d, opts)).join(''));
    shown += PAGE;
    if (shown >= items.length) btn.remove(); else box.append(btn);
  };
  btn.onclick = () => { const next = shown; add(); ul.children[next]?.querySelector('a').focus({ preventScroll: true }); };
  add();
}

/* ---------- search ---------- */
function search(query) {
  const words = normal(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const hits = [];
  for (const d of all) {
    let score = 0;
    for (const w of words) {
      const s = (d._title.includes(' ' + w) ? 8 : 0) + (d._series.includes(' ' + w) ? 5 : 0)
        + (d._themes.includes(' ' + w) ? 5 : 0) + (d._excerpt.includes(' ' + w) ? 1 : 0);
      if (!s) { score = 0; break; }
      score += s;
    }
    if (score) hits.push([score, d]);
  }
  return hits.sort((a, b) => b[0] - a[0] || (a[1].date < b[1].date ? 1 : -1)).map(h => h[1]);
}
const matchNames = (map, query) => {
  const words = normal(query).split(' ').filter(Boolean);
  return [...map.keys()].filter(n => { const t = ' ' + normal(n); return words.every(w => t.includes(' ' + w)); });
};
const chip = (kind, name, list) => `<li><a href="#/${kind}/${enc(name)}">${esc(name)}<small>${list.length}</small></a></li>`;

/* ---------- screens ---------- */
function todayScreen() {
  const d = all[0];
  const n = new Date();
  const localDay = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  const isToday = d.date.slice(0, 10) === localDay;
  const series = seriesOf(d);
  const inSeries = (bySeries.get(series) || []).filter(x => x !== d).reverse();
  const recent = all.slice(1).filter(x => !inSeries.includes(x)).slice(0, 8);
  const top = [...byTheme].sort((a, b) => b[1].length - a[1].length).slice(0, 12);
  main.innerHTML = `
    <section class="lead"><div class="wrap split">
      <a href="#/d/${d.id}" tabindex="-1" aria-hidden="true"><img class="media" src="${img(d, 1000)}" alt=""></a>
      <div>
        <p class="soft">${isToday ? "Today's devotion" : 'Latest devotion'}, ${longDate(d.date)}</p>
        <h1><a href="#/d/${d.id}">${esc(d.title)}</a></h1>
        <p>${esc(d.excerpt)}</p>
        <div class="actions">
          <a class="btn main" href="#/d/${d.id}">${ICON.read}Read</a>
          ${d.video ? `<a class="btn" href="#/d/${d.id}/watch">${ICON.watch}Watch</a>` : ''}
          ${d.audio ? `<button type="button" class="btn" data-listen="${d.id}">${ICON.listen}Listen</button>` : ''}
        </div>
      </div>
    </div></section>
    <div class="wrap">
      ${notifyCard()}
      ${inSeries.length ? `<section class="section"><header><h2>More from ${esc(series)}</h2></header>
        <ul class="list">${inSeries.slice(0, 6).map(x => itemHtml(x, { showSeries: false })).join('')}</ul></section>` : ''}
      <section class="section"><header><h2>Find a devotion about</h2><a href="#/browse/themes">All themes</a></header>
        <ul class="chips">${top.map(([n, l]) => chip('theme', n, l)).join('')}</ul></section>
      <section class="section"><header><h2>Earlier devotions</h2><a href="#/browse">All series</a></header>
        <ul class="list">${recent.map(x => itemHtml(x)).join('')}</ul></section>
    </div>`;
  return 'Today';
}

function browseScreen(tab, query) {
  main.innerHTML = `<div class="wrap">
    <h1>Search devotions</h1>
    <form class="search" role="search"><input id="q" type="search" autocomplete="off" aria-label="Search by theme, series or title" placeholder="Try prayer, grief or Christmas" value="${esc(query)}"></form>
    <div id="results"></div></div>`;
  const box = $('results'), input = $('q');
  const draw = () => {
    const q = input.value.trim();
    if (normal(q)) drawResults(box, q); else drawBrowse(box, tab);
  };
  input.oninput = () => {
    const q = input.value.trim();
    const path = tab === 'themes' ? '#/browse/themes' : '#/browse';
    history.replaceState(null, '', path + (q ? `?q=${enc(q)}` : ''));
    draw();
  };
  input.form.onsubmit = e => { e.preventDefault(); input.blur(); };
  draw();
  return 'Search';
}

function drawResults(box, q) {
  const hits = search(q);
  const series = matchNames(bySeries, q).slice(0, 6), themes = matchNames(byTheme, q).slice(0, 6);
  box.innerHTML = `
    ${themes.length ? `<section class="section"><h2 class="letter">Themes</h2><ul class="chips">${themes.map(n => chip('theme', n, byTheme.get(n))).join('')}</ul></section>` : ''}
    ${series.length ? `<section class="section"><h2 class="letter">Series</h2><ul class="chips">${series.map(n => chip('series', n, bySeries.get(n))).join('')}</ul></section>` : ''}
    <h2 class="letter">Devotions</h2>
    <p class="count" role="status">${hits.length ? plural(hits.length, 'devotion') + ' found' : `Nothing found for “${esc(q)}”. Try a single word, or choose from the list of <a href="#/browse/themes">themes</a>.`}</p>
    <div id="hits"></div>`;
  if (hits.length) pagedList($('hits'), hits);
}

function drawBrowse(box, tab) {
  const themes = tab === 'themes';
  let html = `<nav class="tabs" aria-label="Browse by">
    <a href="#/browse"${themes ? '' : ' aria-current="page"'}>Series</a>
    <a href="#/browse/themes"${themes ? ' aria-current="page"' : ''}>Themes</a></nav>`;
  if (themes) {
    const groups = new Map();
    for (const name of [...byTheme.keys()].sort((a, b) => a.localeCompare(b))) {
      const k = name[0].toUpperCase();
      groups.set(k, [...(groups.get(k) || []), name]);
    }
    html += [...groups].map(([k, names]) => `<h2 class="letter">${esc(k)}</h2><ul class="chips">${names.map(n => chip('theme', n, byTheme.get(n))).join('')}</ul>`).join('');
  } else {
    const years = new Map();
    const newest = l => l[l.length - 1];
    for (const e of [...bySeries].sort((a, b) => newest(a[1]).date < newest(b[1]).date ? 1 : -1)) {
      const y = newest(e[1]).date.slice(0, 4);
      years.set(y, [...(years.get(y) || []), e]);
    }
    html += [...years].map(([y, list]) => `<h2 class="letter">${y}</h2><ul class="list">${list.map(([name, l]) => `
      <li><a class="item" href="#/series/${enc(name)}">
      ${l[0].image ? `<img src="${img(l[0], 300)}" alt="" loading="lazy">` : '<span class="blank"></span>'}
      <span><strong>${esc(name)}</strong><small>${plural(l.length, 'devotion')} · ${fmt(newest(l).date, { month: 'long' })}</small></span></a></li>`).join('')}</ul>`).join('');
  }
  box.innerHTML = html;
}

function groupScreen(kind, name) {
  const list = (kind === 'series' ? bySeries : byTheme).get(name);
  if (!list) return missing();
  main.innerHTML = `<div class="wrap">
    <a href="${kind === 'series' ? '#/browse' : '#/browse/themes'}">${kind === 'series' ? 'All series' : 'All themes'}</a>
    <h1 style="margin-top:.5rem">${esc(name)}</h1>
    <p class="count">${plural(list.length, 'devotion')}${kind === 'series' ? '' : ', newest first'}</p>
    <div id="hits"></div></div>`;
  pagedList($('hits'), list, { showSeries: kind !== 'series' });
  return name;
}

function missing() {
  main.innerHTML = '<div class="wrap"><h1>We couldn\'t find that page</h1><p><a href="#/">Go to the latest devotion</a> or <a href="#/browse">search all devotions</a>.</p></div>';
  return 'Not found';
}

// A notification can arrive before this phone has fetched the new list, so check again before giving up.
let lastTried = null;
function notHereYet(id) {
  if (lastTried === id) { lastTried = null; return missing(); }
  lastTried = id;
  main.innerHTML = '<p class="notice">Loading the devotion…</p>';
  load().then(route, () => { lastTried = null; missing(); });
  return 'Loading';
}

const showVideo = d => {
  audio.pause();
  $('stage').innerHTML = `<iframe class="media" title="Video: ${esc(d.title)}" src="https://www.youtube.com/embed/${enc(d.video)}?autoplay=1&rel=0&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
};

function devotionScreen(id, mode) {
  const d = byId.get(id);
  if (!d) return notHereYet(id);
  lastTried = null;
  const series = seriesOf(d), part = partOf(d), list = bySeries.get(series) || [];
  main.innerHTML = `
    <section class="lead"><div class="wrap split">
      <div id="stage">${d.image ? `<img class="media" src="${img(d, 1000)}" alt="">` : ''}</div>
      <div>
        <p class="soft">${longDate(d.date)}</p>
        <h1>${esc(d.title)}</h1>
        ${series ? `<p><a href="#/series/${enc(series)}">${esc(series)}</a>${part ? `, part ${part}` : ''}</p>` : ''}
        <div class="actions">
          ${d.video ? `<button type="button" class="btn main" id="watch">${ICON.watch}Watch</button>` : ''}
          ${d.audio ? `<button type="button" class="btn${d.video ? '' : ' main'}" data-listen="${d.id}">${ICON.listen}Listen</button>` : ''}
        </div>
      </div>
    </div></section>
    <div class="wrap reading">
      <article><div class="prose" id="prose"><p>Loading…</p></div>
        <p class="support">These daily devotions are free for you to enjoy. If you are able to support the work Luke does, <a href="https://lukepowellministries.com/support-this-ministry" target="_blank" rel="noopener">you can donate here</a>.</p>
      </article>
      <aside class="side">
        ${d.themes.length ? `<section class="section"><h2>Themes</h2><ul class="chips">${d.themes.map(n => chip('theme', n, byTheme.get(n))).join('')}</ul></section>` : ''}
        ${list.length > 1 ? `<section class="section"><h2>In this series</h2><ul class="list">${nearby(list, d).map(x => itemHtml(x, { showSeries: false, current: x === d })).join('')}</ul>
          ${list.length > 7 ? `<p><a href="#/series/${enc(series)}">See all ${list.length}</a></p>` : ''}</section>` : ''}
      </aside>
    </div>`;
  if (d.video) $('watch').onclick = () => showVideo(d);
  if (mode === 'watch') {
    // Drop /watch from the address so coming back here doesn't restart the video.
    history.replaceState(null, '', `#/d/${id}`);
    if (d.video) showVideo(d);
  }
  fetch(`data/posts/${id}.json`).then(r => { if (!r.ok) throw 0; return r.json(); }).then(p => {
    if (!location.hash.includes(id)) return;
    // The importer only lets plain text tags through, so this is safe to insert.
    $('prose').innerHTML = p.html || `<p>This devotion has no written text here. <a href="${esc(p.url)}" target="_blank" rel="noopener">Open it on the website</a>.</p>`;
  }).catch(() => { if ($('prose')) $('prose').innerHTML = "<p>The text couldn't load. Check your connection and open this devotion again.</p>"; });
  return d.title;
}
const nearby = (list, d) => {
  const start = Math.max(0, Math.min(list.indexOf(d) - 3, list.length - 7));
  return list.slice(start, start + 7);
};

/* ---------- audio player: keeps playing while people move around the app ---------- */
const audio = $('audio');
let current = null, seeking = false;
const clock = s => Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';
const failed = () => { $('playerError').textContent = "The audio couldn't play. Check your connection and try again."; $('playerError').hidden = false; };
const start = () => audio.play().catch(e => { if (e.name !== 'AbortError') failed(); });

function listen(d) {
  const iframe = main.querySelector('iframe');
  if (iframe) iframe.closest('#stage').innerHTML = d.image ? `<img class="media" src="${img(d, 1000)}" alt="">` : '';
  $('playerError').hidden = true;
  if (current?.id !== d.id) {
    current = d;
    audio.src = d.audio;
    $('playerTitle').textContent = d.title;
    $('playerTitle').href = `#/d/${d.id}`;
    $('seek').value = 0; $('now').textContent = $('total').textContent = '0:00';
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: d.title, artist: 'Luke Powell', album: seriesOf(d) || 'Daily Devotions', artwork: d.image ? [{ src: `${d.image}?format=500w` }] : [] });
      navigator.mediaSession.setActionHandler('seekbackward', () => skip(-15));
      navigator.mediaSession.setActionHandler('seekforward', () => skip(15));
    }
  }
  $('player').hidden = false;
  document.body.classList.add('playing-dock');
  start();
}
const skip = s => { audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + s)); };
const paint = () => {
  $('toggle').innerHTML = audio.paused ? ICON.play : ICON.pause;
  $('toggle').setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
};
audio.onplay = audio.onpause = audio.onended = paint;
audio.onerror = () => { if (current) failed(); };
audio.onloadedmetadata = () => { $('seek').max = Math.floor(audio.duration); $('total').textContent = clock(audio.duration); };
audio.ontimeupdate = () => { if (!seeking) { $('seek').value = audio.currentTime; $('now').textContent = clock(audio.currentTime); } };
$('seek').oninput = e => { seeking = true; $('now').textContent = clock(+e.target.value); };
$('seek').onchange = e => { audio.currentTime = +e.target.value; seeking = false; };
$('toggle').onclick = () => audio.paused ? start() : audio.pause();
$('back15').onclick = () => skip(-15);
$('fwd15').onclick = () => skip(15);
$('closePlayer').onclick = () => {
  audio.pause(); current = null; audio.removeAttribute('src');
  $('player').hidden = true; document.body.classList.remove('playing-dock');
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-listen]');
  if (b) listen(byId.get(b.dataset.listen));
});

/* ---------- moving between screens ---------- */
const scrolls = new Map();
let shownHash = null, followedLink = false;
document.addEventListener('click', e => { if (e.target.closest('a[href^="#/"]')) { followedLink = true; scrolls.set(shownHash, scrollY); } });
$('skip').onclick = e => { e.preventDefault(); main.focus(); };
addEventListener('scroll', () => { if (shownHash !== null && shownHash === location.hash) scrolls.set(shownHash, scrollY); }, { passive: true });
history.scrollRestoration = 'manual';

function route() {
  const hash = location.hash;
  const [path, qs] = (hash || '#/').slice(2).split('?');
  const [screen, a, b] = path.split('/').map(s => { try { return decodeURIComponent(s); } catch { return s; } });
  let title;
  if (!screen) title = todayScreen();
  else if (screen === 'browse') title = browseScreen(a, new URLSearchParams(qs).get('q') || '');
  else if (screen === 'series' || screen === 'theme') title = groupScreen(screen, a);
  else if (screen === 'notifications') title = notificationsScreen();
  else if (screen === 'd') title = devotionScreen(a, b);
  else title = missing();
  document.title = `${title} | Luke Powell Devotions`;
  for (const l of document.querySelectorAll('[data-nav]')) {
    const on = l.dataset.nav === (!screen ? 'today' : ['browse', 'series', 'theme'].includes(screen) ? 'browse' : '');
    if (on) l.setAttribute('aria-current', 'page'); else l.removeAttribute('aria-current');
  }
  const goBack = !followedLink && shownHash !== null;
  scrollTo(0, goBack ? scrolls.get(hash) || 0 : 0);
  if (shownHash !== null) main.focus({ preventScroll: true });
  shownHash = location.hash; followedLink = false;
}

let loadedAt = 0;
async function load() {
  const r = await fetch('data/index.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error(r.status);
  all = (await r.json()).devotions;
  loadedAt = Date.now();
  byId.clear(); bySeries.clear(); byTheme.clear();
  const push = (map, k, d) => map.has(k) ? map.get(k).push(d) : map.set(k, [d]);
  for (const d of all) {
    byId.set(d.id, d);
    d.series.forEach(s => push(bySeries, s, d));
    d.themes.forEach(t => push(byTheme, t, d));
    d._title = ' ' + normal(d.title);
    d._series = ' ' + normal(d.series.join(' '));
    d._themes = ' ' + normal(d.themes.join(' '));
    d._excerpt = ' ' + normal(d.excerpt);
  }
  bySeries.forEach(l => l.reverse());
}

// Phones keep apps open for days: look for new devotions when someone comes back to it.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !loadedAt || Date.now() - loadedAt < 15 * 60000) return;
  const newest = all[0].id;
  try { await load(); } catch { return; }
  if (all[0].id !== newest && (location.hash || '#/') === '#/') route();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

addEventListener('DOMContentLoaded', () => load().then(() => {
  paint();
  route();
  addEventListener('hashchange', route);
}).catch(() => { main.innerHTML = '<p class="notice">The devotions couldn\'t load. Check your connection and reopen the app.</p>'; }));
