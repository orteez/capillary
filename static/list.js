// The post list: marks writing this device holds that the server doesn't have yet.
if (navigator.serviceWorker) {
  // The first visit loaded before anything was there to keep it, so fetch it once more.
  const first = !navigator.serviceWorker.controller
  navigator.serviceWorker.register('/sw.js').then(() => first && caches.open('capillary-offline').then(c => c.add('/write'))).catch(() => {})
}

const owner = document.body.dataset.owner
for (const link of document.querySelectorAll('a[href^="/write/"]')) {
  const id = /^\/write\/(\d+)$/.exec(link.getAttribute('href'))?.[1]
  let unsent
  try { unsent = id && localStorage.getItem(`capillary:${owner}:${id}`) } catch { /* private */ }
  if (!unsent) continue
  const badge = document.createElement('span')
  badge.className = 'badge new'
  badge.textContent = 'Not yet saved: open to send it'
  link.querySelector('.meta').prepend(badge, ' ')
}
