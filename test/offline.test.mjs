// Runs the real offline script against a stand-in cache and server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../static/sw.js', import.meta.url), 'utf8')
const SITE = 'https://blog.example'

function worker() {
  const stores = new Map(), handlers = {}
  const server = { mode: 'ok', asked: [] }
  const path = key => new URL(key.url ?? key, SITE).pathname
  const caches = {
    async open(name) {
      const items = stores.get(name) ?? stores.set(name, new Map()).get(name)
      return {
        async put(key, response) { items.set(path(key), response) },
        async match(key) { return items.get(path(key))?.clone() },
        async addAll() {},
      }
    },
    async delete(name) { return stores.delete(name) },
  }
  const fetch = async request => {
    server.asked.push(path(request))
    if (server.mode === 'offline') throw new TypeError('no connection')
    return new Response(`${path(request)} ${server.mode}`, { status: server.mode === 'ok' ? 200 : 503 })
  }
  const self = { location: { origin: SITE }, addEventListener: (type, run) => { handlers[type] = run }, skipWaiting() {}, clients: { claim() {} } }
  new Function('self', 'caches', 'fetch', source)(self, caches, fetch)
  // What the browser would get, or null when the script leaves the request alone.
  const ask = async (address, { method = 'GET', mode = 'navigate' } = {}) => {
    let answer = null
    handlers.fetch({ request: { url: new URL(address, SITE).href, method, mode }, respondWith: a => { answer = a } })
    if (!answer) return null
    const response = await answer
    return { status: response.status, text: await response.text() }
  }
  return { server, ask }
}

test('the server is asked first, and its last answer used when it cannot be reached', async () => {
  const { server, ask } = worker()
  assert.equal((await ask('/write/1')).text, '/write/1 ok')
  server.mode = 'offline'
  assert.deepEqual(await ask('/write/1'), { status: 200, text: '/write/1 ok' })
  server.mode = 'down'
  assert.equal((await ask('/write/1')).text, '/write/1 ok')
  assert.match((await ask('/write/2')).text, /wasn’t kept/)
  server.mode = 'ok'
  await ask('/write/1')
  assert.deepEqual(server.asked, ['/write/1', '/write/1', '/write/1', '/write/2', '/write/1'])
})

test('signing out forgets what was kept, and readers and the API are left alone', async () => {
  const { server, ask } = worker()
  await ask('/write/1')
  await ask('/write/logout', { method: 'POST' })
  server.mode = 'offline'
  assert.match((await ask('/write/1')).text, /wasn’t kept/)
  assert.match((await ask('/write/new', { method: 'POST' })).text, /needs a connection/)
  for (const other of ['/', '/@ada/walk', '/write/account/export', '/media/ada/a.jpg']) assert.equal(await ask(other), null)
  assert.equal(await ask('/api/posts/1', { method: 'POST' }), null)
  assert.equal(await ask('https://elsewhere.example/static/x.css'), null)
})
