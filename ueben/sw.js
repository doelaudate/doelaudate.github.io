// Stimmcoach – Offline-Ueben (nur /ueben/). Wird erst registriert, wenn jemand auf einer Uebe-Seite „⬇ Offline“ tippt.
// Grundsatz: immer zuerst das Netz (aktuelle Fassung); nur wenn das Netz fehlt, die gespeicherte Kopie.
const C = 'stimmcoach-offline';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Gespeicherte Aufnahme mit Teilbereich (Range) ausliefern – Audio-Elemente fragen stueckweise an
async function audioFromCache(req) {
  const hit = await (await caches.open(C)).match(req.url);
  if (!hit) return Response.error();
  const buf = await hit.arrayBuffer(), total = buf.byteLength;
  const type = hit.headers.get('Content-Type') || 'audio/mpeg';
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  if (!m) return new Response(buf, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(total), 'Accept-Ranges': 'bytes' } });
  let s = m[1] ? +m[1] : 0, e = m[2] ? +m[2] : total - 1;
  if (!m[1] && m[2]) { s = Math.max(0, total - +m[2]); e = total - 1; }
  e = Math.min(e, total - 1);
  if (s > e) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + total } });
  return new Response(buf.slice(s, e + 1), { status: 206, headers: { 'Content-Type': type, 'Content-Length': String(e - s + 1), 'Content-Range': `bytes ${s}-${e}/${total}`, 'Accept-Ranges': 'bytes' } });
}

self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  let u; try { u = new URL(req.url); } catch (_) { return; }
  const offline = self.navigator && self.navigator.onLine === false;

  // Uebe-Seite: Netz zuerst (gespeicherte Kopie dabei auffrischen), ohne Netz die Kopie
  if (req.mode === 'navigate') {
    ev.respondWith((async () => {
      const cache = await caches.open(C);
      const cached = await cache.match(req, { ignoreSearch: true });
      if (offline && cached) return cached;
      try {
        const net = fetch(req);
        const res = cached ? await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('langsam')), 8000))]) : await net;
        if (cached && res && res.ok && res.type === 'basic') cache.put(u.origin + u.pathname, res.clone());
        return res;
      } catch (e) {
        if (cached) return cached;
        return new Response('<!DOCTYPE html><html lang="de"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ohne Internet</title></head>'
          + '<body style="font-family:sans-serif;background:#0e0c0a;color:#f0e8d8;padding:2rem 1.3rem;line-height:1.5"><h2>📴 Kein Internet</h2>'
          + '<p>Dieses Lied ist auf diesem Gerät nicht offline gespeichert.</p><p>Tipp: Mit Internet die Übe-Seite öffnen und oben auf <b>„⬇ Offline“</b> tippen – dann geht sie auch ohne Netz.</p>'
          + '<p><a href="javascript:history.back()" style="color:#e8a060">← zurück</a></p></body></html>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }
  // Notenzeichner (abcjs) und Anmelde-Skripte: fest versioniert -> gespeicherte Kopie zuerst
  if (u.hostname === 'cdnjs.cloudflare.com' || u.hostname === 'www.gstatic.com') {
    ev.respondWith(caches.open(C).then(c => c.match(req.url)).then(hit => hit || fetch(req)));
    return;
  }
  // Aufnahmen (eigene MP3 und Mitglieder-Aufnahmen im Firebase-Speicher): Netz zuerst, ohne Netz die gespeicherte
  if (/\.mp3$/i.test(u.pathname) || u.hostname === 'firebasestorage.googleapis.com') {
    if (offline) { ev.respondWith(audioFromCache(req)); return; }
    ev.respondWith(fetch(req).catch(() => audioFromCache(req)));
  }
});
