// node bench/run.mjs            measure, compare with the last saved result and the budgets
// node bench/run.mjs --save     the same, and keep the result in bench/results/
// node bench/run.mjs --check    the same, and fail if a budget is missed
// See PERFORMANCE.md.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { cpus, totalmem, release } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { CPU_SLOWDOWN, NETWORK, findChrome, measurePhone } from './browser.mjs'
import { ROOT, blog, prose, request, run, setBlog, setOthers, signIn, sleep, start, summary } from './lib.mjs'

const began = performance.now()
const note = text => console.error(`${((performance.now() - began) / 1000).toFixed(0).padStart(4)}s  ${text}`)
const USUAL = 3500        // bytes in a usual post, about 600 words
const metrics = {}
const put = (name, value) => { metrics[name] = value }

const git = async (...args) => run('git', args)
const commit = await git('rev-parse', '--short', 'HEAD')
// Only the app: an edit to these notes or to the benchmark doesn't change what is measured.
const changed = (await git('status', '--porcelain', '--', '*.blood', 'static', 'package.lock')) !== ''

/// How much of the processor is in use, in percent. Sampled while nothing here is running, so
/// it is other work, which has been seen to make the times three times as long.
async function busy() {
  const read = () => cpus().reduce((n, { times: t }) => ({ idle: n.idle + t.idle, all: n.all + t.user + t.nice + t.sys + t.irq + t.idle }), { idle: 0, all: 0 })
  const a = read()
  await sleep(1000)
  const b = read()
  return Math.round(100 * (1 - (b.idle - a.idle) / (b.all - a.all)))
}
const busyBefore = await busy()

note('building, and starting a database')
const site = await start()
const cookie = await signIn(site)
const signed = { Cookie: cookie, 'X-Capillary': 'owner', 'Content-Type': 'application/json' }
const get = (path, options) => request(site.port, 'GET', path, options)
const must = (res, status = 200) => { if (res.status !== status) throw new Error(`answered ${res.status}, not ${status}: ${res.body.toString().slice(0, 200)}`); return res }

/// Repeats `once` (which returns milliseconds) up to 40 times or for about `budget` ms, but
/// never fewer than `least` times. The first two are thrown away.
async function sample(once, { budget = 900, most = 40, least = 8 } = {}) {
  await once(); await once()
  const times = [], from = performance.now()
  while (times.length < most && (times.length < least || performance.now() - from < budget)) times.push(await once())
  return summary(times)
}
const timed = (path, options, limits) => sample(async () => must(await get(path, options)).ms, limits)

let rev
async function savePost(id, body, slug) {
  const res = must(await request(site.port, 'POST', `/api/posts/${id}`, { headers: signed, body: JSON.stringify({ rev, title: 'A morning walk', body, slug, page: false, tags: ['walking'] }) }))
  rev = JSON.parse(res.body).rev
  return res.ms
}
const wal = async () => Number(await site.sql("SELECT pg_wal_lsn_diff(pg_current_wal_lsn(), '0/0')"))

// --- What a page weighs, following its stylesheets, scripts and icon ---
async function weigh(path, headers) {
  const page = must(await get(path, { headers }))
  const html = page.body.toString()
  const queue = [...html.matchAll(/<(?:link rel="(?:stylesheet|icon)" href|script type="module" src)="([^"]+)"/g)].map(m => m[1])
  const parts = [page.body]
  const seen = new Set()
  while (queue.length) {
    const next = queue.shift()
    if (seen.has(next)) continue
    seen.add(next)
    const res = must(await get(next))
    parts.push(res.body)
    if (next.endsWith('.js')) for (const m of res.body.toString().matchAll(/from '\.\/([^']+)'/g)) queue.push(`/static/${m[1]}`)
    if (next.endsWith('.css')) for (const m of res.body.toString().matchAll(/url\(["']?([^"')]+)/g)) queue.push(new URL(m[1], `http://x${next}`).pathname)
  }
  const sum = (all, size) => all.reduce((n, b) => n + size(b), 0)
  return { requests: parts.length, bytes: sum(parts, b => b.length), gzip_bytes: sum(parts, b => gzipSync(b).length) }
}

// --- How it behaves as one blog grows ---
for (const posts of [10, 100, 500]) {
  note(`a blog of ${posts} posts`)
  put(`blog${posts}.row_bytes`, await setBlog(site, blog('Morning walks', posts, USUAL)))
  put(`blog${posts}.home_ms`, await timed('/@owner'))
  put(`blog${posts}.post_ms`, await timed('/@owner/walk-1'))
  put(`blog${posts}.feed_ms`, await timed('/@owner/feed.xml'))
  put(`blog${posts}.feed_bytes`, must(await get('/@owner/feed.xml')).body.length)
  put(`blog${posts}.editor_ms`, await timed('/write/1', { headers: signed }))
  put(`blog${posts}.list_ms`, await timed('/write', { headers: signed }))
  rev = 1
  let n = 0
  const before = await wal()
  put(`blog${posts}.save_ms`, await sample(() => savePost(1, `${prose(USUAL)} ${n++}`, 'walk-1'), { budget: 1500 }))
  put(`blog${posts}.save_wal_bytes`, Math.round((await wal() - before) / n))
}

// --- Long posts, in a small blog ---
for (const kb of [50, 195]) {
  note(`a post of ${kb} KB`)
  const small = blog('Morning walks', 10, USUAL)
  small.posts[0].body = small.posts[0].live.body = prose(kb * 1000)
  await setBlog(site, small)
  put(`long${kb}k.post_ms`, await timed('/@owner/walk-1'))
  rev = 1
  let n = 0
  put(`long${kb}k.save_ms`, await sample(() => savePost(1, `${prose(kb * 1000)} ${n++}`, 'walk-1')))
  const text = JSON.stringify({ body: prose(kb * 1000) })
  put(`long${kb}k.preview_ms`, await sample(async () => must(await request(site.port, 'POST', '/api/preview', { headers: signed, body: text })).ms))
}

note('page weight, images and sign-in')
await setBlog(site, blog('Morning walks', 100, USUAL))
put('weight.landing', await weigh('/'))
put('weight.reader_post', await weigh('/@owner/walk-1'))
put('weight.editor', await weigh('/write/1', signed))
put('landing_ms', await timed('/'))
put('stylesheet_ms', await timed('/static/style.css'))
{
  const style = must(await get('/static/style.css', { headers: { 'Accept-Encoding': 'br, gzip' } })).headers
  put('delivery.compressed', 'content-encoding' in style)
  put('delivery.can_revalidate', 'etag' in style || 'last-modified' in style)
}
let picture, shade = 0
put('image.upload_500k_ms', await sample(async () => {
  // A different picture each time, but the same ones every run, so they don't pile up.
  const body = Buffer.alloc(500_000, ++shade)
  body.set([0xff, 0xd8, 0xff])
  const res = must(await request(site.port, 'POST', '/api/images', { headers: { ...signed, 'Content-Type': 'image/jpeg' }, body }))
  picture = JSON.parse(res.body).url
  return res.ms
}))
put('image.view_500k_ms', await timed(picture, { headers: signed }))
put('sign_in_ms', await sample(async () => { const t = performance.now(); await signIn(site); return performance.now() - t }))

// --- Many readers at once, each asking again as soon as it is answered ---
for (const readers of [1, 8, 32]) {
  note(`${readers} readers at once, a blog of 100 posts`)
  const agent = new http.Agent({ keepAlive: true, maxSockets: readers })
  const times = [], from = performance.now()
  await Promise.all(Array.from({ length: readers }, async () => {
    while (performance.now() - from < 2000) times.push(must(await get('/@owner/walk-1', { agent })).ms)
  }))
  put(`readers${readers}.per_second`, Math.round(times.length / ((performance.now() - from) / 1000)))
  put(`readers${readers}.post_ms`, summary(times))
  agent.destroy()
}

// --- Discover, as the site fills up ---
for (const [blogs, posts] of [[10, 10], [100, 10], [100, 50]]) {
  note(`Discover over ${blogs} blogs of ${posts} posts`)
  await setOthers(site, blogs, posts, USUAL)
  put(`discover${blogs}x${posts}_ms`, await timed('/discover', {}, { least: 6 }))
}

// --- One slow request, and everybody else ---
// The landing page needs no storage at all, so any wait here is for someone else's request.
async function heldUp(slow, times = 5) {
  const waits = []
  for (let i = 0; i < times; i++) {
    const busy = slow()
    await sleep(3)
    waits.push(must(await get('/')).ms)
    await busy
  }
  return summary(waits)
}
note('the landing page while something slow runs')
put('held_up.sign_in_ms', await heldUp(() => signIn(site), 10))
put('held_up.discover100x50_ms', await heldUp(() => get('/discover'), 3))
await setBlog(site, blog('Morning walks', 500, USUAL))
rev = 1
put('held_up.save500_ms', await heldUp(() => savePost(1, prose(USUAL), 'walk-1'), 10))
// The database stops answering for two seconds, while one reader opens a blog.
{
  const lock = site.sql('BEGIN; LOCK TABLE accounts; SELECT pg_sleep(2); COMMIT;')
  while (await site.sql("SELECT count(*) FROM pg_locks WHERE granted AND mode = 'AccessExclusiveLock' AND relation = 'accounts'::regclass") === '0') await sleep(10)
  put('held_up.database_stall_2s_ms', await heldUp(() => get('/@owner'), 1))
  await lock
}
{
  // A visitor who sends half a request and stops. This should hold nobody up.
  const stuck = net.connect(site.port, '127.0.0.1')
  stuck.write('GET /@owner HTTP/1.1\r\nHost: localhost\r\n')
  await sleep(50)
  put('held_up.half_a_request_ms', await timed('/'))
  stuck.destroy()
}

if (findChrome()) {
  note('a phone, in headless Chrome')
  const mixed = blog('Morning walks', 100, USUAL)
  mixed.posts[1].body = prose(195_000)
  await setBlog(site, mixed)
  const phone = await measurePhone(site, cookie, { usual: '/write/1', long: '/write/2', reader: '/@owner/walk-1' })
  for (const [name, value] of Object.entries(phone)) put(`phone.${name}`, value)
} else {
  note('no Chrome found, so nothing about the phone (set CHROME to its path)')
}

const status = readFileSync(`/proc/${site.pid}/status`, 'utf8')
put('memory.peak_mb', Math.round(Number(/VmHWM:\s+(\d+)/.exec(status)[1]) / 1024))
if (site.log().split('\n').filter(l => l && !/keeping images|http:\/\/localhost/.test(l)).length) console.error(`the app logged:\n${site.log()}`)

const busyAfter = await busy()

const result = {
  at: new Date().toISOString(), commit: commit + (changed ? '+changes' : ''),
  version: /version: "([^"]+)"/.exec(readFileSync(join(ROOT, 'package.blood'), 'utf8'))[1],
  machine: { cpu: cpus()[0].model.trim(), threads: cpus().length, memory_gb: Math.round(totalmem() / 2 ** 30), linux: release(), busy_before: busyBefore, busy_after: busyAfter },
  tools: { node: process.version, postgres: process.env.BENCH_POSTGRES ?? 'postgres:17', chrome: findChrome() ? (await run(findChrome(), ['--version'])) : null },
  phone: { cpu_slowdown: CPU_SLOWDOWN, ...NETWORK },
  seconds: Math.round((performance.now() - began) / 1000),
  metrics,
}

// --- Telling it ---
const flat = (object, prefix = '') => Object.entries(object).flatMap(([k, v]) =>
  v && typeof v === 'object' ? ('p50' in v ? [[prefix + k, v.p50, v.p95]] : flat(v, `${prefix}${k}.`)) : [[prefix + k, v]])
const folder = join(ROOT, 'bench/results')
mkdirSync(folder, { recursive: true })
const earlier = readdirSync(folder).filter(f => f.endsWith('.json')).sort().at(-1)
const old = earlier ? new Map(flat(JSON.parse(readFileSync(join(folder, earlier))).metrics).map(([k, v]) => [k, v])) : new Map()
const budgets = JSON.parse(readFileSync(join(ROOT, 'bench/budgets.json')))
let missed = 0
console.log(`\n${'metric'.padEnd(36)}${'median'.padStart(11)}${'p95'.padStart(11)}${'last'.padStart(11)}${'change'.padStart(9)}  budget`)
for (const [name, value, p95] of flat(metrics)) {
  const last = old.get(name)
  const change = typeof value === 'number' && last ? `${value >= last ? '+' : ''}${Math.round((value / last - 1) * 100)}%` : ''
  const budget = budgets[name]
  const over = budget !== undefined && (typeof budget === 'boolean' ? value !== budget : name.endsWith('per_second') ? value < budget : value > budget)
  if (over) missed++
  console.log(`${name.padEnd(36)}${String(value).padStart(11)}${String(p95 ?? '').padStart(11)}${String(last ?? '').padStart(11)}${change.padStart(9)}  ${budget === undefined ? '' : `${budget} ${over ? 'MISSED' : 'ok'}`}`)
}
for (const name of Object.keys(budgets)) if (!flat(metrics).some(([n]) => n === name)) console.log(`not measured: ${name}`)
console.log(`\n${missed} budgets missed. ${result.seconds} s. Compared with ${earlier ?? 'nothing: no result is saved yet'}.`)
if (Math.max(busyBefore, busyAfter) > 15) console.log(`Other work was using this machine (${busyBefore}% before, ${busyAfter}% after), so don't trust the times. Run it again when it is quiet.`)
if (process.argv.includes('--save')) {
  const file = `${result.at.slice(0, 19).replaceAll(':', '')}-${result.commit}.json`
  writeFileSync(join(folder, file), JSON.stringify(result, null, 1) + '\n')
  console.log(`Saved bench/results/${file}`)
}
process.exit(process.argv.includes('--check') && missed ? 1 : 0)
