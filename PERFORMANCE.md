# Performance

```sh
node bench/run.mjs            # measure, compare with the last saved result and the budgets
node bench/run.mjs --save     # and keep the result in bench/results/
node bench/run.mjs --check    # and fail if a budget is missed
```

It takes about 45 seconds, plus the build if the code has changed. It needs Blood, Docker and a recent Node
(26 was used) on Linux, and nothing from npm. The phone part needs Chrome or Chromium (`CHROME` sets its
path) and is skipped without it. `CAPILLARY_BIN` measures a binary you already have.

It starts its own app and its own Postgres container (`capillary-bench-db`) on free ports, and
never talks to an instance that is already running. The container goes away at the end. The binary,
test images and Chrome profile stay in `capillary-bench` in the system's temporary folder, and the
next run reuses them.

## Baseline: 0.1.4 (`97be1db`), 28 December 2026

AMD Ryzen 5 PRO 6650U (12 threads, 30 GB), Linux 7.2, Postgres 17 in Docker on the same laptop,
Chrome 158. Other work used 4% of the processor before the run and 2% after.
Everything is in [bench/results](bench/results); times are medians in milliseconds.

**As one blog grows** (posts of 3.5 KB, about 600 words)

| Posts | Blog home | One post | Feed | Open editor | Posts list | Save | Database log per save | Feed size |
|---|---|---|---|---|---|---|---|---|
| 10 | 0.7 | 0.6 | 0.8 | 0.9 | 0.7 | 3.9 | 10 KB | 42 KB |
| 100 | 2.4 | 2.6 | 4.9 | 4.7 | 3.4 | 19 | 88 KB | 423 KB |
| 500 | 13 | 12 | 18 | 24 | 14 | 81 | 437 KB | 2.1 MB |

**Long posts** (in a blog of 10)

| Post | Read | Save | Preview |
|---|---|---|---|
| 50 KB | 0.8 | 6.4 | 0.7 |
| 195 KB | 1.9 | 15 | 1.7 |

**Page weight** (no compression is sent; the gzip column is what it would be)

| Page | Requests | Bytes | Gzip |
|---|---|---|---|
| Landing | 4 | 18,479 | 6,299 |
| A post | 3 | 8,965 | 3,075 |
| Editor | 7 | 55,463 | 18,112 |

**A phone** (Chrome at 390x844, processor slowed 4 times, 150 ms round trips, 1.6 Mbit/s down)

| | First visit | Again |
|---|---|---|
| Editor ready to type | 756 | 755 |
| A post visible | 384 | 376 |

One letter typed costs 1.3 ms in a usual post and 12.5 ms in a 195 KB one.

**Many readers at once** (one post, blog of 100)

| Readers | Pages a second | Median wait | 95th percentile |
|---|---|---|---|
| 1 | 786 | 1.2 | 1.5 |
| 8 | 886 | 7.9 | 16 |
| 32 | 887 | 34 | 43 |

**Discover:** 2.4 with 10 blogs of 10 posts, 13 with 100 of 10, 74 with 100 of 50.

**The landing page while something else runs** (alone: 0.2)

| Behind | Wait |
|---|---|
| A sign-in | 18 |
| Discover, 100 blogs of 50 | 70 |
| A save in a blog of 500 | 78 |
| A database stalled for 2 seconds | 2,020 |
| A visitor who sent half a request | 0.4 |

**Other:** sign-in 23, adding a 500 KB image 12, viewing it 3.7. The app's memory peaked at 95 MB.

## Budgets

They are in [bench/budgets.json](bench/budgets.json). They are proposals, chosen for what a person
would notice and not to match today's numbers. The baseline misses 12 of 25.

| Budget | Why | Baseline |
|---|---|---|
| A post: 15 KB | Readers on poor connections | ok |
| Editor: 60 KB, 7 requests, ready in 1.5 s | Start writing before the thought goes | ok |
| Editor ready again in 0.7 s | A second visit should gain from the first | **missed**: 0.76 s |
| Files compressed, and can be checked for change | Most of the wait on a phone | **missed**, both |
| Typing: 16 ms a letter; 32 ms in a long post | One and two frames | ok |
| One post: 10 ms, at 100 and at 500 posts | Shouldn't depend on the blog's size | **missed** at 500 |
| Editor page: 20 ms at 500 posts | The same | **missed**: 24 |
| Save: 50 ms, at 100 and at 500 posts; 100 ms for a long post | The same | **missed** at 500: 81 |
| Database log: 20 KB a save at 100 posts | A save should cost the post, not the blog | **missed**: 88 KB |
| Feed: 500 KB at 500 posts | Asked for again and again | **missed**: 2.1 MB |
| Discover: 50 ms at 100 blogs of 50 | The site's shop window | **missed**: 74 |
| 500 pages a second with 32 readers | A link that gets shared widely | ok |
| Held up by others: 20 ms (5 ms for half a request) | Nobody should notice other people | **missed** for Discover, a save and a stalled database |

Behind a sign-in the wait was 18 ms in the baseline and 23 in the next run, so expect that budget to go
either way.

## Adding a result

1. Close other work. The benchmark says so if something else is using the processor.
2. Run `node bench/run.mjs`. It prints the change since the newest file in `bench/results/`.
3. If something moved, run it again. Two quiet runs mostly agreed within 10%, but a few times differed
   by up to 32%, mostly small ones. Sizes, request counts and log bytes hardly move, so trust those first.
4. Run it with `--save` from a clean checkout, and commit the file. Its name has the date and the
   commit, with `+changes` if the app had uncommitted edits.
5. Compare only results from the same machine. Each file records which it was.

**Busy machines mislead.** With another program using most of the processor, two runs agreed closely
with each other and were both about three times too slow. That is why there is a warning, and why
`--check` isn't in CI: shared runners would fail it at random.

## What it doesn't tell you

- Times are from the same machine, with no network, proxy or HTTPS, except in the phone section.
  Differences between versions mean more than the numbers themselves.
- Typing covers the page's own work and layout, not drawing or the keyboard. Slowing a laptop's
  processor is not a phone.
- R2 isn't measured. Images are kept in the data folder.
- The 95th percentile comes from 40 samples at most, except for many readers at once. Discover gets as few
  as 6, waiting behind it and phone visits get 3, and the database stall gets 1.

## 0.1.14: posts in their own rows

Same machine and method; the runs are in `bench/results`. A save writes one post instead of the
whole blog: in a blog of 500 it takes 31 ms (was 80) and writes about 1 KB to the database log
(was 450 KB). Reading one blog is unchanged or a little faster. Discover got slower, 74 ms against
51 with 100 blogs of 50 posts, because it now gathers each blog's posts from rows.

## 0.1.15: readers read only what they see

Postgres keeps a copy of each published post without its text, and reader pages and Discover read
that. A post in a blog of 500 takes 1.3 ms (was 10), the home page 1.4 (was 11), and Discover with
100 blogs of 50 posts 20 (was 74), inside its budget. Saving a very long post costs a little more,
19 ms against 16 at 195 KB, to make that copy.

## 0.1.22: compression, and files the phone keeps

Text is sent with Brotli, and stylesheets and scripts carry a tag, so a phone that has them is told
they haven't changed. In the slowed phone, opening the editor again moves 4 KB (was 59) and is ready
in 550 ms (was 760), inside its budget; a first visit to a post moves 5 KB (was 10). A feed is now 20
posts, 85 KB where 500 posts made 2.1 MB. Two budgets are still missed, both from handling one request
at a time.

