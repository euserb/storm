/*
 * Storm service worker.
 *
 * - Serves the app files from a cache so the app opens without the network,
 *   and refreshes them in the background (applied the next time Storm opens).
 * - Never caches or changes API requests.
 * - Shows push notifications and updates the app icon badge from them.
 *
 * Its scope is the Storm base path, because it is served from <base path>/sw.js.
 */
'use strict';

const SHELL_CACHE = 'storm-shell-v2';
const SETTINGS_CACHE = 'storm-settings';
const SETTINGS_KEY = 'settings';

const scope = new URL(self.registration.scope);
const apiPath = scope.pathname + 'api/';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Drop app files cached by older versions of this worker
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('storm-shell') && k !== SHELL_CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

function isAppFile(request, url) {
  return request.method === 'GET' &&
    url.origin === scope.origin &&
    url.pathname.startsWith(scope.pathname) &&
    !url.pathname.startsWith(apiPath);
}

async function staleWhileRevalidate(event, cacheKey) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(cacheKey);

  // Bypass the browser's HTTP cache, so a rebuilt Storm is always picked up
  const network = fetch(event.request.url, {cache: 'no-cache', credentials: 'same-origin'}).then(response => {
    if (response && response.ok && response.type === 'basic') {
      cache.put(cacheKey, response.clone()).catch(() => null);
    }
    return response;
  });

  if (cached) {
    event.waitUntil(network.catch(() => null));
    return cached;
  }
  return network;
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // API requests always go to the network untouched (including the API key)
  if (url.origin === scope.origin && url.pathname.startsWith(apiPath)) {
    return;
  }
  if (!isAppFile(event.request, url)) {
    return;
  }

  // Every page load uses the same cached index, whatever the query (for example ?magnet=)
  const cacheKey = event.request.mode === 'navigate' ? scope.href : url.origin + url.pathname;
  event.respondWith(staleWhileRevalidate(event, cacheKey));
});

async function readSettings() {
  try {
    const cache = await caches.open(SETTINGS_CACHE);
    const response = await cache.match(SETTINGS_KEY);
    return response ? await response.json() : {};
  } catch (e) {
    return {};
  }
}

async function writeSettings(settings) {
  const cache = await caches.open(SETTINGS_CACHE);
  await cache.put(SETTINGS_KEY, new Response(JSON.stringify(settings), {
    headers: {'Content-Type': 'application/json'},
  }));
}

self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type === 'settings') {
    event.waitUntil(writeSettings({badge: data.badge !== false}));
  }
});

async function updateBadge(count) {
  if (typeof count !== 'number' || !isFinite(count) || count < 0) {
    return;
  }
  if (!('setAppBadge' in self.navigator)) {
    return;
  }
  const settings = await readSettings();
  if (settings.badge === false) {
    return;
  }
  try {
    if (count > 0) {
      await self.navigator.setAppBadge(Math.floor(count));
    } else {
      await self.navigator.clearAppBadge();
    }
  } catch (e) {
    // best effort
  }
}

self.addEventListener('push', event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = {body: event.data ? event.data.text() : ''};
  }

  const title = data.title || 'Storm';
  const options = {
    body: data.body || '',
    icon: new URL('assets/app-icon@192.png', scope).href,
    data: {url: data.url ? new URL(data.url, scope).href : scope.href},
  };
  if (data.tag) {
    options.tag = data.tag;
  }

  // iOS requires a visible notification for every push
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, options),
    updateBadge(data.badge),
  ]));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || scope.href;

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const client of windows) {
      if (client.url.startsWith(scope.href) && 'focus' in client) {
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});
