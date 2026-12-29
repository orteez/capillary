import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as md from '../static/edit.js'

// "|" marks the caret, or two of them the selection.
function run(change, marked, ...more) {
  const start = marked.indexOf('|')
  const rest = marked.slice(0, start) + marked.slice(start + 1)
  const second = rest.indexOf('|')
  const text = second === -1 ? rest : rest.slice(0, second) + rest.slice(second + 1)
  const c = change(text, start, second === -1 ? start : second, ...more)
  if (!c) return null
  const out = text.slice(0, c.from) + c.insert + text.slice(c.to)
  const at = (s, i) => s.slice(0, i) + '|' + s.slice(i)
  return c.start === c.end ? at(out, c.start) : at(at(out, c.end), c.start)
}

test('bold wraps, unwraps and leaves spaces outside', () => {
  assert.equal(run(md.wrap, 'a |word |b', '**'), 'a **|word|** b')
  assert.equal(run(md.wrap, 'a **|word|** b', '**'), 'a |word| b')
  assert.equal(run(md.wrap, 'a **|word|** b', '*'), 'a ***|word|*** b')
  assert.equal(run(md.wrap, 'a |', '*'), 'a *|*')
})

test('heading cycles', () => {
  assert.equal(run(md.heading, 'Ti|tle'), '## Ti|tle')
  assert.equal(run(md.heading, '## Ti|tle'), '### Ti|tle')
  assert.equal(run(md.heading, '### Ti|tle'), 'Ti|tle')
})

test('lists toggle and swap kinds', () => {
  assert.equal(run(md.bullet, '|one\ntwo|'), '|- one\n- two|')
  assert.equal(run(md.number, '|- one\n- two|'), '|1. one\n2. two|')
  assert.equal(run(md.bullet, '- o|ne'), 'o|ne')
  assert.equal(run(md.quote, '|'), '> |')
})

test('indent and outdent', () => {
  assert.equal(run(md.indent, '- a|'), '  - a|')
  assert.equal(run(md.outdent, '  - a|'), '- a|')
  assert.equal(run(md.outdent, '- a|'), null)
})

test('lines move up and down', () => {
  assert.equal(run(md.move, 'a\nb|b', -1), 'b|b\na')
  assert.equal(run(md.move, 'a|a\nb\nc', 1), 'b\na|a\nc')
  assert.equal(run(md.move, 'a|', -1), null)
  assert.equal(run(md.move, 'a|', 1), null)
})

test('Enter continues lists and quotes, and leaves an empty item', () => {
  assert.equal(run(md.newline, '- one|'), '- one\n- |')
  assert.equal(run(md.newline, '9. nine|'), '9. nine\n10. |')
  assert.equal(run(md.newline, '  - [x] done|'), '  - [x] done\n  - [ ] |')
  assert.equal(run(md.newline, '> said|'), '> said\n> |')
  assert.equal(run(md.newline, '- one\n- |'), '- one\n\n|')
  assert.equal(run(md.newline, '- |'), '|')
  assert.equal(run(md.newline, 'plain|'), null)
  assert.equal(run(md.newline, '```\n- yaml|'), null)
})

test('links', () => {
  assert.equal(run(md.link, '|here|'), '[here](|)')
  assert.equal(run(md.link, '|'), '[|]()')
  assert.equal(run(md.image, '|'), '![](|)')
  assert.equal(run(md.paste, 'see |this|', 'https://a.example/x'), 'see [this](https://a.example/x)|')
  assert.equal(run(md.paste, 'see |', 'https://a.example'), null)
  assert.equal(run(md.paste, '|this|', 'not a link'), null)
})

test('code, dividers and word count', () => {
  assert.equal(run(md.code, '|x|'), '`|x|`')
  assert.equal(run(md.code, '|a\nb|'), '```\n|a\nb|\n```')
  assert.equal(run(md.rule, 'a|'), 'a\n\n---\n\n|')
  assert.equal(md.words("It's a well-made café, isn’t it? 42"), 7)
  assert.equal(md.words('![](/media/ada/1f.jpg) [two words](https://a.example/x)'), 2)
})

const pick = name => (text, caret) => {
  const q = md.slashQuery(text, caret)
  return md.slashItems(q.query).find(item => item.name === name).make(text, q.from, q.to)
}

test('"/" opens at the start of a line or after a space, not inside words or code', () => {
  const query = text => md.slashQuery(text, text.length)?.query ?? null
  assert.equal(query('/'), '')
  assert.equal(query('some words /tab'), 'tab')
  assert.equal(query('a\n/bulleted li'), 'bulleted li')
  assert.equal(query('and/or'), null)
  assert.equal(query('https://'), null)
  assert.equal(query('/ '), null)
  assert.equal(query('```\n/'), null)
})

test('the menu filters by name and keyword', () => {
  assert.deepEqual(md.slashItems('todo').map(i => i.name), ['Checklist'])
  assert.deepEqual(md.slashItems('list').map(i => i.name), ['Bulleted list', 'Numbered list'])
  assert.equal(md.slashItems('').length, md.ITEMS.length)
  assert.equal(md.slashItems('zzz').length, 0)
})

test('choosing an item replaces what was typed and places the caret', () => {
  assert.equal(run(pick('Heading'), '/he|'), '## |')
  assert.equal(run(pick('Checklist'), 'words /todo|'), 'words\n\n- [ ] |')
  assert.equal(run(pick('Code block'), 'a\n/|\nb'), 'a\n\n```\n|\n```\n\nb')
  assert.equal(run(pick('Table'), '/|'), '| |Column| | Column |\n| --- | --- |\n|  |  |')
  assert.equal(run(pick('Divider'), '/|'), '---\n\n|')
  assert.equal(run(pick('Link'), 'see /li|'), 'see [|]()')
  assert.match(run(pick('Date'), '/date|'), /^\d{4}-\d\d-\d\d\|$/)
})

test('a photo gets its own paragraph, and the menu item leaves only the picker to open', () => {
  assert.equal(run(md.photo, 'one|', '/media/a/b.jpg'), 'one\n\n![|](/media/a/b.jpg)')
  assert.equal(md.inDescription('![](/x.jpg)', 2), true)
  assert.equal(md.inDescription('a ![a heron](/x.jpg) b', 8), true)
  assert.equal(md.inDescription('![a heron](/x.jpg) b', 19), false)
  assert.equal(md.inDescription('[a link](/x)', 3), false)
  assert.equal(run(pick('Photo'), '/photo|'), '|')
})

test('"[[" picks a post to link to', () => {
  const posts = [{ title: 'Morning [walk]', url: '/@ada/morning-walk', page: false }, { title: 'About', url: '/@ada/about', page: true }]
  const text = 'See [[morn'
  const found = md.postQuery(text, text.length)
  assert.deepEqual(found, { from: 4, to: 10, query: 'morn' })
  const [item, ...rest] = md.postItems(posts, found.query)
  assert.equal(rest.length, 0)
  assert.equal(item.make(text, found.from, found.to).insert, '[Morning \\[walk\\]](/@ada/morning-walk)')
  assert.equal(md.postItems(posts, '').length, 2)
  assert.equal(md.postQuery('[one](x) [two', 13), null)
  assert.equal(md.postQuery('```\n[[a', 7), null)
})
