# Luke Powell Ministries app

An app for the daily devotions and the Bible in 2 Years readings on lukepowellministries.com. It has five tabs: Home, Devotions, Music, Sermons and Bible. People can read, watch, listen, search the devotions by theme or series, and get a notification each morning. Music and Sermons are still to come.

## How it works each weekday

1. The blog post goes live at 05:00 (South African time), as it always has.
2. Soon after, GitHub runs `.github/workflows/daily.yml`, which fetches the new devotion and Bible in 2 Years reading, and publishes the app.
3. OneSignal delivers the notification at 06:00.

If a run is late, the next one catches up. Each devotion is announced once. Bible in 2 Years is never announced. On Saturdays its weekly summary is fetched. On Sundays both blogs are re-read, so edits and deletions in older posts are picked up too.

## What is where

| Place | What it is |
|---|---|
| `app/` | The app itself. Everything in here is public. |
| `app/config.js` | The OneSignal App ID |
| `app/data/` | The devotions, written by the import. Don't edit by hand; edit the blog. |
| `app/data/bible/` | The Bible in 2 Years readings, also written by an import |
| `tools/import-devotions.ps1` | Fetches devotions. Patreon teasers are left out. |
| `tools/import-bible.ps1` | Fetches Bible in 2 Years. The week comes from each post's title, for example "Week 10 Wednesday". |
| `tools/blog.ps1` | The part both imports share |
| `tools/notify.ps1` | Sends the notification. The time and web address are at the top. |
| `tools/serve.ps1` | Shows the app on this computer at http://localhost:8123 |

Each person's place in Bible in 2 Years is kept on their own device, for this web address only.

## Setting it up

1. **GitHub:** a public repository holding this folder. In Settings > Pages, set Source to *GitHub Actions* and the custom domain to `devotions.lukepowellministries.com`.
2. **Domain:** a CNAME record named `devotions` pointing to `<github-username>.github.io`. Once GitHub has checked it, turn on *Enforce HTTPS*.
3. **OneSignal:** a Web app using *Custom Code*, with the site URL `https://devotions.lukepowellministries.com`. Put its App ID in `app/config.js`.
4. **Secret:** in GitHub, Settings > Secrets and variables > Actions, add `ONESIGNAL_API_KEY`. Never put this key in a file.
5. If the OneSignal segment that contains everyone isn't called *Total Users*, add a variable named `ONESIGNAL_SEGMENT` with its name on the same GitHub page.

Notification sign-ups belong to the web address, so changing the address later means everyone has to sign up again.
