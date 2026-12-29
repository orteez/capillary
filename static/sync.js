// Telling our own writing apart from someone else's. A save can reach the server and its
// answer still be lost, so the editor keeps a short mark of each thing it has sent.

const bytes = new TextEncoder()

// The same tidying as `clean_tags` in `discover.blood`. If the two ever disagree, the
// writer is asked which copy to keep, so nothing is overwritten.
export function tidyTags(raw = []) {
  const out = []
  for (const one of raw) {
    const dashed = one.toLowerCase().split(/[\x00-\x2f\x3a-\x60\x7b-\x7f]+/).filter(Boolean).join('-')
    let tag = '', size = 0
    for (const char of dashed) {
      size += bytes.encode(char).length
      if (size > 30) break
      tag += char
    }
    if (tag && out.length < 5 && !out.includes(tag)) out.push(tag)
  }
  return out
}

// The same as `clean_series` in `blog.blood`.
export function tidySeries(raw = '') {
  let name = '', size = 0
  for (const char of raw.replace(/[\r\n]/g, ' ').trim()) {
    size += bytes.encode(char).length
    if (size > 80) break
    name += char
  }
  return name.trim()
}

// A 53-bit hash (cyrb53), so that remembering many sends takes little of the phone's storage.
function hash(text) {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return 4294967296 * (2097151 & b) + (a >>> 0)
}

export const mark = draft => {
  const parts = [draft.title, draft.body, draft.page, tidyTags(draft.tags)]
  // Left out when empty, so marks kept from before series still match.
  const series = tidySeries(draft.series)
  if (series) parts.push(series)
  return { print: hash(JSON.stringify(parts)), slug: draft.slug }
}

// Whether `draft` holds what `sent` marks. An address left empty may have been filled in
// since, by publishing.
export function matches(draft, sent) {
  const found = mark(draft)
  return found.print === sent.print && (sent.slug === '' || sent.slug === found.slug)
}
