// When the app is already open, OneSignal can only bring it to the front: browsers don't let a
// script in this folder change the app's page. So leave a note of what was tapped, and tell the
// app to read it (openTapped in app.js). When the app is closed, OneSignal opens the link itself.
self.addEventListener('notificationclick', event => {
  const url = event.notification.data?.launchURL;
  if (!url) return;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = open.find(c => new URL(c.url).origin === self.location.origin);
    if (!app) return;
    await (await caches.open('tapped')).put('/tapped', new Response(JSON.stringify({ url, time: Date.now() })));
    app.postMessage('tapped');
  })());
});

importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");
