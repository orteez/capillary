import * as md from './edit.js'
import { mark, matches } from './sync.js'

const $ = id => document.getElementById(id)
const title = $('title'), body = $('body'), slug = $('slug'), page = $('page'), tags = $('tags'), series = $('series')
const posts = JSON.parse(document.body.dataset.links ?? '[]')   // what "[[" can link to
const status = $('status'), banner = $('banner'), preview = $('preview')

let server = JSON.parse(document.body.dataset.draft)
const id = server.id
const key = `capillary:${server.owner}:${id}`
let rev = server.rev       // the server revision this copy started from
let dirty = false          // typed since the server last had it
let conflict = null        // the server's copy, while the writer chooses
let flags = server
let ours = [mark(server)]  // what the server may hold that came from this phone
let failures = 0           // saves in a row that didn't get through
const MAX_OURS = 50

const splitTags = () => tags.value.split(/[,#]/).map(t => t.trim()).filter(Boolean)
const fields = () => ({ title: title.value, body: body.value, slug: slug.value.trim(), page: page.checked, tags: splitTags(), series: series.value.trim() })

function show(draft) {
  title.value = draft.title
  fitTitle()
  body.value = draft.body
  slug.value = draft.slug
  page.checked = draft.page
  tags.value = (draft.tags ?? []).join(', ')
  series.value = draft.series ?? ''
  count()
}

// --- Keeping the writing safe: on this phone first, then on the server. ---

const store = {
  get() { try { return JSON.parse(localStorage.getItem(key)) } catch { return null } },
  set(value) { try { localStorage.setItem(key, JSON.stringify(value)); return true } catch { return false } /* full or private */ },
  drop() { try { localStorage.removeItem(key) } catch { /* private */ } },
}
// The last copy the server confirmed, kept with the offline pages. A page opened without a
// connection can be older than what was saved since.
const OFFLINE = 'capillary-offline'
const savedAt = `/saved/${server.owner}/${id}`
async function remember(copy) {
  try { await (await caches.open(OFFLINE)).put(savedAt, new Response(JSON.stringify(copy))) } catch { /* no cache */ }
}
async function newest(page) {
  try {
    const known = await (await (await caches.open(OFFLINE)).match(savedAt))?.json()
    return known && known.rev > page.rev ? known : page
  } catch { return page }
}

// False if there is writing that neither the server nor this phone holds.
function keep() {
  if (dirty) return store.set({ rev, ours, ...fields() })
  store.drop()
  return true
}
// The bar has room for a few words; anything longer goes in the banner.
const unkept = 'Not saved anywhere yet. Keep this page open.'
function lost() {
  say('Not saved')
  notice(unkept)
}

let localTimer, serverTimer, sending = null

function changed() {
  dirty = true
  count()
  say('…')
  clearTimeout(localTimer)
  localTimer = setTimeout(keep, 200)
  clearTimeout(serverTimer)
  serverTimer = setTimeout(save, 900)
}

// Near the limit, how full the post is shows under the bar.
function say(text) {
  status.textContent = text
  const full = Math.floor(md.bytes(body.value) / md.MAX_BODY * 100)
  if (full >= 80) $('fullness').textContent = `This post is ${full}% full.`
  $('nearly').hidden = full < 80
}

async function post(path, data, options = {}) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'X-Capillary': server.owner, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    ...options,
  })
  if (res.status === 401) {
    if (keep()) {
      say('Signed out')
      notice('Sign in again to keep saving. Your writing is saved on this phone.', ['Sign in', () => location.assign('/login')])
    } else {
      // Leaving this page would lose the writing, so sign in beside it.
      say('Not saved')
      notice(`Sign in again to keep saving. ${unkept}`, ['Sign in in a new tab', () => window.open('/login', '_blank')])
    }
    throw new Error('signed out')
  }
  return res
}

// One save at a time, so each starts from the revision the last one made.
function save() {
  clearTimeout(serverTimer)
  if (sending) return sending.then(save)
  if (!dirty || conflict) return Promise.resolve(!dirty)
  if (md.bytes(body.value) > md.MAX_BODY) return Promise.resolve(tooLong())
  const sent = fields()
  const sentMark = mark(sent)
  if (!ours.some(o => o.print === sentMark.print && o.slug === sentMark.slug)) {
    // The first is what the server last confirmed, so it stays.
    if (ours.length >= MAX_OURS) ours.splice(1, 1)
    ours.push(sentMark)
    keep()
  }
  let again = false
  const attempt = async () => {
    try {
      // `keepalive` lets a save outlive the page, but only for small bodies.
      const small = new Blob([JSON.stringify(sent)]).size < 60_000
      const res = await post(`/api/posts/${id}`, { rev, ...sent }, { keepalive: small })
      const reply = await res.json().catch(() => ({}))
      if (res.status === 409) {
        if (!ours.some(o => matches(reply.draft, o))) return clash(reply.draft)
        // It's our own writing: an earlier answer was lost on the way. Carry on from there.
        adopt(reply.draft)
        again = dirty
        return !dirty
      }
      if (res.status === 429 || res.status >= 500 || (res.ok && reply.rev === undefined)) return retry()
      if (!res.ok) {
        say('Not saved')
        notice(reply.error ?? 'The server did not accept the save.')
        return false
      }
      rev = reply.rev
      flags = reply
      ours = [mark(reply)]
      remember(reply)
      failures = 0
      dirty = JSON.stringify(fields()) !== JSON.stringify(sent)
      keep()
      hideNotice()
      say(dirty ? '…' : 'Saved')
      actions()
      if (dirty) serverTimer = setTimeout(save, 900)
      return true
    } catch (error) {
      return error.message === 'signed out' ? false : retry()
    }
  }
  sending = attempt().then(saved => {
    sending = null
    return again ? save() : saved
  })
  return sending
}

// The server would refuse it, so say how much to cut instead of sending it.
function tooLong() {
  const size = md.bytes(body.value)
  const extra = Math.max(1, Math.ceil(md.words(body.value) * (size - md.MAX_BODY) / size))
  say('Not saved')
  notice(`This post is too long to save: cut about ${extra} ${extra === 1 ? 'word' : 'words'}, or move them to another post.${keep() ? '' : ` ${unkept}`}`)
  return false
}

// Takes the server's revision, when what it holds came from here.
function adopt(theirs) {
  rev = theirs.rev
  flags = theirs
  if (!slug.value.trim()) slug.value = theirs.slug
  ours = [mark(theirs)]
  remember(theirs)
  failures = 0
  dirty = !matches(fields(), mark(theirs))
  keep()
  hideNotice()
  say(dirty ? '…' : 'Saved')
  actions()
}

// Tries again by itself, waiting longer each time, up to half a minute.
function retry() {
  if (keep()) say('Saved on phone')
  else lost()
  clearTimeout(serverTimer)
  serverTimer = setTimeout(save, Math.min(30_000, 2000 * 2 ** failures++))
  return false
}

function clash(theirs) {
  conflict = theirs
  say('Not saved')
  notice(`This post was also changed somewhere else.${keep() ? '' : ` ${unkept}`}`,
    ['Keep this copy', () => { rev = theirs.rev; ours = [mark(theirs)]; conflict = null; hideNotice(); changed() }],
    ['Use the other copy', () => { rev = theirs.rev; ours = [mark(theirs)]; flags = theirs; conflict = null; dirty = false; store.drop(); show(theirs); hideNotice(); say('Saved'); actions() }])
  return false
}

function notice(text, ...choices) {
  banner.replaceChildren(text, ...choices.map(([label, run]) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.onclick = run
    return button
  }))
  banner.hidden = false
}
const hideNotice = () => { banner.hidden = true }

// --- Editing ---

// Every programmatic change goes through here. `insertText` keeps the browser's own
// undo history, which setting `value` would throw away.
function apply(change) {
  if (!change) return false
  const { from, to, insert, start, end } = change
  const top = body.scrollTop
  body.focus()
  body.setSelectionRange(from, to)
  const command = insert ? 'insertText' : 'delete'
  if (from !== to || insert) {
    if (!document.execCommand(command, false, insert)) {
      body.setRangeText(insert, from, to, 'end')
      changed()
    }
  }
  body.setSelectionRange(start, end)
  body.scrollTop = top
  revealCaret()
  return true
}

// Scrolls the textarea so the caret line stays above the toolbar.
let mirror
function revealCaret() {
  if (!mirror) {
    mirror = document.createElement('div')
    mirror.className = 'mirror'
    mirror.setAttribute('aria-hidden', 'true')
    document.body.append(mirror)
  }
  mirror.style.width = `${body.clientWidth}px`
  mirror.textContent = body.value.slice(0, body.selectionEnd)
  const marker = document.createElement('span')
  marker.textContent = '\u200b'
  mirror.append(marker)
  const top = marker.offsetTop, bottom = top + marker.offsetHeight
  if (bottom > body.scrollTop + body.clientHeight) body.scrollTop = bottom - body.clientHeight + 8
  else if (top < body.scrollTop) body.scrollTop = Math.max(0, top - 8)
}

const run = change => (...more) => apply(change(body.value, body.selectionStart, body.selectionEnd, ...more))
// The button types the "/" that opens the menu, for keyboards that hide it.
function insert() {
  const { selectionStart: start, selectionEnd: end, value } = body
  const space = start && !/\s/.test(value[start - 1]) ? ' ' : ''
  dismissed = null
  apply({ from: start, to: end, insert: `${space}/`, start: start + space.length + 1, end: start + space.length + 1 })
  updateMenu()
}

const acts = {
  insert,
  undo: () => { body.focus(); document.execCommand('undo') },
  redo: () => { body.focus(); document.execCommand('redo') },
  bold: () => run(md.wrap)('**'),
  italic: () => run(md.wrap)('*'),
  up: () => run(md.move)(-1),
  down: () => run(md.move)(1),
}
// --- Photos ---

const picker = $('photo')
const MAX_IMAGE = 1_000_000
acts.image = () => picker.click()

// Drawing the picture afresh shrinks it and leaves behind where and how it was taken.
// An animated GIF would lose its movement, so it goes as it is.
async function shrink(file) {
  if (file.type === 'image/gif') {
    if (file.size > MAX_IMAGE) throw new Error('That GIF is over 1 MB.')
    return file
  }
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This browser can’t read that image.') })
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  for (let edge = 1600; edge >= 400; edge = Math.round(edge * .75)) {
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    // Screenshots and drawings stay sharp as PNG, when that's small enough.
    if (file.type === 'image/png') {
      const png = await new Promise(done => canvas.toBlob(done, 'image/png'))
      if (png && png.size <= MAX_IMAGE) return png
    }
    // JPEG has no see-through parts, so put white behind them rather than black.
    context.globalCompositeOperation = 'destination-over'
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.globalCompositeOperation = 'source-over'
    const jpeg = await new Promise(done => canvas.toBlob(done, 'image/jpeg', .82))
    if (jpeg && jpeg.size <= MAX_IMAGE) return jpeg
  }
  throw new Error('That image couldn’t be made small enough.')
}

picker.addEventListener('change', async () => {
  const file = picker.files[0]
  picker.value = ''     // so the same picture can be picked again
  if (!file) return
  hideNotice()
  say('Adding photo…')
  try {
    const image = await shrink(file)
    const res = await post('/api/images', null, { headers: { 'X-Capillary': server.owner, 'Content-Type': image.type }, body: image })
    const reply = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(reply.error ?? 'The server did not take the image.')
    say('Photo added')
    apply(md.photo(body.value, body.selectionStart, body.selectionEnd, reply.url))
  } catch (error) {
    if (error.message === 'signed out') return
    say(dirty ? '…' : 'Saved')
    // `fetch` fails with a TypeError when there is no connection.
    notice(error instanceof TypeError ? 'Adding a photo needs a connection.' : error.message, ['OK', hideNotice])
  }
})

for (const name of ['heading', 'link', 'bullet', 'number', 'quote', 'code', 'outdent', 'indent', 'rule']) {
  acts[name] = run(md[name])
}

const tools = document.querySelector('.tools')
// Don't let a tap take the focus, or the keyboard drops.
tools.addEventListener('pointerdown', e => e.preventDefault())
tools.addEventListener('mousedown', e => e.preventDefault())
tools.addEventListener('click', e => {
  const act = e.target.closest('button')?.dataset.act
  if (act) acts[act]()
})

// `beforeinput` rather than `keydown`: Android keyboards don't report which key.
body.addEventListener('beforeinput', e => {
  if (e.isComposing || (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph')) return
  if (slash) { e.preventDefault(); choose(slash.at); return }
  const change = md.newline(body.value, body.selectionStart, body.selectionEnd)
  if (!change) return
  e.preventDefault()
  apply(change)
})

body.addEventListener('paste', e => {
  const change = md.paste(body.value, body.selectionStart, body.selectionEnd, e.clipboardData.getData('text/plain'))
  if (!change) return
  e.preventDefault()
  apply(change)
})

body.addEventListener('keydown', e => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return
  const act = { b: 'bold', i: 'italic', k: 'link' }[e.key.toLowerCase()]
  if (act) { e.preventDefault(); acts[act]() }
})
addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save() }
})

// The title wraps, but stays one line of text: Return moves on to the writing.
const toBody = e => { e.preventDefault(); body.focus(); body.setSelectionRange(0, 0) }
title.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) toBody(e) })
title.addEventListener('beforeinput', e => { if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') toBody(e) })
title.addEventListener('input', () => {
  if (/[\r\n]/.test(title.value)) title.value = title.value.replace(/\s*[\r\n]+\s*/g, ' ')
  fitTitle()
})

for (const field of [title, body, slug, page, tags, series]) field.addEventListener('input', changed)

function count() {
  const n = md.words(body.value)
  $('count').textContent = [`${n} ${n === 1 ? 'word' : 'words'}`, ...splitTags().map(t => `#${t}`)].join(' ')
}

// Browsers that can't size a field to its text get it done here.
function fitTitle() {
  if (globalThis.CSS?.supports('field-sizing', 'content')) return
  title.style.height = 'auto'
  title.style.height = `${title.scrollHeight}px`
}

// --- Preview and publishing ---

$('preview-toggle').onclick = async e => {
  const button = e.currentTarget
  if (!preview.hidden) {
    preview.hidden = true
    $('writing').hidden = tools.hidden = false
    fitTitle()
    button.textContent = 'Preview'
    button.setAttribute('aria-pressed', 'false')
    return
  }
  try {
    const res = await post('/api/preview', { body: body.value })
    if (!res.ok) throw new Error('preview')
    // The server escapes raw HTML in Markdown.
    preview.innerHTML = await res.text()
    const heading = document.createElement('h1')
    heading.textContent = title.value || 'Untitled'
    preview.prepend(heading)
    preview.hidden = false
    $('writing').hidden = tools.hidden = true
    button.textContent = 'Write'
    button.setAttribute('aria-pressed', 'true')
  } catch {
    notice('Preview needs a connection.', ['OK', hideNotice])
  }
}

function actions() {
  const publish = $('publish')
  publish.textContent = !flags.published ? 'Publish' : flags.changed ? 'Update' : 'Published'
  publish.disabled = flags.published && !flags.changed && !dirty
  $('unpublish').hidden = !flags.published
  const view = $('view')
  view.hidden = !flags.published
  if (flags.published) view.href = flags.live_url
}
// An edit re-arms the button before the save comes back.
addEventListener('input', () => { if (flags.published) { $('publish').disabled = false; $('publish').textContent = 'Update' } })

async function act(what, done) {
  if (!await save()) return
  try {
    const res = await post(`/api/posts/${id}/${what}`, {})
    const reply = res.status === 204 ? {} : await res.json()
    if (!res.ok) return notice(reply.error)
    done(reply)
  } catch {
    say('Offline')
    notice('That needs a connection. Try again when you have one.', ['OK', hideNotice])
  }
}
const settled = text => reply => { rev = reply.rev; flags = reply; remember(reply); slug.value = reply.slug; tags.value = reply.tags.join(', '); series.value = reply.series; count(); say(text); actions() }

// Where readers will find it, which is the thing to send them.
function announce(url) {
  notice(`Readers can see it at ${url}`,
    ['View', () => location.assign(url)],
    ['Copy link', async () => {
      try { await navigator.clipboard.writeText(url); say('Link copied') } catch { notice(`Press and hold to copy: ${url}`, ['OK', hideNotice]) }
    }],
    ['OK', hideNotice])
}

$('publish').onclick = () => {
  if (!title.value.trim()) { notice('Add a title before publishing.'); title.focus(); return }
  const done = settled('Saved')
  act('publish', reply => { done(reply); announce(reply.live_url) })
}
$('unpublish').onclick = () => act('unpublish', settled('Unpublished'))

// A series needs a name, and this post's title will do for one.
async function continueSeries() {
  if (!series.value.trim()) {
    if (!title.value.trim()) { notice('Give this post a title first, to name the series.'); title.focus(); return }
    series.value = title.value.trim()
    changed()
  }
  await act('continue', reply => location.assign(`/write/${reply.id}`))
}
for (const button of document.querySelectorAll('[data-continue]')) button.onclick = continueSeries

// Two taps rather than a dialog, which would drop the keyboard.
let armed
$('delete').onclick = e => {
  const button = e.currentTarget
  if (!armed) {
    button.textContent = 'Tap again to delete'
    armed = setTimeout(() => { armed = null; button.textContent = 'Delete' }, 3000)
    return
  }
  clearTimeout(armed)
  act('delete', async () => {
    dirty = false
    store.drop()
    try {
      const cache = await caches.open(OFFLINE)
      await Promise.all([cache.delete(savedAt), cache.delete(`/write/${id}`)])
    } catch { /* no cache */ }
    location.assign('/write')
  })
}

// --- The "/" and "[[" menu ---

// Docked above the toolbar rather than at the caret: it can't run off a small screen.
const menu = $('slash')
let slash = null           // { from, to, items, at } while open
let dismissed = null       // where the writer closed it, so it stays closed

function closeMenu() {
  slash = null
  menu.hidden = true
  body.removeAttribute('aria-activedescendant')
}

function drawMenu() {
  menu.replaceChildren(...slash.items.map((item, i) => {
    const option = document.createElement('button')
    option.type = 'button'
    option.id = `slash-${i}`
    option.setAttribute('role', 'option')
    option.setAttribute('aria-selected', String(i === slash.at))
    const hint = document.createElement('span')
    hint.textContent = item.hint
    option.append(item.name, hint)
    option.onclick = () => choose(i)
    return option
  }))
  menu.hidden = false
  body.setAttribute('aria-activedescendant', `slash-${slash.at}`)
  menu.children[slash.at].scrollIntoView({ block: 'nearest' })
}

function updateMenu() {
  const typing = document.activeElement === body && body.selectionStart === body.selectionEnd
  const link = typing && md.postQuery(body.value, body.selectionStart)
  const found = link || (typing && md.slashQuery(body.value, body.selectionStart))
  if (!found) { dismissed = null; return closeMenu() }
  const items = link ? md.postItems(posts, found.query) : md.slashItems(found.query).filter(item => !item.posts || posts.length)
  if (!items.length || found.from === dismissed) return closeMenu()
  slash = { ...found, items, at: slash?.from === found.from ? Math.min(slash.at, items.length - 1) : 0 }
  drawMenu()
}

function choose(i) {
  const { from, to, items } = slash
  closeMenu()
  apply(items[i].make(body.value, from, to))
  if (items[i].upload) picker.click()
  if (items[i].posts) updateMenu()
}

menu.addEventListener('pointerdown', e => e.preventDefault())
menu.addEventListener('mousedown', e => e.preventDefault())
body.addEventListener('input', updateMenu)
body.addEventListener('blur', closeMenu)
document.addEventListener('selectionchange', () => { if (slash) updateMenu() })

// Says what the brackets of an image are for, while the caret is between them.
const hint = () => { $('describe').hidden = !(document.activeElement === body && md.inDescription(body.value, body.selectionStart)) }
body.addEventListener('input', hint)
body.addEventListener('blur', hint)
document.addEventListener('selectionchange', hint)
body.addEventListener('keydown', e => {
  if (!slash || e.isComposing) return
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (step) slash.at = (slash.at + step + slash.items.length) % slash.items.length
  else if (e.key === 'Enter' || e.key === 'Tab') return e.preventDefault(), choose(slash.at)
  else if (e.key === 'Escape') { dismissed = slash.from; return closeMenu() }
  else return
  e.preventDefault()
  drawMenu()
})

// --- Fitting above the keyboard ---

// iOS keeps the layout full height behind the keyboard, so size to what's visible.
const view = window.visualViewport
function fit() {
  if (!view || view.scale > 1.01) return
  document.body.style.height = `${view.height}px`
  scrollTo(0, 0)
  document.body.classList.toggle('keyboard', innerHeight - view.height > 120 || view.height < 500)
  fitTitle()
  if (document.activeElement === body) revealCaret()
  else if ($('options').contains?.(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' })
}
view?.addEventListener('resize', fit)
view?.addEventListener('scroll', fit)

addEventListener('online', save)
addEventListener('pagehide', () => { keep(); save() })
document.addEventListener('visibilitychange', () => { if (document.hidden) { keep(); save() } })
// Ask before closing only when closing would lose something.
addEventListener('beforeunload', e => { if (!keep()) e.preventDefault() })

// --- Opening ---

if (globalThis.navigator?.serviceWorker) {
  // The first visit loaded before anything was there to keep it, so fetch it once more.
  const first = !navigator.serviceWorker.controller
  navigator.serviceWorker.register('/sw.js').then(() => first && caches.open(OFFLINE).then(c => c.add(`/write/${id}`))).catch(() => {})
}
if (globalThis.caches) {
  server = await newest(server)
  rev = server.rev
  flags = server
  ours = [mark(server)]
}
show(server)
const mine = store.get()
if (mine && !(mine.slug === server.slug && matches(mine, mark(server)))) {
  show(mine)
  dirty = true
  const sent = mine.ours ?? []
  if (mine.rev === server.rev || sent.some(o => matches(server, o))) {
    // Either nothing has changed there, or what changed it was sent from here.
    rev = server.rev
    if (!slug.value) slug.value = server.slug
    say('Restored')
    save()
  } else {
    ours = [...ours, ...sent]
    clash(server)
  }
} else {
  store.drop()
  say('Saved')
}
actions()
fit()
if (!title.value && !body.value) title.focus()
