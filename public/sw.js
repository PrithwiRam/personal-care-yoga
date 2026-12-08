const STATIC_CACHE_NAME = "yoga-studio-static-v2";
const SAFE_STATIC_ASSETS = [
  "/offline.html",
  "/logo.svg",
  "/manifest.webmanifest",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/icon-maskable-512x512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE_NAME).then((cache) => cache.addAll(SAFE_STATIC_ASSETS)),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey)),
      ),
    ),
  );
  self.clients.claim();
});

function isSafeStaticRequest(url) {
  if (url.origin !== self.location.origin) return false;
  const isLocalDev =
    url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (!isLocalDev && url.pathname.startsWith("/_next/static/")) return true;
  if (url.pathname.startsWith("/icons/")) return true;
  return (
    url.pathname === "/logo.svg" ||
    url.pathname === "/offline.html" ||
    url.pathname === "/manifest.webmanifest"
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Never intercept non-GET requests or cross-origin / Supabase API traffic
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache authentication, REST, RPC, or user-specific pages/responses
  if (
    url.pathname.includes("/auth") ||
    url.pathname.includes("/rest") ||
    url.pathname.includes("/functions") ||
    url.pathname.includes("/storage")
  ) {
    return;
  }

  // Navigation requests: network-first, offline fallback only when unreachable
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOffline = await caches.match("/offline.html");
        return (
          cachedOffline ||
          new Response("Offline. Please reconnect and reload.", {
            status: 503,
            headers: { "Content-Type": "text/plain" },
          })
        );
      }),
    );
    return;
  }

  // Safe static assets only
  if (isSafeStaticRequest(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(STATIC_CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        });
      }),
    );
  }
});
