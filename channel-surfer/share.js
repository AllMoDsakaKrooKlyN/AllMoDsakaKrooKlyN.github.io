// The share pop-up: the share icon on the main menu, and "Invite a friend" beside a match code.
// It opens the phone's own share sheet (texts, Messenger, Discord...) over the game. Only the phone knows which apps are on it, so the game can't list them itself.
// The pop-up stays underneath with the link and a Copy button, for computers and for frames that forbid the sheet.
import * as APP from './app.js';

const $ = id => document.getElementById(id);
const touch = matchMedia('(pointer: coarse)').matches, policy = document.permissionsPolicy || document.featurePolicy;
let can = typeof navigator.share === 'function' && !(policy?.features?.().includes('web-share') && !policy.allowsFeature('web-share')); // a frame can forbid it
let data = null;

export const isOpen = () => $('share').classList.contains('on');
export function close() { $('share').classList.remove('on'); }
// code: the match to join, or '' for the game itself. Call it straight from a tap: phones only open the sheet then.
export function open(code = '') {
  const url = APP.link(code);
  data = { title: 'Channel Surfer', text: code ? 'Fight me in Channel Surfer! Match code: ' + code : 'Play Channel Surfer, a free 3D street fighting game.' };
  if (url) data.url = url; else data.text += '. Open the game, tap Lobby and enter the code.'; // a copy inside a frame that doesn't know its own page
  $('shT').textContent = code ? 'Invite a friend' : 'Share the game';
  $('shP').textContent = !code ? 'Anyone with this link can play.' : url ? 'The link takes your friend straight to picking a fighter, then into your match.' : 'Send this to your friend.';
  $('shC').textContent = code; $('shC').hidden = !code; $('shL').value = url || data.text; $('shY').textContent = url ? 'Copy link' : 'Copy message';
  $('shM').textContent = ''; $('shS').hidden = !can; $('share').classList.add('on');
  if (can && touch) send();
}
async function send() {
  $('shM').textContent = '';
  try { await navigator.share(data); close(); }
  catch (e) { if (e?.name === 'AbortError' || e?.name === 'InvalidStateError') return; can = false; $('shS').hidden = true; $('shM').textContent = 'Sending to apps isn\'t available here. Copy it instead.'; } // AbortError: they closed the sheet
}
async function copy() {
  const box = $('shL'); let ok = false;
  try { await navigator.clipboard.writeText(box.value); ok = true; } catch { box.focus(); box.select(); box.setSelectionRange(0, box.value.length); try { ok = document.execCommand('copy'); } catch { } }
  $('shM').textContent = ok ? 'Copied. Paste it anywhere.' : 'Copying is blocked here. Press and hold the box above to copy it.';
}
$('shS').addEventListener('click', send); $('shY').addEventListener('click', copy); $('shX').addEventListener('click', close);
$('shL').addEventListener('focus', () => $('shL').select());
$('share').addEventListener('click', e => { if (e.target === $('share')) close(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) close(); });
