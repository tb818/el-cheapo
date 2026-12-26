const CACHE = 'el-cheapo-__VERSION__'
const FILES = ["__FILES__"]

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  // Trip data and rates are kept by the app itself, so the API always goes to the network.
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (request.mode === 'navigate') {
    // Fresh page when online, saved page when not (or when the signal is hopeless).
    event.respondWith((async () => {
      const saved = await caches.match('/')
      try {
        return await fetch(request, saved ? { signal: AbortSignal.timeout(3000) } : {})
      } catch (error) {
        if (saved) return saved
        throw error
      }
    })())
    return
  }
  event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request)))
})
