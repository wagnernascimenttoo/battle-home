// Service worker: cache do app (offline após a primeira visita). WebSocket não passa por aqui.
const CACHE = 'bh-v4';
const CORE = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon.svg'];
// A IA (19 MB) entra no cache no primeiro uso: baixá-la aqui disputava rede e processador
// com a primeira partida solo, que nem usa a IA.
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname === '/ws') return;
  // rede primeiro para HTML (pega versões novas), cache primeiro para o resto
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/index.html')));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
    // página HTML no lugar de um arquivo = resposta errada do servidor: usar, mas nunca guardar
    if (res.ok && !res.headers.get('content-type')?.startsWith('text/html')) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  })));
});
