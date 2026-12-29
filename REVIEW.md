# Review, 28 December 2026

> Written against 0.1.4. Accented addresses (0.1.5), redirects from old addresses (0.1.6) and removing
> images (0.1.7) have since been done. BACKLOG.md has the current order.

A review of capillary 0.1.4 (`97be1db`) against its own goal: *a small blogging app with an editor
made for phones. Write on your phone. Publish at your own address.* Times are from the saved
baseline in [PERFORMANCE.md](PERFORMANCE.md), on a laptop, unless marked "one-off".

**Verified** means I ran it or measured it. **Read** means I saw it in the code but did not make it
happen. **Inferred** means I expect it and have not shown it.

## Does it meet its goal?

| Promise | Verdict | Why |
|---|---|---|
| Small | Yes | A reader's post is 3 requests and 9 KB, with no scripts. The editor is 7 requests and 55 KB |
| Fast | Yes, at this size | One post opens in 2.6 ms in a blog of 100 and 12 ms in one of 500. What spoils it is waiting for someone else's slow request |
| An editor made for phones | Mostly | At phone width every editing feature I tried worked, and no writing was lost. Nobody has yet tried it on a real phone |
| Write on your phone | Mostly | Losing the connection *while writing* is handled well. Opening the editor *without* one is not possible |
| Publish at your own address | Partly | You get a name on someone else's site, and the addresses are fragile: a title in Russian becomes `/post`, and changing an address breaks the old link |

It is a good tool for one writer, or a few who know each other. It is not ready for open sign-up. The
editor is the strongest part. **Speed is not what holds the goal back today**; addresses, opening the
editor offline and one missing time limit are.

## Findings, most important first

### 1. One stalled query stops the whole site, with no time limit (verified)

I locked the `accounts` table and had one reader open a blog. The landing page, which needs no
database, then waited for the lock to end: 2.0 s for a 2-second lock, 11.6 s for a 12-second one
(one-off). The driver limits only the time to connect, so a longer stall should hold the site for as
long as it lasts (inferred).

*Do:* add `options=-c%20statement_timeout%3D5000` to `DATABASE_URL`. I tried it with one second: the
reader got a 503 after 1 s, the landing page followed, and the site recovered by itself. No code is
needed. It doesn't cover a network that goes dead, which needs a limit in the app.

### 2. Addresses can't be relied on (verified)

- "Утренняя прогулка" was published at `/post`. The next such title would get `/post-2` (read).
- After I changed a post's address, the old link gave 404.
- After publishing, the editor says "Published" but not where. The link is inside "Tags and options".
- There are no custom domains, so "your own address" means your own name on this site.

Addresses are half the promise, and the only part that can't be repaired later: each link shared now
is one to keep working.

### 3. The editor can't be opened without a connection (read)

"Your words stay on the phone until they can be saved" is true. With requests made to fail, I typed
and then reloaded: the words came back and were saved (verified). But the reload itself needed the server.
There is no service worker, so if the phone has dropped the tab, reopening it offline shows the
browser's error page. The words are safe but out of reach, and the posts list doesn't mention unsent
writing. The README has this under "Not yet"; the backlog doesn't have it.

### 4. A blog is stored as one value, so everything costs the size of the blog (verified)

| Posts of 3.5 KB | Open one post | Autosave | Database log written per save |
|---|---|---|---|
| 10 | 0.6 ms | 3.9 ms | 10 KB |
| 100 | 2.6 ms | 19 ms | 88 KB |
| 500 | 12 ms | 81 ms | 437 KB |

An autosave runs 0.9 s after each pause in typing. It reads the account three times and sends the
whole blog twice, as the new value and as the old one to compare with (read). For normal blogs this
is wasteful rather than slow. At the edges it breaks:

- **The app's own limits allow a blog it can't save.** With 500 posts of 30 KB (a 30 MB row) a save
  took 1.2 s. With 40 KB (41 MB) it failed: "The server couldn't save just now" (one-off). The
  driver's 64 MiB message limit is the likely cause, as a save carries the blog twice. 500 posts of
  200 KB with their published copies would be about 200 MB. The editor treats this answer as being
  offline and retries for ever (read).
- Any writer can slow the site for all. In a 61 MB blog each view of a post took 0.32 s (one-off),
  and everyone else waits.

*Do:* one row per post, unique on blog and address, with a save that checks `rev`. The same table
gives old addresses somewhere to live. Until then, a limit on the whole blog's size, about 20 MB,
closes both edges.

### 5. Requests are answered one at a time (verified)

This matters less than the backlog suggests. The server gave about 890 pages a second (a blog of 100
posts) with 8 or 32 readers, far more than this site needs. The cost is waiting behind a slow request:

| The landing page, behind | Wait |
|---|---|
| Nothing | 0.2 ms |
| A sign-in (password hashing, slow by design) | 18 ms |
| Discover, 100 blogs of 50 posts | 70 ms |
| A save in a blog of 500 posts | 78 ms |
| A stalled database | as long as it lasts |

A visitor who sends half a request and stops holds up nobody. Fixing 1 and 4 removes most of this.
After that, two copies of the app behind the proxy may be enough: saves already compare before
writing, so copies can't lose each other's work, though each would count sign-in attempts separately (read).

### 6. Nothing is compressed or kept by the phone (verified)

The app sends no `Content-Encoding`, `ETag` or `Last-Modified`. Styles and scripts say `no-cache`, so
the phone must ask each time, and gets the whole file again. A second visit to the editor moved the
same 58 KB as the first and took the same 0.76 s on a simulated slow connection. Gzip would take the
editor from 55 KB to 18 KB. The `Caddyfile` doesn't turn compression on (read). Images say
`private, no-store`, so each view downloads them again.

*Do:* `encode zstd gzip` in the `Caddyfile`, and the version in asset addresses, so that a phone can
keep them for a year.

### 7. Failed saves leave no trace on the server (verified)

When saves failed in finding 4, the server logged nothing: `change_draft` drops the reason, and so
does `upload` (read). The owner would hear of it from a writer. Log `why` in both.

### 8. Discover and the feed read everything (verified)

Discover decodes every account, bodies included, listed or not: 13 ms at 100 blogs of 10 posts, 74 ms
at 100 of 50. The feed sends every post in full: 2.1 MB at 500 posts, each time a feed reader asks.
Post rows fix the first. Keep the feed to the latest 20 or so.

### Smaller things

- Added photos have no description: `![](…)` gives `alt=""` (verified). Offer one.
- The photo button is 16th of 17 in the toolbar, off the edge at 390 px, with no sign that the bar
  scrolls (verified). `/photo` works, but photos matter on a phone.
- `<html lang="en">` is on every blog, whatever its language (read).
- Images have no width, height or lazy loading (verified), so text moves as they arrive (inferred).
- Without `CAPILLARY_TRUST_PROXY`, all visitors share one limit of five sign-ups in ten minutes (read).

## Landing-page claims

| Claim | |
|---|---|
| Type / to insert | True (verified) |
| Tools above the keyboard | True in a phone-sized window (verified). Not checked with a real keyboard |
| Lists that carry on | True (verified) |
| Photos shrunk, and stripped of their location | Shrunk: true, 682 KB became 150 KB (verified). Location: redrawing the picture should remove it (inferred). **Not for GIFs**, which go as they are, and the server doesn't check |
| Safe when the signal drops | True (verified), with the limit in finding 3 |
| An address of your own | True as worded. The headline promises more |
| Edit in private | True (the project's tests) |
| Posts and pages; Themes; Tags | True (the project's tests and code) |
| Two devices, one post | True (verified with "Keep mine") |
| Take it with you | Text, yes. Images aren't in the download, and nothing can import it (read) |
| Discover: search blogs, posts and tags | True for titles and tags (the project's tests). Post text isn't searched |
| RSS on every blog | True: the feed was served (verified). Not tried in a feed reader |
| Only your words: no scripts and no trackers | Scripts: true, and the page's security policy blocks them. Trackers: capillary adds none, but a writer can show an image from another site, which then sees each reader (read) |

## The design choices

- **Postgres: keep.** Storing whole blogs in it gives up what it is good at.
- **Revisions, compare before writing, and a draft beside its published copy: keep.** They are why
  the editor can be trusted.
- **Pages made on the server, with no reader scripts: keep.** On a simulated slow connection a reader
  sees the post in 0.38 s.
- **A plain text area and Markdown: keep.** The phone's own keyboard, dictation and undo can work with
  it. Typing cost 1.3 ms a letter in a usual post and 12.5 ms in a 195 KB one, on a simulated phone.
- **Blood: fine for learning, a risk for a service.** The app is small and clear, and 13 kinds of
  awkward Markdown up to 80 KB didn't slow rendering (one-off). But its TLS is unaudited, and one trap
  in a handler ends the whole process (the library's README).
- **Sign-up: open is the wrong default** while there is no password reset and any writer can slow all.
- **Deployment: right for this size.** Backups on the same machine don't survive losing it, and I
  found no sign that a restore has been tried.

## The backlog, in the order I would do it

| | Item | On the backlog? | Matters to the goal? |
|---|---|---|---|
| 1 | Limit how long a query may take; log failed saves | **Missing** | Yes, and small |
| 2 | Try it on a real phone | Needs a person | Most of all: the main claim rests on it, and it needs no code |
| 3 | Non-English titles make readable addresses | Yes | Yes, before more links are shared |
| 4 | Sign-up closed unless opened | Yes | Protects it. Small; first, if the site is public |
| 5 | Compression and lasting asset addresses | **Missing** | Yes, and small |
| 6 | CI tests against a real Postgres | Yes | Only as the safety net for the next item |
| 7 | Posts in their own table, with old links that redirect | Yes, as two | Yes. Together, since both need an address index |
| 8 | Open the editor offline; list unsent writing | **Missing** | Yes |
| 9 | Show the address after publishing; photo button; image descriptions | **Missing** | Yes, and small |
| 10 | A way back in after a forgotten password | Yes | Before others rely on it. A link made by the owner would do |
| 11 | Backups off the machine, and a restore that has been tried | **Missing** | Before others rely on it |
| 12 | Requests handled more than one at a time | Yes | Not now. Measure again after 7 |
| 13 | Images in R2 not downloaded again | Yes | Later: only with R2, and it trades against taking images down at once |
| 14 | Remove single images | Yes | Little for writing; some for privacy |

Custom domains and importing an export would make two claims fully true. I would leave both until
someone asks.

## Not checked

- A real phone, a real on-screen keyboard, Safari, and HEIC photos. The browser check used a desktop
  browser at 390x844, and at 390x440 to stand in for an open keyboard.
- R2, Caddy, HTTPS and subdomains. Every run used local images over plain HTTP.
- The running instance, which I left alone.
- Security, beyond what is above. This was not a security review.
