// Voice and video, phone to phone on its own link, so trouble here can't touch the fight.
// Between friends (a typed code) it starts by itself. With a lobby player, who may be a stranger, both must first say yes, for that match only.
// Nothing is captured or sent unless both players have that switch on in Settings. Each side can still mute or turn the camera off.
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const WANT = { voice: { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }, video: { video: { width: { ideal: 160 }, height: { ideal: 160 }, frameRate: { ideal: 12, max: 15 }, facingMode: 'user' } } };
const KINDS = ['voice', 'video'];

const read = k => { try { return localStorage.getItem('cs-' + k) === '1'; } catch { return false; } };
export const prefs = { voice: read('voice'), video: read('video') };
const save = (k, v) => { prefs[k] = v; try { localStorage.setItem('cs-' + k, v ? '1' : '0'); } catch { } };
const capture = k => navigator.mediaDevices.getUserMedia(WANT[k]);
const NAME = { voice: 'mic', video: 'camera' };

// Turning a switch on asks for permission once, then lets go of the mic or camera. Returns '' or what went wrong.
export async function turn(k, on) {
  if (!on) { save(k, false); return ''; }
  const thing = k === 'voice' ? 'microphone' : 'camera', policy = document.permissionsPolicy || document.featurePolicy;
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection || policy?.allowsFeature?.(thing) === false) return 'This page isn\'t allowed to use the ' + thing + ' here.';
  try { (await capture(k)).getTracks().forEach(t => t.stop()); save(k, true); return ''; }
  catch (e) { return ({ NotFoundError: 'No ' + thing + ' was found on this device.', NotReadableError: 'Another app is using the ' + thing + '. Close it and try again.' }[e.name] || 'The ' + thing + ' is blocked. Allow it for this site in your browser settings, then try again.') + ' (' + e.name + ')'; }
}

// room: { say(message), talk({ open, message }) }. ui(state) runs on every change.
export function start(room, host, ui, ask = false) { // ask: a lobby match
  let yes = ask ? null : true; const who = ask ? 'The other player' : 'Your friend', agreed = () => yes === true && (!ask || peer.yes === true), over = () => ask && heard && (yes === false || peer.yes === false);
  let pc = null, closed = false, peer = { voice: false, video: false, live: {} }, ice = [], up = false, heard = false, busy = false, began = Date.now(), linkAt = 0, again = false, slow = false, ended = false;
  const track = {}, off = { voice: false, video: false }, sender = {}, fail = {}, theirs = {}, el = document.createElement('audio'); el.autoplay = true;
  const common = k => prefs[k] && peer[k], both = k => !closed && agreed() && common(k) && !(k === 'video' && slow), say = m => { if (up) room.say(m); };
  const play = () => { el.play?.().catch(() => { }); }; addEventListener('pointerdown', play);
  const tell = () => say({ k: 'st', yes, voice: prefs.voice, video: prefs.video && !slow, live: { voice: !!track.voice, video: !!track.video }, bad: { voice: !!fail.voice, video: !!fail.video } });
  const paint = () => ui({ voice: both('voice'), video: both('video') || (slow && agreed() && prefs.video && peer.video), mic: !!track.voice, cam: !!track.video, mine: both('video') && track.video ? track.video : null, theirs: both('video') && peer.live.video && pc?.connectionState === 'connected' ? theirs.video || null : null, slow, why: why(), ask: ask && heard && yes === null && peer.yes !== false && KINDS.some(common) ? KINDS.filter(common).join(' and ') : '', end: ask && agreed() && KINDS.some(common) });
  // One plain line on why something isn't working, or '' when all is well.
  function why() {
    const now = Date.now(), on = KINDS.filter(k => prefs[k]), list = ks => ks.join(' and ');
    if (!on.length) return ''; if (over()) return yes === false && !ended ? '' : 'Chat is off for the rest of this match.'; if (!heard) return now - began > 10000 ? 'Voice and video: no answer from the other game. You both need the same version.' : '';
    const no = on.filter(k => !peer[k] && !(k === 'video' && slow)); if (no.length) return who + ' has ' + list(no) + ' chat off in Settings.'; if (ask && yes === null) return ''; if (!agreed()) return 'Waiting for the other player to say yes…';
    const bad = on.filter(k => fail[k] && !off[k]); if (bad.length) return 'Your ' + list(bad.map(k => NAME[k])) + ' didn\'t start (' + fail[bad[0]] + '). Tap ' + (bad[0] === 'voice' ? 'Mic' : 'Cam') + ' to try again.';
    const his = on.filter(k => peer.bad?.[k]); if (his.length) return who + '\'s ' + list(his.map(k => NAME[k])) + ' didn\'t start.';
    if (on.some(both) && pc?.connectionState !== 'connected') return linkAt && now - linkAt > 15000 ? 'Voice and video can\'t connect between your phones. The fight isn\'t affected.' : 'Connecting voice and video…';
    return '';
  }
  const release = k => { const t = track[k]; track[k] = null; sender[k]?.replaceTrack(null).catch(() => { }); if (t) { t.onended = null; t.stop(); } };

  function hang() { const p = pc; pc = null; ice = []; for (const k of KINDS) { sender[k] = null; theirs[k] = null; } el.srcObject = null; try { p?.close(); } catch { } }
  function dial() {
    hang(); const p = pc = new RTCPeerConnection({ iceServers: ICE });
    p.onicecandidate = e => { if (e.candidate && p === pc) say({ k: 'ice', c: e.candidate }); };
    p.ontrack = e => { if (p !== pc) return; const k = e.track.kind === 'audio' ? 'voice' : 'video'; theirs[k] = e.track; if (k === 'voice') { el.srcObject = new MediaStream([e.track]); play(); } paint(); };
    p.onconnectionstatechange = () => { if (p !== pc) return; if (p.connectionState === 'failed') { hang(); setTimeout(sync, 1500); } paint(); }; return p;
  }
  const seats = p => { for (const t of p.getTransceivers()) { t.direction = 'sendrecv'; sender[t.receiver.track.kind === 'audio' ? 'voice' : 'video'] = t.sender; } };
  async function attach(k) {
    const s = sender[k]; if (!s) return; await s.replaceTrack(track[k] || null).catch(() => { });
    if (k === 'video' && track[k]) try { const q = s.getParameters(); if (q.encodings?.length) { q.encodings[0].maxBitrate = 90000; q.encodings[0].maxFramerate = 12; await s.setParameters(q); } } catch { }
  }
  async function call() { const p = dial(); p.addTransceiver('audio', { direction: 'sendrecv' }); p.addTransceiver('video', { direction: 'sendrecv' }); seats(p); await p.setLocalDescription(await p.createOffer()); if (p === pc) say({ k: 'offer', d: p.localDescription }); for (const k of KINDS) await attach(k); }
  const settle = async p => { for (const c of ice.splice(0)) if (p === pc) await p.addIceCandidate(c).catch(() => { }); };
  async function message(m) {
    if (closed || !m) return;
    if (m.k === 'st') { const first = !heard; heard = true; if (first) told = ''; peer = { yes: m.yes === true ? true : m.yes === false ? false : null, bad: { voice: m.bad?.voice === true, video: m.bad?.video === true }, voice: m.voice === true, video: m.video === true, live: { voice: m.live?.voice === true, video: m.live?.video === true } }; return sync(); }
    if (m.k === 'ice') { if (pc?.remoteDescription) await pc.addIceCandidate(m.c).catch(() => { }); else if (ice.length < 40) ice.push(m.c); return; }
    if (m.k === 'offer' && !host && m.d) { const early = ice; const p = dial(); ice = early; await p.setRemoteDescription(m.d); seats(p); await p.setLocalDescription(await p.createAnswer()); if (p === pc) say({ k: 'answer', d: p.localDescription }); await settle(p); for (const k of KINDS) await attach(k); return; }
    if (m.k === 'answer' && host && m.d && pc?.signalingState === 'have-local-offer') { const p = pc; await p.setRemoteDescription(m.d); await settle(p); for (const k of KINDS) await attach(k); }
  }
  // Bring the mic, camera and link in line with what both sides allow right now.
  async function sync() {
    if (closed) return; if (busy) { again = true; return; } busy = true;
    try {
      const want = k => both(k) && !off[k] && !fail[k] && !document.hidden, kinds = KINDS.filter(want); for (const k of KINDS) if (track[k] && !want(k)) release(k);
      if (kinds.some(k => !track[k])) {
        // Ask for everything in one go: iPhones can silence the mic when the camera is asked for separately.
        const got = {}; const grab = async ks => { for (const t of (await navigator.mediaDevices.getUserMedia(Object.assign({}, ...ks.map(k => WANT[k])))).getTracks()) got[t.kind === 'audio' ? 'voice' : 'video'] = t; };
        for (const k of kinds) release(k);
        try { await grab(kinds); } catch (e) { if (kinds.length < 2) fail[kinds[0]] = e.name; else for (const k of kinds) try { await grab([k]); } catch (x) { fail[k] = x.name; } }
        for (const k of Object.keys(got)) { const t = got[k]; if (closed || !both(k) || off[k]) { t.stop(); continue; } track[k] = t; t.onended = () => { release(k); setTimeout(sync, 500); }; await attach(k); }
      }
    if (!both('voice') && !both('video')) hang(); else { linkAt ||= Date.now(); if (host && up && !pc) await call(); } } catch { hang(); }
    busy = false; if (closed) return; tellIf(); paint(); if (again) { again = false; sync(); }
  }
  let told = ''; const tellIf = () => { const s = JSON.stringify([yes, prefs.voice, prefs.video && !slow, !!track.voice, !!track.video, !!fail.voice, !!fail.video, up]); if (s !== told) { told = s; tell(); } };
  document.addEventListener('visibilitychange', sync); const repaint = setInterval(paint, 2000); el.setAttribute('playsinline', ''); el.hidden = true; document.body.append(el);
  room.talk({ open() { up = true; told = ''; hang(); tellIf(); }, close() { up = false; }, message: m => message(m).catch(() => { }) }); paint();

  return {
    answer(v) { if (!ask || yes === false) return; if (yes === true && !v) ended = true; if (yes === null || !v) yes = v; if (!yes) for (const k of KINDS) release(k); tellIf(); sync(); paint(); }, // a no is final for this match
    toggle(k) { if (k === 'video' && slow) { slow = false; off.video = false; } else off[k] = !!track[k]; if (!off[k]) for (const x of KINDS) fail[x] = ''; if (off[k]) release(k); sync(); },
    get watching() { return both('video') && (!!track.video || peer.live.video); },
    tooSlow() { slow = true; release('video'); sync(); },
    close() { if (closed) return; closed = true; room.talk(null); removeEventListener('pointerdown', play); clearInterval(repaint); el.remove(); document.removeEventListener('visibilitychange', sync); for (const k of KINDS) release(k); hang(); ui(null); }
  };
}
