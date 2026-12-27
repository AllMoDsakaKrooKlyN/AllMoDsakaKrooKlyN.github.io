// The "Transfer this game" screen: the whole game as one zip, the steps for the new owner, and a button that looks for updates.
// The password is checked in Supabase, never here. It only opens this screen: anyone technical can already copy a web game's files.
import * as COUNT from './stats.js';
import * as APP from './app.js';

const $ = id => document.getElementById(id), S = globalThis.CS_SETTINGS || {};
const raw = f => fetch(f + '?raw=1', { cache: 'no-cache' }).then(r => { if (!r.ok) throw Error(f); return r; }); // raw: this address's own files, not an update saved by sw.js
const host = u => { try { return new URL(u).host; } catch { return u; } };

// ---------- the zip ----------
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
function zip(files) { // [[name, bytes]], stored without squeezing: pictures and songs are already small
  const out = [], list = [], now = new Date(), day = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate(), time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1; let at = 0, dir = 0;
  for (const [name, b] of files) {
    const n = new TextEncoder().encode(name), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46)), sum = crc(b);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(10, time, true); h.setUint16(12, day, true); h.setUint32(14, sum, true); h.setUint32(18, b.length, true); h.setUint32(22, b.length, true); h.setUint16(26, n.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(12, time, true); c.setUint16(14, day, true); c.setUint32(16, sum, true); c.setUint32(20, b.length, true); c.setUint32(24, b.length, true); c.setUint16(28, n.length, true); c.setUint32(42, at, true);
    out.push(h, n, b); list.push(c, n); at += 30 + n.length + b.length; dir += 46 + n.length;
  }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, dir, true); e.setUint32(16, at, true);
  return new Blob([...out, ...list, e], { type: 'application/zip' });
}
const quote = v => "'" + String(v || '').replace(/[\\'\n\r]/g, '') + "'";
const settingsFor = () => `// Your copy's own settings. Game updates never touch this file.
// Everything here is public. Never put a password, or a key marked "secret" or "service_role", in it.
self.CS_SETTINGS = {
  // Your own website address for the game, if you have one, like 'https://example.com/game/'.
  // The Download app button and shared links send people there. Leave '' if the game is only on itch.io.
  home: '',
  // The page your copy checks for newer versions. Make it '' to turn updates off.
  // While it is on, whatever is published there also runs in your copy.
  updates: ${quote(S.updates || S.home)},
  // Online play and the player count. These stay the same when the Supabase project moves to you.
  supabaseUrl: ${quote(S.supabaseUrl)},
  supabaseKey: ${quote(S.supabaseKey)}
};
`;
export async function pack(tell = () => { }) {
  const list = await (await raw('update.json')).json(), names = Object.keys(list.files), out = []; let done = 0;
  for (const f of [...names, ...list.extra, 'sw.js', 'update.json']) {
    const b = new Uint8Array(await (await raw(f)).arrayBuffer());
    if (list.files[f] && await APP.hash(b) !== list.files[f]) throw Error('changed: ' + f);
    out.push([f, b]); if (f === 'handover/START-HERE.txt') out.push(['START-HERE.txt', b]); tell(++done / (names.length + list.extra.length + 2));
  }
  out.push(['settings.js', new TextEncoder().encode(settingsFor())]); return zip(out);
}

// ---------- the screen ----------
let sql = '';
export function reset() {
  $('mvF').hidden = false; $('mvIn').hidden = $('mvT').hidden = true; $('mvP').value = ''; $('mvM').textContent = 'For the game\'s new owner. Type the transfer password.';
  for (const i of ['mvZm', 'mvCm', 'mvKm']) $(i).textContent = '';
}
function open() {
  $('mvF').hidden = true; $('mvIn').hidden = false; $('mvM').textContent = 'Do these in order. Tick each one when it\'s done.';
  $('mvU').textContent = 'This copy is version ' + APP.version() + '. ' + (APP.source ? 'It looks for new versions at ' + host(APP.source) + ' by itself, and this button looks right now.' : S.home && location.href.startsWith(S.home) ? 'This is the page other copies get their updates from.' : 'Automatic updates are off in this copy.');
  $('mvK').hidden = !APP.source; raw('handover/setup.sql').then(r => r.text()).then(t => { sql = t; }).catch(() => { });
}
$('mvF').addEventListener('submit', async e => {
  e.preventDefault(); const c = $('mvP').value.toUpperCase().replace(/[^A-Z0-9]/g, ''), m = $('mvM'); if (c.length !== 12) { m.textContent = 'The transfer password has 12 letters and numbers.'; return; }
  $('mvP').blur(); $('mvGo').disabled = true; m.textContent = 'Checking…'; const r = await COUNT.transfer(c); $('mvGo').disabled = false; if (!$('move').classList.contains('on')) return;
  if (r === 'ok') open(); else m.textContent = { code: 'Wrong password.', wait: 'Too many tries. Wait a few minutes and try again.', none: 'The transfer password hasn\'t been set up yet.', down: 'The password can\'t be checked right now. Try again in a minute.' }[r];
});
const ticks = () => { try { return JSON.parse(localStorage.getItem('cs-move')) || {}; } catch { return {}; } };
document.querySelectorAll('#mvIn [data-s]').forEach(b => { b.checked = !!ticks()[b.dataset.s]; b.addEventListener('change', () => { try { localStorage.setItem('cs-move', JSON.stringify({ ...ticks(), [b.dataset.s]: b.checked })); } catch { } }); });
$('mvZ').addEventListener('click', async () => {
  const b = $('mvZ'), m = $('mvZm'); b.disabled = true;
  try { const z = await pack(p => { m.textContent = 'Packing the game… ' + Math.round(p * 100) + '%'; }), a = document.createElement('a'); a.href = URL.createObjectURL(z); a.download = 'Channel_Surfer.zip'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); m.textContent = 'Done. Look for Channel_Surfer.zip in your downloads. START-HERE.txt inside has these steps too.'; }
  catch (e) { console.error(e); m.textContent = 'The download didn\'t finish. Check your internet and try again.'; }
  b.disabled = false;
});
$('mvC').addEventListener('click', async () => {
  const m = $('mvCm'), t = $('mvT'); if (!sql) try { sql = await (await raw('handover/setup.sql')).text(); } catch { m.textContent = 'The code didn\'t load. Check your internet and try again.'; return; }
  try { await navigator.clipboard.writeText(sql); m.textContent = 'Copied. Paste it into the SQL page.'; } catch { t.value = sql; t.hidden = false; t.focus(); t.select(); m.textContent = 'Copy everything in this box.'; }
});
$('mvK').addEventListener('click', async () => {
  const b = $('mvK'), m = $('mvKm'), at = host(APP.source); b.disabled = true; m.textContent = 'Checking ' + at + '…'; const r = await APP.check(); b.disabled = false;
  m.textContent = { same: 'You have the newest version.', ready: 'Version ' + r?.n + ' is ready. Go back to the main menu and it switches over by itself.', skipped: 'Version ' + r?.n + ' didn\'t start properly here, so this copy went back to one that works. It tries again tomorrow.', failed: 'Version ' + r?.n + ' is out, but it didn\'t download completely. Your copy still works. Try again in a minute.', unreachable: at + ' can\'t be reached right now, or has no updates to offer yet. Your copy still works.' }[r?.state] || 'This browser hasn\'t saved the game yet, so it can\'t update here. Refresh the page and try again.';
});
