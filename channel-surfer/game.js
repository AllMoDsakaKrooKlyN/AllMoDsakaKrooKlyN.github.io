import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as FRIENDS from './net.js';
import * as COUNT from './stats.js';
import * as CHAT from './chat.js';
import * as APP from './app.js';
import * as MOVE from './move.js';
import * as SHARE from './share.js';

const $ = id => document.getElementById(id);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k;

// ---------- roster ----------
const CH = {
  surf:   { n: 'The Surfer', bio: 'Balanced. His wave is the biggest.', c: ['#c45cff', '#1a2a9a'], tint: 0x7fb8ff, spd: 1.0, pow: 1.0, hp: 100 },
  vb:     { n: 'VA Beach',   bio: 'Heavy hands, a little slower.',       c: ['#ff9a3c', '#7a1f4a'], tint: 0xffa050, spd: .93, pow: 1.12, hp: 104 },
  static: { n: 'Static',     bio: 'Quick feet, light hits.',             c: ['#9ab0c8', '#1a2a44'], tint: 0xcfe0ff, spd: 1.14, pow: .97, hp: 100 },
  nep:    { n: 'Neptune',    bio: 'Tough. Takes the most damage.',       c: ['#4fc8ff', '#0a3a6a'], tint: 0x40d8ff, spd: .95, pow: .98, hp: 114 },
  night:  { n: 'Nightshift', bio: 'Fills his power bar fast.',           c: ['#ff9a3c', '#5a2a0a'], tint: 0xffc060, spd: 1.0, pow: .97, hp: 100, met: 1.35 },
  red:    { n: 'Redline',    bio: 'Hits hardest, falls fastest.',        c: ['#e0303a', '#3a0a1a'], tint: 0xff4040, spd: 1.06, pow: 1.2, hp: 88 }
};
const IDS = Object.keys(CH);

// clip, impact time, length, reach, damage, push; hi: ducking dodges it; low: block it crouching; kd: knocks down
const MV = {
  jab:   { c: 'Jab',   i: .15, e: .42, r: 1.28, d: 5,  p: .12, y: 1.45, hi: 1, st: .28 },
  cross: { c: 'Cross', i: .22, e: .52, r: 1.36, d: 7,  p: .16, y: 1.47, hi: 1, st: .32 },
  hook:  { c: 'Hook',  i: .20, e: .50, r: 1.22, d: 8,  p: .45, y: 1.47, hi: 1, st: .36 },
  body:  { c: 'Body',  i: .22, e: .50, r: 1.22, d: 8,  p: .22, y: 1.14, st: .34 },
  upper: { c: 'Upper', i: .27, e: .80, r: 1.08, d: 13, p: 1.1, y: 1.52, st: .4, kd: .8 },
  kick:  { c: 'Kick',  i: .25, e: .68, r: 1.45, d: 10, p: .55, y: 1.28, st: .38 },
  knee:  { c: 'Knee',  i: .20, e: .46, r: .98,  d: 8,  p: .3,  y: 1.12, st: .34 },
  sweep: { c: 'Sweep', i: .25, e: .70, r: 1.42, d: 8,  p: .7,  y: .35, st: .4, kd: .3, low: 1 },
  fly:   { c: 'Fly',   i: .16, e: .60, r: 1.45, d: 12, p: .9,  y: 1.2, st: .42, kd: .6, off: .18 },
  shot:  { c: 'Cross', i: .24, e: .62, r: 0 },
  sup:   { c: 'Charge', i: .85, e: 1.75, r: 0 }
};
for (const o of [CH, MV]) Object.setPrototypeOf(o, null); // names sent by the other player can only match real entries
const ARENA = 5.6, STEP = 1 / 60;

// ---------- simulation (plain data, so a match can be sent over the network) ----------
const mk = (id, x, d) => ({ id, x, y: 0, vx: 0, vy: 0, d, hp: CH[id].hp, m: 25, s: 'idle', t: 0, mv: null, hit: 0, stun: 0, inv: 0, cmb: 0, cmbT: 0, buf: {}, tapL: 0, tapR: 0, w: 0, last: 0, cool: 0 });
let G = null;
const noIn = () => ({ x: 0, u: 0, dn: 0, b: 0, P: 0, K: 0, S: 0 });
function newMatch(a, b, opt = {}) {
  G = { f: [mk(a, -1.35, 1), mk(b, 1.35, -1)], ph: 'intro', pt: 0, rd: 1, tm: 60, shots: [], wave: null, ev: [], eid: 0, slow: 0, win: -1, ...opt };
}
function ev(type, ...a) { G.ev.push([++G.eid, type, ...a]); if (G.ev.length > 14) G.ev.shift(); }
function resetRound() { G.f.forEach((f, i) => { const k = mk(f.id, i ? 1.35 : -1.35, i ? -1 : 1); k.w = f.w; k.m = Math.min(f.m, 100); G.f[i] = k; }); G.tm = 60; G.shots = []; G.wave = null; G.ph = 'intro'; G.pt = 0; }
const FREE = { idle: 1, walk: 1, back: 1, duck: 1, block: 1 };
const set = (f, s, mv = null) => { f.s = s; f.t = 0; f.mv = mv; f.hit = 0; };
function onBeat() { return SND.beatErr() < .095; }
function hurt(a, v, m, x, y, blocked, beat) {
  const A = CH[a.id], V = CH[v.id];
  let dmg = m.d * A.pow * (beat ? 1.25 : 1) * (v.cmb > 3 ? .7 : 1);
  if (blocked) dmg *= .16;
  v.hp = Math.max(0, v.hp - dmg); a.m = Math.min(100, a.m + (blocked ? 3 : 7) * (A.met || 1) * (beat ? 1.5 : 1)); v.m = Math.min(100, v.m + 4 * (V.met || 1));
  v.vx = a.d * m.p * (blocked ? 2.2 : 4.2); a.cmbT = .95; if (!blocked) a.cmb++;
  if (blocked) { v.stun = .2; v.s === 'block' ? 0 : set(v, 'block'); v.bt = .2; }
  else if (m.kd || v.y > .05 || v.hp <= 0) { set(v, 'fall'); v.vy = m.kd ? 2.2 + m.kd * 2.4 : 2.4; v.vx = a.d * (1.2 + m.p * 1.6); v.y = Math.max(v.y, .02); }
  else { set(v, 'hit'); v.stun = m.st; }
  ev('hit', +x.toFixed(2), +y.toFixed(2), m.d, blocked ? 1 : 0, G.f.indexOf(a), a.cmb, beat && !blocked ? 1 : 0);
  G.slow = Math.max(G.slow, blocked ? .03 : m.d >= 10 ? .085 : .05);
}
function guards(v, m) { return (v.s === 'block' || v.stun > 0 && v.bt > 0) && v.y < .05 && (!m.low || v.low); }
const canHit = v => !(v.inv > 0 || v.s === 'fall' || v.s === 'down' || v.s === 'up' || v.s === 'ko');
function act(f, name) { set(f, 'atk', name); f.vx *= .3; ev('whiff', G.f.indexOf(f)); }
function step(f, o, i, dt) {
  f.t += dt; f.inv = Math.max(0, f.inv - dt); f.cool = Math.max(0, f.cool - dt); f.bt = Math.max(0, (f.bt || 0) - dt);
  if ((f.cmbT -= dt) < 0) f.cmb = 0;
  for (const k of ['P', 'K', 'S']) { if (i[k]) f.buf[k] = .22; else if (f.buf[k] > 0) f.buf[k] -= dt; }
  const want = k => { if (f.buf[k] > 0) { f.buf[k] = 0; return true; } return false; };
  const spd = CH[f.id].spd, fwd = i.x * f.d, dist = Math.abs(o.x - f.x);
  // double tap to dash
  f.tapR -= dt; if (i.x && i.x !== f.last) { if (f.tapR > 0 && f.tapL === i.x && FREE[f.s]) { set(f, 'dash'); f.vx = i.x * 6.4 * spd; f.dd = i.x * f.d; } f.tapL = i.x; f.tapR = .26; } f.last = i.x;
  if (f.stun > 0) f.stun -= dt;
  if (FREE[f.s] && f.stun <= 0) {
    f.d = o.x >= f.x ? 1 : -1; f.low = i.dn;
    const punch = want('P'), kick = !punch && want('K');
    if (want('S') && !f.cool) {
      if (f.m >= 100) { f.m = 0; act(f, 'sup'); ev('super', G.f.indexOf(f)); f.inv = .9; return; }
      if (f.m >= 25) { f.m -= 25; f.cool = .5; act(f, 'shot'); return; }
      ev('empty');
    }
    if (punch) return act(f, i.dn ? 'upper' : fwd > 0 && dist < 1.25 ? 'body' : 'jab');
    if (kick) return act(f, i.dn ? 'sweep' : fwd > 0 && dist < 1.05 ? 'knee' : 'kick');
    if (i.u) { set(f, 'jump'); f.vy = 5.4; f.vx = i.x * 2.7 * spd; f.y = .01; return; }
    if (i.b) { if (f.s !== 'block') set(f, 'block'); f.vx = 0; }
    else if (i.dn) { if (f.s !== 'duck') set(f, 'duck'); f.vx = 0; }
    else if (i.x) { const s = fwd > 0 ? 'walk' : 'back'; if (f.s !== s) set(f, s); f.vx = i.x * (fwd > 0 ? 2.35 : 1.85) * spd; }
    else { if (f.s !== 'idle') set(f, 'idle'); f.vx = 0; }
  } else if (f.s === 'dash') { f.vx *= .93; if (f.t > .3) set(f, 'idle'); else if (f.t > .08 && want('P')) act(f, 'cross'); else if (f.t > .08 && want('K')) act(f, 'kick'); }
  else if (f.s === 'jump') { if (want('K') || want('P')) { const vx = f.vx; act(f, 'fly'); f.vx = vx || f.d * 1.6; } }
  else if (f.s === 'hit') { f.vx *= .86; if (f.stun <= 0) set(f, 'idle'); }
  else if (f.s === 'atk') {
    const m = MV[f.mv], sp = f.mv === 'sup' ? 1 : spd > 1.1 ? 1.08 : 1; if (sp > 1) f.t += dt * (sp - 1);
    if (f.y <= .02) f.vx = f.t < m.i ? f.d * (m.r ? .9 : 0) : f.vx * .8;
    if (!f.hit && f.t >= m.i) {
      f.hit = 1;
      if (f.mv === 'shot') { G.shots.push({ x: f.x + f.d * .7, y: 1.3, d: f.d, o: G.f.indexOf(f), t: 0 }); ev('shot', G.f.indexOf(f)); }
      else if (f.mv === 'sup') { G.wave = { x: f.x - f.d * 1.2, d: f.d, o: G.f.indexOf(f), t: 0, h: 0 }; ev('wave', G.f.indexOf(f)); }
    }
    if (m.r && f.hit === 1 && f.t < m.i + .10) {
      const dx = (o.x - f.x) * f.d, dy = Math.abs(o.y - f.y);
      if (dx > -.25 && dx < m.r && dy < (f.mv === 'fly' ? 1.3 : .75) && canHit(o) && !(m.hi && (o.s === 'duck' || o.mv === 'sweep'))) {
        f.hit = 2; f.vx *= .2; hurt(f, o, m, o.x - f.d * .22, m.y + (f.mv === 'fly' ? f.y * .4 : 0) + o.y, guards(o, m), onBeat());
      }
    }
    if (f.hit === 2 && f.t > m.i + .07) {
      if (want('P')) { const nx = { jab: 'cross', cross: 'hook', body: 'hook', knee: 'cross' }[f.mv]; if (nx) return act(f, i.dn && f.mv !== 'jab' ? 'upper' : nx); }
      else if (want('K') && ['jab', 'cross', 'hook', 'body'].includes(f.mv)) return act(f, i.dn ? 'sweep' : 'kick');
    }
    if (f.t >= m.e && f.y <= .02) set(f, 'idle');
  } else if (f.s === 'fall') { if (f.y <= 0 && f.t > .12) { f.vx *= .8; if (f.t > .6) { if (f.hp <= 0) set(f, 'ko'); else set(f, 'down'); } } }
  else if (f.s === 'down') { f.vx = 0; if (f.t > .34) { set(f, 'up'); f.inv = .75; } }
  else if (f.s === 'up') { f.vx = 0; if (f.t > .55) set(f, 'idle'); }
  else if (f.s === 'ko') f.vx *= .8;
}
function move(f, dt) {
  if (f.y > 0 || f.vy > 0) { f.vy -= 13.5 * dt; f.y += f.vy * dt; if (f.y <= 0) { f.y = 0; f.vy = 0; if (f.s === 'jump' || f.mv === 'fly' && f.s === 'atk') set(f, 'idle'); if (f.s === 'fall') ev('thud', +f.x.toFixed(2)); } }
  f.x = clamp(f.x + f.vx * dt, -ARENA, ARENA);
}
function tick(inA, inB, dt = STEP) {
  const [a, b] = G.f; G.pt += dt;
  if (G.slow > 0 && G.ph === 'fight') { G.slow -= dt; for (const [f, i] of [[a, inA], [b, inB]]) for (const k of ['P', 'K', 'S']) if (i[k]) f.buf[k] = .26; return; }
  const z = noIn();
  if (G.ph === 'intro') { step(a, b, z, dt); step(b, a, z, dt); if (G.pt > 2.5) { G.ph = 'fight'; G.pt = 0; } return; }
  const k = G.ph === 'ko' && G.pt < .9 ? .35 : 1, d2 = dt * k, live = G.ph === 'fight';
  step(a, b, live ? inA : z, d2); step(b, a, live ? inB : z, d2); move(a, d2); move(b, d2);
  // keep bodies apart
  if (a.y < .9 && b.y < .9 && !['fall', 'down', 'ko'].includes(a.s) && !['fall', 'down', 'ko'].includes(b.s)) { const dx = b.x - a.x, g = .78 - Math.abs(dx); if (g > 0) { const s = (dx || 1) > 0 ? 1 : -1; a.x = clamp(a.x - s * g / 2, -ARENA, ARENA); b.x = clamp(b.x + s * g / 2, -ARENA, ARENA); } }
  for (const s of G.shots) {
    s.t += d2; s.x += s.d * 7.2 * d2; const v = G.f[1 - s.o];
    if (!s.x || Math.abs(s.x) > ARENA + 1.5) s.dead = 1;
    else if (live && Math.abs(v.x - s.x) < .42 && v.y < .85 && v.s !== 'duck' && canHit(v)) { s.dead = 1; hurt(G.f[s.o], v, { d: 9, p: .5, st: .36, y: 1.3 }, s.x, 1.3, guards(v, {}), false); }
    for (const q of G.shots) if (q !== s && q.o !== s.o && Math.abs(q.x - s.x) < .5) { q.dead = s.dead = 1; ev('hit', +s.x.toFixed(2), 1.3, 9, 1, s.o, 0, 0); }
  }
  G.shots = G.shots.filter(s => !s.dead);
  if (G.wave) { const w = G.wave, v = G.f[1 - w.o]; w.t += d2; w.x += w.d * 8.5 * d2; if (!w.h && (v.x - w.x) * w.d < .6 && live) { w.h = 1; if (canHit(v) || v.s === 'up') hurt(G.f[w.o], v, { d: 30, p: 1.6, st: .5, kd: 1.3, y: 1.1 }, v.x, 1.1, guards(v, {}), true); } if (Math.abs(w.x) > ARENA + 7) G.wave = null; }
  if (live) {
    G.tm = Math.max(0, G.tm - dt); const da = a.hp <= 0, db = b.hp <= 0;
    if (da || db || G.tm <= 0) { const pa = a.hp / CH[a.id].hp, pb = b.hp / CH[b.id].hp; G.win = da && db || pa === pb ? -1 : pa > pb ? 0 : 1; if (G.win >= 0) G.f[G.win].w++; G.ph = 'ko'; G.pt = 0; ev(da || db ? 'ko' : 'time'); }
  } else if (G.ph === 'ko' && G.pt > 2.6) { G.ph = 'win'; G.pt = 0; if (G.win >= 0) { const w = G.f[G.win]; if (w.y <= 0) set(w, 'win'); } }
  else if (G.ph === 'win' && G.pt > 2.6) { if (a.w >= 2 || b.w >= 2) { G.ph = 'over'; G.pt = 0; } else { G.rd++; resetRound(); } }
}

// ---------- computer opponent ----------
function brain(lv) {
  let nxt = 0, cur = noIn(), hold = 0, combo = 0; const R = Math.random;
  return (me, op, dt) => {
    const i = noIn(); nxt -= dt; hold -= dt; const dist = Math.abs(op.x - me.x), to = op.x > me.x ? 1 : -1;
    const threat = op.s === 'atk' && !op.hit && dist < 1.8 || G.shots.some(s => s.o !== G.f.indexOf(me) && Math.abs(s.x - me.x) < 1.6) || G.wave && G.wave.o !== G.f.indexOf(me);
    if (threat && !me.thr) { me.thr = 1; if (R() < .12 + lv * .13) { cur = noIn(); if (MV[op.mv]?.low) cur.dn = 1; cur.b = 1; if (G.shots.length && R() < .4) { cur.b = 0; cur.u = 1; } hold = .32; nxt = .3; } } if (!threat) me.thr = 0;
    if (me.s === 'atk' && me.hit === 2 && combo > 0) { combo--; i[R() < .72 ? 'P' : 'K'] = 1; if (R() < .18) i.dn = 1; return i; }
    if (nxt <= 0) {
      cur = noIn(); nxt = mix(.42, .13, lv / 6) * (.6 + R() * .9); const agg = .42 + lv * .085;
      if (me.m >= 100 && dist > 1 && R() < .35) i.S = 1;
      else if (dist > 2.6) { cur.x = to; if (me.m >= 25 && R() < .07 + lv * .035) i.S = 1; else if (R() < .06 + lv * .02) cur.u = 1; }
      else if (dist > 1.3) { if (R() < agg + .15) cur.x = to; else if (R() < .25) cur.x = -to; if (R() < .1 + lv * .03 && dist < 1.55) i.K = 1; }
      else if (R() < agg) { combo = Math.floor(R() * (1 + lv * .8)); const r = R(); if (r < .5) i.P = 1; else if (r < .74) i.K = 1; else if (r < .86) { i.K = 1; i.dn = 1; } else { i.P = 1; i.dn = 1; } }
      else if (R() < .4) cur.x = -to; else if (R() < .3) { cur.b = 1; }
    }
    return { x: i.x || cur.x, u: cur.u, dn: i.dn || cur.dn, b: cur.b && hold > -.2 ? 1 : 0, P: i.P, K: i.K, S: i.S };
  };
}

// ---------- sound ----------
const SND = (() => {
  let ac, out, nz, on = true; const mu = { menu: new Audio('menu.mp3'), fight: new Audio('fight.mp3') }; for (const k in mu) { mu[k].loop = true; mu[k].preload = 'auto'; mu[k].volume = k === 'menu' ? .7 : .75; }
  let cur = null; const BP = 60 / 91, K0 = 26.30;
  const init = () => { if (ac) { if (ac.state !== 'running') ac.resume(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return; ac = new C(); out = ac.createDynamicsCompressor(); const g = ac.createGain(); g.gain.value = .8; out.connect(g).connect(ac.destination); nz = ac.createBuffer(1, ac.sampleRate * 1.2, ac.sampleRate); const d = nz.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; ac.resume(); };
  const noise = (t, f, q, g, type = 'bandpass', f2) => { if (!ac) return; const s = ac.createBufferSource(), b = ac.createBiquadFilter(), v = ac.createGain(), n = ac.currentTime; s.buffer = nz; b.type = type; b.frequency.setValueAtTime(f, n); if (f2) b.frequency.exponentialRampToValueAtTime(f2, n + t); b.Q.value = q; v.gain.setValueAtTime(g, n); v.gain.exponentialRampToValueAtTime(.001, n + t); s.connect(b).connect(v).connect(out); s.start(n, Math.random() * .1); s.stop(n + t); };
  const tone = (a, b, t, g, type = 'sine') => { if (!ac) return; const o = ac.createOscillator(), v = ac.createGain(), n = ac.currentTime; o.type = type; o.frequency.setValueAtTime(a, n); o.frequency.exponentialRampToValueAtTime(b, n + t * .7); v.gain.setValueAtTime(g, n); v.gain.exponentialRampToValueAtTime(.001, n + t); o.connect(v).connect(out); o.start(n); o.stop(n + t); };
  return {
    init,
    play(k, at) { if (cur !== mu[k]) { if (cur) cur.pause(); cur = mu[k]; try { if (at != null) cur.currentTime = at; } catch { } } if (on) cur.play().catch(() => { }); },
    stop() { cur?.pause(); }, resume() { if (cur && on) cur.play().catch(() => { }); },
    beatErr() { const m = mu.fight; if (m.paused) return 9; const s = m.currentTime; if (s < 26.2) return 9; if (s > 209.6) { m.currentTime = K0 + 4 * BP; return 9; } const p = (s - K0) / BP; return Math.abs(p - Math.round(p)) * BP; },
    pulse() { const m = mu.fight; if (m.paused || m.currentTime < 26.2 || m.currentTime > 209.6) return 0; return Math.exp(-(((m.currentTime - K0) / BP) % 1) * 4); },
    whiff() { noise(.16, 900, 1, .22, 'bandpass', 2600); }, hit(p, bl) { if (bl) { noise(.12, 1900, 2, .5); tone(320, 180, .1, .25, 'square'); } else { noise(.15, 1300, .7, .55 + p * .03); tone(190, 45, .24, .55 + p * .03); if (p >= 10) tone(95, 30, .5, .7); } },
    boom() { tone(120, 28, 1.1, 1); noise(.9, 300, .6, .7, 'lowpass', 80); }, wave() { noise(1.2, 300, .5, 1, 'bandpass', 2400); tone(70, 34, 1.1, .7); }, shot() { tone(700, 160, .3, .22, 'sawtooth'); noise(.3, 2400, 1, .25, 'bandpass', 700); }, tick() { tone(880, 1320, .07, .16, 'square'); }, lock() { tone(240, 90, .35, .5); noise(.25, 3000, .8, .3); }
  };
})();
document.addEventListener('visibilitychange', () => { if (document.hidden) { SND.stop(); if (mode === 'fight' && !NET.on) showPause(); } else SND.resume(); });

// ---------- drawing ----------
const R = new T.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' }); R.setClearColor(0x05060c, 1);
const S = new T.Scene(), cam = new T.PerspectiveCamera(30, 1.7, .1, 90), fxC = $('fx'), X = fxC.getContext('2d');
let VW = 1, VH = 1;
function size() { const b = $('stage').getBoundingClientRect(); VW = Math.max(1, b.width); VH = Math.max(1, b.height); R.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75)); R.setSize(VW, VH, false); fxC.width = VW; fxC.height = VH; cam.aspect = VW / VH; cam.updateProjectionMatrix(); }
addEventListener('resize', size); addEventListener('orientationchange', () => setTimeout(size, 250));
const TL = new T.TextureLoader(), tex = u => new Promise((ok, no) => TL.load(u, t => { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; ok(t); }, undefined, no));
const plane = (w, h, map, x, y, z, o = {}) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map, transparent: true, ...o })); m.position.set(x, y, z); S.add(m); return m; };
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const glow = (stops, n = 128) => { const [c, q] = cv(n, n), g = q.createRadialGradient(n / 2, n / 2, 1, n / 2, n / 2, n / 2); stops.forEach(([p, s]) => g.addColorStop(p, s)); q.fillStyle = g; q.fillRect(0, 0, n, n); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; };
let W = {};
async function buildStage(prog) {
  const names = ['sky', 'street', 'ground', 'props', 'wave', 'barrel', 'tv'], t = {}; let n = 0; await Promise.all(names.map(async k => { t[k] = await tex(k + '.webp'); prog(++n / names.length); }));
  W.sky = plane(60, 30, t.sky, 0, 10, -20, { transparent: false }); W.street = plane(30, 9.96, t.street, 0, 4.98, -4.5); W.gr = plane(30, 11.25, t.ground, 0, 0, 1.12, { transparent: false }); W.gr.rotation.x = -Math.PI / 2; W.props = plane(20.5, 7, t.props, .2, 3.42, -2.5, { alphaTest: .02 });
  W.sky.renderOrder = -9; W.street.renderOrder = -8; W.gr.renderOrder = -7; W.props.renderOrder = -6;
  const fl = glow([[0, 'rgba(255,235,170,1)'], [.3, 'rgba(255,150,50,.8)'], [1, 'rgba(255,40,0,0)']]), sh = glow([[0, 'rgba(0,0,8,.85)'], [1, 'rgba(0,0,8,0)']]);
  W.fires = [-2.35, 2.55].map(x => { plane(.62, .9, t.barrel, x, .45, -1.75).renderOrder = -4; const h = plane(4.6, 4.2, fl, x, 1.2, -1.8, { blending: T.AdditiveBlending, depthWrite: false, opacity: .3 }); h.renderOrder = -3; return { x, h, p: [0, 1, 2, 3, 4, 5, 6].map(i => { const m = plane(.5, .7, fl, x, 1, -1.7, { blending: T.AdditiveBlending, depthWrite: false }); m.renderOrder = -2; return m; }) }; });
  W.sh = [0, 1].map(() => { const m = plane(1.9, .7, sh, 0, .012, 0, { depthWrite: false }); m.rotation.x = -Math.PI / 2; m.renderOrder = -1; return m; });
  W.wave = plane(5.6, 4.3, t.wave, 0, 1.7, -.6); W.wave.visible = false; W.wave.renderOrder = 3;
  W.tv = new T.Group(); const sm = new T.MeshBasicMaterial({ color: 0x3a2c24 }), tm = new T.MeshBasicMaterial({ map: t.tv }); W.tv.add(new T.Mesh(new T.BoxGeometry(1.7, .3, 1), [sm, sm, tm, sm, sm, sm])); W.tv.visible = false; S.add(W.tv);
  const orb = glow([[0, '#fff'], [.25, 'rgba(255,255,255,.9)'], [.5, 'rgba(255,255,255,.35)'], [1, 'rgba(255,255,255,0)']]);
  W.orbs = [0, 1, 2, 3].map(() => { const g = new T.Group(); for (const s of [1.5, .8]) { const m = new T.Mesh(new T.PlaneGeometry(s, s), new T.MeshBasicMaterial({ map: orb, transparent: true, blending: T.AdditiveBlending, depthWrite: false })); g.add(m); } g.visible = false; S.add(g); return g; });
  W.aura = plane(3, 3.4, orb, 0, 1, -.3, { blending: T.AdditiveBlending, depthWrite: false }); W.aura.visible = false;
}
const files = {}, inst = [null, null];
const b64 = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
async function fetchChar(id, prog) {
  if (files[id]) { prog?.(1); return files[id]; }
  const r = await fetch(id + '.json'); if (!r.ok) throw Error('fighter file'); const EST = 2.9e6, rd = r.body?.getReader?.(); let txt;
  if (rd) { const parts = []; let n = 0; for (; ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; prog?.(Math.min(.97, n / EST)); } txt = await new Blob(parts).text(); } else txt = await r.text();
  const [rec] = JSON.parse(txt); files[id] = { glb: b64(rec.glb).buffer, flip: rec.flip }; prog?.(1); return files[id];
}
const CLIP = { idle: 'Guard', walk: 'Walk', back: 'Walk', dash: 'Dash', duck: 'Duck', block: 'Block', jump: 'Jump', hit: 'Hit', fall: 'Fall', down: 'Fall', ko: 'Fall', up: 'Up', win: 'Win' };
Object.setPrototypeOf(CLIP, null);
async function makeChar(id, slot) {
  const file = await fetchChar(id), g = await new GLTFLoader().parseAsync(file.glb.slice(0), ''); const u = { a: { value: new T.Color(.25, .7, 1.5) }, b: { value: new T.Color(1.9, .65, .15) }, k: { value: new T.Color(1.15, 1.05, 1) } }; let mesh;
  g.scene.traverse(o => { if (!o.isMesh) return; mesh = o; o.frustumCulled = false; o.material.onBeforeCompile = h => { h.uniforms.uA = u.a; h.uniforms.uB = u.b; h.uniforms.uK = u.k; h.vertexShader = h.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vNN;').replace('#include <project_vertex>', '#include <project_vertex>\nvNN=normalize(transformedNormal);');
    h.fragmentShader = h.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vNN;uniform vec3 uA;uniform vec3 uB;uniform vec3 uK;').replace('#include <opaque_fragment>', `vec3 n=normalize(vNN);if(!gl_FrontFacing)n=-n;float key=smoothstep(-.35,.95,dot(n,normalize(vec3(-.25,.75,.62))));float l=dot(outgoingLight,vec3(.3,.6,.1));vec3 bs=mix(vec3(l),outgoingLight,.9);bs*=uK*(.36+1.05*key);float f=pow(clamp(1.-n.z,0.,1.),2.2);bs+=(uA*smoothstep(.0,.9,-n.x+.25*n.y)+uB*smoothstep(.0,.9,n.x+.25*n.y))*f*(.35+1.8*l);outgoingLight=bs;\n#include <opaque_fragment>`); }; });
  const root = new T.Group(); root.add(g.scene); S.add(root); const mx = new T.AnimationMixer(g.scene), ac = {}; for (const a of g.animations) { const c = ac[a.name] = mx.clipAction(a); c.play(); c.setEffectiveWeight(0); }
  let flip = null; const base = mesh.material.map; if (file.flip) { const im = new Image(); im.src = 'data:image/jpeg;base64,' + file.flip; await im.decode(); flip = new T.Texture(im); flip.colorSpace = T.SRGBColorSpace; flip.flipY = false; flip.anisotropy = 4; flip.needsUpdate = true; }
  let was = 'Guard', wt = 0, now = 'Guard', nt = 0, fade = 1;
  const me = { id, root, u, set(n, t) { const a = ac[n] || ac.Guard, D = a.getClip().duration; return [a, n === 'Guard' || n === 'Walk' || n === 'Win' ? ((t % D) + D) % D : clamp(t, 0, D - .002)]; },
    pose(clip, t, dt) { if (clip !== now || t < nt - .05) { was = now; wt = nt; fade = 0; now = clip; } nt = t; fade = Math.min(1, fade + dt / .075); for (const k in ac) ac[k].setEffectiveWeight(0); const [a, ta] = me.set(now, t); a.time = ta; if (fade < 1 && was !== now) { const [b, tb] = me.set(was, wt); b.time = tb; b.setEffectiveWeight(1 - fade); a.setEffectiveWeight(Math.max(.001, fade)); } else a.setEffectiveWeight(1); mx.update(0); },
    face(d) { root.scale.x = d; if (flip) { const m = d < 0 ? flip : base; if (mesh.material.map !== m) { mesh.material.map = m; } } },
    free() { S.remove(root); g.scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); } }); flip?.dispose(); } };
  if (inst[slot]) inst[slot].free(); inst[slot] = me; return me;
}
function drawFighter(c, f, i, dt, time) {
  let clip, t = f.t; if (f.s === 'atk') { clip = MV[f.mv].c; t = f.t + (MV[f.mv].off || 0); if (f.mv === 'sup' && f.t > .85) { clip = 'Surf'; } if (f.mv === 'jab') t *= 1.1; if (f.mv === 'cross') t *= 1.12; } else clip = CLIP[f.s] || 'Guard';
  if (f.s === 'idle') t = time + i * .37; if (f.s === 'walk') t = f.t * 1.05; if (f.s === 'back') t = 100 - f.t * .9; if (f.s === 'duck') t = Math.min(f.t, .2); if (f.s === 'block') t = Math.min(f.t, .12) + (f.bt > 0 ? 0 : .04); if (f.s === 'down' || f.s === 'ko') t = .95; if (f.s === 'fall') t = f.t * 1.05; if (f.s === 'up') t = f.t * 1.27;
  c.pose(clip, t, dt); let y = f.y; const fly = f.s === 'atk' && f.mv === 'fly'; if (fly) y = Math.max(0, f.y - .25); const surf = f.s === 'atk' && f.mv === 'sup' && f.t > .85; if (surf) y += .32;
  c.root.position.set(f.x, y, i ? .02 : 0); c.face(f.d); const hot = f.fl > 0 ? 1 + f.fl * 5 : 1; if (f.fl > 0) f.fl -= dt; c.u.k.value.setRGB(1.15 * hot, 1.05 * hot, hot); if (mirror && i) c.u.k.value.multiply(new T.Color(.72, .85, 1.35));
  W.sh[i].position.x = f.x; W.sh[i].material.opacity = clamp(1 - f.y * .6); if (surf) { W.tv.visible = true; W.tv.position.set(f.x, .15, 0); W.tv.rotation.set(.2, 0, -.08 * f.d); }
  if (f.s === 'atk' && f.mv === 'sup') { W.aura.visible = true; W.aura.position.set(f.x, 1.05, -.35); W.aura.material.color.setHex(CH[f.id].tint); W.aura.material.opacity = .55 + .25 * Math.sin(time * 40); }
}
let mirror = false, shake = 0, camX = 0, camD = 6.5, sparks = [], pops = [];
const v3 = new T.Vector3(), proj = (x, y) => { v3.set(x, y, .4).project(cam); return [(v3.x + 1) * VW / 2, (1 - v3.y) * VH / 2]; };
function burst(x, y, p, bl, tint) { const [sx, sy] = proj(x, y), n = bl ? 10 : 14 + p * 1.6, k = VH / 620; pops.push({ x: sx, y: sy, t: 0, r: (bl ? 46 : 70 + p * 7) * k, bl }); for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = (140 + Math.random() ** 2 * 900) * k * (bl ? .6 : 1); sparks.push({ x: sx, y: sy, vx: Math.cos(a) * v, vy: Math.sin(a) * v * .8, t: 0, l: .25 + Math.random() * .5, c: bl ? '190,215,255' : tint || '255,170,80' }); } if (sparks.length > 220) sparks.splice(0, sparks.length - 220); }
function drawFx(dt, time) {
  X.clearRect(0, 0, VW, VH); if (!$('stage')) return; X.globalCompositeOperation = 'source-over'; X.strokeStyle = 'rgba(190,215,240,.16)'; X.lineWidth = 1; X.beginPath(); for (let i = 0; i < 46; i++) { const x = (i * 97.3) % (VW + 60), y = ((i * 211 + time * (900 + i * 9)) % (VH + 120)) - 60; X.moveTo(x, y); X.lineTo(x - 5, y + 34); } X.stroke();
  X.globalCompositeOperation = 'lighter'; X.lineCap = 'round';
  for (const p of pops) { p.t += dt; const k = p.t / .26; if (k >= 1) continue; const r = p.r * (.6 + k * .9), g = X.createRadialGradient(p.x, p.y, 0, p.x, p.y, r); g.addColorStop(0, `rgba(255,248,230,${1 - k})`); g.addColorStop(.3, p.bl ? `rgba(120,170,255,${.6 * (1 - k)})` : `rgba(255,150,60,${.7 * (1 - k)})`); g.addColorStop(1, 'rgba(0,0,0,0)'); X.fillStyle = g; X.fillRect(p.x - r, p.y - r, 2 * r, 2 * r); } pops = pops.filter(p => p.t < .26);
  for (const s of sparks) { s.t += dt; const k = s.t / s.l; if (k >= 1) continue; s.vx *= .95; s.vy = s.vy * .95 + 900 * dt; s.x += s.vx * dt; s.y += s.vy * dt; X.strokeStyle = `rgba(${s.c},${1 - k})`; X.lineWidth = 2.6 * (1 - k) + .6; X.beginPath(); X.moveTo(s.x, s.y); X.lineTo(s.x - s.vx * .03, s.y - s.vy * .03); X.stroke(); } sparks = sparks.filter(s => s.t < s.l);
}
function drawWorld(dt, time) {
  const pu = SND.pulse(), sup = G && G.f.some(f => f.s === 'atk' && f.mv === 'sup' && f.t < .85) ? .4 : 1; for (const m of [W.sky, W.street, W.gr, W.props]) m.material.color.setRGB(.24 * sup * (1 + .35 * pu), .27 * sup * (1 + .32 * pu), .36 * sup * (1 + .42 * pu));
  W.fires.forEach((F, j) => { F.h.material.opacity = .26 + .07 * Math.sin(time * 13 + j) + .12 * pu; F.p.forEach((m, i) => { const k = (time * (1.1 + i * .07) + i / 7) % 1; m.position.set(F.x + Math.sin(time * 6 + i * 2) * .08 * k, .95 + k * .95, -1.7); m.scale.setScalar(1.15 * (1 - k * .8)); m.material.opacity = .75 * (1 - k); }); });
}
let evSeen = 0;
function hear(list) {
  for (const e of list) { if (e[0] <= evSeen) continue; evSeen = e[0]; const [, t, ...a] = e;
    if (t === 'hit') { const [x, y, p, bl, by, cmb, beat] = a; burst(x, y, p, bl, beat ? '150,220,255' : null); SND.hit(p, bl); shake = Math.max(shake, bl ? .02 : .03 + p * .004); if (!bl) G.f[1 - by].fl = .09; if (cmb >= 2 || beat) combo(by, cmb, beat); if (p >= 30) { SND.boom(); } if (navigator.vibrate && !bl && p >= 8) try { navigator.vibrate(18); } catch { } }
    else if (t === 'whiff') SND.whiff(); else if (t === 'thud') { SND.hit(6); shake = Math.max(shake, .04); } else if (t === 'shot') SND.shot(); else if (t === 'super') { SND.wave(); say(G.f[a[0]].id === 'surf' ? 'Channel change!' : 'Full power!', .8, 1); } else if (t === 'wave') SND.wave(); else if (t === 'ko') { SND.boom(); say('K.O.', 2.2); shake = .12; } else if (t === 'time') { SND.boom(); say('Time', 2.2); } else if (t === 'empty') SND.tick(); }
}
let cbT = [0, 0];
function combo(i, n, beat) { const e = $(i ? 'c2' : 'c1'); e.textContent = ''; if (n >= 2) e.append(n + ' hits'); if (beat) { const s = document.createElement('small'); s.textContent = 'On the beat'; e.append(s); } e.classList.add('on'); cbT[i] = .9; }
let sayT = 0; function say(t, d = 1, small) { const e = $('msg'); e.textContent = t; e.style.fontSize = small || t.length > 9 ? 'clamp(34px,10vmin,96px)' : ''; sayT = d; }
const H = ['.a', '.b'].map(k => { const r = document.querySelector('#hud ' + k); return { i: r.querySelector('.hp i'), u: r.querySelector('.hp u'), m: r.querySelector('.mt i'), mt: r.querySelector('.mt'), n: r.querySelector('.nm span'), w: r.querySelector('.nm em') }; });
function hud() { G.f.forEach((f, i) => { const h = H[i], s = `scaleX(${(f.hp / CH[f.id].hp).toFixed(3)})`; if (h.s !== s) { h.s = s; h.i.style.transform = h.u.style.transform = s; } h.m.style.transform = `scaleX(${(f.m / 100).toFixed(2)})`; h.mt.classList.toggle('full', f.m >= 100); const w = '●'.repeat(f.w); if (h.w.textContent !== w) h.w.textContent = w; }); const t = String(Math.ceil(G.tm)); if ($('tm').textContent !== t) $('tm').textContent = t; }
let phSeen = '';
function phases() { const k = G.ph + G.rd + (G.ph === 'intro' ? (G.pt < .3 ? 0 : G.pt < 1.55 ? 1 : 2) : ''); if (k === phSeen) return; phSeen = k; if (G.ph === 'intro') { if (k.endsWith('1') && G.pt >= .3 && G.pt < 1.55) { say(G.f[0].w && G.f[1].w ? 'Final round' : 'Round ' + G.rd, 1.1); SND.boom(); } else if (G.pt >= 1.55) { say('Fight!', .85); SND.lock(); } } else if (G.ph === 'win') say(G.win < 0 ? 'Draw' : CH[G.f[G.win].id].n + ' wins', 2.4, 1); }
function render(dt, time) {
  drawWorld(dt, time); W.tv.visible = W.aura.visible = false; let cx = 0, need = 3.4;
  if (G && inst[0] && inst[1]) {
    G.f.forEach((f, i) => { drawFighter(inst[i], f, i, dt, time); }); const [a, b] = G.f; cx = (a.x + b.x) / 2; need = Math.abs(a.x - b.x) + 2.35; if (G.ph === 'win' && G.win >= 0) { cx = G.f[G.win].x; need = 2.6; } const top = Math.max(a.y, b.y); camY = mix(camY, 1.12 + top * .28, .1);
    W.orbs.forEach((o, i) => { const s = G.shots[i]; o.visible = !!s; if (s) { o.position.set(s.x, s.y, .3); o.rotation.z = time * 9; const k = 1 + .15 * Math.sin(time * 40); o.scale.set(k, k, k); o.children[0].material.color.setHex(CH[G.f[s.o].id].tint); o.children[1].material.color.setHex(0xffffff); } });
    const w = G.wave; W.wave.visible = !!w; if (w) { W.wave.position.set(w.x - w.d * 1.9, 1.75 + .08 * Math.sin(time * 14), -.5); W.wave.scale.x = -w.d; W.wave.material.color.setHex(G.f[w.o].id === 'surf' ? 0xffffff : CH[G.f[w.o].id].tint); }
  }
  camX = mix(camX, clamp(cx, -ARENA + 1, ARENA - 1), 1 - Math.pow(.0008, dt)); const want = Math.max(need / (.536 * cam.aspect), 4.7); camD = mix(camD, want, 1 - Math.pow(.004, dt)); shake *= Math.pow(.002, dt); const j = () => (Math.random() - .5) * shake * 2;
  cam.position.set(camX * .95 + j() + Math.sin(time * .3) * .08, camY - .1 + j(), camD); cam.lookAt(camX + j() * .5, camY, 0); R.render(S, cam); drawFx(dt, time);
}
let camY = 1.12;

// ---------- input ----------
const KEY = {}, TC = { x: 0, y: 0, B: 0 }, ONE = { P: 0, K: 0, S: 0 };
addEventListener('keydown', e => { if (e.repeat || e.target.tagName === 'INPUT') return; KEY[e.code] = 1; if (mode === 'fight') { if (e.code === 'KeyJ') ONE.P = 1; if (e.code === 'KeyK') ONE.K = 1; if (e.code === 'KeyI') ONE.S = 1; if (e.code === 'Escape') showPause(); if (/Arrow|Space/.test(e.code)) e.preventDefault(); } }); addEventListener('keyup', e => { KEY[e.code] = 0; });
// Every held control can be let go from one place, so a "finger up" the phone never reports cannot leave it held.
const HELD = [];
const letGo = () => { for (const h of HELD) h.drop(); };
{ const pad = $('pad'), nub = $('stk').firstElementChild; let id = null, last = null, old = null; // old: a finger that lost the stick but may still be down
  const mv = e => { last = { id: e.pointerId, x: e.clientX, y: e.clientY }; const b = $('stk').getBoundingClientRect(); let x = (e.clientX - b.left - b.width / 2) / (b.width / 2), y = (e.clientY - b.top - b.height / 2) / (b.height / 2); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } TC.x = x; TC.y = y; nub.style.transform = `translate(${x * 40}px,${y * 40}px)`; };
  const drop = () => { if (id !== null) old = last; id = null; TC.x = TC.y = 0; nub.style.transform = ''; };
  const take = e => { id = e.pointerId; old = null; try { pad.setPointerCapture(id); } catch { } mv(e); };
  const end = e => { if (e.pointerId === id) { const o = old; drop(); old = o; } else if (old?.id === e.pointerId) old = null; };
  pad.addEventListener('pointerdown', e => { const o = id !== null ? last : null; take(e); old = o; e.preventDefault(); }); // the newest finger always gets the stick
  pad.addEventListener('pointermove', e => { if (e.pointerId === id) mv(e); else if (id === null && old?.id === e.pointerId && Math.hypot(e.clientX - old.x, e.clientY - old.y) > 12) take(e); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(n, end);
  HELD.push({ el: pad, drop });
  document.querySelectorAll('#btn b').forEach(b => { const k = b.dataset.k, on = new Set(), drop = () => { on.clear(); b.classList.remove('dn'); if (k === 'B') TC.B = 0; }, up = e => { on.delete(e.pointerId); if (!on.size) drop(); };
    b.addEventListener('pointerdown', e => { e.preventDefault(); on.add(e.pointerId); b.classList.add('dn'); try { b.setPointerCapture(e.pointerId); } catch { } if (k === 'B') TC.B = 1; else ONE[k] = 1; }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, up); HELD.push({ el: b, drop }); });
  // Each touch event lists every finger really on the screen: let go of any control that has none.
  const check = e => { for (const h of HELD) if (![...e.touches].some(t => h.el.contains(t.target))) h.drop(); }; for (const n of ['touchstart', 'touchend', 'touchcancel']) addEventListener(n, check, { capture: true, passive: true });
  const away = () => { letGo(); for (const k in KEY) KEY[k] = 0; }; addEventListener('blur', away); addEventListener('pagehide', away); document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
  for (const n of ['touchmove', 'gesturestart', 'dblclick']) document.addEventListener(n, e => { if (mode === 'fight') e.preventDefault(); }, { passive: false }); document.addEventListener('contextmenu', e => { if (!e.target.closest?.('input,textarea')) e.preventDefault(); }); }
function readInput() { const i = noIn(); const x = (KEY.ArrowRight || KEY.KeyD ? 1 : 0) - (KEY.ArrowLeft || KEY.KeyA ? 1 : 0); i.x = x || (Math.abs(TC.x) > .34 ? Math.sign(TC.x) : 0); i.u = KEY.ArrowUp || KEY.KeyW || TC.y < -.58 ? 1 : 0; i.dn = KEY.ArrowDown || KEY.KeyS || TC.y > .52 ? 1 : 0; i.b = KEY.KeyL || TC.B ? 1 : 0; for (const k in ONE) { i[k] = ONE[k]; ONE[k] = 0; } return i; }

// ---------- online: the host runs the match, both sides share state through presence ----------
const NET = { on: false, room: null, host: false, inp: [0, 0, 0, 0], seen: [0, 0, 0], peer: null, last: 0, ld: 0, sent: 0, unsub: null };
let roomApi = null, roomAsked = null;
const getRoom = () => roomAsked ||= (async () => { try { const p = window.claude?.use?.('room'); if (!p) return roomApi = FRIENDS.ready() ? FRIENDS : null; roomApi = await Promise.race([p, new Promise(r => setTimeout(() => r(null), 12000))]); if (!roomApi) roomAsked = null; return roomApi; } catch { return null; } })();
const num = (v, d = 0) => Number.isFinite(v) ? v : d;
const packF = f => [+f.x.toFixed(3), +f.y.toFixed(3), f.d, +f.hp.toFixed(1), Math.round(f.m), f.s, +f.t.toFixed(3), f.mv, f.w, +(f.bt || 0).toFixed(2)];
const pack = () => ({ f: G.f.map(packF), ph: G.ph, pt: +G.pt.toFixed(2), rd: G.rd, tm: +G.tm.toFixed(1), sh: G.shots.map(s => [+s.x.toFixed(2), s.y, s.d, s.o]), wv: G.wave ? [+G.wave.x.toFixed(2), G.wave.d, G.wave.o] : null, ev: G.ev.slice(-9), win: G.win });
function unpack(s) {
  if (!s || !Array.isArray(s.f) || s.f.length !== 2) return; s.f.forEach((a, i) => { if (!Array.isArray(a)) return; const f = G.f[i], st = String(a[5]), same = f.s === st && f.mv === (a[7] || null); f.nx = clamp(num(a[0]), -9, 9); f.ny = clamp(num(a[1]), 0, 5); f.d = a[2] < 0 ? -1 : 1; f.hp = clamp(num(a[3]), 0, CH[f.id].hp); f.m = clamp(num(a[4]), 0, 100); if (!same || Math.abs(f.t - num(a[6])) > .14) f.t = clamp(num(a[6]), 0, 99); f.s = CLIP[st] || st === 'atk' ? st : 'idle'; f.mv = MV[a[7]] ? a[7] : null; if (f.s === 'atk' && !f.mv) f.s = 'idle'; f.w = clamp(num(a[8]), 0, 2) | 0; f.bt = num(a[9]); });
  if (['intro', 'fight', 'ko', 'win', 'over'].includes(s.ph)) G.ph = s.ph; G.pt = num(s.pt); G.rd = clamp(num(s.rd, 1), 1, 9); G.tm = clamp(num(s.tm), 0, 60); G.win = [0, 1].includes(s.win) ? s.win : -1; G.shots = (Array.isArray(s.sh) ? s.sh : []).slice(0, 4).map(a => ({ x: num(a?.[0]), y: 1.3, d: a?.[2] < 0 ? -1 : 1, o: a?.[3] ? 1 : 0 })); G.wave = Array.isArray(s.wv) ? { x: num(s.wv[0]), d: s.wv[1] < 0 ? -1 : 1, o: s.wv[2] ? 1 : 0, t: 0 } : null;
  if (Array.isArray(s.ev)) hear(s.ev.filter(e => Array.isArray(e) && Number.isFinite(e[0]) && (e[1] !== 'hit' || e.slice(2, 9).every(Number.isFinite)) && (e[1] !== 'super' || e[2] === 0 || e[2] === 1)));
}
function netSend(now) { if (!NET.room || now - NET.sent < (NET.host ? .045 : .035)) return; NET.sent = now; NET.room.presence(NET.host ? { r: 'h', c: NET.me, ld: NET.ld, s: G ? pack() : null } : { r: 'g', c: NET.me, ld: NET.ld, i: NET.inp, fc: NET.fc }).catch(() => { }); }
const netFoe = () => NET.room?.peers().find(p => !p.sameTab && p.kind === 'viewer' && p.presence?.r === (NET.host ? 'g' : 'h') && CH[p.presence?.c]) || null;
const netIn = () => { const a = netFoe()?.presence.i, i = noIn(); if (!Array.isArray(a)) return i; const b = num(a[0]) | 0; i.x = b & 1 ? 1 : b & 2 ? -1 : 0; i.u = b & 4 ? 1 : 0; i.dn = b & 8 ? 1 : 0; i.b = b & 16 ? 1 : 0; ['P', 'K', 'S'].forEach((k, j) => { const n = num(a[j + 1]); if (n > NET.seen[j]) i[k] = 1; NET.seen[j] = n; }); return i; };
// A waiting match is remembered in this tab: a phone may throw the page away while its owner is off sending the invite.
// on: still waiting. sent: the invite went out, so its code is used again. priv: hidden from the lobby, so a stranger can't take the friend's place.
const HOSTED = { get() { try { const h = JSON.parse(sessionStorage.getItem('cs-host')); return h && /^[A-Z]{4}$/.test(h.code) && CH[h.c] && Date.now() - h.at < 18e5 ? h : null; } catch { return null; } }, set(h) { try { if (h) sessionStorage.setItem('cs-host', JSON.stringify(h)); else sessionStorage.removeItem('cs-host'); } catch { } }, put(o) { const h = HOSTED.get(); if (h) HOSTED.set({ ...h, ...o }); } };
let priv = false, loaded; const LOADED = new Promise(r => { loaded = r; });
const lbBack = () => { $('lbA').hidden = false; $('lbB').hidden = true; $('lbF').hidden = false; };
async function netOpen(code, host, lob = '', room = '', inv = false) { // lob, room: a player tapped in the lobby and their channel (no code). inv: the code came from an invite link
  $('lbA').classList.add('busy'); $('bRetry').hidden = true; if (inv) { $('lbA').hidden = $('lbF').hidden = $('bInv').hidden = true; $('lbB').hidden = false; $('code').textContent = code; }
  const m = $('lbMsg'); if (!window.ready) { const w = NET.tk = {}; m.textContent = 'Loading the game, then joining your friend…'; await LOADED; if (NET.tk !== w) return; }
  m.textContent = 'Connecting…'; const api = await getRoom(); if (!api) { if (inv) lbBack(); $('lbA').classList.remove('busy'); m.textContent = 'Online play needs both people signed in to Claude and invited to this game with Share. You can still fight the computer.'; return; }
  const retry = () => { const b = $('bRetry'); b.hidden = false; b.onclick = () => { SND.init(); netOpen(code, false, lob, lob && room, inv); }; };
  const look = inv ? 'Joining your friend\'s match…' : 'Looking for match ' + code + '…';
  const tk = NET.tk = {}; let link; try { room ||= api === FRIENDS ? await FRIENDS.roomFor(code) : 'cs-' + code.toLowerCase(); link = await api.join(room); } catch { if (NET.tk !== tk) return; $('lbA').classList.remove('busy'); if (inv) { lbBack(); retry(); } m.textContent = api === FRIENDS ? 'Online play can\'t be reached right now. Check your internet and try again in a minute. You can still fight the computer.' : 'Could not open that match. Try again in a moment.'; return; }
  if (NET.tk !== tk) { link.leave().catch(() => { }); return; } NET.room = link;
  NET.fc = api === FRIENDS && !lob ? code : null; // the typed code: proof of a friend, needed for voice and video
  NET.on = true; NET.host = host; NET.me = pick; NET.ld = 0; NET.seen = [0, 0, 0]; NET.inp = [0, 0, 0, 0]; NET.peer = null; G = null;
  await NET.room.presence({ r: host ? 'h' : 'g', c: pick, ld: 0, s: null, i: NET.inp, fc: host ? undefined : NET.fc }).catch(() => { });
  if (host) { $('lbA').hidden = true; $('lbB').hidden = false; $('lbF').hidden = true; $('bInv').hidden = !hasLobby(); $('code').textContent = code; m.textContent = hostWait(); HOSTED.set({ code, c: pick, at: Date.now(), on: 1, sent: HOSTED.get()?.code === code && HOSTED.get().sent, priv }); if (!priv) LOB?.list({ c: pick, room, hint: code.slice(0, 2) }); } else m.textContent = lob ? 'Connecting to ' + lob + '…' : look;
  clearInterval(NET.iv); let wait = 0; NET.iv = setInterval(() => { if (!NET.on) return clearInterval(NET.iv); const p = netFoe(); if (p) { clearInterval(NET.iv); if (host) HOSTED.set(null); if (inv) APP.inviteDone(); lobbyClose(); NET.peer = p.peer; if (hasLobby()) talkStart(host, !!NET.fc && (!host || p.presence.fc === NET.fc)); const foe = p.presence.c; startMatch(host ? pick : foe, host ? foe : pick); } else if (NET.room?.old && !(host && NET.room.old === 'them')) { const o = NET.room.old; netClose(); m.textContent = o === 'me' ? APP.oldText() : 'The other player has an older version of the game. They need to refresh or reopen it, then try again.'; $('lbA').hidden = false; $('lbB').hidden = true; $('lbF').hidden = false; } else if (!host && NET.room?.full) { m.textContent = 'That match already started with someone else. ' + (lob ? 'Pick another player, or create your own match.' : inv ? 'Ask your friend for a new link.' : 'Ask your friend to create a new one.'); netClose(); if (inv) { APP.inviteDone(); lbBack(); } } else if (NET.room?.state === 'left') { netClose(); m.textContent = 'The other player left. Pick someone else or create a new match.'; lbBack(); if (inv) APP.inviteDone(); } else if (NET.room?.state === 'failed') { netClose(); if (inv) lbBack(); m.textContent = 'Your phones couldn\'t connect directly. Try again, or have one of you switch between Wi-Fi and cell data.'; retry(); } else if (NET.room?.state === 'linking') { NET.found = 1; m.textContent = 'Found ' + (host ? 'a player' : lob || 'your match') + '. Connecting your phones…'; } else if (NET.found) { NET.found = 0; m.textContent = host ? NET.room.misses ? 'That player\'s phone couldn\'t connect to yours. You\'re still waiting. If it keeps happening, switch between Wi-Fi and cell data.' : hostWait() : look; } else if (NET.room?.online === false) { m.textContent = 'Connection lost. Trying to get back…'; NET.lost = 1; } else if (NET.lost) { NET.lost = 0; m.textContent = host ? hostWait() : look; } else if (!host && ++wait === 40) { if (lob) { netClose(); m.textContent = lob + ' just left. Pick another player.'; } else m.textContent = inv ? 'Your friend isn\'t on their waiting screen right now. Stay here: the fight starts when they come back to it. If this is an old link, ask them for a new one.' : 'No one is waiting with that code yet. Check it with your friend.'; } }, 250);
}
// ---------- voice and video, only with a friend who typed the code ----------
let TALK = null, lag = 0, lagT = 0, whyNow = '', whyOld = '', whyT = 0, askNow = '', askT = 0;
// A lobby player may be a stranger: ask during the fight, without stopping it. No answer in 20 seconds means no.
function askShow(dt) { const on = !!askNow; if ($('tAsk').classList.contains('on') !== on) { $('tAsk').classList.toggle('on', on); askT = 20; if (on) $('tQ').textContent = 'Turn on ' + askNow + ' with this player? You may not know them.'; } else if (on && (askT -= dt) <= 0) TALK?.answer(false); }
// Say why voice or video isn't on, for 12 seconds of the fight each time the reason changes.
function whyShow(dt) { if (whyNow !== whyOld) { whyOld = whyNow; whyT = 12; $('tWhy').textContent = whyNow; } else if (whyT > 0 && (whyT -= dt) <= 0) $('tWhy').textContent = ''; }
function talkStart(host, friend) {
  TALK?.close(); lag = lagT = 0; TALK = CHAT.start(NET.room, host, s => talkPaint(s, host ? 0 : 1), !friend); }
function talkPaint(s, me) {
  const put = (i, t) => { const v = $('cam' + i); $('hud').classList.toggle('v' + i, !!t); v.classList.toggle('me', i === me); if (v.track !== (t || null)) { v.track = t || null; v.srcObject = t ? new MediaStream([t]) : null; if (t) v.play().catch(() => { }); } };
  whyNow = s ? s.why : ''; askNow = s ? s.ask : ''; $('tEnd').hidden = !s?.end; if (!askNow) $('tAsk').classList.remove('on'); put(me, s?.mine); put(1 - me, s?.theirs); $('talk').classList.toggle('on', !!(s && (s.voice || s.video)));
  for (const [id, has, on, n] of [['tMic', s?.voice, s?.mic, 'Mic'], ['tCam', s?.video, s?.cam, 'Cam']]) { const b = $(id); b.hidden = !has; b.setAttribute('aria-pressed', !!on); b.textContent = n + (on ? ' on' : ' off'); }
}
$('tNo').addEventListener('click', () => TALK?.answer(false)); $('tYes').addEventListener('click', () => TALK?.answer(true)); $('tEnd').addEventListener('click', () => TALK?.answer(false));
$('tMic').addEventListener('click', () => TALK?.toggle('voice')); $('tCam').addEventListener('click', () => { lag = lagT = 0; TALK?.toggle('video'); });
// The fight comes first: if the picture drops under 24 a second for 4 seconds, video stops.
function talkWatch(dt) { if (!TALK?.watching || dt > 1) { lag = lagT = 0; return; } lagT += dt; lag++; if (lagT < 4) return; const fps = lag / lagT; lag = lagT = 0; if (fps < 24) { TALK.tooSlow(); say('Video off to keep the fight smooth', 1.8, 1); } }

function netClose() { TALK?.close(); TALK = null; whyNow = whyOld = ''; whyT = 0; $('tWhy').textContent = ''; NET.tk = null; NET.lost = NET.found = 0; LOB?.unlist(); $('lbA').classList.remove('busy'); clearInterval(NET.iv); NET.on = false; NET.room?.leave().catch(() => { }); NET.room = null; }

// ---------- open lobby: tapping a waiting player uses their match code behind the scenes ----------
let LOB = null; const hostWait = () => LOB ? priv ? 'Waiting for your friend. Only someone with your link or code can join. If you switch apps, come back to this screen for the fight.' : 'You\'re in the lobby as ' + CH[pick].n + '. Anyone can tap your name to fight you. Want a friend instead? Send them an invite.' : 'Tell your friend to open this game, tap Play online, and enter this code.';
const newCode = () => { const A = 'ABCDEFGHJKMNPRSTUVWXYZ'; return Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); };
function lobbyShow(list, ok) {
  const L = $('lobL'), seen = new Set(), rows = []; for (const { data: d } of list) { if (rows.length >= 20) break; if (!d || typeof d.c !== 'string' || !CH[d.c] || typeof d.room !== 'string' || !/^cs-[0-9a-f]{16}$/.test(d.room) || typeof d.hint !== 'string' || !/^[A-Z]{2}$/.test(d.hint) || seen.has(d.room)) continue; seen.add(d.room); rows.push({ c: d.c, room: d.room, hint: d.hint + '••' }); }
  $('lobT').textContent = ok === false ? 'The lobby can\'t be reached right now. Trying again…' : !ok ? 'Opening the lobby…' : rows.length ? (rows.length === 1 ? '1 player is' : rows.length + ' players are') + ' looking for a fight' : 'Nobody is waiting right now. Create a match and the next person can pick you.';
  L.replaceChildren(...rows.map(r => { const b = document.createElement('button'), i = document.createElement('img'), n = document.createElement('b'), u = document.createElement('u'); b.type = 'button'; b.style.cssText = `--c1:${CH[r.c].c[0]};--c2:${CH[r.c].c[1]}`; i.src = `p-${r.c}.webp`; i.alt = ''; n.textContent = CH[r.c].n; const s = document.createElement('small'); s.textContent = 'Code ' + r.hint; n.append(s); u.textContent = 'Fight'; b.append(i, n, u); b.addEventListener('click', () => { if ($('lbA').classList.contains('busy')) return; SND.init(); SND.tick(); netOpen('', false, CH[r.c].n, r.room); }); return b; }));
}
const hasLobby = () => !window.claude && FRIENDS.ready();
function lobbyOpen() { const on = hasLobby(); $('lob').hidden = !on; if (!on || LOB) return; lobbyShow([], null); LOB = FRIENDS.lobby(lobbyShow); }
function lobbyClose() { LOB?.close(); LOB = null; }
function goLobby() { menuMode(true); $('lbA').hidden = false; $('lbB').hidden = true; $('lbMsg').textContent = ''; $('lbMe').textContent = 'You are ' + CH[pick].n; $('lbF').hidden = false; $('bRetry').hidden = true; show('lobby'); lobbyOpen(); }
const again = () => hasLobby() ? ['Back to the lobby', () => { SND.play('menu'); goLobby(); }] : null;

// ---------- screens ----------
let mode = 'menu', pick = 'surf', ladder = 0, foes = [], ai = null, paused = false, want = 'arc';
const show = id => { document.querySelectorAll('.scr').forEach(s => s.classList.toggle('on', s.id === id)); };
const menuMode = m => { document.body.classList.toggle('menu', m); size(); };
function toMenu() { netClose(); lobbyClose(); mode = 'menu'; paused = false; G = null; for (const i of [0, 1]) { } $('hud').classList.remove('on'); $('ctl').classList.remove('on'); $('bP').style.display = 'none'; $('msg').textContent = ''; menuMode(true); show('title'); SND.play('menu'); demo(); }
function demo() { if (inst[0] && inst[1]) { newMatch(inst[0].id, inst[1].id); G.ph = 'demo'; G.f[0].x = -1.3; G.f[1].x = 1.3; } }
$('grid').innerHTML = IDS.map(k => `<button id="g-${k}" aria-pressed="false" style="--c1:${CH[k].c[0]};--c2:${CH[k].c[1]}"><img src="p-${k}.webp" alt=""><span>${CH[k].n}</span></button>`).join('');
function choose(k) { pick = k; $('inv').hidden = want !== 'inv'; IDS.forEach(i => $('g-' + i).setAttribute('aria-pressed', i === k)); $('bio').textContent = CH[k].bio; }
IDS.forEach(k => $('g-' + k).addEventListener('click', () => { SND.tick(); choose(k); fetchChar(k).catch(() => { }); }));
const go = (id, fn) => $(id).addEventListener('click', () => { SND.init(); SND.tick(); fn(); });
go('bArc', () => { want = 'arc'; SND.play('menu'); choose(pick); show('select'); }); go('bNet', () => { want = 'net'; SND.play('menu'); if (hasLobby()) { goLobby(); return; } choose(pick); show('select'); getRoom(); }); go('bSwap', () => { want = 'net'; choose(pick); show('select'); }); go('bHow', () => { SND.play('menu'); show('how'); }); go('bHowX', () => show('title'));
const chatShow = (t = '') => { for (const [id, k] of [['swVoice', 'voice'], ['swVideo', 'video']]) $(id).setAttribute('aria-checked', CHAT.prefs[k]); $('chM').textContent = t || 'You both need it on. In lobby matches, you\'re both asked first.'; };
for (const [id, k] of [['swVoice', 'voice'], ['swVideo', 'video']]) go(id, async () => { const b = $(id); if (b.disabled) return; b.disabled = true; const bad = await CHAT.turn(k, !CHAT.prefs[k]); b.disabled = false; chatShow(bad); });
const setClear = () => { chatShow(); $('inPin').value = $('stMsg').textContent = $('stN').textContent = ''; $('stN').hidden = true; };
go('bSet', () => { SND.play('menu'); setClear(); show('settings'); }); go('bSetX', () => { setClear(); show('title'); });
$('stF').addEventListener('submit', async e => {
  e.preventDefault(); const c = $('inPin').value.trim(), m = $('stMsg'), n = $('stN'); n.hidden = true; if (!/^\d{4}$/.test(c)) { m.textContent = 'The password is four numbers.'; return; }
  $('inPin').blur(); $('bPin').disabled = true; m.textContent = 'Checking…'; const r = await COUNT.stats(c); $('bPin').disabled = false; $('inPin').value = '';
  if (r.bad) { m.textContent = { code: 'Wrong password.', wait: 'Too many tries. Wait a few minutes and try again.', down: 'The player count can\'t be reached right now. The game still works.' }[r.bad]; return; }
  m.textContent = ''; n.textContent = ''; for (const [k, t] of [['visitors', 'People who opened it'], ['players', 'People who played'], ['returning', 'Came back another day'], ['plays', 'Fights started']]) { const d = document.createElement('div'), b = document.createElement('b'); b.textContent = Number(r.ok[k] || 0).toLocaleString(); d.append(b, t); n.append(d); } n.hidden = false;
}); go('bBack', () => { if (want === 'inv') APP.inviteDone(); show('title'); });
go('bMove', () => { setClear(); MOVE.reset(); show('move'); }); go('bMoveX', () => { MOVE.reset(); show('settings'); });
go('bPick', () => { SND.lock(); if (want === 'inv') { goLobby(); netOpen(APP.invite, false, '', '', true); } else if (want === 'net') { goLobby(); } else { foes = IDS.filter(k => k !== pick).sort(() => Math.random() - .5); if (pick !== 'surf') foes = [...foes.filter(k => k !== 'surf'), 'surf']; else foes = [...foes.filter(k => k !== 'vb'), 'vb']; ladder = 0; startMatch(pick, foes[0]); } });
go('bHost', () => { priv = false; const h = HOSTED.get(); netOpen(h?.sent ? h.code : newCode(), true); });
go('bShare', () => SHARE.open());
go('bInv', () => { const c = $('code').textContent; if (!NET.on || !NET.host) return; priv = true; LOB?.unlist(); HOSTED.put({ sent: 1, priv: true }); $('lbMsg').textContent = hostWait(); SHARE.open(c); });
 go('bJoin', () => { const c = $('inCode').value.trim().toUpperCase(); if (!/^[A-Z]{4}$/.test(c)) { $('lbMsg').textContent = 'The code is four letters.'; return; } $('inCode').blur(); netOpen(c, false); }); go('bLbBack', () => { const waiting = !$('lbB').hidden || $('lbA').classList.contains('busy'); HOSTED.put({ on: 0 }); APP.inviteDone(); netClose(); $('bRetry').hidden = true; if (waiting) { $('lbA').hidden = false; $('lbB').hidden = true; $('lbMsg').textContent = ''; $('lbMe').textContent = 'You are ' + CH[pick].n; $('lbF').hidden = false; } else { lobbyClose(); show('title'); } });
async function startMatch(a, b) {
  mode = 'load'; menuMode(false); $('v1').src = `p-${a}.webp`; $('v2').src = `p-${b}.webp`; $('n1').textContent = CH[a].n; $('n2').textContent = CH[b].n; const bar = $('bar').firstElementChild; bar.style.width = '0'; show('vs'); SND.lock(); SND.play('fight', 24.6); const t0 = performance.now(), pr = [0, 0], up = () => bar.style.width = (pr[0] + pr[1]) * 50 + '%';
  try { await Promise.all([fetchChar(a, p => { pr[0] = p; up(); }), fetchChar(b, p => { pr[1] = p; up(); })]); G = null; mirror = a === b; if (inst[0]?.id !== a) await makeChar(a, 0); if (inst[1]?.id !== b) await makeChar(b, 1); } catch (e) { console.error(e); toMenu(); $('load').textContent = 'A fighter did not load. Check your connection and try again.'; return; }
  NET.ld = 1; await new Promise(r => setTimeout(r, Math.max(0, 1900 - (performance.now() - t0))));
  if (NET.on) { netSendNow(); const t1 = performance.now(); while (NET.on && !netFoe()?.presence.ld) { if (NET.room.state === 'left' || performance.now() - t1 > 45000) { over('No answer', 'The other player left or did not finish loading.', again()); return; } await new Promise(r => setTimeout(r, 150)); } if (!NET.on) return; }
  newMatch(a, b); evSeen = 0; phSeen = ''; NET.gone = 0; NET.held = false; ai = NET.on ? null : brain(ladder * .8); H[0].n.textContent = CH[a].n; H[1].n.textContent = CH[b].n; H.forEach(h => h.s = ''); $('hud').classList.add('on'); $('ctl').classList.add('on'); $('bP').style.display = 'block'; for (const k in ONE) ONE[k] = 0; letGo(); paused = false; show(''); mode = 'fight'; size(); COUNT.record('play');
}
function netSendNow() { NET.sent = 0; netSend(1e9); NET.sent = 0; }
function over(t, m, next) { mode = 'over'; letGo(); $('hud').classList.remove('on'); $('ctl').classList.remove('on'); $('bP').style.display = 'none'; $('msg').textContent = ''; $('ovT').textContent = t; $('ovM').textContent = m; const b = $('bNext'); b.style.display = next ? '' : 'none'; if (next) { b.textContent = next[0]; b.onclick = () => { SND.init(); next[1](); }; } show('over'); }
function finish() { const me = NET.on && !NET.host ? 1 : 0, won = G.f[me].w > G.f[1 - me].w; if (NET.on) { over(won ? 'You win' : 'You lose', CH[G.f[1 - me].id].n + (won ? ' goes down.' : ' takes it.'), again()); netClose(); return; } if (won) { if (ladder >= foes.length - 1) over('Champion', 'You beat everybody on the block with ' + CH[pick].n + '.', ['Run it back', () => { menuMode(true); show('select'); }]); else { ladder++; over('You win', 'Next up: ' + CH[foes[ladder]].n + '. Fight ' + (ladder + 1) + ' of ' + foes.length + '.', ['Next fight', () => startMatch(pick, foes[ladder])]); } } else over('You lose', CH[foes[ladder]].n + ' takes it.', ['Rematch', () => startMatch(pick, foes[ladder])]); }
// Against the computer this pauses. An online fight can't pause, so the menu sits over it, and leaving asks once more.
let leaving = false;
function showPause() {
  if (mode !== 'fight') return; if ($('pause').classList.contains('on')) { $('bRes').click(); return; } leaving = false; $('pause').classList.remove('sure'); letGo(); $('pause').classList.toggle('live', NET.on); $('paT').textContent = NET.on ? 'Menu' : 'Paused'; $('paM').textContent = NET.on ? 'The fight is still going.' : ''; $('bRes').textContent = 'Keep fighting'; $('bQuit2').textContent = 'Leave fight';
  show('pause'); if (!NET.on) { paused = true; SND.stop(); }
}
function leaveFight() {
  if (!NET.on) { toMenu(); return; }
  if (!leaving) { leaving = true; $('pause').classList.add('sure'); $('paT').textContent = 'Leave this fight?'; $('paM').textContent = 'The match ends for both of you.'; $('bRes').textContent = 'Stay'; $('bQuit2').textContent = 'Yes, leave'; return; }
  const lobby = hasLobby(); toMenu(); if (lobby) { goLobby(); $('lbMsg').textContent = 'You left the fight.'; }
}
$('bP').addEventListener('click', showPause); go('bRes', () => { show(''); if (paused) { paused = false; SND.resume(); } }); go('bQuit', toMenu); go('bQuit2', leaveFight);

// ---------- loop ----------
let acc = 0, prev = performance.now();
function frame(now) {
  requestAnimationFrame(frame); const raw = (now - prev) / 1000, dt = Math.min(.1, raw), time = now / 1000; prev = now; if (!W.sky) return; if (paused) return;
  if (G && mode === 'fight') {
    talkWatch(raw); whyShow(dt); askShow(raw > 1 ? 0 : raw); const held = NET.on && NET.room.state !== undefined && NET.gone > .2; if (held !== NET.held) { NET.held = held; if (held) say('Reconnecting…', 60, 1); else { $('msg').textContent = ''; sayT = 0; } }
    if (held) readInput(); else
    if (NET.on && !NET.host) {
      const i = readInput(); NET.inp = [(i.x > 0 ? 1 : i.x < 0 ? 2 : 0) | (i.u ? 4 : 0) | (i.dn ? 8 : 0) | (i.b ? 16 : 0), NET.inp[1] + i.P, NET.inp[2] + i.K, NET.inp[3] + i.S]; if (i.P || i.K || i.S) NET.sent = 0; netSend(time); const s = netFoe()?.presence.s; if (s && s !== NET.snap) { NET.snap = s; unpack(s); } G.f.forEach(f => { f.t += dt; if (f.nx != null) { const k = 1 - Math.pow(1e-7, dt); f.x = Math.abs(f.nx - f.x) > 2 ? f.nx : mix(f.x, f.nx, k); f.y = mix(f.y, f.ny, k); } }); G.shots.forEach(q => q.x += q.d * 7.2 * dt); if (G.wave) G.wave.x += G.wave.d * 8.5 * dt;
    } else { acc += dt; let i = readInput(); while (acc >= STEP) { acc -= STEP; const j = NET.on ? netIn() : ai(G.f[1], G.f[0], STEP); tick(i, j); i = { ...i, P: 0, K: 0, S: 0 }; } hear(G.ev); if (NET.on) netSend(time); }
    if (NET.on) { NET.gone = netFoe() ? 0 : NET.gone + dt; if (NET.gone > (NET.room?.state === undefined ? 6 : NET.room.state === 'left' ? .6 : 20) && G.ph !== 'over') { over('Match over', NET.room?.quit ? 'The other player left the fight.' : 'Lost the connection to the other player.', again()); netClose(); } }
    phases(); hud(); if (G.ph === 'over') { if (NET.on && NET.host) netSendNow(); const g = G; mode = 'done'; setTimeout(() => { if (G === g) finish(); }, NET.on ? 700 : 200); }
  } else if (G && G.ph === 'demo') G.f.forEach(f => f.t += dt); else if (NET.on && !G) netSend(time);
  if (sayT > 0 && (sayT -= dt) <= 0) $('msg').textContent = ''; for (const i of [0, 1]) if (cbT[i] > 0 && (cbT[i] -= dt) <= 0) $(i ? 'c2' : 'c1').classList.remove('on');
  render(dt, time);
}
// Updates only switch over on the main menu. Back on the phone acts like the Back button on the screen, or opens the fight menu.
const atTitle = () => mode === 'menu' && !SHARE.isOpen() && $('title').classList.contains('on') && !NET.on;
APP.start({ show, back() { if (SHARE.isOpen()) { SHARE.close(); return; } if (mode === 'fight') { if (!$('pause').classList.contains('on')) $('bP').click(); return; } const on = document.querySelector('.scr.on')?.id, b = { select: 'bBack', lobby: 'bLbBack', how: 'bHowX', settings: 'bSetX', move: 'bMoveX', get: 'bGetX', over: 'bQuit' }[on]; if (b) $(b).click(); } });
if (APP.hasCopy()) APP.updates(atTitle); // the first time, the game loads before a copy is saved, so nothing downloads twice
if (APP.invite && hasLobby()) { want = 'inv'; $('invC').textContent = APP.invite; choose(pick); show('select'); } // they can pick while the game loads
COUNT.record('visit'); if (!COUNT.available()) $('bSet').style.display = 'none';
$('bShare').hidden = !!window.claude || !APP.HOME;
if (hasLobby()) { $('bNet').textContent = 'Lobby'; $('lbT').textContent = 'Lobby'; }
if (!window.claude && !FRIENDS.ready()) $('bNet').style.display = 'none'; // online needs Claude or the service in net.js
(async () => {
  menuMode(true); requestAnimationFrame(frame); const L = $('load'), p = [0, 0, 0], up = () => L.textContent = 'Loading the block… ' + Math.round((p[0] * .2 + p[1] * .4 + p[2] * .4) * 100) + '%';
  try { await Promise.all([buildStage(v => { p[0] = v; up(); }), fetchChar('vb', v => { p[1] = v; up(); }), fetchChar('surf', v => { p[2] = v; up(); })]); await makeChar('vb', 0); await makeChar('surf', 1); if (!G) demo(); L.textContent = ''; $('menu').classList.add('on'); window.ready = 1; loaded(); APP.started();
    const h = HOSTED.get(); if (h?.on && hasLobby() && atTitle()) { priv = !!h.priv; choose(h.c); goLobby(); netOpen(h.code, true); addEventListener('pointerup', () => SND.init(), { once: true }); }
    if (!APP.hasCopy()) APP.updates(atTitle); } catch (e) { console.error(e); netClose(); lobbyClose(); show('title'); L.textContent = 'The game could not load. Check your connection and refresh.'; }
})();
