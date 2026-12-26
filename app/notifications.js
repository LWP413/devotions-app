'use strict';
// The "Morning notification" screen, and the connection to OneSignal, which delivers the notifications.

const APP_ID = window.APP_CONFIG?.oneSignalAppId || '';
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
          welcomeNotification: { title: 'Notifications are on', message: 'Your next devotion will arrive here in the morning.' }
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
// People who already signed up stay connected each time they open the app.
if (APP_ID && signedUp()) connectPush().catch(() => {});

const notifyCard = () => signedUp() ? '' : `
  <section class="card"><div><h2>Get it every morning</h2>
    <p>Receive a notification on your phone when each new devotion arrives.</p></div>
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
  const box = html => { main.innerHTML = `<div class="wrap narrow"><h1>Morning notification</h1>${html}</div>`; };
  const intro = '<p>We\'ll let you know each time a new devotion arrives, Monday to Friday. You can turn this off at any time.</p>';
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
      <p class="support">Notifications are delivered by OneSignal. We don't ask for your name, email address or phone number.</p>`);
    $('install').hidden = !installPrompt;
    $('install').onclick = async () => { await installPrompt?.prompt(); };
    setUpButton();
  }
  return 'Morning notification';
}

async function setUpButton() {
  const btn = $('notify'), status = $('notifyStatus');
  const here = () => btn.isConnected;
  if (!APP_ID) {
    btn.textContent = 'Turn on notifications';
    status.textContent = 'This is a preview. The button will work once the app is online.';
    return;
  }
  let sdk;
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
    status.textContent = on ? "You're all set. We'll notify you when the next devotion arrives."
      : Notification.permission === 'denied' ? 'Notifications are blocked for this app. Open your phone or browser settings, find Luke Powell under notifications, and allow them. Then come back here.' : '';
  };
  btn.onclick = async () => {
    btn.disabled = true;
    try { await (sub.optedIn && Notification.permission === 'granted' ? sub.optOut() : sub.optIn()); draw(); }
    catch { draw(); if (here() && Notification.permission !== 'denied') status.textContent = "That didn't work. Check your connection and try again."; }
  };
  sub.addEventListener('change', draw);
  draw();
}
