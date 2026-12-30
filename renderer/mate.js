// Alcom's brain: where he is, what he's doing, what he says.

import { Alcom } from './alcom.js';
import { LINES, pick } from './lines.js';
import { Voice } from './voice.js';
import { Ears, chime } from './ears.js';

const bridge = window.alcomBridge || devBridge();
const $ = id => document.getElementById(id);
const SIZES = { small: [230, 300], medium: [320, 416], large: [420, 546], huge: [540, 702] };
const GRAVITY = 2600;           // px/s²
const MIN = 60000;

const mateEl = $('mate'), canvas = $('alcom'), badge = $('badge'), bubble = $('bubble'), chat = $('chat'), earEl = $('ear');
const alcom = new Alcom(canvas);

let W = innerWidth, H = innerHeight;
let settings = {}, state = {}, abyssal = { linked: false }, modelInfo = null;
let size = SIZES.medium;
const appStart = Date.now();
let lastInteraction = Date.now();

const me = {
  x: W - 240, y: 0, vx: 0, vy: 0,
  mode: 'idle',               // idle | walk | sit | climb | mantle | held | fall | dive | sleep
  target: 0, until: 0,
  surface: null,              // null = the taskbar, else the id of the window he stands on
  plan: null,                 // what he's on his way to do: { type: 'climb' | 'jump' | 'jumpDown', ... }
  oneShot: null, oneShotUntil: 0,
  moodUntil: 0,
  wasThrown: false,
};

// ---------- helpers ----------
const now = () => Date.now();
const today = () => new Date().toISOString().slice(0, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const diving = () => !!(state.diveEnd && state.diveEnd > now());
const fmt = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
function saveState() { bridge.saveState(state); }
function report() { bridge.reportState({ diving: diving(), walking: settings.walking }); }

function baseMode() { return diving() ? 'dive' : 'idle'; }
function basePose() {
  return { idle: 'idle', walk: 'walk', sit: 'sit', climb: 'climb', mantle: 'climb', wall: 'climb', cling: 'cling', hang: 'hang', shimmy: 'shimmy', exercise: 'pushups', held: 'held', fall: 'fall', dive: 'typing', sleep: 'sleep' }[me.mode] || 'idle';
}
function baseExpr() { return me.mode === 'sleep' ? 'sleep' : diving() ? 'focused' : 'normal'; }

function oneShot(kind, secs) {
  const clipLen = alcom.clips[kind]?.duration;
  me.oneShot = kind; me.oneShotUntil = now() + 1000 * (clipLen && ['victory', 'defeated', 'wave'].includes(kind) ? Math.min(clipLen, 6) : secs);
  alcom.setPose(kind, true);
}
function mood(expr, secs = 2.5) { alcom.setExpression(expr); me.moodUntil = now() + secs * 1000; }

// ---------- sizing & layout ----------
function applySize() {
  size = SIZES[settings.size] || SIZES.medium;
  alcom.resize(size[0], size[1]);
  place();
}

function place() {
  const [w, h] = size;
  me.x = clamp(me.x, w * 0.1, W - w * 0.1);
  const feet = alcom.feetOffsetPx();
  const left = me.x - w / 2;
  const top = H - me.y - h + feet + alcom.seatPx();
  mateEl.style.transform = `translate(${left}px, ${top}px)`;
  const headTop = top + h - alcom.headPx();
  badge.style.top = (h - alcom.headPx() - 30) + 'px';
  earEl.style.top = (h - alcom.headPx() - (diving() ? 52 : 18)) + 'px';

  if (!bubble.classList.contains('hidden')) {
    const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
    let bx = clamp(me.x - bw / 2, 8, W - bw - 8);
    let by = headTop - bh - (diving() ? 40 : 12);
    if (by < 8) by = 8;
    bubble.style.transform = `translate(${bx}px, ${by}px)`;
    bubble.style.setProperty('--tail', clamp(me.x - bx, 16, bw - 16) + 'px');
  }
  if (!chat.classList.contains('hidden')) {
    const cw = chat.offsetWidth, ch = chat.offsetHeight;
    const right = me.x < W / 2;
    let cx = right ? me.x + w * 0.38 : me.x - w * 0.38 - cw;
    cx = clamp(cx, 8, W - cw - 8);
    const cy = clamp(H - ch - 14, 8, H - ch - 8);
    chat.style.transform = `translate(${cx}px, ${cy}px)`;
  }
}

// ---------- speech ----------
const VOICE_NAMES = {
  bm_george: 'George (British, deep)', bm_lewis: 'Lewis (British, gravelly)', bm_fable: 'Fable (British, storyteller)',
  bm_daniel: 'Daniel (British, calm)', am_fenrir: 'Fenrir (American, rough)', am_michael: 'Michael (American, warm)',
  am_onyx: 'Onyx (American, low)', am_puck: 'Puck (American, lively)', am_echo: 'Echo (American)',
  am_eric: 'Eric (American)', am_liam: 'Liam (American)', am_adam: 'Adam (American)',
};
const voice = new Voice(bridge, alcom);
let voiceWarned = false;
voice.onError = err => { if (!voiceWarned) { voiceWarned = true; console.warn('voice:', err); } };
// A fresh line written by Llama for this moment; the stock line only if Ollama isn't there.
async function liveLine(kind, vars = {}, { wait = true, fallback, timeout } = {}) {
  let text = null;
  if (settings.liveLines !== false && bridge.line) {
    const ask = bridge.line(kind, vars, context(), wait).catch(() => null);
    text = await (wait ? Promise.race([ask, new Promise(r => setTimeout(() => r(null), timeout || 9000))]) : ask);
  }
  return text || fallback || pick(LINES[kind] || LINES.poke, vars);
}
// Things he says on his own (not because you did something to him): rate-limited,
// and off for 10 minutes after you've talked to him.
let lastAmbient = 0, lastOrderAt = 0;
function canChatter() {
  const mode = settings.chatty || 'less';
  if (mode === 'quiet' || now() - lastOrderAt < 10 * MIN || !bubble.classList.contains('hidden') || working) return false;
  return now() - lastAmbient > (mode === 'normal' ? 1.5 : 6) * MIN;
}
function ambient(kind, vars, opts) { if (!canChatter()) return null; lastAmbient = now(); return sayLive(kind, vars, opts); }
async function sayLive(kind, vars, opts = {}) {
  const text = await liveLine(kind, vars, { wait: opts.wait ?? true, fallback: opts.fallback, timeout: opts.timeout });
  if (!text) return null;
  say(text, opts);
  return text;
}
function speak(text, over = {}) {
  if (!bridge.tts) return;
  bridge.spoke?.(text);
  voice.speak(text, { voice: over.voice || settings.ttsVoice || 'bm_george', effect: over.effect || settings.voiceEffect || 'abyss', speed: settings.voiceSpeed || 1 });
}
let bubbleTimer = 0, typeTimer = 0;
function say(text, { ms, buttons, expr, holdMs, silent, heard, detail } = {}) {
  clearTimeout(bubbleTimer); clearInterval(typeTimer);
  const t = bubble.querySelector('.text'), b = bubble.querySelector('.btns');
  const hv = bubble.querySelector('.heard'), dv = bubble.querySelector('.detail');
  hv.textContent = heard ? `“${heard}”` : ''; hv.classList.toggle('hidden', !heard);
  dv.textContent = detail || ''; dv.classList.toggle('hidden', !detail);
  bubble.classList.toggle('breach', expr === 'breach' || expr === 'angry');
  t.textContent = ''; b.innerHTML = '';
  for (const btn of buttons || []) {
    const el = document.createElement('button');
    el.textContent = btn.label; if (btn.primary) el.className = 'primary';
    el.onclick = () => { if (!btn.keep) hideBubble(); btn.onClick(); };
    b.appendChild(el);
  }
  bubble.classList.remove('hidden');
  if (expr) mood(expr, Math.max(2.5, text.length / 18));
  let i = 0;
  typeTimer = setInterval(() => { t.textContent = text.slice(0, ++i); place(); if (i >= text.length) clearInterval(typeTimer); }, 22);
  const spoken = settings.voice && !silent;
  if (spoken) speak(text); else alcom.talk(text.length * 22 + 150);
  const dur = holdMs ?? (buttons?.length ? 25000 : (ms ?? clamp(2600 + text.length * 50, 3200, 9500)) + (spoken ? 2500 : 0));
  bubbleTimer = setTimeout(hideBubble, dur);
  place();
}
function hideBubble() { clearTimeout(bubbleTimer); clearInterval(typeTimer); bubble.classList.add('hidden'); }

// ---------- click-through ----------
let ignoring = true;
function setIgnore(v) { if (v !== ignoring) { ignoring = v; bridge.setIgnore(v); } }
function overAlcom(x, y) { const r = canvas.getBoundingClientRect(); return alcom.hit(x - r.left, y - r.top); }
function overUI(x, y) { const el = document.elementFromPoint(x, y); return !!el?.closest('.ui:not(.hidden)'); }
document.addEventListener('mousemove', e => {
  if (press || me.mode === 'held') return;
  const a = overAlcom(e.clientX, e.clientY);
  setIgnore(!(a || overUI(e.clientX, e.clientY)));
  canvas.style.cursor = a ? 'grab' : 'default';
});

// ---------- drag, throw, poke ----------
let press = null, pokes = [];
// ---------- spinning: scroll over him, or Shift + drag sideways ----------
// modes where he is up in the air, holding on to something
const AIR = ['climb', 'mantle', 'wall', 'cling', 'hang', 'shimmy'];
// if he's hanging somewhere, let go so he can do something on the ground
function letGo() { if (AIR.includes(me.mode)) { me.mode = 'fall'; me.vx = 0; me.vy = 0; me.plan = null; return true; } return false; }
const canSpin = () => !['held', 'fall', ...AIR].includes(me.mode);
let spinTotal = [], spinSaid = 0, dizzySaid = 0;
function addSpin(v) {
  if (!canSpin()) return;
  lastInteraction = now();
  if (me.mode === 'walk') { me.mode = 'idle'; me.plan = null; }
  if (me.mode === 'sleep') me.mode = baseMode();
  alcom.spinVel = clamp(alcom.spinVel + v, -45, 45);
}
// count how far he's been spun in the last few seconds; too much and he gets dizzy
function trackSpin(dt) {
  const t = now();
  const sp = alcom.spin || 0;
  spinTotal.push({ t, a: Math.abs(sp - (trackSpin.last ?? sp)) });
  trackSpin.last = sp;
  while (spinTotal.length && t - spinTotal[0].t > 3500) spinTotal.shift();
  const turns = spinTotal.reduce((s, x) => s + x.a, 0) / (Math.PI * 2);
  if (turns > 6 && t - dizzySaid > 12000) {
    dizzySaid = t; spinSaid = t;
    alcom.dizzyUntil = performance.now() + 5000;
    mood('surprised', 5);
    sayLive('dizzy', { n: Math.round(turns) }, { expr: 'surprised', timeout: 4000, fallback: pick(LINES.dizzy) });
  } else if (turns > 1.5 && t - spinSaid > 20000 && Math.random() < 0.02) {
    spinSaid = t;
    sayLive('spin', {}, { timeout: 4000, fallback: pick(LINES.spin) });
  }
}
canvas.addEventListener('wheel', e => {
  if (!overAlcom(e.clientX, e.clientY)) return;
  e.preventDefault();
  addSpin(-(e.deltaY || e.deltaX) * 0.025);
}, { passive: false });

canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !overAlcom(e.clientX, e.clientY)) return;
  canvas.setPointerCapture(e.pointerId);
  if (e.shiftKey && canSpin()) {
    press = { spin: true, x: e.clientX, lastX: e.clientX, lastT: performance.now(), vel: 0 };
    alcom.spinHeld = true; alcom.spinVel = 0;
    return;
  }
  press = { x: e.clientX, y: e.clientY, moved: false, offX: me.x - e.clientX, offY: (H - me.y) - e.clientY, samples: [] };
});
canvas.addEventListener('pointermove', e => {
  if (!press) return;
  if (press.spin) {
    const tNow = performance.now(), dx = e.clientX - press.lastX, dt = Math.max(1, tNow - press.lastT) / 1000;
    alcom.spin += dx * 0.025;
    press.vel = press.vel * 0.6 + (dx * 0.025 / dt) * 0.4;
    press.lastX = e.clientX; press.lastT = tNow;
    lastInteraction = now();
    return;
  }
  if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) {
    press.moved = true; pickUp();
  }
  if (press.moved) {
    me.x = e.clientX + press.offX;
    me.y = Math.max(0, H - (e.clientY + press.offY));
    press.samples.push({ t: performance.now(), x: me.x, y: me.y });
    if (press.samples.length > 8) press.samples.shift();
  }
});
canvas.addEventListener('pointerup', e => {
  if (!press) return;
  const p = press; press = null;
  canvas.classList.remove('grabbing');
  if (p.spin) { alcom.spinHeld = false; alcom.spinVel = clamp(p.vel, -45, 45); setIgnore(!overAlcom(e.clientX, e.clientY)); return; }
  if (p.moved) release(p.samples); else poke();
  setIgnore(!overAlcom(e.clientX, e.clientY));
});
canvas.addEventListener('dblclick', () => openChat());
canvas.addEventListener('contextmenu', e => { e.preventDefault(); bridge.contextMenu(); });
badge.addEventListener('click', () => openChat());

function pickUp() {
  lastInteraction = now();
  canvas.classList.add('grabbing');
  me.mode = 'held'; me.oneShot = null; me.plan = null; me.surface = null; alcom.setFacing(0);
  mood('surprised', 1.5);
  if (Math.random() < 0.6) sayLive('pickedUp', {}, { ms: 2500, wait: false });
}
function release(samples) {
  let vx = 0, vy = 0;
  if (samples.length > 1) {
    const a = samples[0], b = samples[samples.length - 1], dt = (b.t - a.t) / 1000;
    if (dt > 0.005) { vx = (b.x - a.x) / dt; vy = (b.y - a.y) / dt; }
  }
  me.vx = clamp(vx, -2500, 2500); me.vy = clamp(vy, -2500, 2500);
  me.wasThrown = Math.hypot(me.vx, me.vy) > 900;
  me.mode = 'fall';
}
function poke() {
  lastInteraction = now();
  if (me.mode === 'sleep') { me.mode = baseMode(); sayLive('wake', {}, { expr: 'surprised', wait: false }); return; }
  const t = now(); pokes = pokes.filter(p => t - p < 4000); pokes.push(t);
  if (diving()) { sayLive('pokeDiving', {}, { expr: 'focused', wait: false }); oneShot('hop', 0.5); return; }
  if (pokes.length >= 5) { sayLive('pokeAngry', {}, { expr: 'breach', wait: false }); oneShot('defeated', 1.2); pokes = []; return; }
  sayLive('poke', {}, { expr: Math.random() < 0.5 ? 'happy' : 'surprised', wait: false });
  if (!AIR.includes(me.mode)) oneShot(Math.random() < 0.3 && alcom.hasClip('wave') ? 'wave' : 'hop', 0.9);
  if (me.mode === 'walk') { me.mode = 'idle'; me.plan = null; }
  if (!AIR.includes(me.mode)) alcom.setFacing(0);
}

// ---------- dives ----------
function startDive(minutes = settings.diveMinutes || 45) {
  if (diving()) return;
  state.diveStart = now(); state.diveEnd = now() + minutes * MIN; state.lastDiveStart = now();
  state.diveNotes = {};
  saveState(); report();
  if (!letGo()) me.mode = 'dive';   // from up high he drops first, then dives on landing
  alcom.setFacing(0);
  sayLive('diveStart', { n: minutes }, { expr: 'focused' });
  updateDiveUI();
}
function finishDive() {
  const d = today();
  state.dives = state.dives || {}; state.dives[d] = (state.dives[d] || 0) + 1;
  state.lastDiveEnd = now(); state.diveEnd = null; state.diveStart = null;
  if (state.diveFromGame) { state.doneGameDive = state.diveFromGame; state.diveFromGame = null; }
  saveState(); report();
  me.mode = 'idle';
  oneShot('victory', 1.6); mood('happy', 4);
  const n = state.dives[d];
  sayLive('diveDone', { n }, { ms: 8000 });
  bridge.notify('Dive complete', `That's ${n} today. Nice one.`);
  updateDiveUI();
}
function quitDive() {
  if (!diving()) return;
  const d = today();
  state.quits = state.quits || {}; state.quits[d] = (state.quits[d] || 0) + 1;
  const mins = Math.max(1, Math.round((now() - state.diveStart) / MIN));
  state.lastDiveEnd = now(); state.diveEnd = null; state.diveStart = null;
  if (state.diveFromGame) { state.doneGameDive = state.diveFromGame; state.diveFromGame = null; }
  saveState(); report();
  me.mode = 'idle';
  oneShot('defeated', 2.5);
  sayLive('diveQuit', { m: mins }, { expr: 'breach' });
  updateDiveUI();
}
function updateDiveUI() {
  const on = diving();
  badge.classList.toggle('hidden', !on);
  const btn = $('diveBtn');
  btn.textContent = on ? 'End dive early' : `Start ${settings.diveMinutes || 45}-min dive`;
  btn.classList.toggle('danger', on);
  if (on) badge.textContent = `DIVE ${fmt(state.diveEnd - now())}`;
}
function tickDive() {
  if (!state.diveEnd) return;
  const left = state.diveEnd - now(), total = state.diveEnd - state.diveStart;
  if (left <= 0) return finishDive();
  badge.textContent = `DIVE ${fmt(left)}`;
  state.diveNotes = state.diveNotes || {};
  if (left < total / 2 && !state.diveNotes.half && total > 20 * MIN) { state.diveNotes.half = 1; sayLive('diveHalf', {}, { expr: 'focused' }); }
  if (left < 5 * MIN && !state.diveNotes.near && total > 10 * MIN) { state.diveNotes.near = 1; sayLive('diveNear', {}, { expr: 'focused' }); }
}

// ---------- quests (Abyssal System) ----------
const openQuests = () => (abyssal.quests || []).filter(q => !q.done);
function updateQuestInfo() {
  const el = $('questInfo');
  if (abyssal.quests) {
    const done = abyssal.quests.filter(q => q.done).length;
    el.textContent = `${done}/${abyssal.quests.length} quests`;
    el.classList.toggle('good', done === abyssal.quests.length);
  } else el.textContent = !abyssal.linked ? '' : abyssal.stale ? 'open Abyssal today' : 'save unreadable';
}
async function refreshAbyssal() { try { onAbyssal({ ...(await bridge.abyssal()), quiet: true }); } catch { } }

// New data from the Abyssal System: cheer finished quests, follow the game's dives.
function onAbyssal(next) {
  const before = new Set(openQuests().map(q => q.title));
  const hadQuests = !!abyssal.quests;
  abyssal = next; updateQuestInfo();
  if (!next.quiet) {
    say(next.quests ? `Linked. ${openQuests().length} quest(s) still open.` : `I could not read that save: ${next.error}`, { expr: next.quests ? 'happy' : 'sad' });
  } else if (hadQuests && next.quests) {
    const finished = next.quests.filter(q => q.done && before.has(q.title));
    if (finished.length && !openQuests().length) {
      oneShot('victory', 1.6); mood('happy', 5);
      sayLive('allDone', {}, { ms: 9000 });
      bridge.notify('All quests done', 'Everything for today is done. Nice.');
    } else if (finished.length) {
      oneShot('hop', 0.9); mood('happy', 3);
      sayLive('questDone', { q: finished.map(q => q.title).join(', '), n: openQuests().length });
    }
  }
  // A dive started in the game shows up here too.
  const g = next.gameDive;
  if (g && g.start && g.minutes && !diving() && g.id !== state.doneGameDive) {
    const end = g.start + g.minutes * MIN + (g.pausedMs || 0);
    if (end > now() && !g.pausedAt) {
      state.diveStart = g.start; state.diveEnd = end; state.lastDiveStart = g.start; state.diveFromGame = g.id; state.diveNotes = {};
      saveState(); report(); if (!letGo()) me.mode = 'dive'; alcom.setFacing(0); updateDiveUI();
      sayLive('gameDive', { job: g.job || 'a quest', left: `${Math.round((end - now()) / MIN)} minutes` }, { expr: 'focused' });
    }
  } else if (!g && state.diveFromGame && diving()) {
    // finished or abandoned in the game; the game does the judging
    state.diveEnd = null; state.diveStart = null; state.lastDiveEnd = now(); state.diveFromGame = null;
    saveState(); report(); me.mode = 'idle'; updateDiveUI();
    sayLive('gameSurfaced', {}, { expr: 'normal' });
  }
}

// ---------- nags ----------
async function checkNag() {
  if (diving() || me.mode === 'held' || !chat.classList.contains('hidden')) return;
  if (settings.chatty === 'quiet' || now() - lastOrderAt < 10 * MIN) return;
  const hour = new Date().getHours();
  const [from, to] = settings.activeHours || [9, 23];
  if (hour >= 0 && hour < 5 && state.lateNight !== today()) {
    state.lateNight = today(); saveState();
    if (me.mode === 'sleep') me.mode = 'idle';
    sayLive('lateNight', {}, { expr: 'sad', ms: 8000 });
    return;
  }
  if (hour < from || hour >= to) return;
  if (state.snoozeUntil && now() < state.snoozeUntil) return;
  const lastWork = Math.max(state.lastDiveEnd || 0, state.lastDiveStart || 0, appStart);
  const since = now() - Math.max(lastWork, state.lastNag || 0);
  if (since < (settings.nagMinutes || 90) * MIN) return;
  state.lastNag = now(); saveState();
  if (me.mode === 'sleep') me.mode = 'idle';
  const mins = Math.round((now() - lastWork) / MIN);
  const open = openQuests();
  let fallback = pick(LINES.nag, { n: mins });
  if (open.length) fallback += ' ' + pick(LINES.nagQuests, { q: open.slice(0, 3).map(q => q.title).join(', ') });
  if (!letGo()) me.mode = 'idle';
  alcom.setFacing(0);
  oneShot(alcom.hasClip('pushups') ? 'pushups' : 'think', 4);
  const text = await sayLive('nag', { m: mins, q: open.length ? open.map(q => q.title).join(', ') : 'none listed' }, {
    fallback,
    expr: 'breach',
    buttons: [
      { label: 'Start dive', primary: true, onClick: () => startDive() },
      { label: '20 more minutes', onClick: () => { state.snoozeUntil = now() + 20 * MIN; saveState(); sayLive('snooze', {}, { expr: 'angry' }); } },
    ],
  });
  bridge.notify('Alcom', text);
}

// ---------- chat ----------
const log = $('log'), input = $('input');
let history = [];
let thinking = false;

function esc(s) { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function md(s) {
  const parts = esc(s).split(/```(?:[\w+-]*)\n?([\s\S]*?)```/g);
  return parts.map((p, i) => i % 2 ? `<pre>${p.replace(/\n$/, '')}</pre>`
    : p.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')).join('');
}
function addMsg(who, text, raw = false) {
  const el = document.createElement('div');
  el.className = 'msg ' + who;
  if (raw) el.innerHTML = text; else el.innerHTML = md(text);
  log.appendChild(el); log.scrollTop = log.scrollHeight;
  return el;
}
function openChat() {
  lastInteraction = now();
  hideBubble();
  if (me.mode === 'walk' || me.mode === 'sleep') me.mode = baseMode();
  alcom.setFacing(0);
  chat.classList.remove('hidden');
  showSettings(false);
  if (!log.children.length) liveLine('chatOpen', {}, { wait: false }).then(t => { if (!log.children.length) addMsg('alcom', t + (diving() ? ` You have ${fmt(state.diveEnd - now())} left on this dive, by the way.` : '')); });
  const ready = settings.brain !== 'claude' || settings.hasKey;
  if (!ready) { addMsg('sys', LINES.noKey); showSettings(true); }
  place(); setIgnore(false); bridge.focus();
  setTimeout(() => (ready ? input : $('keyInput')).focus(), 50);
}
function closeChat() { chat.classList.add('hidden'); setIgnore(true); }

function context() {
  const d = new Date();
  const lines = [`Local time: ${d.toLocaleString('en-IN', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}`];
  lines.push(diving() ? `They are in a focus dive with ${fmt(state.diveEnd - now())} left.` : 'They are not in a focus dive right now.');
  lines.push(`Dives completed today: ${state.dives?.[today()] || 0}. Dives abandoned today: ${state.quits?.[today()] || 0}.`);
  if (abyssal.quests) lines.push('Abyssal System quests today: ' + abyssal.quests.map(q => `${q.done ? '[done]' : '[open]'} ${q.title}${q.target ? ` (${q.progress}/${q.target} ${q.unit})` : ''}`).join('; '));
  if (abyssal.armorName) lines.push(`Their Abyssal System progress: ${abyssal.zone || ''} zone, level ${abyssal.level ?? '?'}, ${abyssal.streak ?? 0}-day streak, wearing the ${abyssal.armorName} armor (that is the body you appear in on their desktop).`);
  return lines.join('\n');
}

async function sendChat(text) {
  text = text.trim(); if (!text || thinking) return;
  lastInteraction = now();
  addMsg('you', text);
  history.push({ role: 'user', content: text });
  thinking = true;
  const dots = addMsg('alcom typing', '<span></span><span></span><span></span>', true);
  me.oneShot = 'think'; me.oneShotUntil = now() + 60000; alcom.setPose('think', true);
  const slow = setTimeout(() => { if (settings.brain !== 'claude') dots.insertAdjacentHTML('beforeend', '<div class="hint" style="margin:6px 0 0">Waking up the model. The first message takes a while.</div>'); log.scrollTop = log.scrollHeight; }, 6000);
  const res = bridge.command ? await bridge.command(text) : await bridge.ask(history, context());
  clearTimeout(slow);
  dots.remove(); thinking = false; me.oneShot = null;
  if (res.error) {
    history.pop();
    const msg = res.error === 'no-key' ? LINES.noKey
      : res.error === 'bad-key' ? 'That key was rejected. Check it in the gear menu.'
      : res.error === 'ollama-down' ? 'I can\'t reach Ollama. Is it installed and running? Look for the llama icon near the clock, or start Ollama from the Start menu.'
      : res.error === 'ollama-empty' ? 'Ollama is running but has no models yet. Open a terminal and run:  ollama pull llama3.1:8b'
      : res.error === 'ollama-model' ? `Ollama doesn't have "${res.model}". Run  ollama pull ${res.model}  or pick another model in the gear menu.`
      : res.text || `Something broke on my end: ${res.message || res.error}`;
    addMsg('sys', msg);
    if (['no-key', 'bad-key', 'ollama-model'].includes(res.error)) showSettings(true);
    mood('sad', 2);
    return;
  }
  history.push({ role: 'assistant', content: res.text });
  if (history.length > 30) history = history.slice(-30);
  if (!res.text) { history.pop(); return; }
  addMsg('alcom', res.text);
  mood('happy', 1.5);
  if (settings.voice) speak(res.text); else alcom.talk(Math.min(4000, res.text.length * 25));
}

$('form').addEventListener('submit', e => { e.preventDefault(); const v = input.value; input.value = ''; autosize(); sendChat(v); });
input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('form').requestSubmit(); } });
function autosize() { input.style.height = 'auto'; input.style.height = Math.min(110, input.scrollHeight) + 'px'; }
input.addEventListener('input', autosize);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !chat.classList.contains('hidden')) closeChat(); });
$('close').onclick = closeChat;
$('gear').onclick = () => showSettings($('settingsView').classList.contains('hidden'));
$('diveBtn').onclick = () => (diving() ? quitDive() : (startDive(), closeChat()));
$('questBtn').onclick = () => {
  if (!abyssal.linked) { addMsg('sys', 'No Abyssal System save linked yet. Use the gear → Link Abyssal save.'); return; }
  if (!abyssal.quests) { addMsg('sys', `Couldn't read quests: ${abyssal.error || 'unknown format'}`); return; }
  const open = openQuests();
  addMsg('alcom', abyssal.quests.map(q => `${q.done ? '✓' : '·'} ${q.title}`).join('\n') +
    (open.length ? `\n\n${open.length} still open. Let\'s get on it.` : '\n\nAll done. Nice work, man.'));
};

function showSettings(on) {
  $('settingsView').classList.toggle('hidden', !on);
  log.classList.toggle('hidden', on);
  document.querySelector('.actions').classList.toggle('hidden', on);
  $('form').classList.toggle('hidden', on);
  if (on) {
    $('voiceOn').checked = !!settings.voice;
    $('liveOn').checked = settings.liveLines !== false;
    $('adviceOn').checked = settings.watchActivity !== false;
    $('adviceMin').value = settings.adviceMinutes || 8;
    $('museOn').checked = settings.speakMusings !== false;
    $('listenOn').checked = !!settings.listen;
    $('wakeInput').value = settings.wakeWord || 'Captain';
    $('earModel').value = settings.earModel || 'base.en';
    if (!$('voiceSelect').options.length) for (const [id, label] of Object.entries(VOICE_NAMES)) { const o = document.createElement('option'); o.value = id; o.textContent = label; $('voiceSelect').appendChild(o); }
    $('voiceSelect').value = settings.ttsVoice || 'bm_george';
    $('effectSelect').value = settings.voiceEffect || 'abyss';
    $('brainSelect').value = settings.brain || 'ollama';
    showBrainBox();
    loadOllamaModels();
    $('keyInput').value = '';
    $('keyInput').placeholder = settings.hasKey ? 'Saved ✓ (paste a new one to replace)' : 'sk-ant-…';
    $('modelInput').value = settings.claudeModel || 'claude-sonnet-5-5';
    $('diveInput').value = settings.diveMinutes || 45;
    $('gmailInput').value = settings.gmail || ''; $('cityInput').value = settings.city || '';
    for (const [k, id] of Object.entries(SECRET_BOX)) { $(id).value = ''; $(id).dataset.empty ??= $(id).placeholder; $(id).placeholder = settings.has?.[k] ? 'Saved ✓ (paste a new one to replace)' : $(id).dataset.empty; }
    showConnections();
    $('nagInput').value = settings.nagMinutes || 90;
    $('modelHint').textContent = modelInfo ? `Model: ${modelInfo.name} · animations: ${Object.keys(alcom.clips).join(', ') || 'none found'}` : 'Using the stand-in Alcom. Choose his Tripo .glb or its folder.';
  }
}
const SECRET_BOX = { gmail: 'secGmail', ical: 'secIcal', telegram: 'secTelegram', tavily: 'secTavily' };
let connTimer = 0;
async function showConnections() {
  clearTimeout(connTimer); if (!bridge.connections || $('settingsView').classList.contains('hidden')) return;
  const c = await bridge.connections(), p = c.phone, h = $('phoneHint'); h.dataset.empty ??= h.textContent;
  h.textContent = p.state === 'pairing' ? `Open @${p.bot} in Telegram and type this code: ${p.code}` : p.state === 'on' ? 'Your phone is connected. Write to your bot like you talk to him.' : p.state === 'error' ? `Phone: ${p.why}.` : p.state === 'starting' ? 'Connecting to Telegram…' : h.dataset.empty;
  $('phoneUnpair').classList.toggle('hidden', !p.paired);
  $('icalHint').dataset.empty ??= $('icalHint').textContent;
  $('icalHint').textContent = c.calendar.why ? `I can't read it: ${c.calendar.why}.` : c.calendar.linked ? 'Your Google Calendar is connected. He can read it, not change it.' : $('icalHint').dataset.empty;
  connTimer = setTimeout(showConnections, 2000);
}
$('phoneUnpair').onclick = () => { bridge.phoneUnpair(); setTimeout(showConnections, 300); };
$('saveSettings').onclick = async () => {
  let secretSaved = false;
  for (const [name, id] of Object.entries(SECRET_BOX)) {
    const v = $(id).value.trim(); if (!v || !bridge.setSecret) continue;
    const r = await bridge.setSecret(name, v === '-' ? '' : v); if (r.settings) settings = r.settings; $(id).value = '';
    if (!r.ok) { say(r.why || 'I couldn\'t save that.', { expr: 'sad' }); return; }
    if (v !== '-' && (name === 'telegram' || name === 'ical')) secretSaved = true;
  }
  const key = $('keyInput').value.trim();
  if (key) settings = await bridge.setKey(key);
  settings = await bridge.saveSettings({
    brain: $('brainSelect').value,
    voice: $('voiceOn').checked,
    liveLines: $('liveOn').checked,
    watchActivity: $('adviceOn').checked,
    adviceMinutes: clamp(+$('adviceMin').value || 8, 3, 60),
    speakMusings: $('museOn').checked,
    listen: $('listenOn').checked,
    wakeWord: ($('wakeInput').value.trim().split(/\s+/)[0] || 'Captain').replace(/[^A-Za-z]/g, '') || 'Captain',
    earModel: $('earModel').value,
    ttsVoice: $('voiceSelect').value,
    voiceEffect: $('effectSelect').value,
    ollamaModel: $('ollamaModel').value || '',
    claudeModel: $('modelInput').value.trim() || 'claude-sonnet-5-5',
    diveMinutes: clamp(+$('diveInput').value || 45, 5, 180),
    nagMinutes: clamp(+$('nagInput').value || 90, 15, 600),
    gmail: $('gmailInput').value.trim(),
    city: $('cityInput').value.trim(),
  });
  updateDiveUI();
  showSettings(secretSaved);              // stay here to show the phone code or a calendar problem
  addMsg('sys', key ? 'Key saved.' : 'Settings saved.');
  input.focus();
};
function showBrainBox() {
  const which = $('brainSelect').value;
  $('ollamaBox').classList.toggle('hidden', which !== 'ollama');
  $('claudeBox').classList.toggle('hidden', which !== 'claude');
  $('servellmHint').classList.toggle('hidden', which !== 'servellm');
  if (which === 'servellm') showServeLLM();
}
async function showServeLLM() {
  const s = bridge.servellmState ? await bridge.servellmState() : { state: 'off', model: 'qwen3-1.7b' };
  $('servellmHint').textContent = s.state === 'ready' ? `Running with ${s.model}. It leaves the graphics card when a game starts.`
    : s.state === 'starting' ? `Loading ${s.model}. This takes about half a minute.`
    : s.state === 'failed' ? `${s.why}. Until then he thinks with Ollama.`
    : s.model ? `Has ${s.model}. Press Save to start it.` : 'No chat model yet. Double-click exam\\brain-exam.bat once: it downloads one and tests it.';
  if (s.state === 'starting') setTimeout(() => { if ($('brainSelect').value === 'servellm' && !$('settingsView').classList.contains('hidden')) showServeLLM(); }, 2000);
}
async function loadOllamaModels() {
  const sel = $('ollamaModel'), hint = $('ollamaHint');
  hint.textContent = 'Checking Ollama…';
  const r = bridge.ollamaModels ? await bridge.ollamaModels() : { ok: false, error: 'preview' };
  sel.innerHTML = '';
  if (!r.ok) { hint.textContent = 'Ollama isn\'t running. Install it from ollama.com, then run  ollama pull llama3.1:8b  and press Refresh.'; return; }
  if (!r.models.length) { hint.textContent = 'Ollama is running but has no models. Run  ollama pull llama3.1:8b  in a terminal, then press Refresh.'; return; }
  for (const m of r.models) { const o = document.createElement('option'); o.value = o.textContent = m; sel.appendChild(o); }
  sel.value = r.models.includes(settings.ollamaModel) ? settings.ollamaModel : (r.models.find(m => /^llama3\.1/.test(m)) || r.models[0]);
  hint.textContent = `Ollama is running with ${r.models.length} model${r.models.length > 1 ? 's' : ''}. Free, and nothing leaves this PC.`;
}
$('brainSelect').onchange = showBrainBox;
$('voiceTest').onclick = () => {
  $('voiceHint').textContent = 'Synthesizing… the very first line takes a few seconds.';
  speak('Hey, it\'s Alcom. This is what I sound like. Pretty good, right?', { voice: $('voiceSelect').value, effect: $('effectSelect').value });
  setTimeout(() => { if (/Synthesizing/.test($('voiceHint').textContent)) $('voiceHint').textContent = 'Runs on this PC. Nothing is sent anywhere.'; }, 8000);
};
$('ollamaRefresh').onclick = loadOllamaModels;
$('pickModel').onclick = () => bridge.chooseModel();
$('pickSave').onclick = () => bridge.chooseAbyssal();

// ---------- the brain ----------
let nextMuseAt = Date.now() + 20000;

// ---------- the world: taskbar + your open windows ----------
let wins = [];                   // [{ id, z, x, y, w, h, max, app }] in this window's coordinates; z 0 = front
const winById = id => wins.find(v => v.id === id);
const topOf = v => H - v.y;      // a window's top edge as a height above the taskbar
// Is screen point (x, y) hidden under a window that sits in front of z?
const covered = (x, y, z) => wins.some(v => v.z < z && x > v.x && x < v.x + v.w && y > v.y && y < v.y + v.h);
// The stretch of a window's top edge he can stand on (not under other windows), or null.
// His standing height in pixels (the canvas is taller than he is).
const figH = () => Math.max(50, alcom.headPx() - alcom.feetOffsetPx());
function ledge(v) {
  const [w] = size, h = figH();
  if (v.max || v.y < h * 0.85 || v.y > H - 60 || v.w < w * 1.1) return null;
  let best = null, cur = null;
  for (let x = v.x + w * 0.22; x <= v.x + v.w - w * 0.22; x += 12) {
    if (!covered(x, v.y + 3, v.z) && x > 0 && x < W) { if (!cur) cur = { a: x, b: x }; else cur.b = x; }
    else { if (cur && (!best || cur.b - cur.a > best.b - best.a)) best = cur; cur = null; }
  }
  if (cur && (!best || cur.b - cur.a > best.b - best.a)) best = cur;
  return best && best.b - best.a > w * 0.4 ? best : null;
}
let lastRideLine = 0;
function onWindows(list) {
  const before = new Map(wins.map(v => [v.id, v]));
  wins = Array.isArray(list) ? list : [];
  if (me.surface) {
    const v = winById(me.surface), old = before.get(me.surface);
    if (!v || v.max) { fallOff('floorGone', old); return; }
    if (old) {
      const dx = v.x - old.x, dy = v.y - old.y;
      if (dx || dy) {
        me.x += dx; me.target += dx; me.y = topOf(v);
        if (Math.hypot(dx, dy) > 25 && now() - lastRideLine > 45000 && me.mode !== 'held') {
          lastRideLine = now(); oneShot('fall', 0.8); mood('surprised', 2);
          ambient('ride', { app: v.app }, { expr: 'surprised', timeout: 5000 });
        }
      }
    }
    const L = ledge(v);
    if (!L || me.x < L.a - size[0] * 0.25 || me.x > L.b + size[0] * 0.25) fallOff(null, v);
  }
  if (me.plan?.win && !winById(me.plan.win)) { me.plan = null; if (me.mode === 'climb' || me.mode === 'mantle') fallOff(null); else if (me.mode === 'walk') me.mode = 'idle'; }
}
function fallOff(event, v) {
  me.surface = null; me.plan = null; me.mode = 'fall'; me.vx = rand(-60, 60); me.vy = 120;
  if (event) { mood('surprised', 2); ambient(event, { app: v?.app || 'window' }, { expr: 'surprised', timeout: 5000 }); }
}
function chance(p) { return Math.random() < p; }

// Pick a window to go up: climb its side if it reaches down near the taskbar, else jump if it's low enough.
function planWindowTrip() {
  const [w] = size, h = figH();
  const here = me.surface ? winById(me.surface) : null;
  const options = wins.filter(v => v.id !== me.surface).map(v => ({ v, L: ledge(v) })).filter(o => o.L);
  if (!options.length) return false;
  const { v, L } = options[Math.floor(Math.random() * options.length)];
  const top = topOf(v), rise = top - me.y;
  const gap = H - (v.y + v.h);                       // space between the window's bottom and the taskbar
  if (!here && gap < h * 0.7 && rise > h * 0.6) {
    // climb a side wall: whichever side has room and is closer
    const left = v.x - w * 0.35 > 0, right = v.x + v.w + w * 0.35 < W;
    if (!left && !right) return false;
    const side = left && right ? (Math.abs(me.x - v.x) < Math.abs(me.x - v.x - v.w) ? 'L' : 'R') : left ? 'L' : 'R';
    me.plan = { type: 'climb', win: v.id, side };
    me.target = side === 'L' ? v.x - w * 0.14 : v.x + v.w + w * 0.14;
    me.mode = 'walk';
    return true;
  }
  if (rise > -h * 4 && rise < h * 1.7 && Math.abs(rise) > 10) {
    // jump across or up: walk to a take-off spot beside the landing point
    const land = clamp(me.x, L.a + w * 0.1, L.b - w * 0.1);
    const takeoff = clamp(land + (me.x < land ? -1 : 1) * w * 0.8, w * 0.4, W - w * 0.4);
    if (here) { const HL = ledge(here); if (!HL || takeoff < HL.a || takeoff > HL.b) return false; }
    me.plan = { type: 'jump', win: v.id, land };
    me.target = takeoff; me.mode = 'walk';
    return true;
  }
  return false;
}
function jumpTo(v, landX) {
  const h = figH();
  const dy = topOf(v) - me.y, dx = landX - me.x;
  const apex = Math.max(dy, 0) + h * 0.35;
  const vy0 = Math.sqrt(2 * GRAVITY * apex);
  const T = vy0 / GRAVITY + Math.sqrt(2 * Math.max(apex - dy, 1) / GRAVITY);
  me.vx = dx / T; me.vy = vy0; me.surface = null; me.mode = 'fall'; me.jumping = true;
  alcom.setFacing(Math.sign(dx) || 0);
}

function decide() {
  const t = now();
  if (me.mode === 'sit' && t > me.until) { me.mode = 'idle'; me.until = t + rand(1500, 4000); return; }
  if (me.mode !== 'idle' || t < me.until || !chat.classList.contains('hidden')) return;
  if (t - lastInteraction > 20 * MIN && !diving()) { me.mode = 'sleep'; alcom.sitStyle = me.surface ? 'edge' : 'floor'; return; }
  if (t > nextMuseAt && bubble.classList.contains('hidden')) {
    // an idle thought now and then: every 2-4 min (Normal), 10-18 min (Less), never (Only when I talk to him)
    const mode = settings.chatty || 'less';
    nextMuseAt = t + (mode === 'normal' ? rand(2, 4) : rand(10, 18)) * MIN;
    if (!canChatter()) return;
    lastAmbient = t;
    const muse = settings.liveLines !== false && bridge.muse ? bridge.muse(context()).catch(() => null) : Promise.resolve(null);
    muse.then(line => { if (bubble.classList.contains('hidden') && me.mode !== 'held' && chat.classList.contains('hidden')) say(line || pick(LINES.musing), { silent: settings.speakMusings === false }); });
  }
  const [w] = size;
  const r = Math.random();
  const roam = settings.walking !== false;
  const onWin = me.surface ? winById(me.surface) : null;
  const where = onWin ? `the top of the ${onWin.app} window` : 'the taskbar';
  if (onWin) {
    const L = ledge(onWin);
    if (!L) { fallOff(null); return; }
    const stayed = t - (me.since || t);
    if (roam && (r < 0.18 || stayed > rand(1.5, 3) * MIN)) {
      // hop down: walk to the nearer end, then drop
      const end = me.x - L.a < L.b - me.x ? L.a : L.b;
      me.plan = { type: 'jumpDown', dir: end === L.a ? -1 : 1 };
      me.target = end; me.mode = 'walk'; return;
    }
    if (roam && r < 0.4) { me.target = rand(L.a, L.b); me.mode = 'walk'; return; }
    if (r < 0.75) { me.mode = 'sit'; alcom.sitStyle = me.surface ? 'edge' : 'floor'; alcom.setFacing(chance(0.5) ? 0.45 : -0.45); me.until = t + rand(12000, 35000); if (chance(0.25)) ambient('sitDown', { where }, { timeout: 5000 }); return; }
  } else {
    // on the taskbar: climb something about a quarter of the time, otherwise mostly stay put and do things
    if (roam && r < 0.26) {
      if (settings.climbWindows !== false && chance(0.5) && planWindowTrip()) return;
      planWallTrip(); return;
    }
    if (roam && r < 0.38) {
      let target, n = 0;
      do { target = clamp(me.x + rand(-350, 350), w * 0.4, W - w * 0.4); } while (Math.abs(target - me.x) < 100 && ++n < 10);
      me.target = target; me.mode = 'walk'; return;
    }
    if (r < 0.5) { me.mode = 'sit'; alcom.sitStyle = 'floor'; alcom.setFacing(chance(0.5) ? 0.45 : -0.45); me.until = t + rand(8000, 20000); if (chance(0.2)) ambient('sitDown', { where }, { timeout: 5000 }); return; }
    if (r < 0.62 && alcom.hasClip('pushups')) {
      me.mode = 'exercise'; alcom.setFacing(chance(0.5) ? 0.8 : -0.8); me.until = t + rand(4000, 7000);
      if (chance(0.3)) ambient('exercise', {}, { timeout: 5000 }); return;
    }
    if (r < 0.75) {
      // look around: turn one way, then the other, then back
      const dir = chance(0.5) ? 1 : -1;
      alcom.setFacing(0.8 * dir);
      setTimeout(() => { if (me.mode === 'idle') alcom.setFacing(-0.8 * dir); }, 1800);
      setTimeout(() => { if (me.mode === 'idle') alcom.setFacing(0); }, 3600);
      me.until = t + 4500; return;
    }
  }
  if (r < 0.85) oneShot(alcom.hasClip('wave') ? 'wave' : 'hop', 1);
  alcom.setFacing(0);
  me.until = t + rand(6000, 12000);    // just stand there for a bit
}

// ---------- screen edges: climb the side, hang from the top, shimmy, drop ----------
const wallX = side => side === 'L' ? size[0] * 0.13 : W - size[0] * 0.13;
const hangY = () => H - alcom.reachPx() - 2;     // feet height when his hands hold the top of the screen
function planWallTrip() {
  const side = me.x < W / 2 ? 'L' : 'R';
  me.plan = { type: 'wall', side, toTop: chance(0.65), stopAt: rand(0.3, 0.7) * hangY() };
  me.target = wallX(side); me.mode = 'walk';
}
function wallFrame(dt, speed) {
  const p = me.plan;
  if (!p) { letGo(); return; }
  if (me.mode === 'wall') {
    me.x = wallX(p.side);
    me.y += speed * 0.7 * dt;
    if (!p.toTop && me.y >= p.stopAt) { me.mode = 'cling'; me.until = now() + rand(2500, 5000); return; }
    if (me.y >= hangY()) {
      me.y = hangY(); me.mode = 'hang'; alcom.setFacing(0); me.until = now() + rand(1500, 3500);
      if (chance(0.4)) ambient('hang', {}, { timeout: 5000 });
    }
  } else if (me.mode === 'cling') {
    me.x = wallX(p.side);
    if (now() > me.until) {
      if (chance(0.5)) { p.toTop = true; me.mode = 'wall'; }
      else { me.mode = 'fall'; me.vx = (p.side === 'L' ? 1 : -1) * rand(80, 160); me.vy = 150; me.plan = null; if (chance(0.3)) ambient('drop', {}, { timeout: 5000 }); }
    }
  } else if (me.mode === 'hang') {
    me.y = hangY();
    if (now() > me.until) {
      if (!p.shimmied || chance(0.35)) {
        p.shimmied = true;
        p.to = clamp(me.x + (p.side === 'L' ? 1 : -1) * rand(200, Math.max(260, W * 0.6)), size[0] * 0.3, W - size[0] * 0.3);
        me.mode = 'shimmy';
      } else { me.mode = 'fall'; me.vx = 0; me.vy = 0; me.plan = null; if (chance(0.35)) ambient('drop', {}, { timeout: 5000 }); }
    }
  } else if (me.mode === 'shimmy') {
    me.y = hangY();
    const dx = p.to - me.x;
    me.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * 0.55 * dt);
    if (Math.abs(dx) < 3) { me.mode = 'hang'; me.until = now() + rand(1500, 4000); }
  }
}

// Reached the walk target: carry on with the plan, if there is one.
function arrive() {
  const p = me.plan; me.plan = null;
  const [w, h] = size;
  if (p?.type === 'climb') {
    const v = winById(p.win); if (!v) { me.mode = 'idle'; return; }
    me.plan = p; me.mode = 'climb'; alcom.setFacing(p.side === 'L' ? 1 : -1);
    if (chance(0.35)) ambient('climbStart', { app: v.app }, { timeout: 5000 });
    return;
  }
  if (p?.type === 'jump') {
    const v = winById(p.win), L = v && ledge(v);
    if (!v || !L) { me.mode = 'idle'; return; }
    jumpTo(v, clamp(p.land, L.a, L.b)); return;
  }
  if (p?.type === 'wall') {
    me.plan = p; me.mode = 'wall'; alcom.setFacing(p.side === 'L' ? -1 : 1);
    if (chance(0.35)) ambient('wallClimb', {}, { timeout: 5000 });
    return;
  }
  if (p?.type === 'jumpDown') {
    const v = winById(me.surface);
    me.surface = null; me.mode = 'fall'; me.vx = p.dir * rand(120, 220); me.vy = 420; me.jumping = true;
    if (v && chance(0.3)) ambient('jumpDown', { app: v.app }, { timeout: 5000 });
    return;
  }
  me.mode = 'idle'; alcom.setFacing(0); me.until = now() + rand(3000, 8000);
}

function landOn(v) {
  me.surface = v ? v.id : null; me.since = now();
  if (v && !me.wasThrown && chance(0.6)) sayLive('perch', { app: v.app }, { timeout: 5000 });
}

let last = performance.now();
let light = { mode: 'normal', fps: 60, hidden: false };       // set by the keeper through main.js
function frame(t) {
  if (light.hidden) { last = t; voice.tick(); setTimeout(() => requestAnimationFrame(frame), 250); return; }   // not on screen: draw nothing
  if (t - last < 1000 / light.fps - 3) { requestAnimationFrame(frame); return; }                                // draw only as often as needed
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  const [w, h] = size;
  const speed = 70 * (w / 200);

  if (['wall', 'cling', 'hang', 'shimmy'].includes(me.mode)) wallFrame(dt, speed);
  if (me.mode === 'exercise' && now() > me.until) { me.mode = 'idle'; alcom.setFacing(0); me.until = now() + rand(3000, 6000); }
  switch (me.mode) {
    case 'walk': {
      const dx = me.target - me.x;
      const dir = Math.sign(dx);
      alcom.setFacing(dir);
      me.x += dir * Math.min(Math.abs(dx), speed * (me.surface ? 0.8 : 1) * dt);
      if (Math.abs(dx) < 3) arrive();
      break;
    }
    case 'climb': {
      const v = me.plan && winById(me.plan.win);
      if (!v) { fallOff(null); break; }
      me.x = me.plan.side === 'L' ? v.x - w * 0.14 : v.x + v.w + w * 0.14;
      me.y += speed * 0.75 * dt;
      if (me.y >= topOf(v) - h * 0.05) {
        me.mode = 'mantle'; me.mantleFrom = { x: me.x, y: me.y, t: now() };
        const L = ledge(v);
        me.mantleTo = L ? clamp(me.plan.side === 'L' ? v.x + w * 0.3 : v.x + v.w - w * 0.3, L.a, L.b) : me.x;
      }
      break;
    }
    case 'mantle': {
      const v = me.plan && winById(me.plan.win);
      if (!v) { fallOff(null); break; }
      const k = Math.min(1, (now() - me.mantleFrom.t) / 450);
      me.x = me.mantleFrom.x + (me.mantleTo - me.mantleFrom.x) * k;
      me.y = me.mantleFrom.y + (topOf(v) - me.mantleFrom.y) * Math.min(1, k * 1.6);
      if (k >= 1) { me.plan = null; me.y = topOf(v); me.mode = 'idle'; alcom.setFacing(0); oneShot('hop', 0.5); me.until = now() + rand(2000, 4000); landOn(v); }
      break;
    }
    case 'fall': {
      const prevY = me.y;
      me.vy -= GRAVITY * dt;
      me.x += me.vx * dt; me.y += me.vy * dt;
      if (!me.jumping) me.vx *= Math.pow(0.6, dt);
      const half = w * 0.35;
      if (me.x < half) { me.x = half; me.vx = -me.vx * 0.5; }
      if (me.x > W - half) { me.x = W - half; me.vx = -me.vx * 0.5; }
      if (me.y > hangY()) { me.y = hangY(); me.vy = -Math.abs(me.vy) * 0.3; }
      // landing on a window top on the way down
      let landed = null;
      if (me.vy < 0) {
        for (const v of wins) {
          const top = topOf(v);
          if (prevY >= top && me.y <= top) {
            const L = ledge(v);
            if (L && me.x >= L.a - w * 0.1 && me.x <= L.b + w * 0.1 && (!landed || top > topOf(landed))) landed = v;
          }
        }
      }
      if (landed) {
        me.y = topOf(landed); me.vx = 0; me.vy = 0; me.jumping = false;
        me.x = clamp(me.x, ledge(landed).a, ledge(landed).b);
        me.mode = baseMode(); oneShot('land', 0.35); landOn(landed);
        if (me.wasThrown) sayLive('thrown', {}, { expr: 'angry', wait: false });
        me.wasThrown = false; me.until = now() + rand(2500, 5000);
        break;
      }
      if (me.y <= 0) {
        me.y = 0;
        if (me.vy < -900) { me.vy = -me.vy * 0.28; me.vx *= 0.6; }
        else {
          me.vy = 0; me.vx = 0; me.jumping = false; me.surface = null;
          me.mode = baseMode();
          oneShot('land', 0.35);
          if (!greeted) greet();
          else if (me.wasThrown) sayLive('thrown', {}, { expr: 'angry', wait: false });
          else if (Math.random() < 0.3) sayLive('dropped', {}, { expr: 'sad', ms: 2600, wait: false });
          me.wasThrown = false;
          me.until = now() + rand(2500, 5000);
        }
      }
      break;
    }
  }
  trackSpin(dt);
  // arms fly out while he's spinning fast
  if (Math.abs(alcom.spinVel || 0) > 7 && canSpin()) { me.oneShot = 'fall'; me.oneShotUntil = now() + 300; }
  if (me.oneShot && now() > me.oneShotUntil) me.oneShot = null;
  alcom.setPose(me.oneShot || basePose());
  if (me.moodUntil && now() > me.moodUntil) { me.moodUntil = 0; alcom.setExpression(baseExpr()); }
  if (!me.moodUntil && alcom.expression !== baseExpr()) alcom.setExpression(baseExpr());

  if ((me.mode === 'sit' || me.mode === 'sleep') && !me.surface && bridge.raise && now() - (me.raisedAt || 0) > 2000) { me.raisedAt = now(); bridge.raise(); }
  decide();
  voice.tick();
  alcom.update(dt);
  place();
  requestAnimationFrame(frame);
}

let greeted = false;
function greet() {
  greeted = true;
  const h = new Date().getHours();
  const list = h < 5 ? LINES.greetNight : h < 12 ? LINES.greetMorning : h < 18 ? LINES.greetDay : h < 23 ? LINES.greetEvening : LINES.greetNight;
  setTimeout(() => {
    const tod = h < 5 ? 'late night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : h < 23 ? 'evening' : 'late night';
    sayLive('greet', { tod }, { expr: 'happy', fallback: pick(list) });
    if (diving()) setTimeout(() => say(`Your dive is still running. ${fmt(state.diveEnd - now())} left.`, { expr: 'focused' }), 5000);
  }, 400);
}

// ---------- Voice commands: "Captain, open YouTube" ----------
const ears = new Ears(bridge, () => !!(voice.speaking || voice.sources?.length));
const wakeName = () => settings.wakeWord || 'Captain';
let earStatus = 'off', listening = false, hearing = false, working = false, testMode = false;
function earLight() {
  const cls = earStatus === 'error' ? 'error' : earStatus === 'setup' ? 'setup' : working ? 'thinking' : listening ? 'listening' : hearing ? 'hearing' : '';
  earEl.className = earStatus === 'off' ? 'hidden' : cls;
}
async function onAssistant(m) {
  if (['heard', 'listening', 'reply', 'confirm', 'thinking'].includes(m.kind)) lastOrderAt = now();
  switch (m.kind) {
    case 'ear': {
      earStatus = m.state;
      if (m.state === 'ready') {
        const ok = await ears.start();
        if (!ok) { earStatus = 'error'; say(`I can't use the mic: ${ears.error}. Check Windows privacy settings for the microphone.`, { expr: 'sad' }); }
        else if (state.earIntroDone !== 'captain') { state.earIntroDone = 'captain'; saveState(); setTimeout(() => say(`Ears on. Say "${wakeName()}" and then what you want, like "${wakeName()}, open YouTube."`, { expr: 'happy' }), 1500); }
      } else if (m.state === 'off') ears.stop();
      else if (m.state === 'setup' && m.progress !== undefined && m.progress < 1 && !state.earDlNoted) { state.earDlNoted = true; saveState(); say('Give me a minute, I\'m downloading my ears. Only happens once.', { silent: true }); }
      else if (m.state === 'error' && m.message) console.warn(m.message);
      if ($('earHint') && m.state === 'setup') $('earHint').textContent = `${m.message}${m.progress !== undefined && m.progress < 1 ? ` ${Math.round(m.progress * 100)}%` : ''}`;
      if ($('earHint') && m.state === 'error') $('earHint').textContent = m.message;
      if ($('earHint') && m.state === 'ready') $('earHint').textContent = `Ears are on. Say "${wakeName()}" (or "Alcom"), then what you want. Or press Ctrl+Alt+Space and just say it. Nothing is recorded.`;
      break;
    }
    case 'listening':
      listening = m.on;
      if (m.on) {
        chime(true); ears.quietUntil = now() + 450;
        lastInteraction = now();
        if (me.mode === 'sleep') me.mode = baseMode();
        if (me.mode === 'walk') { me.mode = 'idle'; me.plan = null; }
        if (!AIR.includes(me.mode) && !['fall', 'held'].includes(me.mode)) alcom.setFacing(0);
        if (chat.classList.contains('hidden')) say('Yeah?', { silent: true, ms: 8000 });
      }
      break;
    case 'hearing': hearing = m.on; break;
    case 'heard':
      lastInteraction = now();
      if (!chat.classList.contains('hidden')) addMsg('you', m.text);
      else say('…', { heard: m.text, silent: true, ms: 20000 });
      break;
    case 'thinking':
      working = m.on;
      if (m.on && m.source === 'voice' && !['fall', 'held', ...AIR].includes(me.mode)) { me.oneShot = 'think'; me.oneShotUntil = now() + 20000; alcom.setPose('think', true); }
      if (!m.on && me.oneShot === 'think' && !thinking) me.oneShot = null;
      break;
    case 'reply':
      if (!m.text) break;
      if (m.chime) chime(true);
      if (!chat.classList.contains('hidden')) { addMsg('alcom', m.text); if (settings.voice) speak(m.text); }
      else say(m.text, { expr: m.expr || 'happy' });
      break;
    case 'confirm': {
      const doIt = m.word === 'delete' ? 'Delete it' : m.word === 'send' ? 'Send it' : m.word ? 'Really do it' : 'Do it';
      const yes = () => bridge.confirmAnswer(m.id, true), no = () => bridge.confirmAnswer(m.id, false);
      if (!chat.classList.contains('hidden')) {
        const el = addMsg('alcom', m.ask);
        el.dataset.confirm = m.id;
        if (m.detail) { const d = document.createElement('div'); d.className = 'detail'; d.textContent = m.detail; el.appendChild(d); }
        const b = document.createElement('div'); b.className = 'btns';
        for (const [label, f, primary] of [[doIt, yes, true], ['Nah', no, false]]) { const x = document.createElement('button'); x.type = 'button'; x.textContent = label; if (primary) x.className = 'primary'; x.onclick = () => { b.remove(); f(); }; b.appendChild(x); }
        el.appendChild(b); log.scrollTop = log.scrollHeight;
        if (settings.voice) speak(m.ask);
      } else {
        say(m.ask, { expr: 'focused', detail: m.detail, holdMs: 26000, buttons: [{ label: doIt, primary: true, onClick: yes }, { label: 'Nah', onClick: no }] });
      }
      break;
    }
    case 'confirm-done': {
      const el = log.querySelector(`[data-confirm="${m.id}"] .btns`); if (el) el.remove();
      if (bubble.querySelector('.btns').children.length) hideBubble();
      if (!m.yes) mood('sad', 1.5);
      break;
    }
    case 'stop': voice.stop(); hideBubble(); break;
    case 'hold': voice.hold(); break;          // you started talking
    case 'go-on': voice.goOn(); break;         // but not to him
    case 'test': if (testMode || settings.earTest) say(m.text ? `I heard: ${m.text}` : 'I heard something, but no words.', { silent: true, ms: 6000 }); break;
    case 'test-mode': testMode = m.on; settings.earTest = m.on; if (m.on) say('Mic test on. Say anything and I\'ll show what I heard.', { silent: true }); break;
  }
  earLight();
}

// ---------- commands from the tray ----------
bridge.onCmd(async ({ type, payload }) => {
  switch (type) {
    case 'start-dive': startDive(payload?.minutes || undefined); break;
    case 'assistant': onAssistant(payload || {}); break;
    case 'stop-dive': quitDive(); break;
    case 'open-chat': openChat(); break;
    case 'open-settings': openChat(); showSettings(true); if (payload?.at) setTimeout(() => $(payload.at)?.scrollIntoView(), 60); break;
    case 'summon': me.x = W - size[0]; me.y = H * 0.55; me.vx = 0; me.vy = 0; me.mode = 'fall'; me.surface = null; me.plan = null; break;
    case 'windows': onWindows(payload); break;
    case 'advice': {
      const { text, urgent } = payload || {};
      if (!text || (settings.chatty === 'quiet' && !urgent)) break;
      if (!chat.classList.contains('hidden')) { addMsg('alcom', text); if (settings.voice) speak(text); break; }
      if (!bubble.classList.contains('hidden') && bubble.querySelector('.btns').children.length) break;   // a nag is waiting
      if (me.mode === 'sleep') me.mode = baseMode();
      if (me.mode === 'walk') { me.mode = 'idle'; me.plan = null; }
      if (!['fall', 'held', ...AIR].includes(me.mode)) { alcom.setFacing(0); oneShot('think', 2.5); }
      say(text, { expr: urgent ? 'breach' : 'focused', ms: clamp(4000 + text.length * 55, 6000, 16000) });
      break;
    }
    case 'light': {
      const sharp = payload.mode === 'normal';
      light = { ...light, ...payload };
      alcom.renderer.setPixelRatio(sharp ? Math.min(window.devicePixelRatio || 1, 2) : 1);
      applySize();
      break;
    }
    case 'settings': settings = payload; applySize(); updateDiveUI(); report(); if (!settings.walking && me.mode === 'walk') me.mode = 'idle'; break;
    case 'reload-model': modelInfo = payload; await alcom.load(payload); say(!payload ? 'Back to my old look.' : /warden_/i.test(payload.name) ? `New armor: ${payload.name.replace(/ \(.*\)$/, '')}. Looks good, right?` : 'There we go. That\'s more like me.', { expr: 'happy' }); if (!$('settingsView').classList.contains('hidden')) showSettings(true); break;
    case 'abyssal': onAbyssal(payload); break;
    case 'tts-progress': {
      const pct = Math.round(payload * 100);
      $('voiceHint').textContent = pct < 100 ? `Downloading his voice, ${pct}% (once, 90 MB)…` : 'Voice ready.';
      if (pct < 100 && !state.voiceDlNoted) { state.voiceDlNoted = true; say('Give me a sec, I\'m downloading my voice.', { silent: true }); }
      break;
    }
  }
});
bridge.onWorkArea(a => { W = a.width; H = a.ground ?? a.height; place(); });

// ---------- boot ----------
(async function boot() {
  const init = await bridge.init();
  settings = init.settings; state = init.state || {}; abyssal = init.abyssal || { linked: false };
  modelInfo = init.model;
  W = init.workArea.width || innerWidth; H = init.workArea.ground ?? init.workArea.height ?? innerHeight;
  applySize();
  await alcom.load(modelInfo);
  if (state.diveEnd && state.diveEnd <= now()) { state.diveEnd = null; state.diveStart = null; saveState(); }
  updateDiveUI(); updateQuestInfo(); report();
  // He drops in from above.
  me.x = W - size[0] * 1.3; me.y = H * 0.45; me.mode = 'fall';
  requestAnimationFrame(t => { last = t; frame(t); });
  setInterval(tickDive, 1000);
  setInterval(checkNag, 30000);
  setInterval(refreshAbyssal, 3 * MIN);
  if (bridge.lineContext) { bridge.lineContext(context()); setInterval(() => bridge.lineContext(context()), MIN); }
  if (bridge.earState) bridge.earState().then(st => onAssistant({ kind: 'ear', ...st }));
  window.__mate = { me, alcom, wins: () => wins, ledge, planWindowTrip, onWindows, planWallTrip, say, startDive, quitDive, finishDive, openChat, closeChat, checkNag, state: () => state, setState: s => Object.assign(state, s), poke, showSettings };
})();

// ---------- browser preview (no Electron) ----------
function devBridge() {
  const q = new URLSearchParams(location.search);
  let s = { size: q.get('size') || 'medium', walking: q.get('walk') !== '0', voice: false, nagMinutes: 90, activeHours: [9, 23], diveMinutes: 45, claudeModel: 'claude-sonnet-5-5', brain: 'ollama', hasKey: q.get('key') !== '0' };
  const quests = [{ title: 'DSA: 3 problems', done: true }, { title: 'Workout', done: false }, { title: 'MyShell: pipes', done: false }, { title: 'Record a video', done: false }];
  return {
    init: async () => ({ settings: s, workArea: { width: innerWidth, height: innerHeight, ground: innerHeight - +(q.get('taskbar') || 0) }, model: q.get('model') ? { main: q.get('model'), name: q.get('model'), anims: {}, rigAnims: q.get('anims') } : null, state: {}, abyssal: { linked: true, quests } }),
    setIgnore() { }, focus() { }, contextMenu() { console.log('[menu]'); }, reportState() { },
    notify: (t, b) => console.log('[notify]', t, b),
    saveState: async () => true,
    saveSettings: async p => (s = { ...s, ...p }),
    setKey: async () => (s = { ...s, hasKey: true }),
    ask: async m => { await new Promise(r => setTimeout(r, 700)); return { text: `(Preview mode, no Claude here.) You said: "${m.at(-1).content}". In the real app I answer properly.` }; },
    abyssal: async () => ({ linked: true, quests }),
    ollamaModels: async () => (q.get('ollama') === '0' ? { ok: false } : { ok: true, models: ['llama3.1:8b', 'qwen2.5-coder:7b'] }),
    chooseModel: async () => { }, chooseAbyssal: async () => { },
    onCmd(fn) { window.__cmd = fn; }, onWorkArea() { },
  };
}
