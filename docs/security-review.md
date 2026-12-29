# Security review, 28 December 2026 (0.1.19)

Read by the same assistant that wrote much of the code, so it is not an independent audit. It covers
the app's own code. The TLS, HTTP and database libraries, and the proxy in front, were not reviewed.

## Fixed in 0.1.20

| Severity | Finding |
|---|---|
| Medium | A feed rendered every published post, up to 15 MB of text, for anyone who asked, and one request is handled at a time. It now carries the newest 20. |
| Medium | Each image view, including made-up file names, read all of a blog's published text. The list of images is checked first, and only posts that mention the file are read. |

## Open

No high findings.

| Severity | Finding |
|---|---|
| Medium | A deleted blog's name can be taken again, so old links and feed subscribers then reach a stranger. Keeping names reserved is the usual answer; it is the owner's call. |
| Low | Signing out clears the cookie but does not cancel it. A copied cookie works for up to 30 days, until the password changes. |
| Low | The app sends no `Strict-Transport-Security` header; set it in the proxy of a public site. |
| Low | Without `CAPILLARY_TRUST_PROXY`, someone can use up another writer's sign-in tries and lock them out for ten minutes. |
| Low | A stalled database query holds every other request for up to five seconds. |

## Checked

- **Script injection:** raw HTML in Markdown is escaped and script links are dropped (now a test).
  Pages also send a Content-Security-Policy that allows only the site's own scripts, and blogs carry none.
- **Cross-site requests:** the cookie is `HttpOnly`, `Secure` and `SameSite=Lax`, a POST from another
  origin is refused, and the editor's API also needs a header naming the writer.
- **Reaching another writer's things:** every writing route acts on the signed-in blog. Suspending
  is for the owner alone. Drafts and unpublished images are not served to others.
- **Passwords and codes:** Argon2id, compared in constant time, with limits on tries. A password
  change ends other sessions.
- **Redirects and files:** redirects stay on the site, and static and image names come from fixed
  lists or content hashes.
- **Database:** every value is passed as a parameter.
