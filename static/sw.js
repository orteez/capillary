// Lets the editor open without a connection. The server is always asked first; what it
// answered last is used only when it can't be reached.
const CACHE = 'capillary-offline'
const SHELL = ['/static/style.css', '/static/write.css', '/static/editor.js', '/static/edit.js', '/static/sync.js', '/static/list.js', '/static/icon.svg']
// After any of these, someone else may be using this browser, so nothing is kept.
const FORGET = ['/write/logout', '/write/account/delete', '/login', '/signup', '/recover']

const kept = path => path === '/write' || /^\/write\/\d+$/.test(path) || path.startsWith('/static/')

const say = text => new Response(`<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><body style="font:1.1rem system-ui;padding:2rem"><p>${text}</p><p><a href="/write">Your posts</a></p>`, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

async function fromServer(request) {
  const cache = await caches.open(CACHE)
  let answer
  try {
    answer = await fetch(request)
    // A redirect to sign in, or an error, never replaces a good copy.
    if (answer.ok && !answer.redirected) await cache.put(request, answer.clone()).catch(() => {})
    if (answer.status < 500) return answer
  } catch (error) {
    answer = error
  }
  const copy = await cache.match(request)
  if (copy) return copy
  if (request.mode === 'navigate') return say('This page wasn’t kept on this device. Open it once while connected.')
  if (answer instanceof Response) return answer
  throw answer
}

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (request.method === 'GET') {
    if (kept(url.pathname)) event.respondWith(fromServer(request))
  } else if (FORGET.includes(url.pathname)) {
    event.respondWith(caches.delete(CACHE).then(() => fetch(request)))
  } else if (url.pathname === '/write/new') {
    event.respondWith(fetch(request).catch(() => say('Starting a new post needs a connection. A post you have already opened can be written in.')))
  }
})
