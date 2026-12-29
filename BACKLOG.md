# Backlog

Worked through in order, one pull request each. The reasons are in [REVIEW.md](REVIEW.md), the
measurements in [PERFORMANCE.md](PERFORMANCE.md), and what counts as success in
[docs/goals.md](docs/goals.md).

- [ ] A time limit on database queries, and failed saves and uploads logged
- [ ] Sign-up closed unless opened
- [ ] Compression, and asset addresses the phone can keep
- [ ] CI tests against a real Postgres
- [ ] Posts in their own table (also settles old links, the 41 MB failure and Discover's cost)
- [ ] Open the editor offline, and list unsent writing
- [ ] Show the address after publishing; bring the photo button into view; describe images
- [ ] A way back in after a forgotten password
- [ ] Backups copied off the machine (needs a destination)
- [ ] Addresses for titles in other alphabets
- [ ] Requests handled more than one at a time (measure again after the posts table)
- [ ] Images in R2 not downloaded again on every view

## Done

- [x] Privacy page says where images really are
- [x] Nightly backups (a restore of the database was tried)
- [x] Accented titles make readable addresses
- [x] Old links keep working when a post's address changes
- [x] Remove single images

## Needs a person

- Try the editor on a real phone: type, go offline, type more, reconnect, add a photo.
- Confirm or change the goals in [docs/goals.md](docs/goals.md).
- Name somewhere off this machine for backups.
- Say when the old stopped containers can be removed.
