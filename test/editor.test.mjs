// Runs the real editor script against a stand-in page and server.
import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { tidyTags } from '../static/sync.js'

const element = () => ({
  value: '', textContent: '', hidden: false, checked: false, style: {}, dataset: {}, children: [],
  handlers: {}, classList: { toggle() {} },
  addEventListener(type, run) { (this.handlers[type] ??= []).push(run) },
  fire(type, event = {}) { for (const run of this.handlers[type] ?? []) run(event) },
  replaceChildren(...children) { this.children = children; this.textContent = String(children[0] ?? '') },
  setAttribute() {}, removeAttribute() {}, append() {}, prepend() {}, focus() {}, scrollIntoView() {},
  setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end },
})

const fresh = () => ({ id: 1, rev: 1, owner: 'ada', title: 'Walk', body: 'one', slug: '', page: false, tags: [], published: false, changed: false, live_url: '' })

// The server's half of a save: refuse an old revision, tidy the tags.
function fakeServer() {
  const server = {
    draft: fresh(), mode: 'ok', saves: 0,
    async fetch(path, options) {
      if (server.mode === 'offline') throw new TypeError('no connection')
      if (server.mode === 'down') return { status: 503, ok: false, json: async () => { throw new Error('not JSON') } }
      const { rev, ...fields } = JSON.parse(options.body)
      const stale = rev !== server.draft.rev
      if (!stale) {
        Object.assign(server.draft, fields, { tags: tidyTags(fields.tags), rev: rev + 1 })
        server.saves++
      }
      if (server.mode === 'lose') {
        server.mode = 'ok'
        throw new TypeError('the answer was lost')
      }
      const draft = structuredClone(server.draft)
      return { status: stale ? 409 : 200, ok: !stale, json: async () => stale ? { error: 'changed', draft } : draft }
    },
  }
  return server
}

let copies = 0
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(done => setImmediate(done)) }

// Opens the editor. `phone` is its local storage, which outlives the page.
async function open(t, server, phone = new Map(), { full = false, links } = {}) {
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  const found = new Map(), listeners = {}
  const $ = id => found.get(id) ?? found.set(id, element()).get(id)
  const page = element()
  let went = null
  page.dataset.draft = JSON.stringify(server.draft)
  if (links) page.dataset.links = JSON.stringify(links)
  const globals = {
    document: { getElementById: $, querySelector: () => $('tools'), querySelectorAll: () => [$('continue')], createElement: element, body: page, addEventListener() {}, activeElement: null },
    window: {},
    location: { assign: to => { went = to } },
    addEventListener: (type, run) => (listeners[type] ??= []).push(run),
    scrollTo() {},
    fetch: server.fetch,
    localStorage: {
      getItem: key => phone.get(key) ?? null,
      setItem: (key, value) => { if (full) throw new Error('QuotaExceededError'); phone.set(key, value) },
      removeItem: key => phone.delete(key),
    },
  }
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  await import(`../static/editor.js?copy=${copies++}`)
  await settle()
  return {
    element: $,
    status: () => $('status').textContent,
    notice: () => $('banner').textContent,
    conflict: () => !$('banner').hidden && $('banner').textContent.includes('changed somewhere else'),
    value: id => $(id).value,
    hidden: id => $(id).hidden,
    async tap(id) { await $(id).onclick(); await settle() },
    went: () => went,
    async type(text, id = 'body') { $(id).value = text; $(id).fire('input'); await settle() },
    async wait(ms) { mock.timers.tick(ms); await settle() },
    async emit(type, event) { for (const run of listeners[type] ?? []) run(event); await settle() },
  }
}

test('tags are tidied the way the server does it', () => {
  assert.deepEqual(tidyTags(['  Slow  Walks! ', "Bird's-eye", 'ÉTÉ', 'slow walks', '!!']), ['slow-walks', 'bird-s-eye', 'été'])
  assert.deepEqual(tidyTags(['a', 'b', 'c', 'd', 'e', 'f']), ['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(tidyTags(['é'.repeat(20)]), ['é'.repeat(15)])
})

test('a save whose answer was lost is not a conflict', async t => {
  const server = fakeServer()
  const editor = await open(t, server)
  await editor.type('Slow Walks', 'tags')
  server.mode = 'lose'
  await editor.wait(900)
  assert.equal(editor.status(), 'Saved on phone')
  await editor.wait(2000)
  assert.equal(editor.conflict(), false)
  assert.equal(editor.status(), 'Saved')
  assert.equal(server.saves, 1)
})

test('writing added after a lost answer is saved on top of it', async t => {
  const server = fakeServer()
  const editor = await open(t, server)
  server.mode = 'lose'
  await editor.type('one two')
  await editor.wait(900)
  await editor.type('one two three')
  await editor.wait(900)
  assert.equal(editor.conflict(), false)
  assert.equal(editor.status(), 'Saved')
  assert.equal(server.draft.body, 'one two three')
})

test('a lost answer is recognised after the page is closed and opened again', async t => {
  const server = fakeServer(), phone = new Map()
  let editor = await open(t, server, phone)
  server.mode = 'lose'
  await editor.type('one two')
  await editor.wait(900)
  server.mode = 'offline'
  await editor.type('one two three')
  await editor.wait(900)
  server.mode = 'ok'
  editor = await open(t, server, phone)
  assert.equal(editor.conflict(), false)
  assert.equal(server.draft.body, 'one two three')
  assert.equal(phone.size, 0)
})

test('an address filled in by publishing is kept', async t => {
  const server = fakeServer()
  const editor = await open(t, server)
  Object.assign(server.draft, { slug: 'walk', rev: 2, published: true })
  await editor.type('one two')
  await editor.wait(900)
  assert.equal(editor.conflict(), false)
  assert.equal(editor.value('slug'), 'walk')
  assert.equal(server.draft.slug, 'walk')
  assert.equal(server.draft.body, 'one two')
})

test("someone else's change is still a conflict, and is not overwritten", async t => {
  const server = fakeServer()
  const editor = await open(t, server)
  Object.assign(server.draft, { body: 'from the laptop', rev: 2 })
  await editor.type('from the phone')
  await editor.wait(900)
  assert.equal(editor.conflict(), true)
  await editor.wait(60_000)
  assert.equal(server.draft.body, 'from the laptop')
  assert.equal(editor.value('body'), 'from the phone')
})

test('a save that fails is tried again by itself, less and less often', async t => {
  for (const mode of ['offline', 'down']) {
    const server = fakeServer()
    const editor = await open(t, server)
    server.mode = mode
    await editor.type('one two')
    await editor.wait(900)
    await editor.wait(2000)
    server.mode = 'ok'
    await editor.wait(3999)
    assert.equal(server.saves, 0, mode)
    await editor.wait(1)
    assert.equal(server.saves, 1, mode)
    assert.equal(editor.status(), 'Saved', mode)
  }
})

test("the phone isn't said to hold writing it couldn't store", async t => {
  const server = fakeServer()
  const editor = await open(t, server, new Map(), { full: true })
  server.mode = 'offline'
  await editor.type('one two')
  await editor.wait(900)
  assert.equal(editor.status(), 'Not saved')
  assert.match(editor.notice(), /Keep this page open/)
  let asked = false
  await editor.emit('beforeunload', { preventDefault: () => { asked = true } })
  assert.equal(asked, true)
})

test('a long post warns, and past the limit is kept on the phone and not sent', async t => {
  const server = fakeServer(), phone = new Map()
  const editor = await open(t, server, phone)
  await editor.type('word '.repeat(32_000))
  await editor.wait(900)
  assert.equal(editor.status(), 'Saved')
  assert.equal(editor.value('title'), 'Walk')
  assert.equal(editor.hidden('nearly'), false)
  await editor.type('word '.repeat(41_000))
  await editor.wait(900)
  assert.equal(editor.status(), 'Not saved')
  assert.match(editor.notice(), /cut about 1000 words/)
  assert.equal(server.saves, 1)
  assert.equal(phone.size, 1)
  await editor.type('short again')
  await editor.wait(900)
  assert.equal(editor.status(), 'Saved')
  assert.equal(server.saves, 2)
  assert.equal(editor.hidden('nearly'), true)
})

test('continuing names the series after the post, saves it, and opens the next part', async t => {
  const server = fakeServer()
  const save = server.fetch
  server.fetch = async (path, options) =>
    path.endsWith('/continue') ? { status: 200, ok: true, json: async () => ({ id: 2 }) } : save(path, options)
  const editor = await open(t, server)
  await editor.tap('continue')
  assert.equal(server.draft.series, 'Walk')
  assert.equal(editor.went(), '/write/2')
})

test('a save refused for being too frequent is tried again, not dropped', async t => {
  const server = fakeServer()
  const save = server.fetch
  let refused = false
  server.fetch = async (path, options) => {
    if (refused) return save(path, options)
    refused = true
    return { status: 429, ok: false, json: async () => ({ error: 'wait' }) }
  }
  const editor = await open(t, server)
  await editor.type('two')
  await editor.wait(900)
  assert.equal(server.saves, 0)
  await editor.wait(2000)
  assert.equal(server.draft.body, 'two')
})

test('a page kept from before newer saves opens with what was saved last', async t => {
  const server = fakeServer()
  const stale = structuredClone(server.draft)
  const newer = { ...stale, rev: 3, body: 'written since' }
  const kept = new Map([['/saved/ada/1', JSON.stringify(newer)]])
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { open: async () => ({
    match: async key => kept.has(key) ? new Response(kept.get(key)) : undefined,
    put: async (key, response) => { kept.set(key, await response.text()) },
  }) } })
  t.after(() => delete globalThis.caches)
  server.draft = stale
  const editor = await open(t, server)
  assert.equal(editor.value('body'), 'written since')
  server.draft = structuredClone(newer)
  await editor.type('and more')
  await editor.wait(900)
  assert.equal(editor.conflict(), false)
  assert.equal(server.draft.body, 'and more')
  assert.match(kept.get('/saved/ada/1'), /and more/)
})

test('publishing shows the address readers can use', async t => {
  const server = fakeServer()
  const save = server.fetch
  server.fetch = async (path, options) => path.endsWith('/publish')
    ? { status: 200, ok: true, json: async () => ({ ...server.draft, published: true, live_url: 'https://blog.example/@ada/walk' }) }
    : save(path, options)
  const editor = await open(t, server)
  await editor.tap('publish')
  assert.equal(editor.notice(), 'Readers can see it at https://blog.example/@ada/walk')
})

test('"[[" lists published posts, and choosing one writes the link', async t => {
  const editor = await open(t, fakeServer(), new Map(), { links: [{ title: 'Birds', url: '/@ada/birds', page: false }] })
  const body = editor.element('body'), menu = editor.element('slash')
  body.setRangeText = (insert, from, to) => { body.value = body.value.slice(0, from) + insert + body.value.slice(to) }
  document.activeElement = body
  document.execCommand = () => false
  body.clientWidth = body.scrollTop = body.clientHeight = 0
  const typed = async text => { body.selectionStart = body.selectionEnd = text.length; await editor.type(text) }
  await typed('see [[bir')
  assert.equal(menu.hidden, false)
  assert.equal(menu.children.length, 1)
  menu.children[0].onclick()
  assert.equal(body.value, 'see [Birds](/@ada/birds)')
  assert.equal(menu.hidden, true)
})
