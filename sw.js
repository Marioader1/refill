/* Refill PWA Service Worker — Offline Shell + Apple iOS 16.4+ / Web Push Notifications */
const CACHE_NAME = 'refill-pwa-v2';

function getBasePath() {
  try {
    const scope = (self.registration && self.registration.scope) || self.location.href;
    const p = new URL('./', scope).pathname;
    return p.endsWith('/') ? p : `${p}/`;
  } catch {
    return '/';
  }
}

function getCoreAssets() {
  const base = getBasePath();
  return [
    base,
    `${base}index.html`,
    `${base}manifest.json`,
    `${base}icon.svg`,
    `${base}apple-touch-icon.png`,
    `${base}icons/icon-192.png`,
  ];
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(getCoreAssets()))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('refill-pwa-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const base = getBasePath();
  if (
    url.pathname === `${base}sw.js` ||
    url.pathname === `${base}ota-manifest.json` ||
    url.pathname === `${base}ota-bundle.zip` ||
    url.pathname.startsWith('/__/')
  ) {
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(`${base}index.html`, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(`${base}index.html`).then((r) => r || caches.match(base))),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    }),
  );
});

self.addEventListener('push', (event) => {
  const base = getBasePath();
  let payload = {
    title: 'Time for a hydration break',
    body: 'Take a refreshing sip to stay on track with your daily goal.',
    lang: 'en',
    tag: 'refill-hydration-reminder',
    url: base,
    soundEnabled: true,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = { ...payload, ...parsed };
      }
    } catch {
      const txt = event.data.text();
      if (txt) payload.body = txt;
    }
  }

  const isAr = payload.lang === 'ar';
  const options = {
    body: payload.body,
    icon: `${base}icons/icon-192.png`,
    badge: `${base}icons/icon-192.png`,
    tag: payload.tag || 'refill-hydration-reminder',
    renotify: true,
    silent: payload.soundEnabled === false,
    data: {
      url: payload.url && payload.url.startsWith('/') && !payload.url.startsWith(base)
        ? `${base}${payload.url.slice(1)}`
        : payload.url || base,
      lang: payload.lang || 'en',
    },
    actions: [
      {
        action: 'LOG_250',
        title: isAr ? '+250 مل تم الشرب' : '+250 ml Logged',
      },
      {
        action: 'SNOOZE_15',
        title: isAr ? 'تأجيل 15د' : 'Snooze 15m',
      },
    ],
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const base = getBasePath();
  const action = event.action || '';
  const targetBase = (event.notification.data && event.notification.data.url) || base;

  let targetUrl = targetBase;
  let clientMessage = null;
  if (action === 'LOG_250') {
    targetUrl = `${base}?quicklog=250&fromPush=1`;
    clientMessage = { type: 'REFILL_QUICK_LOG', ml: 250 };
  } else if (action === 'SNOOZE_15') {
    targetUrl = `${base}?snooze=15&fromPush=1`;
    clientMessage = { type: 'REFILL_SNOOZE', minutes: 15 };
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(`${self.location.origin}${base}`) && 'focus' in client) {
            if (clientMessage) {
              client.postMessage(clientMessage);
            }
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
