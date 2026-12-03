const CACHE = 'guri-learn-v1';
const CORE_ASSETS = ['/manifest.json', '/icon.svg'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(CORE_ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith((async () => {
      try {
        const response = await fetch(new Request(request, { cache: 'no-store' }));
        if (response.ok) {
          const cache = await caches.open(CACHE);
          await cache.put('/index.html', response.clone());
        }
        return response;
      } catch {
        return (await caches.match('/index.html')) || Response.error();
      }
    })());
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE);
          await cache.put(request, response.clone());
        }
        return response;
      } catch {
        return (await caches.match(request)) || Response.error();
      }
    })());
  }
});

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let data = {};
    try {
      data = event.data ? event.data.json() : {};
    } catch {
      data = { body: event.data ? event.data.text() : 'You have a learning update.' };
    }
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const hasVisibleWindow = windows.some((client) => client.visibilityState === 'visible');
    if (hasVisibleWindow) {
      for (const client of windows.filter((item) => item.visibilityState === 'visible')) {
        client.postMessage({ type: 'guri-learn-push', payload: data });
      }
    }
    const title = String(data.title || 'Guri Learn').slice(0, 80);
    const options = {
      body: String(data.body || 'You have a new learning update.').slice(0, 180),
      icon: data.icon || '/icon.svg',
      badge: data.badge || '/icon.svg',
      tag: String(data.tag || 'guri-learn-update'),
      renotify: false,
      silent: false,
      data: { url: data.url || '/' },
    };
    await self.registration.showNotification(title, options);
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const rawUrl = event.notification.data && event.notification.data.url;
    const targetUrl = new URL(typeof rawUrl === 'string' ? rawUrl : '/', self.location.origin);
    const target = targetUrl.href;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const sameOrigin = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (sameOrigin) {
      await sameOrigin.navigate(target);
      return sameOrigin.focus();
    }
    return self.clients.openWindow(target);
  })());
});
