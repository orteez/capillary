<img src="assets/icon.svg" width="64" height="64" alt="">

# capillary

A small blogging app with an editor made for phones. Written in
[Blood](https://github.com/anomalyco/blood), with plain JavaScript for the editor.

## Run

Needs Blood 0.0.26 and Clang 16+ (`BLOOD_CC=clang-18` if there is no plain `clang`).

```sh
CAPILLARY_PASSWORD='choose-a-long-one' CAPILLARY_INSECURE_COOKIE=1 blood run
```

The site is at <http://localhost:8080>. Sign in as `owner`, or start another blog at `/signup`. Run it
from this folder, since the server reads `static/`.

Names that could pass for part of the site, such as `www`, `admin` or `billing`, are reserved
(`RESERVED` in `account.blood`). Each writer has one blog. By default it is at `/@name`. With `CAPILLARY_SUBDOMAINS=1` it is at
`name.<the site's host>`, which you can try locally by also setting
`CAPILLARY_URL=http://localhost:8080` and opening `name.localhost:8080`.

| Variable | Default | |
|---|---|---|
| `CAPILLARY_PASSWORD` | none, required | The owner's password, at least 8 characters |
| `CAPILLARY_OWNER` | `owner` | The owner's blog name. The owner can suspend other blogs |
| `CAPILLARY_URL` | `http://localhost:PORT` | The site's public address |
| `CAPILLARY_SUBDOMAINS` | off | `1` for a subdomain per blog. Needs wildcard DNS |
| `CAPILLARY_INVITE_CODE` | none | If set, sign-up asks for it |
| `CAPILLARY_MAX_BLOGS` | `100` | |
| `CAPILLARY_CONTACT` | none | Shown on `/privacy` and `/terms` for questions and reports |
| `CAPILLARY_TRUST_PROXY` | off | `1` behind a proxy that sets `X-Forwarded-For`, so limits are per visitor |
| `CAPILLARY_INSECURE_COOKIE` | off | `1` for plain http in development. Leave unset behind HTTPS |
| `CAPILLARY_HOST` | loopback | `0.0.0.0` to listen on the network |
| `PORT` | `8080` | |
| `CAPILLARY_DATA` | `data` | `blogs/name.json` per account, `media/name/` for images, and the session key. Back this up |
| `CAPILLARY_ASSETS` | `static` | |

## Deploy

With Docker, on an x86-64 machine (Haswell or newer):

```sh
cp .env.example .env    # set the password and address
docker compose --profile https up -d --build
```

Point DNS for both `example.com` and `*.example.com` at the machine and open ports 80 and 443. Caddy
gets a certificate for each address on its first visit. Without `--profile https` the app listens
only on `127.0.0.1:8080`, for a proxy you already run. Sign-in needs HTTPS.

Tailscale (`tailscale serve 8080`) can't serve subdomains, so leave `CAPILLARY_SUBDOMAINS` empty there.

Back up the `data` volume with:

```sh
docker compose cp app:/data ./backup
```

The build runs the Blood tests and fails if they do.

## Versions

The footer shows the version. Every pull request raises it by 0.0.1, in both `package.blood` and
`VERSION` in `pages.blood`; CI checks this.

## Check

```sh
blood test && blood check   # server
node --test test/*.test.mjs           # editor text operations
```

## What's here

- Posts and pages in Markdown, a home page, RSS. Readers get no JavaScript.
- Add photos from the phone with the image button or `/photo`. The editor shrinks them to under 1 MB and
  drops their location before sending (animated GIFs go as they are). Up to 200 images per blog.
  Readers can load an image only while something published uses it; otherwise only its writer can.
- Each blog has a theme, chosen in **Blog settings**: **Paper** (light or dark, the default) or **Blood**
  (dark, red and monospaced, after [blood-lang.org](https://blood-lang.org/)).
- Writers can change their password, download everything, or delete their blog at `/write/account`.
- Drafts autosave. Readers see changes only after **Publish** / **Update**.
- The editor keeps a copy on the phone until the server has it, and asks before overwriting a post
  changed on another device.
- Many writers, each with one blog at `/@name` or its own subdomain.
- Up to five tags on each post, and a page for each tag on the blog (`/@name?tag=walking`).
- **Discover** at `/discover`: the latest posts, blogs and popular tags, with search over titles, tags,
  blog names and introductions (not post text). `#walking` searches for a tag. Only blogs with **List on
  Discover** on appear; it is ticked on the sign-up form and off for blogs made before it existed.
- Type `/` to insert headings, lists, checklists, tables, code, images, links or the date.
- Toolbar above the keyboard, list and quote continuation, paste a link over words, move lines,
  preview.

| File | |
|---|---|
| `blog.blood` | Posts and the rules for changing them |
| `media.blood` | What may be uploaded, and what it is called |
| `account.blood` | Writers, names and password hashing |
| `static/icon.svg` | The logo; the PNGs beside it are the app icons and link preview |
| `discover.blood` | Tags, and finding blogs and posts |
| `store.blood` | `Store` service: in memory for tests, a JSON file per account for real |
| `pages.blood` | HTML and RSS |
| `server.blood` | Routes, sign-in, editor API |
| `static/theme-blood.css` | The Blood theme. Its fonts and their licences (`FONTS.txt`) sit beside it |
| `static/edit.js` | Editing operations, pure and tested |
| `static/sync.js` | Telling our own saves from someone else's, pure and tested |
| `static/editor.js` | Autosave, recovery, keyboard handling |
| `static/signup.js` | Shows the new blog's address as you type |

## Before you open it to others

- Set `CAPILLARY_CONTACT`, and read `/privacy` and `/terms` (in `pages.blood`). They are a plain
  starting point, not legal advice.
- Decide on `CAPILLARY_INVITE_CODE` if you don't want anyone to sign up.
- Back up the `data` volume on a schedule.

## Not yet

Resetting a forgotten password (there is no email), custom domains, removing a single uploaded image,
images in the JSON download, opening the editor with no connection (no service worker), custom themes, search of post
text, importing an export.

## Later: AI

Nothing calls a model today. The seams it should use:

- **One door for text changes.** Each operation in `edit.js` returns `{from, to, insert, start, end}`
  and `apply` in `editor.js` performs it, undo included. A suggestion the writer accepts is one more
  such edit.
- **A revision on every post.** A result made from an older `rev` is stale and must not be applied,
  the same rule a save follows.
- **Nothing replaces the writer's text unasked**, and assistants change drafts only, never `live`.
