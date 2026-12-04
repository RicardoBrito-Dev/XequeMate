/* Service worker mínimo: deixa o app instalável. Não guarda nada em cache (o app sempre abre atualizado). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
