// Coral 2000 · Service worker per fer servir l'aplicació sense connexió.
// - Pàgina, llistes i dades: primer la xarxa; si no n'hi ha, la còpia guardada.
// - Lletres, àudios i vídeos: si s'han descarregat al mòbil, es fan servir des d'aquí.
const APP = 'coral-app-v1';   // versió del service worker: 2
const FITX = 'coral-fitxers';
const MEDIA = /\.(pdf|mp3|m4a|aac|wav|ogg|oga|opus|webm|mp4|mov|m4v)$/i;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

const senseQuery = u => { const x = new URL(u); x.search = ''; x.hash = ''; return x.href; };

async function ambRang(resp, req) {
  const range = req.headers.get('range');
  if (!range) return resp;
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  const blob = await resp.blob(), size = blob.size;
  let ini = m && m[1] ? +m[1] : 0, fi = m && m[2] ? +m[2] : size - 1;
  if (m && !m[1] && m[2]) { ini = Math.max(0, size - +m[2]); fi = size - 1; }
  fi = Math.min(fi, size - 1);
  if (ini >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(blob.slice(ini, fi + 1), { status: 206, statusText: 'Partial Content', headers: {
    'Content-Type': resp.headers.get('Content-Type') || 'application/octet-stream',
    'Content-Range': `bytes ${ini}-${fi}/${size}`, 'Content-Length': String(fi - ini + 1), 'Accept-Ranges': 'bytes' } });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Biblioteca del visor de PDF (cdnjs): guardada la primera vegada
  if (url.hostname === 'cdnjs.cloudflare.com' && url.pathname.includes('/pdf.js/')) {
    e.respondWith(caches.open(APP).then(async c => (await c.match(req.url)) || fetch(req).then(r => { if (r.ok) c.put(req.url, r.clone()); return r; })));
    return;
  }
  if (url.origin !== location.origin) return;
  // Fitxers de lletres, àudios i vídeos
  if (MEDIA.test(decodeURIComponent(url.pathname))) {
    e.respondWith((async () => {
      const c = await caches.open(FITX);
      // 1) La mateixa versió del fitxer, si està descarregada al mòbil
      const hit = await c.match(req.url, { ignoreVary: true });
      if (hit) return ambRang(hit, req);
      // 2) Si no, la versió nova de la xarxa
      try { return await fetch(req); }
      catch (err) {
        // 3) Sense connexió: qualsevol versió guardada d'aquest fitxer (millor una d'antiga que res)
        const old = await c.match(senseQuery(req.url), { ignoreSearch: true, ignoreVary: true });
        if (old) return ambRang(old, req);
        throw err;
      }
    })());
    return;
  }
  // Pàgina, fitxers.json, dades, textos d'enllaços, icones: primer la xarxa
  e.respondWith((async () => {
    const clau = req.mode === 'navigate' ? senseQuery(new URL('./', location.href).href) : senseQuery(req.url);
    try {
      const r = await fetch(req);
      if (r.ok && r.type === 'basic') { const c = await caches.open(APP); c.put(clau, r.clone()); }
      return r;
    } catch (err) {
      const c = await caches.open(APP);
      const hit = (await c.match(clau)) || (req.mode === 'navigate' && (await c.match(senseQuery(new URL('index.html', location.href).href))));
      if (hit) return hit;
      throw err;
    }
  })());
});
