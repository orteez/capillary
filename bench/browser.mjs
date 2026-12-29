// What a phone would feel, in headless Chrome driven over its debugging socket: a 390x844
// touch screen, a processor slowed four times, and a slow mobile connection.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { SCRATCH, sleep, summary } from './lib.mjs'

const PLACES = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
export const findChrome = () => PLACES.find(path => path && existsSync(path))

// 150 ms round trips, 1.6 Mbit/s down, 750 kbit/s up.
export const NETWORK = { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 }
export const CPU_SLOWDOWN = 4

async function connect(chrome) {
  const profile = join(SCRATCH, 'chrome')
  mkdirSync(profile, { recursive: true })
  const child = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--disable-background-networking', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  process.on('exit', () => child.kill('SIGKILL'))
  const address = await new Promise((done, fail) => {
    let text = ''
    child.stderr.on('data', d => { text += d; const m = /ws:\/\/\S+/.exec(text); if (m) done(m[0]) })
    child.on('close', () => fail(new Error(`Chrome didn't start: ${text.slice(0, 300)}`)))
  })
  const socket = new WebSocket(address)
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail })
  const waiting = new Map(), listeners = new Set()
  let last = 0
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (!message.id) return listeners.forEach(l => l(message))
    const { done, fail } = waiting.get(message.id)
    waiting.delete(message.id)
    message.error ? fail(new Error(message.error.message)) : done(message.result)
  }
  const send = (method, params = {}, sessionId) => new Promise((done, fail) => {
    waiting.set(++last, { done, fail })
    socket.send(JSON.stringify({ id: last, method, params, sessionId }))
  })
  return { send, listeners, close: () => { socket.close(); child.kill() } }
}

async function openPhone(chrome) {
  const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => chrome.send(method, params, sessionId)
  const traffic = { requests: 0, bytes: 0 }
  chrome.listeners.add(m => {
    if (m.sessionId !== sessionId) return
    if (m.method === 'Network.loadingFinished') { traffic.requests++; traffic.bytes += m.params.encodedDataLength }
  })
  await send('Network.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true })
  const evaluate = async expression => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  return { send, evaluate, traffic }
}

/// Time until `ready` holds in the page, from the start of the navigation.
async function load(phone, url, ready) {
  await phone.send('Page.navigate', { url: 'about:blank' })
  await sleep(50)
  phone.traffic.requests = phone.traffic.bytes = 0
  await phone.send('Page.navigate', { url })
  for (let i = 0; i < 400; i++) {
    const ms = await phone.evaluate(`location.href !== 'about:blank' && (${ready}) ? performance.now() : 0`).catch(() => 0)
    if (ms) {
      await sleep(250) // the icon and manifest arrive last
      const paint = await phone.evaluate(`performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0`)
      return { ready: ms, paint, requests: phone.traffic.requests, bytes: phone.traffic.bytes }
    }
    await sleep(20)
  }
  throw new Error(`${url} was never ready`)
}

// One letter typed near the end: the page's handlers and the layout they cause. Not the
// screen's own drawing, nor the keyboard's.
const TYPING = `(async () => {
  const body = document.getElementById('body'), times = []
  body.focus()
  body.setSelectionRange(body.value.length, body.value.length)
  for (let i = 0; i < 30; i++) {
    const began = performance.now()
    document.execCommand('insertText', false, 'a')
    body.scrollHeight
    times.push(performance.now() - began)
    await new Promise(requestAnimationFrame)
  }
  return times
})()`

const EDITOR_READY = `document.getElementById('status')?.textContent.startsWith('Saved')`
const PAGE_READY = `document.readyState === 'complete'`

export async function measurePhone(site, cookie, posts) {
  const chrome = await connect(findChrome())
  try {
    const phone = await openPhone(chrome)
    const [name, value] = cookie.split('=')
    await phone.send('Network.setCookie', { name, value, url: site.base })
    await phone.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN })
    await phone.send('Network.emulateNetworkConditions', NETWORK)
    const out = {}
    for (const [label, path, ready] of [['editor', posts.usual, EDITOR_READY], ['reader', posts.reader, PAGE_READY]]) {
      const first = [], again = []
      for (let i = 0; i < 3; i++) {
        await phone.send('Network.clearBrowserCache')
        first.push(await load(phone, site.base + path, ready))
        again.push(await load(phone, site.base + path, ready))
      }
      for (const [when, runs] of [['first', first], ['again', again]]) {
        out[`${label}_${when}`] = {
          ready_ms: summary(runs.map(r => r.ready)), paint_ms: summary(runs.map(r => r.paint)),
          requests: runs.at(-1).requests, bytes: runs.at(-1).bytes,
        }
      }
    }
    await phone.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
    for (const [label, path] of [['typing_usual', posts.usual], ['typing_long', posts.long]]) {
      await load(phone, site.base + path, EDITOR_READY)
      out[label] = summary(await phone.evaluate(TYPING))
    }
    return out
  } finally {
    chrome.close()
  }
}
