// A throwaway capillary with its own Postgres container and ports. It never talks to an
// instance that is already running. The container goes when it is stopped; the binary and the
// data folder stay in one scratch folder that the next run reuses.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, existsSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const SCRATCH = join(tmpdir(), 'capillary-bench')
const CONTAINER = 'capillary-bench-db'
const PASSWORD = 'bench-password'
export const sleep = ms => new Promise(done => setTimeout(done, ms))

export function run(command, args, { input = '', ...options } = {}) {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { cwd: ROOT, ...options })
    let out = '', err = ''
    child.stdout.on('data', d => out += d)
    child.stderr.on('data', d => err += d)
    child.on('error', fail)
    child.on('close', code => code === 0 ? done(out.trim()) : fail(new Error(`${command} ${args.slice(0, 3).join(' ')}: ${err || out}`)))
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

const freePort = () => new Promise(done => {
  const probe = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => done(port))
  })
})

async function build() {
  if (process.env.CAPILLARY_BIN) return process.env.CAPILLARY_BIN
  const out = join(SCRATCH, 'capillary')
  const home = join(homedir(), '.blood/bin/blood')
  await run(existsSync(home) ? home : 'blood', ['build', 'capillary.main', '-o', out],
    { env: { BLOOD_CC: 'clang-18', ...process.env } })
  return out
}

export async function start() {
  mkdirSync(SCRATCH, { recursive: true })
  let app, database = false
  process.on('exit', () => {
    app?.kill('SIGKILL')
    if (database) spawnSync('docker', ['stop', '-t', '1', CONTAINER], { stdio: 'ignore' })
  })
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130))

  // The build and the database don't depend on each other, and nothing is measured yet. The
  // container's fixed name makes a second run at the same time fail, not spoil both.
  const container = run('docker', ['run', '-d', '--rm', '--name', CONTAINER, '-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD=bench', process.env.BENCH_POSTGRES ?? 'postgres:17']).then(() => { database = true })
  const [bin] = await Promise.all([build(), container])
  const address = (await run('docker', ['port', CONTAINER, '5432/tcp'])).split('\n')[0]
  // Over TCP, since the image's first-run server answers only on the socket.
  for (let i = 0; ; i++) {
    try { await run('docker', ['exec', CONTAINER, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']); break }
    catch (error) { if (i > 100) throw error; await sleep(200) }
  }
  const sql = input => run('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'], { input })

  const port = await freePort()
  const env = {
    PATH: process.env.PATH, PORT: String(port), CAPILLARY_PASSWORD: PASSWORD, CAPILLARY_INSECURE_COOKIE: '1',
    CAPILLARY_LOCAL_IMAGES: '1', CAPILLARY_DATA: join(SCRATCH, 'data'), CAPILLARY_ASSETS: join(ROOT, 'static'),
    DATABASE_URL: `postgres://postgres:bench@${address}/postgres?sslmode=disable`,
  }
  app = spawn(bin, [], { env, cwd: SCRATCH, stdio: ['ignore', 'ignore', 'pipe'] })
  let log = ''
  app.stderr.on('data', d => log += d)
  for (let i = 0; ; i++) {
    if (app.exitCode !== null || i > 100) throw new Error(`the app didn't start: ${log}`)
    if (await request(port, 'GET', '/').then(r => r.status === 200, () => false)) break
    await sleep(50)
  }
  return { port, base: `http://localhost:${port}`, sql, pid: app.pid, log: () => log }
}

/// One request, timed from asking to the last byte. Without an agent it uses a new connection.
export function request(port, method, path, { headers = {}, body, agent = false } = {}) {
  return new Promise((done, fail) => {
    const began = performance.now()
    const length = body ? { 'Content-Length': Buffer.byteLength(body) } : {}
    const req = http.request({ host: '127.0.0.1', port, method, path, agent, headers: { ...headers, ...length } }, res => {
      const chunks = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), ms: performance.now() - began }))
      res.on('error', fail)
    })
    req.on('error', fail)
    req.end(body)
  })
}

export function summary(samples) {
  const s = [...samples].sort((a, b) => a - b)
  const at = q => s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]
  const round = n => Number(n.toFixed(2))
  return { p50: round(at(.5)), p95: round(at(.95)), max: round(s.at(-1)), n: s.length }
}

// --- Made-up blogs ---

const WORDS = 'the street was still blue when I went out and a heron stood in the shallow water near the old bridge waiting for morning light to reach it'.split(' ')
/// Markdown of `bytes`: paragraphs with the odd heading, list and link. Always the same.
export function prose(bytes, seed = 0) {
  let out = '', i = seed
  const words = n => Array.from({ length: n }, () => WORDS[(i = (i * 7 + 11) % 9973) % WORDS.length]).join(' ')
  for (let block = 0; out.length < bytes; block++) {
    if (block % 6 === 3) out += `## ${words(4)}\n\n`
    else if (block % 6 === 5) out += `- ${words(6)}\n- **${words(3)}** ${words(4)}\n- [${words(2)}](https://example.com/${block})\n\n`
    else out += `${words(60)}.\n\n`
  }
  return out.slice(0, bytes)
}

export function blog(title, count, bytes) {
  const posts = Array.from({ length: count }, (_, n) => {
    const shared = { title: `Morning walk number ${n + 1}`, body: prose(bytes, n), slug: `walk-${n + 1}`, page: false, tags: ['walking', `tag-${n % 20}`], updated_at: 1.7e9 + n * 3600 }
    return { id: n + 1, rev: 1, ...shared, live: { ...shared, published_at: shared.updated_at } }
  })
  return { title, intro: 'Notes from **early** walks.', listed: true, theme: '', next_id: count + 1, posts }
}

const ownerDoc = async site => JSON.parse(await site.sql("SELECT doc FROM accounts WHERE name = 'owner'"))

const quoted = value => `$doc$${JSON.stringify(value)}$doc$`
const postRows = (owner, posts) => posts.map(p => `INSERT INTO posts VALUES ('${owner}', ${p.id}, ${quoted(p)});\n`).join('')

/// Replaces the owner's blog, keeping their sign-in. Returns the size of what is stored.
export async function setBlog(site, value) {
  const row = quoted({ ...await ownerDoc(site), blog: { ...value, posts: [] } })
  await site.sql(`BEGIN;\nUPDATE accounts SET doc = ${row} WHERE name = 'owner';\nDELETE FROM posts WHERE owner = 'owner';\n${postRows('owner', value.posts)}COMMIT;`)
  return Buffer.byteLength(JSON.stringify(value))
}

/// Adds or replaces `count` other listed blogs.
export async function setOthers(site, count, posts, bytes) {
  const doc = await ownerDoc(site)
  let text = ''
  for (let i = 1; i <= count; i++) {
    const { posts: written, ...rest } = blog(`Writer ${i}`, posts, bytes)
    text += `INSERT INTO accounts VALUES ('writer-${i}', ${quoted({ ...doc, name: `writer-${i}`, blog: { ...rest, posts: [] } })}) ON CONFLICT (name) DO UPDATE SET doc = excluded.doc;\n`
    text += `DELETE FROM posts WHERE owner = 'writer-${i}';\n${postRows(`writer-${i}`, written)}`
  }
  await site.sql(text)
}

export async function signIn(site) {
  const res = await request(site.port, 'POST', '/login', { body: `name=owner&password=${PASSWORD}`, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
  if (res.status !== 303) throw new Error(`sign-in answered ${res.status}`)
  return res.headers['set-cookie'][0].split(';')[0]
}
