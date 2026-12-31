<img src="assets/icon.svg" width="64" height="64" alt="">

# capillary

A small blogging app with an editor made for phones. Written in
[Blood](https://blood-lang.org), with plain JavaScript for the editor.

## Run

Needs Blood 0.0.26, Clang 16+ (`BLOOD_CC=clang-18` if there is no plain `clang`), a PostgreSQL
database and a private bucket, on [Neon object storage](https://neon.com/docs/storage/overview) or
Cloudflare R2.

```sh
docker run -d -p 127.0.0.1:5432:5432 -e POSTGRES_PASSWORD=dev postgres:17
export DATABASE_URL='postgres://postgres:dev@127.0.0.1:5432/postgres?sslmode=disable'
export AWS_ENDPOINT_URL_S3=… AWS_REGION=… AWS_ACCESS_KEY_ID=… AWS_SECRET_ACCESS_KEY=…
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
| `DATABASE_URL` | none, required | PostgreSQL. Tables are made at start-up. `sslmode=require` needs TLS 1.3. `channel_binding` is ignored. With Neon, use the direct address, not the pooled one |
| `CAPILLARY_LOCAL_IMAGES` | off | `1` keeps images in the data folder, so no bucket settings are needed |
| `AWS_ENDPOINT_URL_S3`, `AWS_REGION` | none | Neon object storage, or another S3 store with path-style addresses. If set, the `R2_` variables are ignored |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | none | A key that may read and write the bucket (Neon's `storage:read` and `storage:write`) |
| `CAPILLARY_BUCKET` | `uploads` | The bucket to use with the `AWS_` variables. `neon.ts` declares `uploads` |
| `R2_ACCOUNT_ID`, `R2_BUCKET` | none, required | Where images go. `R2_ENDPOINT` replaces the account's address, for another S3-compatible store |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | none, required | An R2 API token with object read and write on that bucket |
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
| `CAPILLARY_DATA` | `data` | Read only, to import from a version that kept files here |
| `CAPILLARY_ASSETS` | `static` | |

## Try it without R2

Set `CAPILLARY_LOCAL_IMAGES=1` and images are kept in the data folder (`data/media`), so only
PostgreSQL is needed. It is for testing: switching to R2 later doesn't copy those images across.

## Deploy

With Docker, on an x86-64 machine (Haswell or newer):

```sh
cp .env.example .env    # set the passwords, address and R2 keys
docker compose --profile https up -d --build
```

Point DNS for both `example.com` and `*.example.com` at the machine and open ports 80 and 443. Caddy
gets a certificate for each address on its first visit. Without `--profile https` the app listens
only on `127.0.0.1:8080`, for a proxy you already run. Sign-in needs HTTPS.

Tailscale (`tailscale serve 8080`) can't serve subdomains, so leave `CAPILLARY_SUBDOMAINS` empty there.

Compose runs Postgres beside the app. Back up both the database and the R2 bucket:

```sh
docker compose exec db pg_dump -U capillary capillary > capillary.sql
```

To do that every night, keeping two weeks, on a Linux host with systemd:

```sh
install -D scripts/backup.sh ~/.local/bin/capillary-backup
cp scripts/capillary-backup.service scripts/capillary-backup.timer ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now capillary-backup.timer
loginctl enable-linger   # so it runs while you are signed out
```

It saves the database and the data folder to `~/capillary-backups`. Under Compose, set
`APP_CONTAINER=capillary-app-1` and `DB_CONTAINER=capillary-db-1`. It does not copy the R2 bucket,
and the files stay on the same machine. To restore the database:

```sh
gunzip -c nightly-db-….sql.gz | docker exec -i capillary-db psql -U capillary capillary
```

### Railway

Add a PostgreSQL service, then deploy this repository, which builds from the `Dockerfile`. Give the
app a public domain and set:

| Variable | Value |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}?sslmode=disable` (the private network, where `Postgres` is the database service's name) |
| `CAPILLARY_PASSWORD` | the owner's password |
| `CAPILLARY_URL` | `https://` and the public domain |

Leave `CAPILLARY_TRUST_PROXY` unset: Railway puts the visitor's address in `X-Real-IP`, which the app
doesn't read, so the sign-up limit is shared by all visitors.

For images, create the bucket with `neon deploy` (declared in `neon.ts`) and set `AWS_ENDPOINT_URL_S3`,
`AWS_REGION`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, using a key made with
`neon credentials create --scope storage:read --scope storage:write`. Or set `CAPILLARY_LOCAL_IMAGES=1`, attach a Railway Volume
at `/data`, and set `RAILWAY_RUN_UID=0`, since the image's own user can't write to a volume.

### Moving from files

Earlier versions kept everything in the `data` volume. The first start copies its accounts and images
into Postgres and R2 and records that it has done so. The files are left as they were.

The build runs the Blood tests and fails if they do.

## Versions

The footer shows the version. Every pull request raises it by 0.0.1, in both `package.blood` and
`VERSION` in `pages.blood`; CI checks this.

## Check

```sh
blood test && blood check   # server
node --test test/*.test.mjs           # editor text operations
docker build -t capillary . && sh test/postgres.sh capillary   # the store, on a real Postgres
node bench/run.mjs                    # speed and size, see PERFORMANCE.md
```

## What's here

- Posts and pages in Markdown, a home page, RSS. Readers get no JavaScript.
- Add photos from the phone with the image button or `/photo`. The editor shrinks them to under 1 MB and
  drops their location before sending (animated GIFs go as they are). Up to 200 images per blog.
  **Download all images**, on the images page, has the browser zip them. For that the bucket must
  let the site's pages read it (CORS): Neon's buckets do by default, R2 needs a rule allowing `GET`.
  The address ends with the picture's size (`#800x600`), so pages can leave room for it.
  Readers can load an image only while something published uses it; otherwise only its writer can.
- Each blog has a theme, chosen in **Blog settings**: **Paper** (light or dark, the default) or **Blood**
  (dark, red and monospaced, after [blood-lang.org](https://blood-lang.org/)).
- A writer can say what language they write in, for screen readers and translators. For Arabic, Hebrew,
  Persian and Urdu, their pages read right to left.
- Writers can change their password, download everything, or delete their blog at `/write/account`.
- Drafts autosave. Readers see changes only after **Publish** / **Update**.
- The editor keeps a copy on the phone until the server has it, and asks before overwriting a post
  changed on another device.
- Many writers, each with one blog at `/@name` or its own subdomain.
- Up to five tags on each post, and a page for each tag on the blog (`/@name?tag=walking`).
- **Discover** at `/discover`: the latest posts, blogs and popular tags, with search over titles, tags,
  blog names and introductions (not post text). `#walking` searches for a tag. Only blogs with **List on
  Discover** on appear; it is ticked on the sign-up form and off for blogs made before it existed.
- Type `[[` to link to another of your published posts or pages. A post lists the ones that link to it,
  under **Linked from**.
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
| `store.blood` | `Store` service, and its in-memory version for tests |
| `db.blood` | `Store` in Postgres: a row of JSON for each account and each post, plus a copy without the text for readers' lists |
| `r2.blood` | Signed requests and links for the image bucket |
| `setup.blood` | The owner, the session key and the import from files |
| `pages.blood` | HTML and RSS |
| `server.blood` | Routes, sign-in, editor API |
| `static/theme-blood.css` | The Blood theme. Its fonts and their licences (`FONTS.txt`) sit beside it |
| `static/edit.js` | Editing operations, pure and tested |
| `static/sync.js` | Telling our own saves from someone else's, pure and tested |
| `static/editor.js` | Autosave, recovery, keyboard handling |
| `static/zip.js`, `static/download.js` | All of a blog's images as one file |
| `static/signup.js` | Shows the new blog's address as you type |

## Storage caveats

Blood's TLS is pre-alpha and unaudited, and the app uses it to talk to R2 and to any database that
asks for TLS. The server handles one request at a time, so a slow database or a slow upload to R2
holds up everyone.

## Before you open it to others

- Set `CAPILLARY_CONTACT`, and read `/privacy` and `/terms` (in `pages.blood`). They are a plain
  starting point, not legal advice.
- Decide on `CAPILLARY_INVITE_CODE` if you don't want anyone to sign up.
- Back up the database and the bucket on a schedule.

## Not yet

Resetting a forgotten password (there is no email), custom domains, opening the editor with no connection (no service worker), custom themes, search of post
text, importing an export.

## Later: AI

Nothing calls a model today. The seams it should use:

- **One door for text changes.** Each operation in `edit.js` returns `{from, to, insert, start, end}`
  and `apply` in `editor.js` performs it, undo included. A suggestion the writer accepts is one more
  such edit.
- **A revision on every post.** A result made from an older `rev` is stale and must not be applied,
  the same rule a save follows.
- **Nothing replaces the writer's text unasked**, and assistants change drafts only, never `live`.
