// Friend matches outside Claude. A Supabase Realtime channel introduces two phones that share a code,
// then they talk directly (WebRTC). If a direct link can't be made, the match doesn't start.
// The game only needs join(name) -> { presence(data), peers(), leave() }, so another service can replace this file.

// Both values are public and come from settings.js, which belongs to whoever runs this copy.
const S = globalThis.CS_SETTINGS || {};
export const SERVICE = { url: S.supabaseUrl || '', key: S.supabaseKey || '' };
export const ready = () => !!(SERVICE.url && SERVICE.key);

const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
// Goes up only when a change to the game means older copies can't fight newer ones. Then the older side is told to update.
// Leave the channel names alone when it does: both sides must still find each other to see that message.
export const LINK = 3;
const KEEP = 250, HELLO = 1000, HOST_HELLO = 15000; // ms; a waiting host stays quiet, the guest does the knocking
const LINK_TIME = 30000, TRY = 7000;                 // keep trying for a direct link this long, with a fresh attempt every TRY
const QUIET = 2500, DEAD = 8000, HOLD = 25000;       // direct silence that pauses the fight, that starts a new attempt, and that ends the match
const GONE = 6000, JOIN_WAIT = 9000, BEAT = 20000;

// The channel for a code. The lobby shows this name, not the code itself, so tapping a player never reveals their code.
export const roomFor = async code => 'cs-' + Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('channel-surfer-2:' + code.toUpperCase()))).slice(0, 8), b => b.toString(16).padStart(2, '0')).join('');

// One channel on its own connection. It keeps itself connected until close(): on.up() after every (re)join, on.down() after every drop, on.event(name, payload) for the rest.
function channel(name, config, on) {
  const topic = 'realtime:' + name, url = SERVICE.url.replace(/^http/, 'ws').replace(/\/$/, '') + '/realtime/v1/websocket?vsn=1.0.0&apikey=' + encodeURIComponent(SERVICE.key);
  let ws = null, joined = false, closed = false, ref = 0, beatDue = 0, lastBeat = Date.now(), retry = 0, again = 0;
  const push = (event, payload, t = topic) => { if (ws?.readyState === 1) ws.send(JSON.stringify({ topic: t, event, payload, ref: String(++ref), join_ref: '1' })); };
  const beat = ms => { push('heartbeat', {}, 'phoenix'); if (!beatDue) beatDue = Date.now() + ms; };
  function drop() { const w = ws; ws = null; joined = false; beatDue = 0; if (w) { w.onopen = w.onmessage = w.onclose = w.onerror = null; try { w.close(); } catch { } } if (closed) return; on.down?.(); clearTimeout(again); again = setTimeout(open, Math.min(8000, 700 * 2 ** retry++)); }
  function open() {
    if (closed || ws) return; let w; try { w = ws = new WebSocket(url); } catch { return drop(); }
    w.onopen = () => push('phx_join', { config: { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false, ...config } });
    w.onclose = w.onerror = drop;
    w.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.topic === 'phoenix') { beatDue = 0; return; } if (m.topic !== topic) return;
      if (m.event === 'phx_reply') { if (joined) return; if (m.payload?.status !== 'ok') return drop(); joined = true; retry = 0; on.up?.(); }
      else if (m.event === 'phx_close' || m.event === 'phx_error') drop(); else on.event?.(m.event, m.payload); };
  }
  const tick = setInterval(() => { const now = Date.now(); if (beatDue && now > beatDue) drop(); else if (joined && now - lastBeat > BEAT) { lastBeat = now; beat(8000); } }, 500);
  // Coming back from another app: the phone may have quietly cut the connection, so check it right away.
  const back = () => { if (document.hidden || closed) return; if (ws) { if (joined) beat(3000); } else { clearTimeout(again); retry = 0; open(); } };
  document.addEventListener('visibilitychange', back); addEventListener('online', back);
  return { open, push, get joined() { return joined; }, close() { if (closed) return; closed = true; clearInterval(tick); clearTimeout(again); document.removeEventListener('visibilitychange', back); removeEventListener('online', back); push('phx_leave', {}); const w = ws; setTimeout(() => { try { w?.close(); } catch { } }, 300); } };
}

// A match between two phones. The channel only introduces them; the fight itself goes phone to phone (WebRTC) and never through the service.
// state: 'waiting' (nobody yet), 'linking' (found someone, connecting), 'linked', 'failed' (guest only: no direct link after LINK_TIME), 'left' (they quit).
export async function join(name) {
  const me = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  let closed = false, onJoin = null, onFail = null, mine = null, seq = 0, lastRelay = 0, lastDirect = 0;
  let foe = null, full = false, old = '', failed = false, gone = false, quit = false, misses = 0, pc = null, dc = null, tc = null, ear = null, tryId = 0, tryAt = 0, badSince = 0; const born = Date.now();
  const ch = channel(name, {}, { up: () => { onJoin?.(); if (mine) sendRelay(); }, down: () => onFail?.(), event: (ev, p) => { if (ev === 'broadcast' && p?.event === 'm') hear(p.payload, false); } });
  const relay = m => { if (ch.joined) ch.push('broadcast', { type: 'broadcast', event: 'm', payload: { f: me, v: LINK, ...m } }); };
  const forget = () => { unlink(); foe = null; };

  // ---- the other player ----
  function hear(m, direct) {
    if (closed || !m || typeof m.f !== 'string' || m.f === me || (m.t && m.t !== me)) return; const now = Date.now();
    if (m.k === 'full') { full = true; return; }
    if (m.k === 'p') {
      if (!m.d || typeof m.d !== 'object' || !mine || m.d.r === mine.r) return;           // need one host and one guest
      if (!foe && Number.isFinite(m.v) && m.v !== LINK) { if (mine.r === 'h') sendRelay(); old = m.v > LINK ? 'me' : 'them'; return; }
      if (mine.r === 'g' && m.v && m.t !== me) return;                                     // a host only counts once it has picked us, so two guests can't both start
      if (foe && foe.id !== m.f) { if (mine.r === 'h') relay({ k: 'full', t: m.f }); return; }
      if (!foe) { if (gone) return; foe = { id: m.f, n: -1, at: now, since: now, heard: 0, once: false, d: null }; full = false; sendRelay(); if (mine.r === 'h') offer(); }
      foe.at = now; if (direct) { foe.heard = now; foe.once = true; if (Number.isFinite(m.n) && m.n > foe.n) { foe.n = m.n; foe.d = m.d; } }
      return;
    }
    if (!foe || foe.id !== m.f) return; foe.at = now;
    if (m.k === 'bye') { if (foe.once) gone = quit = true; forget(); } else if (m.k === 'fail') { if (mine.r === 'g') failed = true; else misses++; forget(); } else if (m.k === 'sdp' && !direct) answer(m).catch(unlink);
  }

  // ---- the direct link; the host keeps offering until it holds ----
  const wired = () => dc?.readyState === 'open' && pc?.connectionState === 'connected', live = () => wired() && !!foe?.d && Date.now() - foe.heard < QUIET;
  function unlink() { const p = pc; if (tc) ear?.close(); pc = dc = tc = null; badSince = 0; try { p?.close(); } catch { } }
  function wire(c) { dc = c; c.onmessage = e => { try { hear(JSON.parse(e.data), true); } catch { } }; c.onopen = () => { if (mine) sendDirect(); }; }
  // A second, reliable line on the same link, for setting up voice and video.
  function wireTalk(c) { c.onopen = () => { tc = c; ear?.open(); }; c.onclose = () => { if (tc === c) { tc = null; ear?.close(); } }; c.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } ear?.message(m); }; }
  const newPc = () => { unlink(); pc = new RTCPeerConnection({ iceServers: ICE }); return pc; };
  const gathered = p => new Promise(r => { if (p.iceGatheringState === 'complete') return r(); p.addEventListener('icegatheringstatechange', () => p.iceGatheringState === 'complete' && r()); setTimeout(r, 1500); });
  async function offer() { tryAt = Date.now(); const to = foe.id, o = ++tryId; try { const p = newPc(); wire(p.createDataChannel('fight', { ordered: false, maxRetransmits: 0 })); wireTalk(p.createDataChannel('talk')); await p.setLocalDescription(await p.createOffer()); await gathered(p); if (p === pc) relay({ k: 'sdp', t: to, o, d: p.localDescription }); } catch { unlink(); } }
  async function answer({ d, o }) {
    if (!d) return;
    if (d.type === 'answer' && mine.r === 'h') { if ((o === undefined || o === tryId) && pc?.signalingState === 'have-local-offer') await pc.setRemoteDescription(d); return; }
    if (d.type !== 'offer' || mine.r !== 'g') return;
    const to = foe.id, p = newPc(); p.ondatachannel = e => (e.channel.label === 'talk' ? wireTalk : wire)(e.channel); await p.setRemoteDescription(d); await p.setLocalDescription(await p.createAnswer()); await gathered(p); if (p === pc) relay({ k: 'sdp', t: to, o, d: p.localDescription });
  }

  // ---- sending: always the latest state, so a lost message never matters ----
  function sendDirect() { lastDirect = Date.now(); try { if (dc.bufferedAmount < 20000) dc.send(JSON.stringify({ f: me, v: LINK, t: foe?.id, k: 'p', n: ++seq, d: mine })); } catch { } }
  function sendRelay() { lastRelay = Date.now(); relay({ k: 'p', t: foe?.id, n: ++seq, d: { r: mine.r, c: mine.c, ld: 0, s: null, i: [0, 0, 0, 0] } }); } // just "I'm here", never the fight
  const pump = setInterval(() => {
    const now = Date.now(); if (!mine) return;
    if (foe) {
      if (wired() && now - foe.heard < DEAD) badSince = 0; else badSince ||= now;
      if (!foe.once && now - foe.since > LINK_TIME) { relay({ k: 'fail', t: foe.id }); if (mine.r === 'g') failed = true; else misses++; forget(); return; }
      if (now - foe.at > (foe.once ? HOLD : GONE)) { if (foe.once) gone = true; forget(); return; }
      if (mine.r === 'h' && badSince && now - tryAt > TRY && (!foe.once || now - badSince > 1000)) offer();
    }
    if (wired()) { if (now - lastDirect >= KEEP) sendDirect(); } else if (now - lastRelay >= (foe ? HELLO : mine.r === 'h' ? HOST_HELLO : now - born > 20000 ? HELLO * 3 : HELLO)) sendRelay();
  }, 40);
  const bye = () => { const m = { k: 'bye' }; if (wired()) try { dc.send(JSON.stringify({ f: me, ...m })); } catch { } relay(m); }; addEventListener('pagehide', bye);
  function leave() { if (closed) return; bye(); closed = true; clearInterval(pump); removeEventListener('pagehide', bye); ch.close(); const p = pc; setTimeout(() => { try { p?.close(); } catch { } }, 300); }

  await new Promise((ok, no) => { let bad = 0; const t = setTimeout(() => no(Error('timeout')), JOIN_WAIT); onJoin = () => { clearTimeout(t); ok(); }; onFail = () => { if (++bad >= 3) { clearTimeout(t); no(Error('unreachable')); } }; ch.open(); }).catch(e => { leave(); throw e; }).finally(() => { onJoin = onFail = null; });
  return {
    async presence(d) { const first = !mine; mine = d; if (wired()) sendDirect(); else if (first) sendRelay(); },
    peers: () => live() ? [{ peer: foe.id, sameTab: false, kind: 'viewer', presence: foe.d }] : [],
    talk(l) { ear = l; if (l && tc) l.open(); }, say(m) { try { tc?.send(JSON.stringify(m)); } catch { } },
    leave: async () => leave(),
    get state() { return failed ? 'failed' : gone ? 'left' : live() ? 'linked' : foe ? 'linking' : 'waiting'; },
    get full() { return full; }, get old() { return old; }, // old: who has to update, 'me' or 'them'
    get quit() { return quit; }, // quit: they left on purpose, rather than the link dying
    get misses() { return misses; }, get direct() { return wired(); }, get online() { return ch.joined; }
  };
}

// The open lobby: a shared list of players waiting for anyone. The service itself drops a player whose connection ends.
// show(list, ok) runs on every change with [{ key, data }]; the game checks data, because anyone can write to this list.
export function lobby(show) {
  const key = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join(''), all = new Map(); let mine = null, sent = false, tried = 0;
  const tell = ok => show([...all].filter(([k]) => k !== key).map(([k, data]) => ({ key: k, data })), ok);
  const put = o => { for (const k of Object.keys(o || {})) { const m = o[k]?.metas; if (all.size < 200 && Array.isArray(m) && m.length) all.set(k, m[m.length - 1]); } };
  const sync = () => { if (!ch.joined) return; const want = mine && !document.hidden; if (want) { ch.push('presence', { type: 'presence', event: 'track', payload: mine }); sent = true; } else if (sent) { ch.push('presence', { type: 'presence', event: 'untrack' }); sent = false; } };
  const ch = channel('cs-lobby-2', { presence: { enabled: true, key } }, {
    up() { tried = 0; all.clear(); sent = false; sync(); tell(true); },
    down() { all.clear(); sent = false; tell(++tried < 3 ? null : false); }, // null: still trying
    event(ev, p) { if (ev === 'presence_state') { all.clear(); put(p); tell(true); } else if (ev === 'presence_diff') { for (const k of Object.keys(p?.leaves || {})) if (!p.joins?.[k]) all.delete(k); put(p?.joins); tell(true); } }
  });
  document.addEventListener('visibilitychange', sync); ch.open(); // a player who switched apps can't fight, so they come off the list until they're back
  return { list(d) { mine = d; sync(); }, unlist() { mine = null; sync(); }, close() { mine = null; sync(); document.removeEventListener('visibilitychange', sync); ch.close(); } };
}
