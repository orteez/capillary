// A ZIP of files stored as they are. Photos are compressed already, so packing them again
// would only take the phone's time.

const TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})

export function crc32(bytes) {
  let c = 0xffffffff
  for (const b of bytes) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

// Little-endian fields, each given as [width in bytes, value].
function record(fields, ...rest) {
  const head = new Uint8Array(fields.reduce((n, [width]) => n + width, 0))
  const view = new DataView(head.buffer)
  let at = 0
  for (const [width, value] of fields) {
    if (width === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += width
  }
  return [head, ...rest]
}

const DATE = 0x21 // 1 January 1980, the earliest a ZIP can say.

/// The parts of a ZIP holding `files`, each `{name, bytes}`, ready for a `Blob`. Names are
/// plain ASCII.
export function zip(files) {
  const out = [], index = []
  let offset = 0
  for (const { name, bytes } of files) {
    const title = new TextEncoder().encode(name)
    const same = [[2, 20], [2, 0], [2, 0], [2, 0], [2, DATE], [4, crc32(bytes)], [4, bytes.length], [4, bytes.length], [2, title.length], [2, 0]]
    out.push(...record([[4, 0x04034b50], ...same], title, bytes))
    index.push(...record([[4, 0x02014b50], [2, 20], ...same, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]], title))
    offset += 30 + title.length + bytes.length
  }
  const size = index.reduce((n, part) => n + part.length, 0)
  return [...out, ...index, ...record([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]])]
}
