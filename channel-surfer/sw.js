// Written by build.py. Keeps one complete copy of the game on the phone, and replaces it as a whole, so files from two versions never mix.
const FILES = {
 "app.js": "9bba4994f23c0a3d",
 "apple-touch-icon.png": "da6f78057b517169",
 "barrel.webp": "aaa356941a647494",
 "chat.js": "b0ec3dafb9f048d7",
 "fight.mp3": "d59f8ab61e41d48f",
 "game.js": "374dfb519dd66690",
 "ground.webp": "d842007d99b790c5",
 "icon-192.png": "3eae73eab4d5b47e",
 "icon-512.png": "68235f3f77748a49",
 "icon-mask.png": "68235f3f77748a49",
 "index.html": "dcd40950213c9774",
 "lib/addons/loaders/GLTFLoader.js": "67ac5551fdafa6e3",
 "lib/addons/utils/BufferGeometryUtils.js": "fda7e946b8e0b5ab",
 "lib/three.core.min.js": "61ba0df005b05991",
 "lib/three.module.min.js": "e2b5ee6bccd38fd6",
 "logo.webp": "5f197eae7a343f3a",
 "manifest.webmanifest": "8b135550bab50964",
 "menu.mp3": "1e55b3dd58f8afdc",
 "nep.json": "2b665d7522a34407",
 "net.js": "470a4e87f43b683d",
 "night.json": "dd65211e964aa3a8",
 "p-kid.webp": "3a3b5a1260c76a09",
 "p-nep.webp": "3eff8b3beae41ccb",
 "p-night.webp": "f5f781426439fa60",
 "p-red.webp": "ca61b69ce3b72196",
 "p-static.webp": "0eaa7a0d45747789",
 "p-surf.webp": "4405d3d607fdf1b3",
 "p-vb.webp": "58d195b74c817057",
 "props.webp": "24bbf96970431500",
 "red.json": "febcc9dba4a50982",
 "sky.webp": "3dd741ee0af9671e",
 "static.json": "4d53027583251440",
 "stats.js": "b8bc2588c571a7ee",
 "street.webp": "00830f193ecdb03a",
 "surf.json": "91466370333ea1fa",
 "tv.webp": "c5740ec91979c592",
 "vb.json": "103a4f5e85f9d4e3",
 "wave.webp": "deadacf8e8c71d26"
};
const NAME = 'cs-game-c9d24c06f7', FONTS = 'cs-fonts', ROOT = new URL('./', self.location).href;
const key = f => ROOT + f + '?h=' + FILES[f];
const hash = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)).slice(0, 8), x => x.toString(16).padStart(2, '0')).join('');

async function get(f) {
  const same = await caches.match(key(f)); if (same) return same; // unchanged since the last version
  for (const cache of ['default', 'reload']) { // the browser may still hold an older file, so check what arrives
    const r = await fetch(ROOT + f, { cache }); if (!r.ok) continue; const b = await r.arrayBuffer();
    if (await hash(b) === FILES[f]) return new Response(b, { headers: { 'Content-Type': r.headers.get('Content-Type') || '', 'Content-Length': String(b.byteLength) } });
  }
  throw Error('not ready: ' + f); // the browser tries again at the next look
}
self.addEventListener('install', e => e.waitUntil((async () => { const c = await caches.open(NAME); for (const f of Object.keys(FILES)) await c.put(key(f), await get(f)); })()));
// Other games on this address have their own caches: only ever delete ours.
self.addEventListener('activate', e => e.waitUntil((async () => { for (const n of await caches.keys()) if (n.startsWith('cs-game-') && n !== NAME) await caches.delete(n); await self.clients.claim(); })()));
self.addEventListener('message', e => { if (e.data === 'go') self.skipWaiting(); });

// Songs are asked for in pieces, and jumping to a spot in a song only works if a piece comes back.
async function part(r, range) {
  const m = /^bytes=(\d+)-(\d*)$/.exec(range || ''); if (!m) return r; const b = await r.blob(), a = +m[1], z = Math.min(m[2] ? +m[2] : Infinity, b.size - 1);
  if (a > z) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + b.size } });
  return new Response(b.slice(a, z + 1), { status: 206, headers: { 'Content-Type': r.headers.get('Content-Type'), 'Content-Length': String(z - a + 1), 'Content-Range': `bytes ${a}-${z}/${b.size}`, 'Accept-Ranges': 'bytes' } });
}
self.addEventListener('fetch', e => {
  const q = e.request; if (q.method !== 'GET') return; const u = new URL(q.url);
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) { e.respondWith((async () => { const c = await caches.open(FONTS), hit = await c.match(q.url); if (hit) return hit; const r = await fetch(q); if (r.ok) c.put(q.url, r.clone()); return r; })()); return; }
  const path = u.origin + u.pathname; if (!path.startsWith(ROOT)) return; const f = path.slice(ROOT.length) || 'index.html'; if (!Object.hasOwn(FILES, f)) return;
  e.respondWith((async () => { const hit = await caches.match(key(f), { cacheName: NAME }); return hit ? part(hit, q.headers.get('range')) : fetch(q); })());
});
