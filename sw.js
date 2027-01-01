// Service Worker: App-Dateien liegen vollständig auf dem Gerät. Nutzerdaten (IndexedDB) fasst er bei Updates nie an.
const V = '1.10.0-53efe5ff', CACHE = 'upgrade-' + V, FILES = ["./","badge.png","cards-01.json","cards-02.json","cards-03.json","cards-04.json","cards-05.json","cards-06.json","icon-192.png","icon-512.png","icon-maskable.png","manifest.webmanifest"], SUMS = {"cards-01.json":"be4e8a7f89cca67c","cards-02.json":"ac1cb52687dab165","cards-03.json":"19eed2fd671e0bf9","cards-04.json":"3cccb28b5c5ca437","cards-05.json":"9644b0af979760da","cards-06.json":"15cb0e689430a3f1"};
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
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); if (e.data === 'knock') e.waitUntil(knock(true)); });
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
const open = () => new Promise((res, rej) => { const r = indexedDB.open('upgrade', 1); r.onupgradeneeded = () => { for (const [s, k] of [['kv'], ['clips', 'id'], ['packs', 'id'], ['snaps', 'id']]) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, k ? { keyPath: k } : undefined); }; r.onerror = () => rej(r.error); r.onsuccess = () => res(r.result); });
// fn bekommt den Speicherbereich und gibt Anfragen zurück, das Ergebnis ist die Liste ihrer Antworten
const store = async (name, mode, fn) => { const d = await open(); try { return await new Promise((res, rej) => { const t = d.transaction(name, mode), q = fn(t.objectStore(name)); t.oncomplete = () => res(q.map(x => x.result)); t.onerror = t.onabort = () => rej(t.error); }); } finally { d.close(); } };
async function share(req) {
  try {
    const f = await req.formData(), txt = k => String(f.get(k) || '').trim(); let title = txt('title').slice(0, 300), text = txt('text').slice(0, 200000), url = txt('url'); const file = f.get('file');
    const put = v => store('clips', 'readwrite', o => [o.put(v)]);
    const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (file && file.size && /json/.test(file.type + file.name)) { await put({ id, title: file.name, text: await file.text(), url: '', at: Date.now(), file: true }); return Response.redirect(base() + '?file=1', 303); }
    if (file && file.size && !text) text = (await file.text()).slice(0, 200000);
    if (!/^https?:\/\//.test(url)) { const m = text.match(/https?:\/\/\S+/); url = m ? m[0].replace(/[)\].,]+$/, '') : ''; }
    if (title && text.startsWith(title) && text.length <= title.length + 2) text = title;
    if (title || text || url) await put({ id, title: title === text ? '' : title, text: text || url || title, url, at: Date.now() });
    return Response.redirect(base() + '?clip=1', 303);
  } catch { return Response.redirect(base(), 303); }
}
// Mitteilung am Abend: Das Signal von außen ist leer, der Text entsteht hier aus dem Stand auf dem Gerät.
self.addEventListener('push', e => e.waitUntil(knock()));
async function knock(probe) {
  let k = []; try { k = await store('kv', 'readonly', o => ['settings', 'round', 'meta'].map(x => o.get(x))); if (!probe) await store('kv', 'readwrite', o => [o.put({ at: Date.now() }, 'knock')]); } catch { }
  // Wer gerade liest, braucht keinen Hinweis
  if (!probe && (await self.clients.matchAll({ type: 'window' })).some(c => c.visibilityState === 'visible')) return;
  const [set, round, meta] = k, de = set?.lang === 'de', n = set?.count || 7, d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const now = round?.day === day ? round : null, read = now?.read?.length || 0, left = Math.max(1, n - read), done = !!now?.done, first = now ? '' : meta?.next?.[de ? 'de' : 'en'];
  const title = done ? (de ? 'Noch ein Upgrade?' : 'One more upgrade?') : de ? 'Lust auf ein Upgrade?' : 'Fancy an upgrade?';
  const body = done ? (de ? 'Das Blatt von heute hängt schon.' : 'Today’s leaf is already on.') : read ? (de ? `Noch ${left === 1 ? 'eine Karte' : left + ' Karten'} bis zum Blatt von heute.` : `${left === 1 ? 'One more card' : left + ' more cards'} until today’s leaf.`)
    : first ? (de ? 'Heute zum Beispiel: ' : 'Tonight, for example: ') + first + (/[.!?]$/.test(first) ? '' : '.') : de ? `${n} Karten, etwa ${Math.max(1, Math.round(n * .7))} Minuten.` : `${n} cards, about ${Math.max(1, Math.round(n * .7))} minutes.`;
  await self.registration.showNotification(title, { body, tag: 'upgrade', renotify: !done, silent: done, lang: de ? 'de' : 'en', icon: 'icon-192.png', badge: 'badge.png', actions: [{ action: 'go', title: de ? 'Ja, los' : 'Yes, go' }, { action: 'no', title: de ? 'Heute nicht' : 'Not today' }] });
}
self.addEventListener('notificationclick', e => { e.notification.close(); if (e.action === 'no') return; e.waitUntil((async () => { const w = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0]; return w ? w.focus().catch(() => self.clients.openWindow(base())) : self.clients.openWindow(base()); })()); });
