# Backlog

Worked through in order, one pull request each. The reasons are in [REVIEW.md](REVIEW.md), the
measurements in [PERFORMANCE.md](PERFORMANCE.md), and what counts as success in
[docs/goals.md](docs/goals.md).

- [ ] Requests handled more than one at a time, or two copies behind the proxy. Put off: the
      library's threaded server can't be given the database, and several processes would multiply
      the sign-in limits, for waits of tens of milliseconds today
- [ ] Backups copied off the machine (needs a destination)

- [ ] Sign-out cancels the cookie, and the public site sends `Strict-Transport-Security` (both open
      in the security review)
- [ ] Images load as they are scrolled to, without the text jumping
- [ ] Images in the download, without holding up other requests
- [ ] Right-to-left writing

## Done

- [x] A blog says what language it is in
- [x] Images in a bucket not downloaded again on every view
- [x] Privacy page says where images really are
- [x] Nightly backups (a restore of the database was tried)
- [x] Accented titles make readable addresses
- [x] Old links keep working when a post's address changes
- [x] Remove single images
- [x] A time limit on database queries, and failed saves and uploads logged
- [x] A limit on a whole blog's size
- [x] Warn before a post or blog reaches its limit
- [x] CI tests against a real Postgres
- [x] Posts in their own table
- [x] Reader pages and Discover read only the posts they show
- [x] Series: posts in order, with previous and next, and "continue in a new part"
- [x] A way back in after a forgotten password (a recovery code)
- [x] Limits against abuse of open sign-up (saves, uploads, Discover listing)
- [x] A security review, and its fixes ([docs/security-review.md](docs/security-review.md))
- [x] A deleted blog's name stays reserved
- [x] Compression, and files the phone can keep
- [x] Open the editor offline, and mark unsent writing (starting a new post still needs a connection)
- [x] Show the address after publishing; bring the photo button into view; describe images
- [x] Addresses for Cyrillic and Greek titles (other scripts still get `post`)

## Needs a person

- Try the editor on a real phone: type, go offline, type more, reconnect, add a photo.
- Say where the public site will run and under what domain; a tailnet address can't be public.
- Say who readers and writers report problems to (`CAPILLARY_CONTACT`).
- Name somewhere off this machine for backups.
- Say when the old stopped containers can be removed.
