// The installable app: the Download button, the install steps, and updates that arrive by themselves.
// itch.io runs the game inside a frame, where nothing can be installed, so there the button opens HOME in a real tab.
export const HOME = 'https://allmodsakakrooklyn.github.io/channel-surfer/';

const UA = navigator.userAgent, $ = id => document.getElementById(id);
const android = /Android/i.test(UA) && !window.claude;
const apple = !window.claude && (/iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1)); // newer iPads say they are Macs
export const home = self === top && !window.claude && (location.href.startsWith(HOME) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)); // this copy is the one people install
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
  if ((android || apple) && !installed) {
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
  if (location.search) try { history.replaceState(null, '', location.pathname); } catch { } // a refresh shouldn't reopen the install screen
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
let reg = null, due = false, looked = 0, free = () => false;
const look = () => { if (!reg || document.hidden || Date.now() - looked < 60000) return; looked = Date.now(); reg.update().catch(() => { }); };
function apply() {
  if (due) { if (free()) { due = false; location.reload(); } return; }
  if (reg?.waiting && navigator.serviceWorker.controller && free()) { $('ver').textContent = 'Updating…'; reg.waiting.postMessage('go'); }
}
export async function updates(idle) {
  if (!home || !('serviceWorker' in navigator)) return; free = idle; const sw = navigator.serviceWorker; let had = !!sw.controller;
  sw.addEventListener('controllerchange', () => { if (had) { due = true; apply(); } had = true; }); // the first copy ever saved isn't an update
  try { reg = await sw.register('sw.js', { updateViaCache: 'none' }); looked = Date.now(); } catch { return; }
  document.addEventListener('visibilitychange', look); addEventListener('online', look); setInterval(look, 600000); setInterval(apply, 1000);
}
export const hasCopy = () => !!navigator.serviceWorker?.controller;
export const oldText = () => 'The other player has a newer version of the game. ' + (home ? 'Go back to the main menu and give it a minute to update.' : 'Refresh this page to update.');
