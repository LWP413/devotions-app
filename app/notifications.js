'use strict';
// The "Notifications" screen, and the connection to OneSignal, which delivers the notifications.

// On this computer (localhost) nothing connects to OneSignal: it only accepts the app's real address.
const APP_ID = location.hostname === 'localhost' ? '' : window.APP_CONFIG?.oneSignalAppId || '';
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const canNotify = () => 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator;
const signedUp = () => localStorage.getItem('notify') === 'on' && canNotify() && Notification.permission === 'granted';

let installPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; if ($('install')) $('install').hidden = false; });
addEventListener('appinstalled', () => { installPrompt = null; if ($('install')) $('install').hidden = true; });

let pushService = null;
function connectPush() {
  return pushService ||= new Promise((resolve, reject) => {
    let settled = false;
    const fail = e => { if (!settled) { settled = true; pushService = null; reject(e); } };
    (window.OneSignalDeferred ||= []).push(async sdk => {
      try {
        await sdk.init({
          appId: APP_ID,
          serviceWorkerPath: 'push/onesignal/OneSignalSDKWorker.js',
          serviceWorkerParam: { scope: '/push/onesignal/' },
          notificationClickHandlerMatch: 'origin',
          notificationClickHandlerAction: 'navigate',
          welcomeNotification: { title: 'Notifications are on', message: 'The next one will arrive right here.' }
        });
        settled = true;
        resolve(sdk);
      } catch (e) { fail(e); }
    });
    const s = document.createElement('script');
    s.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
    s.onerror = () => fail(new Error('Could not load'));
    document.head.append(s);
    setTimeout(fail, 20000, new Error('Timed out')); // does nothing if already connected
  });
}
/* ---------- what each person wants to hear about ----------
   Kept on their phone as OneSignal tags, such as { t1: "5" }. See data/topics/index.json. */
const savedTags = () => { try { return JSON.parse(localStorage.getItem('topics')); } catch { return null; } };
const myTags = () => {
  const tags = {};
  for (const t of topics) tags[t.tag] = '0';
  return { ...tags, t1: '1', ...savedTags() };   // devotions only, until someone chooses otherwise
};
const wants = t => !!(Number(myTags()[t.tag]) & t.bit);
function choose(t, on) {
  const tags = myTags(), n = Number(tags[t.tag]);
  tags[t.tag] = String(on ? n | t.bit : n & ~t.bit);
  localStorage.setItem('topics', JSON.stringify(tags));
}
// OneSignal keeps a copy, so each notification goes only to the people who want it.
const sendTags = sdk => sdk.User.addTags(myTags());
async function checkTags(sdk) {
  const mine = savedTags(), theirs = await sdk.User.getTags() || {};
  if (mine && Object.keys(mine).some(k => mine[k] !== theirs[k])) await sendTags(sdk);
}

// People who already signed up stay connected each time they open the app.
if (APP_ID && signedUp()) connectPush().then(checkTags).catch(() => {});

const notifyCard = () => signedUp() ? '' : `
  <section class="card"><div><h2>Never miss a new one</h2>
    <p>Get a notification for each new devotion, sermon or song. You choose which.</p></div>
    <a class="btn main" href="#/notifications">Set up notifications</a></section>`;

const appleSteps = `
  <p>On an iPhone or iPad, notifications only work once the app is on your Home Screen. It takes about a minute.</p>
  <ol class="steps">
    <li>Tap the <strong>Share</strong> button
      <svg class="share" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m0 0L8 7m4-4 4 4M7 11H5v10h14V11h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      in your browser. In some versions it's inside the <strong>•••</strong> menu.</li>
    <li>Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
    <li>Close your browser and open <strong>Luke Powell</strong> from your Home Screen.</li>
    <li>Tap <strong>Set up notifications</strong> again, and allow them.</li>
  </ol>`;

function notificationsScreen() {
  const box = html => { main.innerHTML = `<div class="wrap narrow"><h1>Notifications</h1>${html}</div>`; };
  const intro = '<p>Turn on notifications, and tick what you\'d like to hear about. You can change this at any time.</p>';
  if (isApple && !isInstalled()) box(appleSteps);
  else if (!canNotify()) {
    box(isApple
      ? '<p>Your iPhone or iPad needs a software update before it can show these notifications. Open <strong>Settings</strong>, then <strong>General</strong>, then <strong>Software Update</strong>.</p>'
      : '<p>This browser can\'t show notifications. On an Android phone, open this page in <strong>Chrome</strong>.</p>');
  } else {
    box(`${intro}
      <div class="actions"><button type="button" class="btn main" id="notify" disabled>Getting ready…</button>
      <button type="button" class="btn plain" id="install" hidden>Add the app to my phone</button></div>
      <p id="notifyStatus" role="status"></p>
      <ul class="topics">${topics.map(t => `<li><label><input type="checkbox" data-topic="${t.id}"${wants(t) ? ' checked' : ''}>
        <span><strong>${esc(t.name)}</strong><small>${esc(t.when)}</small></span></label></li>`).join('')}</ul>
      <p id="topicStatus" role="status"></p>
      <p class="support">Notifications are delivered by OneSignal. We don't ask for your name, email address or phone number.</p>`);
    $('install').hidden = !installPrompt;
    $('install').onclick = async () => { await installPrompt?.prompt(); };
    setUpButton();
  }
  return 'Notifications';
}

async function setUpButton() {
  const btn = $('notify'), status = $('notifyStatus'), saved = $('topicStatus');
  const here = () => btn.isConnected;
  let sdk = null;
  main.querySelector('.topics').onchange = async e => {
    choose(topics.find(t => t.id === e.target.dataset.topic), e.target.checked);
    if (!sdk || !signedUp()) return;
    try { await sendTags(sdk); if (here()) saved.textContent = topics.some(wants) ? 'Saved.' : "Nothing is ticked, so you won't get any notifications."; }
    catch { if (here()) saved.textContent = "That couldn't be saved. Check your connection and open this page again."; }
  };
  if (!APP_ID) {
    btn.textContent = 'Turn on notifications';
    status.textContent = 'This is a preview. The button will work once the app is online.';
    return;
  }
  try { sdk = await connectPush(); }
  catch {
    if (!here()) return;
    btn.textContent = 'Try again'; btn.disabled = false; btn.onclick = notificationsScreen;
    status.textContent = "Notifications couldn't be set up. Check your connection and try again.";
    return;
  }
  const sub = sdk.User.PushSubscription;
  const draw = () => {
    const on = sub.optedIn && Notification.permission === 'granted';
    localStorage.setItem('notify', on ? 'on' : 'off');
    if (!here()) return;
    btn.disabled = false;
    btn.textContent = on ? 'Turn off notifications' : 'Turn on notifications';
    status.textContent = on ? "You're all set. We'll notify you about the things ticked below."
      : Notification.permission === 'denied' ? 'Notifications are blocked for this app. Open your phone or browser settings, find Luke Powell under notifications, and allow them. Then come back here.' : '';
  };
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      if (sub.optedIn && Notification.permission === 'granted') await sub.optOut();
      else { await sub.optIn(); if (sub.optedIn) await sendTags(sdk); }
      draw();
    }
    catch { draw(); if (here() && Notification.permission !== 'denied') status.textContent = "That didn't work. Check your connection and try again."; }
  };
  sub.addEventListener('change', draw);
  draw();
}
