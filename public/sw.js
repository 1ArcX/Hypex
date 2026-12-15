const CACHE = 'hypex-v4'
const ICON  = '/icon.png'

self.addEventListener('install', e => {
  self.skipWaiting()
  // Pre-cache the shell so notifications can open the app offline
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(['/', '/icon.png']).catch(() => {}))
  )
})

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

// Only intercept GET — leave POST/PUT/etc. to pass through unmodified
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  )
})

self.addEventListener('push', e => {
  let data = {}
  try { data = e.data?.json() ?? {} } catch {}

  e.waitUntil(
    self.registration.showNotification(data.title || 'Hypex', {
      body:              data.body  || '',
      icon:              ICON,
      badge:             ICON,
      tag:               data.tag   || 'hypex',
      renotify:          !!data.renotify,
      requireInteraction: !!data.sticky,
      data:              { url: data.url || '/' },
      // Knoppen in de melding (Android Chrome); iPhone toont ze niet, daar opent een tik de pagina
      ...(Array.isArray(data.actions) ? { actions: data.actions } : {}),
    })
  )
})

self.addEventListener('notificationclick', e => {
  e.notification.close()
  const base = e.notification.data?.url || '/'
  // Neem/Pass-knop → beslissingspagina met die keuze voorgeselecteerd (zekerheid kies je daar)
  const target = e.action && /^\/beslissing\//.test(base) ? `${base}?keuze=${encodeURIComponent(e.action)}` : base
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      // Open venster: focussen en de app laten navigeren (?page=… → App.jsx luistert naar 'hypex-navigate')
      const any = list.find(c => 'focus' in c)
      if (any) { any.postMessage({ type: 'hypex-navigate', url: target }); return any.focus() }
      return clients.openWindow(target)
    })
  )
})
