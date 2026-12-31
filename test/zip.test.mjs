import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, zip } from '../static/zip.js'

test('the checksum is the one ZIP uses', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
})

test('unzip reads back what was put in', async () => {
  const files = [
    { name: 'a.jpg', bytes: Uint8Array.from({ length: 70_000 }, (_, i) => i % 251) },
    { name: 'b.gif', bytes: new TextEncoder().encode('GIF89a') },
  ]
  const dir = mkdtempSync(join(tmpdir(), 'zip-'))
  try {
    writeFileSync(join(dir, 'x.zip'), new Uint8Array(await new Blob(zip(files)).arrayBuffer()))
    execFileSync('unzip', ['-q', 'x.zip'], { cwd: dir })
    for (const { name, bytes } of files) assert.deepEqual(new Uint8Array(readFileSync(join(dir, name))), bytes)
  } finally {
    rmSync(dir, { recursive: true })
  }
})
