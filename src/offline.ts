/** Same cache as public/sw.js, which serves from it. */
const CACHE = 'audit-response-v1';

/** Store the whole app on the device now: reading and exporting are loaded on first use, and that may be on a site without reception. */
async function storeApp() {
  const base = import.meta.env.BASE_URL;
  const cache = await caches.open(CACHE);
  // The service worker keeps every address it has seen, so each version of the app asks for its own list.
  const res = await fetch(`${base}precache.json?v=${encodeURIComponent(import.meta.url.split('/').pop() ?? '')}`);
  if (!res.ok) return;
  for (const file of ['', ...((await res.json()) as string[])]) {
    if (!(await cache.match(base + file))) await cache.add(base + file);
  }
}

export function enableOffline() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  addEventListener('load', () => {
    navigator.serviceWorker
      .register(import.meta.env.BASE_URL + 'sw.js')
      .then(storeApp)
      .catch(() => {}); // without it the app still works online
  });
}
