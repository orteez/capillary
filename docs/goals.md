# Project goals

The audience was confirmed as the public on 28 December 2026; the targets are still proposals.
Baselines are from that day.

**For:** anyone who wants to write a blog from a phone, signing up without knowing the owner.
**Success:** they write and publish from a phone without losing anything, and links they share keep
working.
**Not goals (for now):** custom domains, importing from elsewhere, AI features.

## G1: Writing on a phone is never lost

- **Measure:** `node --test test/*.test.mjs`, and a pass on a real phone with the connection cut.
- **Baseline:** editor tests pass; a real phone has not been tried.
- **Target:** both pass, and the editor opens with no connection.
- **Guardrail:** another device's writing is never overwritten without asking.

## G2: A published address keeps working

- **Measure:** server tests for renamed posts and non-English titles.
- **Baseline:** renamed posts redirect (0.1.6); accented titles read correctly (0.1.5); titles in
  other alphabets become `post`.
- **Target:** every title gets an address made from it.
- **Guardrail:** no existing address changes by itself.

## G3: Fast enough on a phone

- **Measure:** `node bench/run.mjs --check`.
- **Baseline:** editor ready in 0.76 s first and again, reader page in 0.37 s, 12 of 25 proposed
  budgets missed.
- **Target:** editor ready again in under 0.7 s; no page waits on a stalled database for more
  than 5 s.
- **Guardrail:** readers get no scripts; a reader's post stays under 15 KB.

## G4: Strangers can sign up safely

- **Measure:** `node bench/run.mjs` for how long one writer holds up others, server tests for limits and
  password reset, and a security review.
- **Baseline:** no password reset; one request at a time; a stalled query stops the site; a blog the
  limits allow (41 MB) fails to save; no security review.
- **Target:** one writer cannot stop or noticeably slow the others, a locked-out writer can get back
  in, and a security review has no open high findings.
- **Guardrail:** readers get no scripts, and no email address is required without the owner agreeing.
