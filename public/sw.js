/* Meds service worker: reminders, notification buttons, offline queue, offline pages. */

const CACHE = "meds-v3";
const DB = "meds";
const STORE = "outbox";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

// ---------- offline queue (same database as lib/outbox.ts) ----------

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function storeOp(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
  });
}

async function flushOutbox() {
  const all = (await storeOp("readonly", (s) => s.getAll())) || [];
  all.sort((a, b) => (a.queuedAt || 0) - (b.queuedAt || 0));
  let sentAny = false;
  for (const a of all) {
    let res;
    try {
      res = await fetch("/api/actions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(a),
      });
    } catch {
      break; // offline: try again later
    }
    if (res.status === 401 || res.status >= 500) break;
    await storeOp("readwrite", (s) => s.delete(a.id));
    sentAny = true;
  }
  if (sentAny) {
    const clients = await self.clients.matchAll({ type: "window" });
    clients.forEach((c) => c.postMessage({ type: "outbox-flushed" }));
  }
}

async function queueAndSend(action) {
  const a = Object.assign({ id: self.crypto.randomUUID(), queuedAt: Date.now() }, action);
  await storeOp("readwrite", (s) => s.put(a));
  await flushOutbox();
}

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "flush-outbox") event.waitUntil(flushOutbox());
  if (event.data && event.data.type === "clear-cache") event.waitUntil(caches.delete(CACHE));
});
self.addEventListener("sync", (event) => {
  if (event.tag === "outbox") event.waitUntil(flushOutbox());
});

// ---------- reminders ----------

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Meds", body: event.data && event.data.text() };
  }
  const isDose = !!data.token;
  const options = {
    body: data.body || "",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: data.tag || (data.doseId ? "dose-" + data.doseId : "meds"),
    renotify: true,
    requireInteraction: isDose,
    data: { token: data.token, url: data.url || "/" },
    actions: isDose
      ? [
          { action: "taken", title: data.takenLabel || "Mark taken" },
          { action: "snooze", title: data.snoozeLabel || "Remind in 10 min" },
        ]
      : [],
  };
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || "Meds", options),
      flushOutbox().catch(() => {}), // good moment to send anything queued offline
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};

  if (event.action === "taken" && data.token) {
    event.waitUntil(
      queueAndSend({ kind: "notifTake", token: data.token, at: new Date().toISOString() }),
    );
    return;
  }
  if (event.action === "snooze" && data.token) {
    event.waitUntil(queueAndSend({ kind: "notifSnooze", token: data.token }));
    return;
  }

  const url = data.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    }),
  );
});

// ---------- offline pages ----------
// Pages: network first, falling back to the last copy seen (so Today and
// History open offline). Static build assets: cache first.

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (url.pathname.startsWith("/_next/static/") || /\.(png|svg|ico|webmanifest|woff2?)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(url.pathname, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(url.pathname)) || (await caches.match("/")) || Response.error()),
    );
  }
});
