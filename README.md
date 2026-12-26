# Luke Powell Devotions

An app for the daily devotions on lukepowellministries.com. People can read, watch, listen, search by theme or series, and get a notification each morning.

## How it works each weekday

1. The blog post goes live at 05:00 (South African time), as it always has.
2. Soon after, GitHub runs `.github/workflows/daily.yml`, which fetches the new devotion and publishes the app.
3. OneSignal delivers the notification at 06:00.

If a run is late, the next one catches up. Each devotion is announced once. On Sundays the whole blog is re-read, so edits and deletions in older devotions are picked up too.

## What is where

| Place | What it is |
|---|---|
| `app/` | The app itself. Everything in here is public. |
| `app/config.js` | The OneSignal App ID |
| `app/data/` | The devotions, written by the import. Don't edit by hand; edit the blog. |
| `tools/import-devotions.ps1` | Fetches devotions. Patreon teasers are left out. |
| `tools/notify.ps1` | Sends the notification. The time and web address are at the top. |
| `tools/serve.ps1` | Shows the app on this computer at http://localhost:8123 |

## Setting it up

1. **GitHub:** a public repository holding this folder. In Settings > Pages, set Source to *GitHub Actions* and the custom domain to `devotions.lukepowellministries.com`.
2. **Domain:** a CNAME record named `devotions` pointing to `<github-username>.github.io`. Once GitHub has checked it, turn on *Enforce HTTPS*.
3. **OneSignal:** a Web app using *Custom Code*, with the site URL `https://devotions.lukepowellministries.com`. Put its App ID in `app/config.js`.
4. **Secret:** in GitHub, Settings > Secrets and variables > Actions, add `ONESIGNAL_API_KEY`. Never put this key in a file.
5. If the OneSignal segment that contains everyone isn't called *Total Subscriptions*, add a variable named `ONESIGNAL_SEGMENT` with its name on the same GitHub page.

Notification sign-ups belong to the web address, so changing the address later means everyone has to sign up again.
