const CACHE = 'nixora-v4';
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

  // Always ask the server for the latest app shell. Only use the last known
  // HTML when the device is offline, so a new deployment is not hidden by SW cache.
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith((async () => {
      try {
        const response = await fetch(new Request(request, { cache: 'no-store' }));
        if (response.ok) {
          const copy = response.clone();
          const cache = await caches.open(CACHE);
          await cache.put('/index.html', copy);
        }
        return response;
      } catch {
        return (await caches.match('/index.html')) || Response.error();
      }
    })());
    return;
  }

  // Vite emits content-hashed assets; they are safe to cache by exact URL.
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
      data = { body: event.data ? event.data.text() : 'You have a new message.' };
    }
    const isCall = data.kind === 'incoming-call';
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const focusedWindows = windows.filter((client) => client.visibilityState === 'visible' && client.focused);
    if (focusedWindows.length) {
      for (const client of focusedWindows) {
        client.postMessage({ type: 'nixora-push', payload: data });
      }
      return;
    }

    const title = String(data.title || 'Nixora').slice(0, 80);
    const options = {
      body: String(data.body || (isCall ? 'Incoming call on Nixora' : 'You have a new message.')).slice(0, 180),
      icon: data.icon || '/icon.svg',
      badge: data.badge || '/icon.svg',
      tag: String(data.tag || (isCall ? 'nixora-incoming-call' : 'nixora-message')),
      renotify: true,
      silent: false,
      vibrate: data.vibrationEnabled === false ? [] : isCall ? [0, 420, 180, 420, 180, 650] : [0, 160],
      requireInteraction: isCall,
      data: {
        url: data.url || '/',
        kind: isCall ? 'incoming-call' : 'message',
        callId: data.callId || '',
        chatId: data.chatId || '',
      },
      ...(isCall ? { actions: [{ action: 'answer', title: 'Answer' }, { action: 'decline', title: 'Decline' }] } : {}),
    };
    await self.registration.showNotification(isCall ? 'Nixora · ' + title : title, options);
  })());
});

self.addEventListener('notificationclick', (event) => {
  const data = event.notification.data || {};
  event.notification.close();
  event.waitUntil((async () => {
    if (data.kind === 'incoming-call' && event.action === 'decline' && data.callId && data.chatId) {
      try {
        await fetch('/api/calls', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'decline', callId: data.callId, chatId: data.chatId }),
        });
      } catch { /* the invite expires automatically */ }
      return;
    }
    const targetUrl = new URL(data.url || '/', self.location.origin);
    if (data.kind === 'incoming-call' && event.action === 'answer') {
      targetUrl.searchParams.set('callAction', 'answer');
    }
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
