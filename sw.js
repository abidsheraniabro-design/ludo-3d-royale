const CACHE_NAME = 'ludo-royale-2d-v13';
const ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/constants.js',
  './js/events.js',
  './js/engine.js',
  './js/dice.js',
  './js/ai.js',
  './js/audio.js',
  './js/board2d.js',
  './js/ui.js',
  './js/main.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './assets/dice-roll.mp3',
  './assets/six-roll.mp3',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
