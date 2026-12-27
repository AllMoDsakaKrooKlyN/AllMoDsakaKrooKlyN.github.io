// The installable app: the Download button, the install steps, and updates that arrive by themselves.
// itch.io runs the game inside a frame, where nothing can be installed, so there the button opens HOME in a real tab.
// HOME comes from settings.js. Left empty there, it is the address this copy is opened at.
const S = globalThis.CS_SETTINGS || {}, framed = self !== top;
export const HOME = S.home || (framed ? '' : new URL('./', location.href).href);

// ---------- links that people send each other ----------
// HOME?join=ABCD opens the game on picking a fighter, then joins match ABCD. It stays in the address until it's used, so a refresh doesn't lose it.
const asked = (new URLSearchParams(location.search).get('join') || '').trim().toUpperCase();
export const invite = !window.claude && /^[A-Z]{4}$/.test(asked) ? asked : '';
export const inviteDone = () => { if (new URLSearchParams(location.search).has('join')) try { history.replaceState(history.state, '', location.pathname); } catch { } };
export const link = code => { if (!HOME) return ''; if (!code) return HOME; const u = new URL(HOME); u.searchParams.set('join', code); return u.href; };

const UA = navigator.userAgent, $ = id => document.getElementById(id);
const android = /Android/i.test(UA) && !window.claude;
const apple = !window.claude && (/iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1)); // newer iPads say they are Macs
export const home = !framed && !window.claude && (location.href.startsWith(HOME) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)); // this copy is the one people install
export const installed = home && matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || home && navigator.standalone === true;

// ---------- the Download button and the install screen ----------
const inApp = /; wv\)|FBAN|FBAV|Instagram|TikTok|musical_ly|Snapchat/i.test(UA); // a browser inside another app can't install anything
function steps() {
  if (apple && inApp) return ['This page is open inside another app. Open its menu and choose <b>Open in Safari</b> or <b>Open in browser</b>.', 'Then tap <b>Download app</b> on the main menu.'];
  if (apple) return ['Tap <b>Share</b>, the square with an arrow. If you don\'t see it, tap the <b>three dots</b> first.', 'Scroll down and tap <b>Add to Home Screen</b>.', 'If you see <b>Open as Web App</b>, leave it on. Tap <b>Add</b>.'];
  if (inApp) return ['Tap <b>Open in Chrome</b> below.', 'Then follow the steps you see there.'];
  if (/SamsungBrowser/i.test(UA)) return ['Tap the <b>three lines</b> at the bottom of your browser.', 'Tap <b>Add to</b>, then <b>Home screen</b>.', 'Tap <b>Add</b> or <b>Install</b>.'];
  return ['Tap the <b>three dots</b> at the corner of your browser.', 'Tap <b>Add to Home screen</b> or <b>Install app</b>.', 'Tap <b>Install</b>.'];
}
function paint(done) {
  const ask = window.csInstall;
  $('gIn').hidden = !ask || done; $('gOl').hidden = !!ask || done; $('gCh').hidden = !inApp || apple || done;
  $('gM').textContent = done ? 'Channel Surfer is installing. In a moment, open it from the icon on your phone.' : ask ? 'Free. It goes on your phone like any other app and updates by itself.' : 'Free, and it updates by itself. Here is how to add it:';
}
export function start({ show, back }) {
  if ((android || apple) && !installed && HOME) {
    const a = $('bApp'); a.hidden = false; a.href = home ? '?get=1' : HOME + '?get=1';
    if (home) { a.removeAttribute('target'); a.addEventListener('click', e => { e.preventDefault(); show('get'); }); }
  }
  if (!home) return;
  $('gOl').innerHTML = steps().map(s => '<li>' + s + '</li>').join(''); paint();
  $('gCh').href = 'intent://' + (HOME + '?get=1').slice(8) + '#Intent;scheme=https;package=com.android.chrome;end';
  addEventListener('cs-install', () => paint()); addEventListener('appinstalled', () => { window.csInstall = null; paint(true); });
  $('gIn').addEventListener('click', async () => { const p = window.csInstall; if (!p) return; window.csInstall = null; try { p.prompt(); const r = await p.userChoice; paint(r.outcome === 'accepted'); } catch { paint(); } });
  $('bGetX').addEventListener('click', () => show('title'));
  if ((android || apple) && !installed && new URLSearchParams(location.search).has('get')) show('get');
  if (location.search) try { history.replaceState(null, '', location.pathname + (invite ? '?join=' + invite : '')); } catch { } // a refresh shouldn't reopen the install screen
  if (installed && android) guard(back); // an iPhone has no Back button, and this would switch on its edge swipe, right under the stick
}
// In the app, the phone's Back closes a screen or opens the fight menu. Only Back on the main menu leaves.
function guard(back) {
  let armed = false; const arm = () => { if (!armed) { armed = true; history.pushState({ cs: 1 }, ''); } };
  addEventListener('pointerup', arm); addEventListener('popstate', () => { armed = false; back(); });
}

// ---------- updates ----------
// The phone keeps one complete copy of the game (sw.js). Each time the game opens, comes back into view, or has been open a while,
// it looks for a newer one, downloads only the files that changed, and switches over on the main menu, never during a fight.
// A copy that belongs to someone else also asks the page named in settings.js (updates) for newer versions; sw.js downloads and checks them.
let reg = null, due = false, next = false, looked = 0, free = () => false;
const ask = (m, ms) => new Promise(r => { const w = navigator.serviceWorker?.controller; if (!w) return r(null); const c = new MessageChannel(); c.port1.onmessage = e => r(e.data); setTimeout(() => r(null), ms); w.postMessage(m, [c.port2]); });
export const version = () => +(/\d+/.exec($('ver').dataset.v || $('ver').textContent) || [0])[0];
export const source = S.updates || '';
// { state: 'off' | 'same' | 'ready' | 'unreachable' | 'failed' | 'skipped', n }: n is the newest version the other page has
export async function check() { const r = await ask({ cs: 'check', from: source }, 600000); if (r?.state === 'ready') next = true; return r; }
const look = () => { if (!reg || document.hidden || Date.now() - looked < 60000) return; looked = Date.now(); reg.update().catch(() => { }); check(); };
function apply() {
  if (due) { if (free()) { due = false; location.reload(); } return; }
  if (next && free()) { next = false; $('ver').textContent = 'Updating…'; navigator.serviceWorker.controller?.postMessage({ cs: 'swap' }); return; }
  if (reg?.waiting && navigator.serviceWorker.controller && free()) { $('ver').textContent = 'Updating…'; reg.waiting.postMessage('go'); }
}
export async function updates(idle) {
  if (!(home || source) || window.claude || !('serviceWorker' in navigator)) return; free = idle; const sw = navigator.serviceWorker; let had = !!sw.controller;
  sw.addEventListener('controllerchange', () => { if (had) { due = true; apply(); } else check(); had = true; }); // the first copy ever saved isn't an update
  sw.addEventListener('message', e => { if (e.data?.cs === 'swapped') { due = true; apply(); } });
  try { reg = await sw.register('sw.js', { updateViaCache: 'none' }); looked = Date.now(); } catch { return; }
  $('ver').dataset.v = version(); if (had) { reg.update().catch(() => { }); check(); }
  document.addEventListener('visibilitychange', look); addEventListener('online', look); setInterval(look, 600000); setInterval(apply, 1000);
}
// The game reached its main menu, so sw.js keeps this version. One that never gets this far is dropped after a few tries.
export const started = () => { if (hasCopy()) navigator.serviceWorker.controller.postMessage({ cs: 'ok', n: version() }); };
export const hasCopy = () => { try { return !!navigator.serviceWorker?.controller; } catch { return false; } }; // some frames forbid even looking
export const oldText = () => 'The other player has a newer version of the game. ' + (home ? 'Go back to the main menu and give it a minute to update.' : 'Refresh this page to update.');
export const hash = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)).slice(0, 8), x => x.toString(16).padStart(2, '0')).join('');
