/*
 * Tuning Shop image cache. Installed only after the visitor accepts the cookie banner.
 * Product photos, scene photos and the hashed build files are served from the device after the
 * first visit (and refreshed in the background), so pages open without waiting for images.
 * Pages themselves always come from the network, so prices and stock are never stale.
 * github.io is shared with other sites: only this site's own "ts-media-*" caches are touched.
 */
const CACHE = "ts-media-v1";
const MAX = 400;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("ts-media-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  )
);

const cacheable = (req) => {
  if (req.method !== "GET" || req.headers.has("range")) return false;
  const u = new URL(req.url);
  if (/\/_next\/static\//.test(u.pathname)) return true;
  if (/\/storage\/v1\/object\/public\//.test(u.pathname)) return true; // photos uploaded via /admin
  return u.origin === self.location.origin && /\.(webp|jpe?g|png|svg|avif)$/i.test(u.pathname);
};

async function trim() {
  const c = await caches.open(CACHE);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX; i++) await c.delete(keys[i]);
}

// cache first, refreshed in the background (stale-while-revalidate)
self.addEventListener("fetch", (e) => {
  if (!cacheable(e.request)) return;
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(e.request);
      const fresh = fetch(e.request)
        .then((res) => {
          if (res.ok || res.type === "opaque") c.put(e.request, res.clone()).then(trim);
          return res;
        })
        .catch(() => hit);
      if (hit) {
        e.waitUntil(fresh);
        return hit;
      }
      return fresh;
    })
  );
});

// warm-up: the page sends a list of thumbnails to fetch quietly in the background
self.addEventListener("message", (e) => {
  if (e.data?.type !== "warm" || !Array.isArray(e.data.urls)) return;
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      for (const url of e.data.urls) {
        try {
          if (await c.match(url)) continue;
          const res = await fetch(url, { mode: url.startsWith(self.location.origin) ? "same-origin" : "cors" });
          if (res.ok) await c.put(url, res);
        } catch {}
      }
      await trim();
    })
  );
});
