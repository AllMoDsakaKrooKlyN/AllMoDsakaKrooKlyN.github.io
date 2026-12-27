// Written by build.py. Keeps one complete copy of the game on the phone, and replaces it as a whole, so files from two versions never mix.
// A copy that has an owner of its own can also run a newer version from the page named in its settings.js (updates).
// That version is downloaded completely and checked file by file before it is used. If that page disappears, the saved version stays.
// If a version doesn't start, this one takes over again. Owners never need to change this file.
const FILES = {
 "app.js": "4527fe3814c59e56",
 "apple-touch-icon.png": "da6f78057b517169",
 "barrel.webp": "aaa356941a647494",
 "chat.js": "b0ec3dafb9f048d7",
 "fight.mp3": "d59f8ab61e41d48f",
 "game.js": "1ae7811b825698ff",
 "ground.webp": "d842007d99b790c5",
 "icon-192.png": "3eae73eab4d5b47e",
 "icon-512.png": "68235f3f77748a49",
 "icon-mask.png": "68235f3f77748a49",
 "index.html": "eaf8e39c2da99bf5",
 "lib/addons/loaders/GLTFLoader.js": "67ac5551fdafa6e3",
 "lib/addons/utils/BufferGeometryUtils.js": "fda7e946b8e0b5ab",
 "lib/three.core.min.js": "61ba0df005b05991",
 "lib/three.module.min.js": "e2b5ee6bccd38fd6",
 "logo.webp": "5f197eae7a343f3a",
 "manifest.webmanifest": "8b135550bab50964",
 "menu.mp3": "1e55b3dd58f8afdc",
 "move.js": "4b6d9cb65897a61d",
 "nep.json": "2b665d7522a34407",
 "net.js": "2b197d81de501525",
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
 "share.js": "1b163bfa15dfb3d4",
 "sky.webp": "3dd741ee0af9671e",
 "static.json": "4d53027583251440",
 "stats.js": "080a718f16c9a677",
 "street.webp": "00830f193ecdb03a",
 "surf.json": "91466370333ea1fa",
 "tv.webp": "c5740ec91979c592",
 "vb.json": "103a4f5e85f9d4e3",
 "wave.webp": "deadacf8e8c71d26"
};
const N = 11, BUILD = '29e47aff73', NAME = 'cs-game-' + BUILD, FONTS = 'cs-fonts', KEEP = 'cs-keep', ROOT = new URL('./', self.location).href;
const BASE = { n: N, build: BUILD, files: FILES };
const OWN = f => f === 'settings.js' || f === 'sw.js' || f === 'update.json' || f === 'START-HERE.txt' || f.startsWith('handover/'); // belongs to this address, never comes from an update
const key = (f, h) => ROOT + f + '?h=' + h;
const hash = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)).slice(0, 8), x => x.toString(16).padStart(2, '0')).join('');
const within = (ms, p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Error('slow')), ms))]);

async function get(f, h, from = ROOT) {
  const same = await caches.match(key(f, h)); if (same) return same; // unchanged since the last version
  for (const cache of ['default', 'reload']) { // the browser may still hold an older file, so check what arrives
    const r = await fetch(from + f, { cache, credentials: from === ROOT ? 'same-origin' : 'omit' }); if (!r.ok) continue; const b = await r.arrayBuffer();
    if (await hash(b) === h) return new Response(b, { headers: { 'Content-Type': r.headers.get('Content-Type') || '', 'Content-Length': String(b.byteLength) } });
  }
  throw Error('not ready: ' + f); // the browser tries again at the next look
}

// ---------- which version is running ----------
// 'now': a newer version from the other page, once it has taken over. 'next': one that is waiting for the main menu. 'bad': one that didn't start.
const read = async k => { const r = await (await caches.open(KEEP)).match(ROOT + '~' + k); return r ? r.json() : null; };
const write = async (k, v) => { const c = await caches.open(KEEP); if (v) await c.put(ROOT + '~' + k, new Response(JSON.stringify(v))); else await c.delete(ROOT + '~' + k); };
let mem = null; const current = async () => mem ||= await read('now') || BASE;
async function setNow(v) { await write('now', v); mem = v || BASE; }
// Other games on this address have their own caches: only ever delete ours.
async function tidy() {
  const keep = [NAME, ...[await read('now'), await read('next')].filter(v => v?.build).map(v => 'cs-game-' + v.build)];
  for (const n of await caches.keys()) if (n.startsWith('cs-game-') && !keep.includes(n) && (await (await caches.open(n)).keys()).every(r => r.url.startsWith(ROOT))) await caches.delete(n);
}

self.addEventListener('install', e => e.waitUntil((async () => { const c = await caches.open(NAME); for (const f of Object.keys(FILES)) await c.put(key(f, FILES[f]), await get(f, FILES[f])); await settings().catch(() => { }); })()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of ['now', 'next']) { const v = await read(k); if (v && !(v.n > N)) await write(k, null); } mem = null; // the owner put up something at least as new
  await tidy(); await self.clients.claim();
})()));

// ---------- updates from the other page ----------
const clean = u => { try { const x = new URL(u); if (x.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(x.hostname)) return ''; const s = new URL('./', x).href; return s === ROOT ? '' : s; } catch { return ''; } };
let busy = null; const check = from => busy ||= look(clean(from)).catch(() => ({ state: 'unreachable' })).finally(() => { busy = null; });
async function look(from) {
  const now = await read('now'); if (now && now.from !== from) { await write('next', { base: true }); return { state: 'ready', n: N }; } // updates were turned off, or come from somewhere else now
  if (!from) { await write('next', null); return { state: 'off' }; }
  const j = await within(12000, fetch(from + 'update.json', { cache: 'no-store', credentials: 'omit' }).then(r => { if (!r.ok) throw Error('none'); return r.json(); }));
  if (j?.game !== 'channel-surfer' || j.format !== 1 || !Number.isInteger(j.n) || !/^[0-9a-f]{10}$/.test(j.build) || !j.files || typeof j.files !== 'object') return { state: 'unreachable' };
  const n = j.n, files = {}; for (const [f, h] of Object.entries(j.files)) { if (!/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(f) || !/^[0-9a-f]{16}$/.test(h)) return { state: 'failed', n }; if (!OWN(f)) files[f] = h; }
  if (!files['index.html'] || !files['game.js'] || Object.keys(files).length > 500) return { state: 'failed', n };
  if (n <= (await current()).n) { await write('next', null); return { state: 'same', n }; }
  const bad = await read('bad'); if (bad?.build === j.build && Date.now() - bad.at < 864e5) return { state: 'skipped', n };
  if ((await read('next'))?.build === j.build) return { state: 'ready', n };
  try { const c = await caches.open('cs-game-' + j.build); for (const f of Object.keys(files)) await c.put(key(f, files[f]), await get(f, files[f], from)); } catch { return { state: 'failed', n }; } // what did arrive is kept for the next try
  await write('next', { from, n, build: j.build, files, tries: 0, ok: false }); return { state: 'ready', n };
}
async function swap() {
  const v = await read('next'); if (!v) return; await setNow(v.base ? null : v); await write('next', null); await tidy();
  for (const c of await self.clients.matchAll()) c.postMessage({ cs: 'swapped' });
}
// Called each time the page opens. A newer version gets three tries to reach its main menu.
async function opening() {
  const v = await current(); if (v === BASE || v.ok) return;
  if (v.tries >= 3) { await write('bad', { build: v.build, at: Date.now() }); await setNow(null); return; }
  await setNow({ ...v, tries: v.tries + 1 });
}
self.addEventListener('message', e => {
  const d = e.data; if (d === 'go') { self.skipWaiting(); return; }
  if (d?.cs === 'check') e.waitUntil(check(d.from).then(r => e.ports[0]?.postMessage(r)));
  else if (d?.cs === 'swap') e.waitUntil(swap());
  else if (d?.cs === 'ok') e.waitUntil((async () => { const v = await current(); if (v !== BASE && v.n === d.n && !v.ok) await setNow({ ...v, ok: true }); })());
});

// ---------- handing out files ----------
// The owner can edit settings.js at any time, so it is always asked for fresh. The saved one is for when there is no connection.
async function settings() {
  const c = await caches.open(KEEP), at = ROOT + 'settings.js', old = await c.match(at);
  const fresh = (async () => { const r = await fetch(at, { cache: 'no-cache' }); if (!r.ok) throw Error('none'); const t = await r.text(); if (!t.includes('CS_SETTINGS')) throw Error('not ours'); const n = () => new Response(t, { headers: { 'Content-Type': 'text/javascript' } }); await c.put(at, n()); return n(); })();
  if (!old) return fresh; try { return await within(3000, fresh); } catch { return old; }
}
// Songs are asked for in pieces, and jumping to a spot in a song only works if a piece comes back.
async function part(r, range) {
  const m = /^bytes=(\d+)-(\d*)$/.exec(range || ''); if (!m) return r; const b = await r.blob(), a = +m[1], z = Math.min(m[2] ? +m[2] : Infinity, b.size - 1);
  if (a > z) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + b.size } });
  return new Response(b.slice(a, z + 1), { status: 206, headers: { 'Content-Type': r.headers.get('Content-Type'), 'Content-Length': String(z - a + 1), 'Content-Range': `bytes ${a}-${z}/${b.size}`, 'Accept-Ranges': 'bytes' } });
}
async function serve(q, f) {
  if (q.mode === 'navigate' && f === 'index.html') await opening();
  const v = await current(), h = Object.hasOwn(v.files, f) && v.files[f]; if (!h) return fetch(q);
  const hit = await caches.match(key(f, h), { cacheName: 'cs-game-' + v.build }); if (hit) return part(hit, q.headers.get('range'));
  if (v === BASE) return fetch(q);
  try { const r = await get(f, h, v.from); await (await caches.open('cs-game-' + v.build)).put(key(f, h), r.clone()); return part(r, q.headers.get('range')); } // the browser threw a saved file away
  catch { await setNow(null); const own = Object.hasOwn(FILES, f) && await caches.match(key(f, FILES[f])); return own || fetch(q); }
}
self.addEventListener('fetch', e => {
  const q = e.request; if (q.method !== 'GET') return; const u = new URL(q.url);
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) { e.respondWith((async () => { const c = await caches.open(FONTS), hit = await c.match(q.url); if (hit) return hit; const r = await fetch(q); if (r.ok) c.put(q.url, r.clone()); return r; })()); return; }
  const path = u.origin + u.pathname; if (!path.startsWith(ROOT) || u.searchParams.has('raw')) return; const f = path.slice(ROOT.length) || 'index.html';
  if (f === 'settings.js') e.respondWith(settings()); else if (!OWN(f)) e.respondWith(serve(q, f));
});
