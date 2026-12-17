// BackhaulLoop service worker: shows Web Push notifications and routes clicks. It caches nothing and intercepts no requests.
// Payloads carry only a title and short text (zone labels, never addresses); where a click goes is fixed here, not taken from the payload.

const TARGET = "/dashboard/loops";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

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
