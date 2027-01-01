# Luke Powell Ministries app

An app for the daily devotions and the Bible in 2 Years readings on lukepowellministries.com. It has six tabs: Home, Devotions, Music, Sermons, Bible and Books. People can read, watch, listen, search the devotions by theme or series, and get a notification each morning.

## How it works each weekday

1. The blog post goes live at 05:00 (South African time), as it always has.
2. At 05:05 `.github/workflows/clock.yml` starts `.github/workflows/daily.yml`, which fetches the new devotion, Bible in 2 Years reading, music and sermons, and publishes the app.
3. OneSignal delivers the devotion at 05:15, the reading at 05:25 and any new music at 05:30. No two arrive together, because phones often showed only one of them. The times are at the top of `tools/notify.ps1`.

On Sundays it also looks for the sermon every half hour from 11:00 to 15:00, and sends that notification as soon as it finds it. GitHub's own timer can be hours late, so the clock starts early and waits. Its times are at the top of `tools/clock.sh`.

If a run is late, the next one catches up. Each item is announced once, and only to the people who ticked that topic in the app. Someone who never chose gets the devotions only. New albums and books are announced by adding them to `tools/releases.json`. On Saturdays the weekly Bible summary is fetched. On Sundays all the blogs are re-read, so edits and deletions in older posts are picked up too.

## What is where

| Place | What it is |
|---|---|
| `app/` | The app itself. Everything in here is public. |
| `app/config.js` | The OneSignal App ID |
| `app/data/` | The devotions, written by the import. Don't edit by hand; edit the blog. |
| `app/data/bible/` | The Bible in 2 Years readings, also written by an import |
| `app/data/music/` | The music sections, also written by an import |
| `app/data/sermons/` | The sermons, also written by an import |
| `app/data/books/index.json` | The books, copied from the website on 26 December 2026. Edit this by hand when there is a new book. |
| `supportScreen` in `app/app.js` | The Support page. Bank details stay on the website, so there is only one copy to keep right. |
| `tools/import-devotions.ps1` | Fetches devotions. Patreon teasers are left out. |
| `tools/import-bible.ps1` | Fetches Bible in 2 Years. The week comes from each post's title, for example "Week 10 Wednesday". |
| `tools/import-podcast.ps1` | Matches each devotion to its podcast episode, for the Listen and Spotify buttons. Matches made by hand are at the top. |
| `tools/import-music.ps1` | Fetches the music blogs, the solo albums page and the YouTube playlists. The list of sections is at the top. |
| `tools/import-sermons.ps1` | Fetches Luke's sermons from the church's YouTube channel. The rules for which videos count as his are at the top. |
| `tools/youtube.ps1` | The YouTube part that the music and sermon imports share |
| `tools/crossroad-albums.json` | The CrossRoad albums, copied from crossroadband.co.za on 26 December 2026. Edit this by hand when there is a new album. |
| `tools/blog.ps1` | The part all the imports share |
| `app/data/topics/index.json` | What people can be notified about. Read the note in it before changing anything. |
| `tools/notify.ps1` | Sends the notifications. The time and web address are at the top. |
| `tools/clock.sh` | Waits for the right time, then starts the update |
| `tools/releases.json` | New albums and books to announce |
| `state/` | What has been announced, so nothing is sent twice |
| `tools/serve.ps1` | Shows the app on this computer at http://localhost:8123 |

Each person's place in Bible in 2 Years is kept on their own device, for this web address only.

## Setting it up

1. **GitHub:** a public repository holding this folder. In Settings > Pages, set Source to *GitHub Actions* and the custom domain to `app.lukepowellministries.com`.
2. **Domain:** a CNAME record named `app` pointing to `<github-username>.github.io`. Once GitHub has checked it, turn on *Enforce HTTPS*.
3. **OneSignal:** a Web app using *Custom Code*, with the site URL `https://app.lukepowellministries.com`. Put its App ID in `app/config.js`.
4. **Secret:** in GitHub, Settings > Secrets and variables > Actions, add `ONESIGNAL_API_KEY`. Never put this key in a file.
5. If the OneSignal segment that contains everyone isn't called *Total Users*, the test workflow needs a variable named `ONESIGNAL_SEGMENT` with its name on the same GitHub page.
6. **YouTube:** without a key, only 15 videos of each playlist can be read. Add a YouTube Data API v3 key as a secret named `YOUTUBE_API_KEY` in the same place as the OneSignal one. On this computer, save it as `youtube-key.txt` in Documents.

Notification sign-ups belong to the web address, so changing the address later means everyone has to sign up again.
