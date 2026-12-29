# Backlog

Worked through in order, one pull request each. The reasons are in [REVIEW.md](REVIEW.md), the
measurements in [PERFORMANCE.md](PERFORMANCE.md), and what counts as success in
[docs/goals.md](docs/goals.md).

- [ ] Reader pages and Discover read only the posts they show
- [ ] Series: posts in order, with previous and next, and "continue in a new part" (after the posts table)
- [ ] A way back in after a forgotten password
- [ ] Limits against abuse of open sign-up (uploads, saves, Discover listing)
- [ ] Requests handled more than one at a time, or two copies behind the proxy
- [ ] A security review, and its fixes
- [ ] Compression, and asset addresses the phone can keep
- [ ] Open the editor offline, and list unsent writing
- [ ] Show the address after publishing; bring the photo button into view; describe images
- [ ] Backups copied off the machine (needs a destination)
- [ ] Addresses for titles in other alphabets
- [ ] Images in R2 not downloaded again on every view

## Done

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

## Needs a person

- Try the editor on a real phone: type, go offline, type more, reconnect, add a photo.
- Say where the public site will run and under what domain; a tailnet address can't be public.
- Say who readers and writers report problems to (`CAPILLARY_CONTACT`).
- Name somewhere off this machine for backups.
- Say when the old stopped containers can be removed.
