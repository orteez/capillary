// Pure Markdown editing: each function takes the text and selection and returns one
// edit, { from, to, insert, start, end }, or null to leave the text alone. The editor
// applies them all the same way, so anything that proposes a change (a button, a key,
// later an assistant) goes through one door.

const edit = (from, to, insert, start = from + insert.length, end = start) => ({ from, to, insert, start, end })

// The whole lines touched by the selection.
function lines(text, start, end) {
  const from = text.lastIndexOf('\n', start - 1) + 1
  // A selection ending just after a newline doesn't include the next line.
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end
  const next = text.indexOf('\n', last)
  const to = next === -1 ? text.length : next
  return { from: start === 0 ? 0 : from, to, rows: text.slice(start === 0 ? 0 : from, to).split('\n') }
}

// Rewrites the selected lines, keeping a lone caret where it was in the words.
function eachLine(text, start, end, change) {
  const block = lines(text, start, end)
  const rows = block.rows.map(change)
  const insert = rows.join('\n')
  if (insert === block.rows.join('\n')) return null
  if (start !== end) return edit(block.from, block.to, insert, block.from, block.from + insert.length)
  const caret = Math.max(block.from, start + insert.length - (block.to - block.from))
  return edit(block.from, block.to, insert, caret)
}

export function wrap(text, start, end, mark) {
  // Keep spaces outside the marks, or Markdown won't read them.
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  const n = mark.length
  const inside = text.slice(start, end)
  // An odd run of stars holds italics; "**" alone is only bold.
  const stars = (i, step) => { let count = 0; while (text[i + count * step] === '*') count++; return count }
  const has = (a, b) => mark === '*'
    ? stars(start - 1, -1) % 2 === 1 && stars(end, 1) % 2 === 1
    : text.slice(a, a + n) === mark && text.slice(b, b + n) === mark
  if (start >= n && has(start - n, end)) return edit(start - n, end + n, inside, start - n, end - n)
  return edit(start, end, mark + inside + mark, start + n, end + n)
}

export function heading(text, start, end) {
  return eachLine(text, start, end, row => {
    const level = /^(#{1,6}) /.exec(row)?.[1].length ?? 0
    const bare = row.replace(/^#{1,6} /, '')
    // None → ## → ### → none. The post's title is the only H1.
    return level === 0 ? `## ${bare}` : level === 2 ? `### ${bare}` : bare
  })
}

const PREFIX = /^(\s*)(?:([-*+]) |(\d+)[.)] |> )?/

function toggleLines(text, start, end, is, add) {
  const { rows } = lines(text, start, end)
  const all = rows.every(row => is.test(row))
  let n = 0
  return eachLine(text, start, end, row => {
    const [, indent] = PREFIX.exec(row)
    const bare = row.replace(PREFIX, '')
    return indent + (all ? '' : add(++n)) + bare
  })
}

export const bullet = (t, s, e) => toggleLines(t, s, e, /^\s*[-*+] /, () => '- ')
export const number = (t, s, e) => toggleLines(t, s, e, /^\s*\d+[.)] /, n => `${n}. `)
export const quote = (t, s, e) => toggleLines(t, s, e, /^\s*> /, () => '> ')
export const indent = (t, s, e) => eachLine(t, s, e, row => `  ${row}`)
export const outdent = (t, s, e) => eachLine(t, s, e, row => row.replace(/^( {1,2}|\t)/, ''))

export function code(text, start, end) {
  if (!text.slice(start, end).includes('\n')) return wrap(text, start, end, '`')
  const block = lines(text, start, end)
  const insert = '```\n' + block.rows.join('\n') + '\n```'
  return edit(block.from, block.to, insert, block.from + 4, block.from + insert.length - 4)
}

export function link(text, start, end, url = '') {
  const words = text.slice(start, end)
  const insert = `[${words}](${url})`
  // Leave the caret where the missing half goes.
  const caret = start + (words ? (url ? insert.length : words.length + 3) : 1)
  return edit(start, end, insert, caret)
}

export function image(text, start, end, url = '') {
  const alt = text.slice(start, end)
  const insert = `![${alt}](${url})`
  return edit(start, end, insert, start + (url ? insert.length : alt.length + 4))
}

// An uploaded picture gets a paragraph of its own, with the caret where its description goes.
export const photo = (text, start, end, url) => {
  const made = block(`![](${url})`)(text, start, end)
  const at = made.from + made.insert.lastIndexOf('![') + 2
  return { ...made, start: at, end: at }
}

// Whether the caret is where an image's description goes.
export const inDescription = (text, at) =>
  /!\[[^\]\n]*$/.test(text.slice(0, at)) && /^[^\]\n]*\]\(/.test(text.slice(at))

export function rule(text, start, end) {
  const before = text.slice(0, start)
  const lead = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  return edit(start, end, `${lead}---\n\n`)
}

export function move(text, start, end, by) {
  const block = lines(text, start, end)
  const moving = block.rows.join('\n')
  if (by < 0) {
    if (block.from === 0) return null
    const from = text.lastIndexOf('\n', block.from - 2) + 1
    const other = text.slice(from, block.from - 1)
    const shift = block.from - from
    return edit(from, block.to, `${moving}\n${other}`, start - shift, end - shift)
  }
  if (block.to === text.length) return null
  const next = text.indexOf('\n', block.to + 1)
  const to = next === -1 ? text.length : next
  const other = text.slice(block.to + 1, to)
  const shift = other.length + 1
  return edit(block.from, to, `${other}\n${moving}`, start + shift, end + shift)
}

// Enter inside a list or quote starts the next item; on an empty item it ends the list.
export function newline(text, start, end) {
  const from = text.lastIndexOf('\n', start - 1) + 1
  const row = text.slice(start === 0 ? 0 : from, start)
  const m = /^(\s*)(?:([-*+]) (\[[ xX]\] )?|(\d+)([.)]) |(>) ?)/.exec(row)
  if (!m) return null
  // Inside a code fence the marks are just text.
  if ((text.slice(0, from).match(/^\s*```/gm)?.length ?? 0) % 2) return null
  const [marker, space, dash, task, n, dot, gt] = m
  if (row.length === marker.length && start === end && (text[end] ?? '\n') === '\n') {
    // Without a blank line, Markdown reads what comes next as part of the last item.
    const above = text.slice(0, start - row.length)
    const gap = /(^|\n)[ \t]*([-*+] |\d+[.)] |>)[^\n]*\n$/.test(above) ? '\n' : ''
    return edit(start - row.length, end, gap)
  }
  const next = dash ? `${dash} ${task ? '[ ] ' : ''}` : n ? `${Number(n) + 1}${dot} ` : `${gt} `
  return edit(start, end, `\n${space}${next}`)
}

// Pasting an address over words links them.
export function paste(text, start, end, pasted) {
  const url = pasted.trim()
  if (start === end || !/^https?:\/\/\S+$/.test(url)) return null
  if (/^https?:\/\//.test(text.slice(start, end))) return null
  return link(text, start, end, url)
}

export function words(text) {
  // The address of a link or picture isn't writing.
  return text.replace(/\]\([^)\s]*\)/g, ']').match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0
}

// --- The "/" menu ---

// A block replaces the query and gets blank lines around it where Markdown needs them.
// `|` in the template marks where the caret lands.
function block(template) {
  return (text, from, to) => {
    const before = text.slice(0, from).replace(/[ \t]+$/, '')
    const lead = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
    const after = text.slice(to)
    const tail = !after || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n'
    const mark = template.indexOf('|')
    const caret = mark === -1 ? template.length : mark
    const body = template.replace('|', '')
    return edit(before.length, to, lead + body + tail, before.length + lead.length + caret)
  }
}

const inline = template => (text, from, to) =>
  edit(from, to, template.replace('|', ''), from + template.indexOf('|'))

const today = () => {
  const d = new Date()
  const two = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

export const ITEMS = [
  { name: 'Heading', hint: '##', keys: 'h2 title', make: block('## |') },
  { name: 'Subheading', hint: '###', keys: 'h3', make: block('### |') },
  { name: 'Bulleted list', hint: '-', keys: 'ul unordered', make: block('- |') },
  { name: 'Numbered list', hint: '1.', keys: 'ol ordered', make: block('1. |') },
  { name: 'Checklist', hint: '- [ ]', keys: 'todo task', make: block('- [ ] |') },
  { name: 'Quote', hint: '>', keys: 'blockquote', make: block('> |') },
  { name: 'Code block', hint: '```', keys: 'pre snippet', make: block('```\n|\n```') },
  { name: 'Table', hint: 'grid', keys: 'columns', make: (text, from, to) => {
    const c = block('@@')(text, from, to)
    const insert = c.insert.replace('@@', '| Column | Column |\n| --- | --- |\n|  |  |')
    // Select the first heading, ready to be typed over.
    const start = c.from + insert.indexOf('Column')
    return edit(c.from, c.to, insert, start, start + 'Column'.length)
  } },
  { name: 'Divider', hint: '---', keys: 'rule line hr', make: block('---\n\n|') },
  // `upload` asks the editor to open the picker once the query is gone.
  { name: 'Photo', hint: 'upload', keys: 'picture camera image', upload: true, make: (text, from, to) => edit(from, to, '') },
  { name: 'Image from an address', hint: '![]', keys: 'picture url', make: inline('![](|)') },
  { name: 'Link', hint: '[]', keys: 'url', make: inline('[|]()') },
  // `posts` items are offered only when there is something to link to.
  { name: 'Link to a post', hint: '[[', keys: 'page internal', posts: true, make: inline('[[|') },
  { name: 'Date', hint: 'today', keys: 'now', make: (text, from, to) => edit(from, to, today()) },
]

// The "/word" being typed at the caret, if the menu should be open for it.
export function slashQuery(text, caret) {
  const rowStart = caret === 0 ? 0 : text.lastIndexOf('\n', caret - 1) + 1
  // "/" must start a line or follow a space, so paths and "and/or" are left alone.
  const m = /(^|\s)\/([a-z0-9 ]{0,20})$/i.exec(text.slice(rowStart, caret))
  if (!m || m[2].startsWith(' ')) return null
  if ((text.slice(0, rowStart).match(/^\s*```/gm)?.length ?? 0) % 2) return null
  const from = caret - m[2].length - 1
  return { from, to: caret, query: m[2].toLowerCase() }
}

export function slashItems(query) {
  return ITEMS.filter(item => `${item.name} ${item.keys}`.toLowerCase().split(' ')
    .some((_, i, words) => words.slice(i).join(' ').startsWith(query)))
}

// --- Linking to another post ---

// The "[[words" being typed at the caret, which picks a post by its title.
export function postQuery(text, caret) {
  const rowStart = caret === 0 ? 0 : text.lastIndexOf('\n', caret - 1) + 1
  const m = /\[\[([^[\]\n]{0,60})$/.exec(text.slice(rowStart, caret))
  if (!m || m[1].startsWith(' ')) return null
  if ((text.slice(0, rowStart).match(/^\s*```/gm)?.length ?? 0) % 2) return null
  return { from: caret - m[0].length, to: caret, query: m[1].toLowerCase() }
}

// Menu items for the posts whose titles hold `query`. Choosing one writes an ordinary link.
export function postItems(posts, query) {
  return posts.filter(post => post.title.toLowerCase().includes(query)).slice(0, 20).map(post => ({
    name: post.title,
    hint: post.page ? 'page' : 'post',
    make: (text, from, to) => edit(from, to, `[${post.title.replace(/[\\[\]]/g, '\\$&')}](${post.url})`),
  }))
}

// The longest a post can be, in bytes. The same as `MAX_BODY` in `blog.blood`.
export const MAX_BODY = 200_000
export const bytes = text => new TextEncoder().encode(text).length
