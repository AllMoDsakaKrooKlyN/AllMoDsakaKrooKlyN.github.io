// Player count. The game only reports "someone opened it" and "a fight started", with a random id kept in this browser.
// The password is checked on the server, never here. If the service can't be reached, the game carries on without it.
import { SERVICE, ready } from './net.js';

const on = () => ready() && !window.claude && !navigator.webdriver; // Claude pages can't reach the service; automated tests don't count
const call = (name, body, ms = 8000) => fetch(SERVICE.url + '/rest/v1/rpc/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SERVICE.key }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(ms) });

let me = null;
function visitor() {
  if (me) return me; try { me = localStorage.getItem('cs-visitor'); } catch { } if (/^[0-9a-f-]{36}$/.test(me || '')) return me;
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128; const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  me = [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-'); try { localStorage.setItem('cs-visitor', me); } catch { } return me;
}
export const record = kind => { if (on()) try { call('record_event', { p_visitor: visitor(), p_kind: kind }).catch(() => { }); } catch { } };
export const available = () => ready() && !window.claude;

// 'ok' | 'code' | 'wait' | 'none' (not set up in Supabase yet) | 'down'
export async function transfer(code) {
  try { const r = await call('check_transfer', { p_code: code }), d = await r.json().catch(() => null); if (d?.error === 'wrong_code') return 'code'; if (d?.error === 'too_many_tries') return 'wait'; return r.ok && d?.ok === true ? 'ok' : r.status === 404 ? 'none' : 'down'; } catch { return 'down'; }
}
// { ok: numbers } or { bad: 'code' | 'wait' | 'down' }
export async function stats(code) {
  try { const r = await call('get_stats', { p_code: code }), d = await r.json().catch(() => null); if (d?.error === 'wrong_code') return { bad: 'code' }; if (d?.error === 'too_many_tries') return { bad: 'wait' }; return r.ok && d && Number.isFinite(d.visitors) ? { ok: d } : { bad: 'down' }; } catch { return { bad: 'down' }; }
}
