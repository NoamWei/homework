// Keeps a copy of the app so it opens offline. Homework files are not stored here.
// If you change any app file, change VERSION too, so installed copies update.
const VERSION = 'homework-60dc6640';
const FILES = ['./', 'app.js', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'index.html', 'manifest.webmanifest', 'style.css', 'vendor/fonts/FoxitDingbats.pfb', 'vendor/fonts/FoxitFixed.pfb', 'vendor/fonts/FoxitFixedBold.pfb', 'vendor/fonts/FoxitFixedBoldItalic.pfb', 'vendor/fonts/FoxitFixedItalic.pfb', 'vendor/fonts/FoxitSerif.pfb', 'vendor/fonts/FoxitSerifBold.pfb', 'vendor/fonts/FoxitSerifBoldItalic.pfb', 'vendor/fonts/FoxitSerifItalic.pfb', 'vendor/fonts/FoxitSymbol.pfb', 'vendor/fonts/LiberationSans-Bold.ttf', 'vendor/fonts/LiberationSans-BoldItalic.ttf', 'vendor/fonts/LiberationSans-Italic.ttf', 'vendor/fonts/LiberationSans-Regular.ttf', 'vendor/pdf.js', 'vendor/pdf.worker.js', 'zip.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('homework-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
