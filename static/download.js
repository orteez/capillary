// Puts every image on the page into one file. The phone does the work, so the server only
// says where each picture is.
import { zip } from './zip.js'

const button = document.getElementById('download'), status = document.getElementById('download-status')

async function image(src) {
  // Not the copy the page is showing: the browser keeps that without the bucket's permission
  // for a script to read it.
  const res = await fetch(src, { cache: 'reload' })
  if (!res.ok) throw new Error(`${res.status}`)
  return { name: new URL(src, location).pathname.split('/').at(-1), bytes: new Uint8Array(await res.arrayBuffer()) }
}

button.hidden = false
button.addEventListener('click', async () => {
  button.disabled = true
  try {
    const sources = Array.from(document.querySelectorAll('.images img'), img => img.getAttribute('src'))
    const files = []
    for (const src of sources) {
      status.textContent = `Fetching image ${files.length + 1} of ${sources.length}…`
      files.push(await image(src))
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob(zip(files), { type: 'application/zip' }))
    link.download = 'images.zip'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
    status.textContent = `Saved ${files.length} to images.zip.`
  } catch {
    status.textContent = 'That didn’t work. Check the connection and try again.'
  }
  button.disabled = false
})
