// Service Worker: App-Dateien liegen vollständig auf dem Gerät. Nutzerdaten (IndexedDB) fasst er bei Updates nie an.
const V = '1.8.0-366182ac', CACHE = 'upgrade-' + V, FILES = ["./","cards-01.json","cards-02.json","cards-03.json","cards-04.json","cards-05.json","icon-192.png","icon-512.png","icon-maskable.png","manifest.webmanifest"], SUMS = {"cards-01.json":"e2ba4d00c707c43e","cards-02.json":"8eabe92b3391591e","cards-03.json":"30eb6ae406fe7a09","cards-04.json":"d0ba20bb33c3e4f8","cards-05.json":"83b6d9fc93ebbdcf"};
// Übernimmt eine neue Fassung nur, wenn alle Dateien zusammenpassen. Sonst bleibt die alte unverändert aktiv und die App nennt die fehlende Datei.
const sum = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 16);
async function grab(c, f) {
  const r = await fetch(new Request(f, { cache: 'reload' })); if (!r.ok) throw f; const b = await r.clone().arrayBuffer();
  if (f === './' ? !new TextDecoder().decode(b).includes(V) : SUMS[f] && await sum(b) !== SUMS[f]) throw f; await c.put(f, r);
}
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE); const res = await Promise.allSettled(FILES.map(f => grab(c, f))), bad = res.filter(r => r.status === 'rejected').map(r => r.reason); if (!bad.length) return;
  await caches.delete(CACHE); const miss = bad.filter(x => typeof x === 'string').map(x => x === './' ? 'index.html' : x);
  if (miss.length) for (const w of await self.clients.matchAll({ includeUncontrolled: true })) w.postMessage({ miss }); throw new Error('unvollständig: ' + miss);
})()));
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('upgrade-') && k !== CACHE) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (u.origin !== location.origin) return;
  if (e.request.method === 'POST' && u.pathname.endsWith('/share')) { e.respondWith(share(e.request)); return; }
  if (e.request.method !== 'GET') return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE); if (e.request.mode === 'navigate') { const p = await c.match('./'); if (p) return p; }
    return (await c.match(e.request, { ignoreSearch: true })) || fetch(e.request);
  })());
});
// Geteilter Text aus anderen Apps. Er landet direkt in der Datenbank und verlässt das Gerät nicht.
const base = () => self.registration.scope;
async function share(req) {
  try {
    const f = await req.formData(), txt = k => String(f.get(k) || '').trim(); let title = txt('title').slice(0, 300), text = txt('text').slice(0, 200000), url = txt('url'); const file = f.get('file');
    const put = v => new Promise((res, rej) => { const r = indexedDB.open('upgrade', 1); r.onupgradeneeded = () => { for (const [s, k] of [['kv'], ['clips', 'id'], ['packs', 'id'], ['snaps', 'id']]) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, k ? { keyPath: k } : undefined); }; r.onerror = () => rej(r.error); r.onsuccess = () => { const d = r.result, t = d.transaction('clips', 'readwrite'); t.objectStore('clips').put(v); t.oncomplete = () => { d.close(); res(); }; t.onerror = () => rej(t.error); }; });
    const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (file && file.size && /json/.test(file.type + file.name)) { await put({ id, title: file.name, text: await file.text(), url: '', at: Date.now(), file: true }); return Response.redirect(base() + '?file=1', 303); }
    if (file && file.size && !text) text = (await file.text()).slice(0, 200000);
    if (!/^https?:\/\//.test(url)) { const m = text.match(/https?:\/\/\S+/); url = m ? m[0].replace(/[)\].,]+$/, '') : ''; }
    if (title && text.startsWith(title) && text.length <= title.length + 2) text = title;
    if (title || text || url) await put({ id, title: title === text ? '' : title, text: text || url || title, url, at: Date.now() });
    return Response.redirect(base() + '?clip=1', 303);
  } catch { return Response.redirect(base(), 303); }
}
