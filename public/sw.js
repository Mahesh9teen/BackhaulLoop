// BackhaulLoop service worker. It (1) shows Web Push notifications and routes clicks, and (2) serves a small offline page
// when a page navigation fails because the device is offline. It caches only that page and the app icons; API calls,
// data and signed-in pages are never cached or intercepted.
// Payloads carry only a title and short text (zone labels, never addresses); where a click goes is fixed here, not taken from the payload.

const TARGET = "/dashboard/loops";
const CACHE = "bhl-offline-v1";
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).catch(() => undefined).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE && k.startsWith("bhl-offline-")).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

// Network first for navigations; the cached offline page is used only when the network request itself fails.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.mode !== "navigate" || request.method !== "GET") return;
  event.respondWith(fetch(request).catch(async () => (await caches.match(OFFLINE_URL)) ?? Response.error()));
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title.slice(0, 100) : "BackhaulLoop";
  const body = typeof data.body === "string" ? data.body.slice(0, 200) : "Open BackhaulLoop to see what changed.";
  const tag = typeof data.tag === "string" ? data.tag.slice(0, 64) : "backhaulloop";
  event.waitUntil(self.registration.showNotification(title, { body, tag, data: { url: TARGET } }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin && "focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(TARGET).catch(() => undefined);
        return;
      }
    }
    await self.clients.openWindow(TARGET);
  })());
});
