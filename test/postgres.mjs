// Every Store operation, through the running app. `test/postgres.sh` starts it.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const [base, pass] = process.argv.slice(2)
const GIF = 'GIF89a\x01\x00\x01\x00\x00\x00\x00;'

async function send(path, { cookie, form, json, raw, as, method } = {}) {
  const headers = {}
  if (cookie) headers.Cookie = cookie
  if (as) headers['X-Capillary'] = as
  let body = raw
  if (form) { body = new URLSearchParams(form).toString(); headers['Content-Type'] = 'application/x-www-form-urlencoded' }
  if (json) { body = JSON.stringify(json); headers['Content-Type'] = 'application/json' }
  const res = await fetch(base + path, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers, body, redirect: 'manual' })
  return { status: res.status, text: await res.text(), cookie: res.headers.get('set-cookie')?.split(';')[0], location: res.headers.get('location') }
}

async function expect(status, path, options) {
  const res = await send(path, options)
  assert.equal(res.status, status, `${path}: ${res.text.slice(0, 200)}`)
  return res
}

const signIn = async (name, password, status = 303) => (await expect(status, '/login', { form: { name, password } })).cookie

// Named by its content, so both passes know its address.
let image = `/media/ada/${createHash('sha256').update(GIF).digest('hex').slice(0, 32)}.gif#1x1`
if (pass === 'first') {
  const owner = await signIn('owner', 'check-password')
  const joined = await expect(200, '/signup', { form: { name: 'ada', password: 'first-password', listed: '1' } })
  const ada = joined.cookie
  const code = /<p class="code">([^<]+)</.exec(joined.text)[1]
  await expect(409, '/signup', { form: { name: 'ada', password: 'another-password' } })
  await expect(200, '/signup', { form: { name: 'bea', password: 'bea-password' } })
  // Three blogs is the most this instance takes.
  await expect(503, '/signup', { form: { name: 'cal', password: 'cal-password' } })

  const as = 'ada'
  await expect(303, '/write/new', { cookie: ada, method: 'POST' })
  const post = { rev: 1, title: 'Walk', body: "It's a \"quoted\" \\ walk — été", slug: '', page: false, tags: ['walking'], series: 'Long "walks" \\ 1' }
  await expect(200, '/api/posts/1', { cookie: ada, as, json: post })
  await expect(409, '/api/posts/1', { cookie: ada, as, json: post })
  await expect(200, '/api/posts/1/publish', { cookie: ada, as, json: {} })
  assert.match((await expect(200, '/@ada/walk')).text, /été/)
  // What readers' pages are built from: a page in the menu, a post that moved, and a NUL,
  // which Postgres cannot read out of JSON.
  await expect(303, '/write/new', { cookie: ada, method: 'POST' })
  const about = { rev: 1, title: 'About "me" \\ \u0000', body: 'pagetext \u0000 end', slug: 'about', page: true, tags: [] }
  await expect(200, '/api/posts/2', { cookie: ada, as, json: about })
  await expect(200, '/api/posts/2/publish', { cookie: ada, as, json: {} })
  await expect(200, '/api/posts/2', { cookie: ada, as, json: { ...about, rev: 2, slug: 'about-me' } })
  await expect(200, '/api/posts/2/publish', { cookie: ada, as, json: {} })
  assert.match((await expect(200, '/discover')).text, /Walk/)

  image = JSON.parse((await expect(200, '/api/images', { cookie: ada, as, raw: GIF })).text).url
  await expect(200, '/api/images', { cookie: ada, as, raw: GIF })
  assert.match(image, /#1x1$/)
  const file = image.split('/').at(-1).split('#')[0]
  assert.match((await expect(200, '/write/images', { cookie: ada })).text, /1 of 200/)
  await expect(303, '/write/images/delete', { cookie: ada, form: { file } })
  assert.match((await expect(200, '/write/images', { cookie: ada })).text, /0 of 200/)
  await expect(200, '/api/images', { cookie: ada, as, raw: GIF })
  // Signed out, an image is served only once a published post shows it.
  await expect(404, image)
  await expect(303, '/write/new', { cookie: ada, method: 'POST' })
  await expect(200, '/api/posts/3', { cookie: ada, as, json: { rev: 1, title: 'Picture', body: `![a \u0000 photo](${image}) [me](/@ada/about)`, slug: 'picture', page: false, tags: [] } })
  await expect(404, image)
  await expect(200, '/api/posts/3/publish', { cookie: ada, as, json: {} })
  await expect(200, image)
  // The link was written to the page's first address.
  assert.match((await expect(200, '/@ada/about-me')).text, /Linked from.*href="\/@ada\/picture"/)
  assert.doesNotMatch((await expect(200, '/@ada/walk')).text, /Linked from/)

  await expect(303, '/write/account/password', { cookie: ada, form: { current: 'first-password', password: 'second-password' } })
  await signIn('ada', 'first-password', 401)
  // Posting, saving and a password change all keep the code. Using it spends it.
  await expect(200, '/recover', { form: { name: 'ada', code, password: 'second-password' } })
  await expect(401, '/recover', { form: { name: 'ada', code, password: 'third-password' } })

  await expect(303, '/write/suspend', { cookie: owner, form: { name: 'bea' } })
  await expect(404, '/@bea')
  await expect(303, '/write/suspend', { cookie: owner, form: { name: 'bea' } })
  await expect(200, '/@bea')
} else {
  const ada = await signIn('ada', 'second-password')
  // A signed-out cookie is refused, and another session of the same writer goes on.
  const gone = await signIn('ada', 'second-password')
  await expect(200, '/write', { cookie: gone })
  await expect(303, '/write/logout', { cookie: gone, method: 'POST' })
  assert.notEqual((await send('/write', { cookie: gone })).status, 200)
  await expect(200, '/write', { cookie: ada })
  assert.match((await expect(200, '/@ada/walk')).text, /quoted/)
  const series = (await expect(200, '/@ada?series=long+%22walks%22+%5C+1')).text
  assert.match(series, /<h1>Long &quot;walks&quot; \\ 1<\/h1>/)
  assert.match(series, /href="\/@ada\/walk">Walk/)
  const home = (await expect(200, '/@ada')).text
  assert.match(home, /href="\/@ada\/walk">Walk/)
  assert.match(home, /href="\/@ada\/about-me">About &quot;me&quot; \\/)
  const walk = (await expect(200, '/@ada/walk')).text
  assert.match(walk, /about-me/)
  assert.doesNotMatch(walk, /pagetext/)
  assert.match((await expect(200, '/@ada/about-me')).text, /pagetext/)
  assert.match((await expect(200, '/@ada/about-me')).text, /Linked from.*href="\/@ada\/picture"/)
  assert.equal((await expect(302, '/@ada/about')).location, '/@ada/about-me')
  const feed = (await expect(200, '/@ada/feed.xml')).text
  assert.match(feed, /quoted/)
  assert.match(feed, /Picture/)
  // Still allowed. The file itself went with the first container.
  assert.notEqual((await send(image)).status, 404)
  assert.doesNotMatch(feed, /pagetext/)
  assert.match((await expect(200, '/write/images', { cookie: ada })).text, /1 of 200/)
  assert.match((await expect(200, '/write/account/export', { cookie: ada })).text, /walking/)
  await expect(303, '/write/account/delete', { cookie: ada, form: { current: 'second-password' } })
  await expect(404, '/@ada')
  // Its name stays taken, so nobody can pose as the writer who left.
  assert.match((await expect(409, '/signup', { form: { name: 'ada', password: 'someone-else' } })).text, /That name is taken/)
  // Its place is free again.
  await expect(200, '/signup', { form: { name: 'cal', password: 'cal-password' } })
  // There is room now, but not under the name that was closed.
}
console.log(`postgres ${pass}: ok`)
