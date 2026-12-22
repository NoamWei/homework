// Keeps a copy of the app so it opens offline. Homework files are not stored here.
// After changing any app file, run `node tools/build.mjs` so installed copies are offered the update.
const VERSION = 'homework-5b37d8a6';
const FILES = ['./', 'app.js', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'index.html', 'manifest.webmanifest', 'style.css', 'vendor/fonts/FoxitDingbats.pfb', 'vendor/fonts/FoxitFixed.pfb', 'vendor/fonts/FoxitFixedBold.pfb', 'vendor/fonts/FoxitFixedBoldItalic.pfb', 'vendor/fonts/FoxitFixedItalic.pfb', 'vendor/fonts/FoxitSerif.pfb', 'vendor/fonts/FoxitSerifBold.pfb', 'vendor/fonts/FoxitSerifBoldItalic.pfb', 'vendor/fonts/FoxitSerifItalic.pfb', 'vendor/fonts/FoxitSymbol.pfb', 'vendor/fonts/LiberationSans-Bold.ttf', 'vendor/fonts/LiberationSans-BoldItalic.ttf', 'vendor/fonts/LiberationSans-Italic.ttf', 'vendor/fonts/LiberationSans-Regular.ttf', 'vendor/pdf.js', 'vendor/pdf.worker.js', 'zip.js'];
// The first two versions had no Update button, so copies of those move over by themselves.
const OLD = ['homework-60dc6640', 'homework-d6e84b0b'];

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(VERSION);
  await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  if ((await caches.keys()).some(k => OLD.includes(k))) await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const keys = await caches.keys();
  for (const k of keys) if (k.startsWith('homework-') && k !== VERSION) await caches.delete(k);
  await self.clients.claim();
  if (keys.some(k => OLD.includes(k))) for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
})()));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
