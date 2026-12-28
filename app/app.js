'use strict';

const $ = id => document.getElementById(id);
const main = $('main');
const PAGE = 24;

let all = [];                 // every devotion, newest first
const byId = new Map();
const bySeries = new Map();   // name -> devotions, oldest first
const byTheme = new Map();    // name -> devotions, newest first
let bible = { image: '', readings: [] };   // Bible in 2 Years, in reading order
let music = [];               // the sections of the Music page, each with its items, newest first
let books = [];                // kept by hand in data/books/index.json
let topics = [];               // what people can be notified about
let podcast = {};              // devotion id -> its podcast episode
let sermons = null;           // built like a music section; its groups are the sermon series

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const fmt = (iso, opts) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'UTC', ...opts });
const longDate = iso => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = iso => fmt(iso, { day: 'numeric', month: 'short', year: 'numeric' });
const fromYouTube = d => d.image?.includes('i.ytimg.com');
const img = (d, width) => !d.image ? ''
  : fromYouTube(d) ? esc(width > 500 ? d.image : d.image.replace('hqdefault', 'mqdefault'))
  : `${esc(d.image)}?format=${width}w`;
const normal = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const ICON = {
  pray: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.500 2.200c-1.100 0-1.900.8-2.100 1.900L8.300 10.300 5 14.700l4.300 4.300 2.200-2.700zM12.500 2.200c1.100 0 1.900.8 2.100 1.900l1.100 6.200 3.300 4.400-4.300 4.300-2.200-2.700zM4.100 15.700l4.300 4.300-2.200 2.100-4.400-4.300zM19.900 15.700l-4.300 4.300 2.200 2.100 4.400-4.300z"/></svg>',
  read: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4.5C6 3.6 9 4 11.2 5.5v14C9 18 6 17.600 3 18.500zM21 4.500C18 3.600 15 4 12.800 5.500v14c2.200-1.500 5.200-1.900 8.200-1z"/></svg>',
  watch: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18v14H3zm7 3.500v7l6-3.500z" fill-rule="evenodd"/></svg>',
  listen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0-9 9v6a3 3 0 0 0 3 3h2v-8H5v-1a7 7 0 0 1 14 0v1h-3v8h2a3 3 0 0 0 3-3v-6a9 9 0 0 0-9-9z"/></svg>',
  spotify: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z"/><path d="M6.4 9.300c3.700-1.100 7.900-.7 11.200 1.200M7 12.500c3.100-.9 6.500-.5 9.200 1.100M7.600 15.500c2.500-.7 5.100-.4 7.300.9" fill="none" stroke="var(--black)" stroke-width="1.600" stroke-linecap="round"/></svg>',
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
function pagedList(box, items, opts, html = itemHtml) {
  box.innerHTML = '<ul class="list"></ul>';
  const ul = box.firstChild;
  let shown = 0;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'more'; btn.textContent = 'Show more';
  const add = () => {
    ul.insertAdjacentHTML('beforeend', items.slice(shown, shown + PAGE).map(d => html(d, opts)).join(''));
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
// The newest devotion, at the top of both Home and Devotions.
function leadHtml(d) {
  const n = new Date();
  const localDay = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  const isToday = d.date.slice(0, 10) === localDay;
  return `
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
    </div></section>`;
}

function homeScreen() {
  const latest = latestReading(), place = getPlace();
  main.innerHTML = `${leadHtml(all[0])}
    <div class="wrap">
      ${notifyCard()}
      ${latestMusic().length ? `<section class="section"><header><h2>Music</h2><a href="#/music">All music</a></header>
        <ul class="list">${latestMusic().map(([s, m, label]) => musicItem(s, m, label)).join('')}</ul></section>` : ''}
      ${sermons ? `<section class="section"><header><h2>Sermons</h2><a href="#/sermons">All sermons</a></header>
        <ul class="list">${musicItem(sermons, sermons.items[0], 'Latest sermon')}</ul></section>` : ''}
      ${latest ? `<section class="section"><header><h2>Bible in 2 Years</h2><a href="#/bible">All weeks</a></header>
        <ul class="list">
          ${readingItem(latest, `Latest reading, ${fmt(latest.date, { weekday: 'long', day: 'numeric', month: 'long' })}`)}
          ${place && place !== latest ? readingItem(place, 'Your place') : ''}
          ${place ? '' : readingItem(bible.readings[0], 'New to this? Start at Week 1', '/start')}
        </ul></section>` : ''}
    </div>`;
  return 'Home';
}

function todayScreen() {
  const d = all[0];
  const series = seriesOf(d);
  const inSeries = (bySeries.get(series) || []).filter(x => x !== d).reverse();
  const recent = all.slice(1).filter(x => !inSeries.includes(x)).slice(0, 8);
  const top = [...byTheme].sort((a, b) => b[1].length - a[1].length).slice(0, 12);
  main.innerHTML = `${leadHtml(d)}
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
  main.innerHTML = '<div class="wrap"><h1>We couldn\'t find that page</h1><p><a href="#/devotions">Go to the latest devotion</a> or <a href="#/browse">search all devotions</a>.</p></div>';
  return 'Not found';
}

// A notification can arrive before this phone has fetched the new list, so check again before giving up.
let lastTried = null;
function notHereYet(id) {
  if (lastTried === id) { lastTried = null; return missing(); }
  lastTried = id;
  main.innerHTML = '<p class="notice">Loading…</p>';
  load().then(route, () => { lastTried = null; missing(); });
  return 'Loading';
}

// No autoplay: YouTube only counts a view when its own play button is pressed.
const showVideo = (d, list) => {
  audio.pause();
  const what = list ? `videoseries?list=${enc(list)}&` : `${enc(d.video)}?`;
  $('stage').innerHTML = `<iframe class="media" title="Video: ${esc(d.title)}" src="https://www.youtube.com/embed/${what}rel=0&playsinline=1" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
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
          ${d.spotify ? `<a class="btn" href="https://open.spotify.com/episode/${enc(d.spotify)}" target="_blank" rel="noopener" aria-label="Open in Spotify">${ICON.spotify}Spotify</a>` : ''}
        </div>
      </div>
    </div></section>
    <div class="wrap reading">
      <article><div class="prose" id="prose"><p>Loading…</p></div>
        <p class="support">These daily devotions are free for you to enjoy. If you are able to support the work Luke does, <a href="#/support">you can donate here</a>.</p>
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

/* ---------- Bible in 2 Years ---------- */
const latestReading = () => bible.readings.reduce((a, b) => !a || b.date > a.date ? b : a, null);
const passageLine = r => r.passages.map(esc).join(' · ');
const openWeeks = new Set();   // weeks someone has unfolded, so they are still open when they come back

// Each person's place is kept on their own device. The title is a second way to find it if a post is replaced.
function getPlace() {
  try {
    const p = JSON.parse(localStorage.getItem('bible-place'));
    return p && (bible.readings.find(r => r.id === p.id) || bible.readings.find(r => r.title === p.title)) || null;
  } catch { return null; }
}
function setPlace(r) {
  try { localStorage.setItem('bible-place', JSON.stringify({ id: r.id, title: r.title })); } catch { /* storage is blocked: carry on without it */ }
}
// Reading on moves the place along. Looking back, or jumping to another week, leaves it where it is.
function followPlace(r) {
  const place = getPlace();
  if (!place) return setPlace(r);
  const step = bible.readings.indexOf(r) - bible.readings.indexOf(place);
  if (step === 1 || (step > 0 && r.week === place.week)) setPlace(r);
}

const readingItem = (r, label, end = '') => `<li><a class="item" href="#/b/${r.id}${end}">
  ${bible.image ? `<img src="${img(bible, 300)}" alt="" loading="lazy">` : '<span class="blank"></span>'}
  <span><small>${esc(label)}</small><strong>${esc(r.title)}</strong><small>${passageLine(r)}</small></span></a></li>`;

function dayList(list, shown) {
  const place = getPlace();
  return `<ul class="days">${list.map(r => `<li><a class="day" href="#/b/${r.id}"${r === shown ? ' aria-current="page"' : ''}>
    <strong>${esc(r.title.replace(/^Week \d+\s+/, ''))}</strong>${r === place ? '<span class="here">Your place</span>' : ''}
    <small>${passageLine(r)}</small></a></li>`).join('')}</ul>`;
}

function bibleScreen() {
  const list = bible.readings, latest = latestReading(), place = getPlace();
  if (!latest) {
    main.innerHTML = '<div class="wrap"><h1>Bible in 2 Years</h1><p>The readings couldn\'t load. Check your connection and reopen the app.</p></div>';
    return 'Bible in 2 Years';
  }
  const weeks = new Map();
  for (const r of list) weeks.set(r.week, [...(weeks.get(r.week) || []), r]);
  const books = l => [...new Set(l.flatMap(r => r.day < 6 ? r.passages : []).map(p => p.replace(/[\s\d:,–-]+$/, '').replace(/^Psalm$/, 'Psalms')))].join(', ');
  main.innerHTML = `
    <section class="lead"><div class="wrap split">
      ${bible.image ? `<img class="media" src="${img(bible, 1000)}" alt="">` : ''}
      <div>
        <h1>Bible in 2 Years</h1>
        <p>${place ? `Your place is <strong>${esc(place.title)}</strong>.` : 'Three short readings a day, Monday to Friday, with the weekend to catch up. Start whenever you like.'}</p>
        <div class="actions">
          ${place ? `<a class="btn main" href="#/b/${place.id}">${ICON.read}Continue reading</a>`
            : `<a class="btn main" href="#/b/${list[0].id}/start">Start at Week 1</a>`}
          ${place === latest ? '' : `<a class="btn" href="#/b/${latest.id}">Latest reading</a>`}
        </div>
      </div>
    </div></section>
    <div class="wrap">
      <h2 style="margin-bottom:.8rem">All weeks</h2>
      <ul class="weeks">${[...weeks].map(([n, l]) => `<li><details data-week="${n}"${openWeeks.has(n) || place?.week === n ? ' open' : ''}>
        <summary><strong>Week ${n}</strong>${place?.week === n ? '<span class="here">Your place</span>' : ''}<small>${esc(books(l))}</small></summary>
        ${dayList(l)}</details></li>`).join('')}</ul>
    </div>`;
  for (const el of main.querySelectorAll('details')) {
    el.ontoggle = () => { openWeeks[el.open ? 'add' : 'delete'](+el.dataset.week); };
  }
  return 'Bible in 2 Years';
}

function readingScreen(id, mode) {
  const list = bible.readings, at = list.findIndex(r => r.id === id), r = list[at];
  if (!r) return notHereYet(id);
  lastTried = null;
  if (mode === 'start') {
    setPlace(r);
    history.replaceState(null, '', `#/b/${id}`);
  } else followPlace(r);
  const place = getPlace(), before = list[at - 1], after = list[at + 1];
  main.innerHTML = `
    <section class="lead"><div class="wrap">
      <p class="soft"><a href="#/bible">Bible in 2 Years</a></p>
      <h1>${esc(r.title)}</h1>
      ${r.passages.length ? `<ul class="passages">${r.passages.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
    </div></section>
    <div class="wrap reading">
      <article>
        ${place && place !== r ? `<div class="card place" id="placeCard"><p>Your place is still <a href="#/b/${place.id}">${esc(place.title)}</a>.</p>
          <div class="actions"><button type="button" class="btn plain" id="moveHere">Move my place here</button></div></div>` : ''}
        <div class="prose" id="prose"><p>Loading…</p></div>
        <nav class="turn" aria-label="Other readings">
          ${before ? `<a class="btn plain" href="#/b/${before.id}">Back: ${esc(before.title)}</a>` : ''}
          ${after ? `<a class="btn main" href="#/b/${after.id}">Next: ${esc(after.title)}</a>` : ''}
        </nav>
        ${after ? '' : "<p>You're up to date. The next reading will be here once it's published.</p>"}
        <p class="support">If you're enjoying this programme, please consider supporting Luke <a href="#/support">with a prayer, or a donation, here</a>.</p>
      </article>
      <aside class="side"><section class="section"><h2 style="margin-bottom:.8rem">Week ${r.week}</h2>${dayList(list.filter(x => x.week === r.week), r)}</section></aside>
    </div>`;
  if ($('moveHere')) $('moveHere').onclick = () => { setPlace(r); $('placeCard').innerHTML = `<p role="status">Your place is now ${esc(r.title)}.</p>`; main.focus({ preventScroll: true }); };
  fetch(`data/bible/posts/${id}.json`).then(x => { if (!x.ok) throw 0; return x.json(); }).then(p => {
    if (!location.hash.includes(id)) return;
    // The importer only lets plain text tags through, so this is safe to insert.
    $('prose').innerHTML = p.html || `<p>This reading has no written text here. <a href="${esc(p.url)}" target="_blank" rel="noopener">Open it on the website</a>.</p>`;
  }).catch(() => { if (location.hash.includes(id) && $('prose')) $('prose').innerHTML = "<p>The text couldn't load. Check your connection and open this reading again.</p>"; });
  return r.title;
}

/* ---------- music ---------- */
const isAlbum = m => !!m.year;
// Sermons use the same list and item pages as a music section.
const sectionById = id => id === 'sermons' ? sermons : music.find(s => s.id === id);
const sectionUrl = (s, g) => (s === sermons ? '#/sermons' : `#/music/${s.id}`) + (g ? '/' + enc(g) : '');
const itemUrl = (s, m) => s === sermons ? `#/s/${m.id}` : `#/m/${s.id}/${m.id}`;
const musicCount = (l, s) => {
  if (s && s === sermons) return plural(l.length, 'sermon');
  const albums = l.filter(isAlbum).length, videos = l.length - albums;
  return [albums && plural(albums, 'album'), videos && plural(videos, 'video')].filter(Boolean).join(', ');
};
const musicWhen = m => isAlbum(m) ? m.year : [m.number && `No. ${m.number}`, shortDate(m.date)].filter(Boolean).join(' · ');
// Album covers are square, so they are shown whole. YouTube's pictures have black bars, which are cropped off.
const musicPicture = m => `<img class="media${isAlbum(m) ? '' : ' crop'}" src="${img(m, 1000)}" alt="">`;
const musicItem = (s, m, label, current) => `<li><a class="item" href="${itemUrl(s, m)}"${current ? ' aria-current="page"' : ''}>
  ${m.image ? `<img${isAlbum(m) ? ' class="whole"' : ''} src="${img(m, 300)}" alt="" loading="lazy">` : '<span class="blank"></span>'}
  <span>${label ? `<small>${esc(label)}</small>` : ''}<strong>${esc(m.title)}</strong><small>${label && s !== sermons ? esc(s.name) : musicWhen(m)}</small></span></a></li>`;

// The newest song, and the newest worship session, for Home.
function latestMusic() {
  const newest = (sections, label) => sections.flatMap(s => s.items.filter(m => !isAlbum(m)).slice(0, 1).map(m => [s, m, label]))
    .sort((a, b) => a[1].date < b[1].date ? 1 : -1).slice(0, 1);
  return [...newest(music.filter(s => s.id !== 'encounter'), 'Latest song'), ...newest(music.filter(s => s.id === 'encounter'), 'Latest worship session')];
}

function musicScreen() {
  main.innerHTML = `<div class="wrap"><h1>Music</h1>
    ${music.length ? `<ul class="tiles">${music.map(s => `<li><a class="tile" href="#/music/${s.id}">
      ${s.items[0] ? `<img class="media${isAlbum(s.items[0]) ? '' : ' crop'}" src="${img(s.items[0], 500)}" alt="">` : ''}
      <span><strong>${esc(s.name)}</strong><small>${esc(s.about)}</small><small class="tally">${musicCount(s.items)}</small></span></a></li>`).join('')}</ul>`
      : "<p>The music couldn't load. Check your connection and reopen the app.</p>"}</div>`;
  return 'Music';
}

function sermonsMissing() {
  main.innerHTML = "<div class=\"wrap\"><h1>Sermons</h1><p>The sermons couldn't load. Check your connection and reopen the app.</p></div>";
  return 'Sermons';
}

const groupItems = (s, g) => {
  const l = s.items.filter(m => m.groups.includes(g.name));
  return g.inOrder ? l.reverse() : l;
};

// The same line as on the website's Friday Classic Hymns page.
const albumLink = (url, name) => `<a href="${url}" target="_blank" rel="noopener">${name}</a>`;
const HYMN_ALBUMS = `<p>If you'd like to listen to the songs without the history and lyrics exposition, check out my ${albumLink('https://buymeacoffee.com/lukepowell/e/271281', 'Classic Hymns Volume 1')}, ${albumLink('https://buymeacoffee.com/lukepowell/e/427235', 'Classic Hymns Volume 2')} and ${albumLink('https://youtu.be/xL_rOUwKqaQ', 'Classic Hymns Volume 3')} albums.</p>`;

function musicSectionScreen(id, groupName, query) {
  const s = sectionById(id), g = groupName && s?.groups.find(x => x.name === groupName);
  if (!s || (groupName && !g)) return missing();
  const path = sectionUrl(s, g?.name);
  // Albums come first; everything else is newest first.
  const items = g ? groupItems(s, g) : [...s.items.filter(isAlbum), ...s.items.filter(m => !isAlbum(m))];
  main.innerHTML = `<div class="wrap">
    ${s === sermons ? `<h1>${esc(s.name)}</h1>` : `<a href="#/music">All music</a>
    <h1 style="margin-top:.5rem">${esc(s.name)}</h1>`}
    <p>${esc(s.about)}</p>
    ${s.id === 'hymns' ? HYMN_ALBUMS : ''}
    ${s.items.length > 12 ? `<form class="search" role="search"><input id="q" type="search" autocomplete="off" aria-label="Search ${esc(s.name)}" placeholder="Search by title or theme" value="${esc(query)}"></form>` : ''}
    ${s.groups.length ? `<ul class="chips row">${[{ name: '' }, ...s.groups].map(x => `<li><a href="${sectionUrl(s, x.name)}"${x.name === (g ? g.name : '') ? ' aria-current="page"' : ''}>${esc(x.name || 'All')}<small>${x.name ? groupItems(s, x).length : s.items.length}</small></a></li>`).join('')}</ul>` : ''}
    <p class="count" role="status" id="tally"></p>
    <div id="hits"></div></div>`;
  const input = $('q');
  const draw = () => {
    const words = normal(input?.value || '').split(' ').filter(Boolean);
    const hits = items.filter(m => words.every(w => m._text.includes(' ' + w)));
    $('tally').textContent = hits.length ? musicCount(hits, s) : 'Nothing found. Try a single word.';
    pagedList($('hits'), hits, null, m => musicItem(s, m));
  };
  const on = main.querySelector('.row [aria-current]');
  if (on) on.closest('ul').scrollLeft = on.offsetLeft - 60;
  if (input) {
    input.oninput = () => {
      const q = input.value.trim();
      history.replaceState(null, '', path + (q ? `?q=${enc(q)}` : ''));
      draw();
    };
    input.form.onsubmit = e => { e.preventDefault(); input.blur(); };
  }
  draw();
  return s.name;
}

function musicItemScreen(sectionId, id) {
  const s = sectionById(sectionId), m = s?.items.find(x => x.id === id);
  if (!m) return notHereYet(id);
  lastTried = null;
  // A numbered series is listed in its own order; otherwise show what came out around the same time.
  const series = s.groups.find(g => g.inOrder && m.groups.includes(g.name));
  const list = series ? groupItems(s, series) : s.items.filter(x => isAlbum(x) === isAlbum(m));
  main.innerHTML = `
    <section class="lead"><div class="wrap split">
      <div id="stage">${m.image ? musicPicture(m) : ''}</div>
      <div>
        <p class="soft">${isAlbum(m) ? `Album, ${m.year}` : longDate(m.date)}</p>
        <h1>${esc(m.title)}</h1>
        <p><a href="${sectionUrl(s)}">${esc(s.name)}</a>${m.number ? `, no. ${m.number}` : ''}</p>
        <div class="actions">
          ${m.list ? `<button type="button" class="btn main" id="playAlbum">${ICON.play}Play album</button>` : ''}
          ${m.video ? `<button type="button" class="btn${m.list ? '' : ' main'}" id="watch">${ICON.watch}Watch</button>` : ''}
        </div>
      </div>
    </div></section>
    <div class="wrap reading">
      <article><ul class="chips links" id="links" hidden></ul><div class="prose" id="prose"><p>Loading…</p></div>
        ${s === sermons ? '<p class="support">Preached at the <a href="https://www.cotnboksburg.co.za" target="_blank" rel="noopener">Church of the Nazarene, Boksburg</a>.</p>' : `<p class="support">If you'd like to support Luke's music and ministry, <a href="#/support">you can donate here</a>.</p>`}
      </article>
      <aside class="side">
        ${m.groups.length ? `<section class="section"><h2>Find more in</h2><ul class="chips">${s.groups.filter(g => m.groups.includes(g.name)).map(g => `<li><a href="${sectionUrl(s, g.name)}">${esc(g.name)}<small>${groupItems(s, g).length}</small></a></li>`).join('')}</ul></section>` : ''}
        ${list.length > 1 ? `<section class="section"><h2>${series ? 'In this series' : `More from ${esc(s.name)}`}</h2>
          <ul class="list">${nearby(list, m).map(x => musicItem(s, x, '', x === m)).join('')}</ul>
          ${list.length > 7 ? `<p><a href="${sectionUrl(s, series?.name)}">See all ${list.length}</a></p>` : ''}</section>` : ''}
      </aside>
    </div>`;
  if (m.list) $('playAlbum').onclick = () => showVideo(m, m.list);
  if (m.video) $('watch').onclick = () => showVideo(m);
  fetch(`data/${s === sermons ? 'sermons' : 'music'}/posts/${id}.json`).then(r => { if (!r.ok) throw 0; return r.json(); }).then(p => {
    if (!location.hash.includes(id)) return;
    // The importer only lets plain text tags through, so this is safe to insert.
    $('prose').innerHTML = p.html;
    $('links').innerHTML = p.links.map(l => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)}</a></li>`).join('');
    $('links').hidden = !p.links.length;
  }).catch(() => { if (location.hash.includes(id) && $('prose')) $('prose').innerHTML = "<p>The text couldn't load. Check your connection and open this page again.</p>"; });
  return m.title;
}

/* ---------- books ---------- */
function booksScreen() {
  main.innerHTML = `<div class="wrap"><h1>Books</h1>
    ${books.length ? `<p>Devotional books by Luke. You can get your copy on his website.</p>
      <ul class="tiles">${books.map(b => `<li><a class="tile book" href="#/books/${b.id}"><img src="${img(b, 500)}" alt="">
      <span><strong>${esc(b.title)}</strong><small>${esc(b.about)}</small></span></a></li>`).join('')}</ul>`
      : "<p>The books couldn't load. Check your connection and reopen the app.</p>"}</div>`;
  return 'Books';
}

function bookScreen(id) {
  const b = books.find(x => x.id === id);
  if (!b) return missing();
  const devotions = bySeries.get(b.series) || [];
  main.innerHTML = `
    <section class="lead"><div class="wrap split">
      <img class="cover" src="${img(b, 750)}" alt="Cover of ${esc(b.title)}">
      <div>
        <p><a href="#/books">All books</a></p>
        <h1>${esc(b.title)}</h1>
        <p>${esc(b.about)}</p>
        <div class="actions">${b.links.map((l, i) => `<a class="btn${i ? '' : ' main'}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)}</a>`).join('')}</div>
      </div>
    </div></section>
    <div class="wrap narrow">
      <div class="prose">${b.html}</div>
      ${devotions.length ? `<section class="section"><h2>Read some now</h2><p><a href="#/series/${enc(b.series)}">${plural(devotions.length, 'devotion')} called ${esc(b.series)}</a> are here in the app.</p></section>` : ''}
      ${b.reviews.length ? `<section class="section"><h2>What others say</h2>${b.reviews.map(r => `<figure class="review"><blockquote>${r.html}</blockquote><figcaption>${esc(r.by)}</figcaption></figure>`).join('')}</section>` : ''}
    </div>`;
  return b.title;
}

/* ---------- support ---------- */
const GIVE = 'https://lukepowellministries.com/support-this-ministry';
function supportScreen() {
  const out = (url, text, main) => `<a class="btn ${main ? 'main' : 'plain'}" href="${url}" target="_blank" rel="noopener">${text}</a>`;
  main.innerHTML = `
    <section class="lead"><div class="wrap narrow praying">
      ${ICON.pray}
      <h1>Support this ministry</h1>
      <p>Would you consider saying a prayer for Luke, his family or his ministry? This would be much appreciated support!</p>
      <blockquote>“Brothers and sisters, pray for us.”<cite>1 Thessalonians 5:25</cite></blockquote>
      <p>Luke would love to receive your prayer, if you're willing to share it.</p>
      <div class="actions">${out(GIVE + '#block-yui_3_17_2_1_1764252562024_197930', 'Share your prayer', true)}</div>
    </div></section>
    <div class="wrap narrow">
      <h2>Give</h2>
      <p>Your kind donations help to sustain the teachings and music Luke provides online. Thank you so much for your generosity!</p>
      <ul class="ways">
        <li><div><strong>Donate by card</strong><small>Once, or every week, month, quarter or year.</small></div>${out(GIVE + '#block-1ac69f9ea9b7a9d52616', 'Donate')}</li>
        <li><div><strong>Bank transfer</strong><small>Into a South African bank account.</small></div>${out(GIVE + '#block-d819e90e71b6038446da', 'Bank details')}</li>
        <li><div><strong>PayPal</strong><small>From anywhere in the world.</small></div>${out('https://paypal.me/lukepowellonline', 'PayPal')}</li>
        <li><div><strong>Patreon</strong><small>A monthly donation of any amount, with extra devotions each Saturday and access to all Luke's music.</small></div>${out('https://www.patreon.com/lukepowell', 'Patreon')}</li>
        <li><div><strong>Buy Me a Coffee</strong><small>A nice way to help, for the price of a cup of coffee!</small></div>${out('https://www.buymeacoffee.com/lukepowell', 'Buy a coffee')}</li>
      </ul>
      <p class="support">Each button opens a website outside the app. The app itself never asks for payment details.</p>
    </div>`;
  return 'Support';
}

/* ---------- audio player: keeps playing while people move around the app ---------- */
const audio = $('audio');
let current = null, seeking = false, triedSpare = false;
const clock = s => Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';
const failed = () => { $('playerError').textContent = "The audio couldn't play. Check your connection and try again."; $('playerError').hidden = false; };
// A file that won't load is dealt with in audio.onerror.
const start = () => audio.play().catch(e => { if (e.name !== 'AbortError' && e.name !== 'NotSupportedError') failed(); });

function listen(d) {
  const iframe = main.querySelector('iframe');
  if (iframe) iframe.closest('#stage').innerHTML = d.image ? `<img class="media" src="${img(d, 1000)}" alt="">` : '';
  $('playerError').hidden = true;
  if (current?.id !== d.id) {
    current = d; triedSpare = false;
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
audio.onerror = () => {
  if (!current) return;
  if (current.spare && !triedSpare) { triedSpare = true; audio.src = current.spare; start(); } else failed();
};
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
  if (e.target.closest('a[href^="https://open.spotify.com"]')) audio.pause();
});

/* ---------- moving between screens ---------- */
const scrolls = new Map();
let shownHash = null, followedLink = false;
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#/"]');
  if (!a) return;
  // Tapping the tab you are already on goes back to the top.
  if (a.hash === (location.hash || '#/')) { scrollTo(0, 0); return; }
  followedLink = true; scrolls.set(shownHash, scrollY);
});
$('skip').onclick = e => { e.preventDefault(); main.focus(); };
addEventListener('scroll', () => { if (shownHash !== null && shownHash === location.hash) scrolls.set(shownHash, scrollY); }, { passive: true });
history.scrollRestoration = 'manual';

// Which bottom tab each screen belongs to.
const TAB = {
  '': 'home', notifications: 'home', music: 'music', m: 'music', sermons: 'sermons', s: 'sermons', bible: 'bible', b: 'bible', books: 'books', support: 'support',
  devotions: 'devotions', browse: 'devotions', series: 'devotions', theme: 'devotions', d: 'devotions'
};
const mark = (el, on) => { if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); };

function route() {
  const hash = location.hash;
  const [path, qs] = (hash || '#/').slice(2).split('?');
  const [screen, a, b] = path.split('/').map(s => { try { return decodeURIComponent(s); } catch { return s; } });
  let title;
  if (!screen) title = homeScreen();
  else if (screen === 'devotions') title = todayScreen();
  else if (screen === 'music') title = a ? musicSectionScreen(a, b, new URLSearchParams(qs).get('q') || '') : musicScreen();
  else if (screen === 'm') title = musicItemScreen(a, b);
  else if (screen === 'sermons') title = sermons ? musicSectionScreen('sermons', a, new URLSearchParams(qs).get('q') || '') : sermonsMissing();
  else if (screen === 's') title = musicItemScreen('sermons', a);
  else if (screen === 'support') title = supportScreen();
  else if (screen === 'books') title = a ? bookScreen(a) : booksScreen();
  else if (screen === 'bible') title = bibleScreen();
  else if (screen === 'b') title = readingScreen(a, b);
  else if (screen === 'browse') title = browseScreen(a, new URLSearchParams(qs).get('q') || '');
  else if (screen === 'series' || screen === 'theme') title = groupScreen(screen, a);
  else if (screen === 'notifications') title = notificationsScreen();
  else if (screen === 'd') title = devotionScreen(a, b);
  else title = missing();
  document.title = `${title} | Luke Powell Ministries`;
  const tab = TAB[screen];
  for (const l of document.querySelectorAll('[data-tab]')) mark(l, l.dataset.tab === tab);
  $('devNav').hidden = tab !== 'devotions';
  const sub = screen === 'devotions' ? 'today' : ['browse', 'series', 'theme'].includes(screen) ? 'browse' : '';
  for (const l of document.querySelectorAll('[data-nav]')) mark(l, l.dataset.nav === sub);
  const goBack = !followedLink && shownHash !== null;
  scrollTo(0, goBack ? scrolls.get(hash) || 0 : 0);
  if (shownHash !== null) main.focus({ preventScroll: true });
  shownHash = location.hash; followedLink = false;
}

let loadedAt = 0;
async function load() {
  // If one of the other lists can't load, the devotions still open.
  const extra = name => fetch(`data/${name}/index.json`, { cache: 'no-cache' }).then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => null);
  const readings = extra('bible'), songs = extra('music'), preached = extra('sermons'), shelf = extra('books'), choices = extra('topics'), episodes = extra('podcast');
  const r = await fetch('data/index.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error(r.status);
  all = (await r.json()).devotions;
  bible = await readings || bible;
  music = (await songs)?.sections || music;
  sermons = await preached || sermons;
  books = (await shelf)?.books || books;
  topics = (await choices)?.topics || topics;
  podcast = (await episodes)?.episodes || podcast;
  for (const s of [...music, sermons].filter(Boolean)) for (const m of s.items) m._text = ' ' + normal([m.title, m.excerpt, m.number, ...m.groups].join(' '));
  loadedAt = Date.now();
  byId.clear(); bySeries.clear(); byTheme.clear();
  const push = (map, k, d) => map.has(k) ? map.get(k).push(d) : map.set(k, [d]);
  for (const d of all) {
    byId.set(d.id, d);
    const e = podcast[d.id];   // the podcast first; the website's own recording is the spare
    if (e) { d.spare = d.audio; d.audio = e.audio; d.spotify = e.spotify; }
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
  const newest = () => all[0].id + latestReading()?.id + latestMusic().map(x => x[1].id) + sermons?.items[0].id;
  const had = newest();
  try { await load(); } catch { return; }
  if (newest() !== had && ['#/', '#/devotions', '#/bible', '#/music', '#/sermons'].includes(location.hash || '#/')) route();
});

// A notification was tapped while the app was open: go to what it was about. The link is left
// in a cache by push/onesignal/OneSignalSDKWorker.js, in case the phone had paused the app.
async function openTapped() {
  if (!('caches' in window)) return;
  const box = await caches.open('tapped'), note = await box.match('/tapped');
  if (!note || !await box.delete('/tapped')) return;   // only one caller gets to act on it
  const { url, time } = await note.json();
  if (Date.now() - time > 5 * 60000) return;
  main.innerHTML = '<p class="notice">Opening…</p>';
  try { await load(); } catch {}   // it may be newer than what the open app has
  const hash = new URL(url).hash || '#/';
  if (location.hash === hash) route(); else location.hash = hash;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && loadedAt) openTapped().catch(() => {}); });
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'tapped' && loadedAt) openTapped().catch(() => {}); });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

addEventListener('DOMContentLoaded', () => load().then(() => {
  paint();
  route();
  addEventListener('hashchange', route);
  openTapped().catch(() => {});
}).catch(() => { main.innerHTML = '<p class="notice">The app couldn\'t load. Check your connection and reopen the app.</p>'; }));
