// Alcom's brain: where he is, what he's doing, what he says.

import { Alcom } from './alcom.js';
import { LINES, pick } from './lines.js';
import { Voice } from './voice.js';

const bridge = window.alcomBridge || devBridge();
const $ = id => document.getElementById(id);
const SIZES = { small: [230, 300], medium: [320, 416], large: [420, 546], huge: [540, 702] };
const GRAVITY = 2600;           // px/s²
const MIN = 60000;

const mateEl = $('mate'), canvas = $('alcom'), badge = $('badge'), bubble = $('bubble'), chat = $('chat');
const alcom = new Alcom(canvas);

let W = innerWidth, H = innerHeight;
let settings = {}, state = {}, abyssal = { linked: false }, modelInfo = null;
let size = SIZES.medium;
const appStart = Date.now();
let lastInteraction = Date.now();

const me = {
  x: W - 240, y: 0, vx: 0, vy: 0,
  mode: 'idle',               // idle | walk | held | fall | dive | sleep
  target: 0, until: 0,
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
  return { idle: 'idle', walk: 'walk', held: 'held', fall: 'fall', dive: 'typing', sleep: 'sleep' }[me.mode] || 'idle';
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
  me.x = clamp(me.x, w * 0.35, W - w * 0.35);
  const feet = alcom.feetOffsetPx();
  const left = me.x - w / 2;
  const top = H - me.y - h + feet;
  mateEl.style.transform = `translate(${left}px, ${top}px)`;
  const headTop = top + h - alcom.headPx();
  badge.style.top = (h - alcom.headPx() - 30) + 'px';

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
async function liveLine(kind, vars = {}, { wait = true, fallback } = {}) {
  let text = null;
  if (settings.liveLines !== false && bridge.line) {
    const ask = bridge.line(kind, vars, context(), wait).catch(() => null);
    text = await (wait ? Promise.race([ask, new Promise(r => setTimeout(() => r(null), 9000))]) : ask);
  }
  return text || fallback || pick(LINES[kind] || LINES.poke, vars);
}
async function sayLive(kind, vars, opts = {}) {
  const text = await liveLine(kind, vars, { wait: opts.wait ?? true, fallback: opts.fallback });
  say(text, opts);
  return text;
}
function speak(text, over = {}) {
  if (!bridge.tts) return;
  voice.speak(text, { voice: over.voice || settings.ttsVoice || 'bm_george', effect: over.effect || settings.voiceEffect || 'abyss', speed: settings.voiceSpeed || 1 });
}
let bubbleTimer = 0, typeTimer = 0;
function say(text, { ms, buttons, expr, holdMs, silent } = {}) {
  clearTimeout(bubbleTimer); clearInterval(typeTimer);
  const t = bubble.querySelector('.text'), b = bubble.querySelector('.btns');
  bubble.classList.toggle('breach', expr === 'breach' || expr === 'angry');
  t.textContent = ''; b.innerHTML = '';
  for (const btn of buttons || []) {
    const el = document.createElement('button');
    el.textContent = btn.label; if (btn.primary) el.className = 'primary';
    el.onclick = () => { hideBubble(); btn.onClick(); };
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
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !overAlcom(e.clientX, e.clientY)) return;
  canvas.setPointerCapture(e.pointerId);
  press = { x: e.clientX, y: e.clientY, moved: false, offX: me.x - e.clientX, offY: (H - me.y) - e.clientY, samples: [] };
});
canvas.addEventListener('pointermove', e => {
  if (!press) return;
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
  if (p.moved) release(p.samples); else poke();
  setIgnore(!overAlcom(e.clientX, e.clientY));
});
canvas.addEventListener('dblclick', () => openChat());
canvas.addEventListener('contextmenu', e => { e.preventDefault(); bridge.contextMenu(); });
badge.addEventListener('click', () => openChat());

function pickUp() {
  lastInteraction = now();
  canvas.classList.add('grabbing');
  me.mode = 'held'; me.oneShot = null; alcom.setFacing(0);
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
  oneShot(Math.random() < 0.3 && alcom.hasClip('wave') ? 'wave' : 'hop', 0.9);
  if (me.mode === 'walk') me.mode = 'idle';
  alcom.setFacing(0);
}

// ---------- dives ----------
function startDive(minutes = settings.diveMinutes || 45) {
  if (diving()) return;
  state.diveStart = now(); state.diveEnd = now() + minutes * MIN; state.lastDiveStart = now();
  state.diveNotes = {};
  saveState(); report();
  me.mode = 'dive'; alcom.setFacing(0);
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
  bridge.notify('Dive complete', `Dive ${n} today. Alcom approves.`);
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
      bridge.notify('All quests done', 'The seals hold tonight.');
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
      saveState(); report(); me.mode = 'dive'; alcom.setFacing(0); updateDiveUI();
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
  me.mode = 'idle'; alcom.setFacing(0);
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
  const res = await bridge.ask(history, context());
  clearTimeout(slow);
  dots.remove(); thinking = false; me.oneShot = null;
  if (res.error) {
    history.pop();
    const msg = res.error === 'no-key' ? LINES.noKey
      : res.error === 'bad-key' ? 'That key was rejected. Check it in the gear menu.'
      : res.error === 'ollama-down' ? 'I can\'t reach Ollama. Is it installed and running? Look for the llama icon near the clock, or start Ollama from the Start menu.'
      : res.error === 'ollama-empty' ? 'Ollama is running but has no models yet. Open a terminal and run:  ollama pull llama3.1:8b'
      : res.error === 'ollama-model' ? `Ollama doesn't have "${res.model}". Run  ollama pull ${res.model}  or pick another model in the gear menu.`
      : `The signal from the surface broke: ${res.message || res.error}`;
    addMsg('sys', msg);
    if (['no-key', 'bad-key', 'ollama-model'].includes(res.error)) showSettings(true);
    mood('sad', 2);
    return;
  }
  history.push({ role: 'assistant', content: res.text });
  if (history.length > 30) history = history.slice(-30);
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
    (open.length ? `\n\n${open.length} still open. Get moving.` : '\n\nAll done. I am... impressed.'));
};

function showSettings(on) {
  $('settingsView').classList.toggle('hidden', !on);
  log.classList.toggle('hidden', on);
  document.querySelector('.actions').classList.toggle('hidden', on);
  $('form').classList.toggle('hidden', on);
  if (on) {
    $('voiceOn').checked = !!settings.voice;
    $('liveOn').checked = settings.liveLines !== false;
    $('museOn').checked = settings.speakMusings !== false;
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
    $('nagInput').value = settings.nagMinutes || 90;
    $('modelHint').textContent = modelInfo ? `Model: ${modelInfo.name} · animations: ${Object.keys(alcom.clips).join(', ') || 'none found'}` : 'Using the stand-in Alcom. Choose his Tripo .glb or its folder.';
  }
}
$('saveSettings').onclick = async () => {
  const key = $('keyInput').value.trim();
  if (key) settings = await bridge.setKey(key);
  settings = await bridge.saveSettings({
    brain: $('brainSelect').value,
    voice: $('voiceOn').checked,
    liveLines: $('liveOn').checked,
    speakMusings: $('museOn').checked,
    ttsVoice: $('voiceSelect').value,
    voiceEffect: $('effectSelect').value,
    ollamaModel: $('ollamaModel').value || '',
    claudeModel: $('modelInput').value.trim() || 'claude-sonnet-5-5',
    diveMinutes: clamp(+$('diveInput').value || 45, 5, 180),
    nagMinutes: clamp(+$('nagInput').value || 90, 15, 600),
  });
  updateDiveUI();
  showSettings(false);
  addMsg('sys', key ? 'Key saved.' : 'Settings saved.');
  input.focus();
};
function showBrainBox() {
  const ollama = $('brainSelect').value === 'ollama';
  $('ollamaBox').classList.toggle('hidden', !ollama);
  $('claudeBox').classList.toggle('hidden', ollama);
}
async function loadOllamaModels() {
  const sel = $('ollamaModel'), hint = $('ollamaHint');
  hint.textContent = 'Checking Ollama…';
  const r = bridge.ollamaModels ? await bridge.ollamaModels() : { ok: false, error: 'preview' };
  sel.innerHTML = '';
  if (!r.ok) { hint.textContent = 'Ollama isn\'t running. Install it from ollama.com, then run  ollama pull llama3.1:8b  and press Refresh.'; return; }
  if (!r.models.length) { hint.textContent = 'Ollama is running but has no models. Run  ollama pull llama3.1:8b  in a terminal, then press Refresh.'; return; }
  for (const m of r.models) { const o = document.createElement('option'); o.value = o.textContent = m; sel.appendChild(o); }
  sel.value = r.models.includes(settings.ollamaModel) ? settings.ollamaModel : r.models[0];
  hint.textContent = `Ollama is running with ${r.models.length} model${r.models.length > 1 ? 's' : ''}. Free, and nothing leaves this PC.`;
}
$('brainSelect').onchange = showBrainBox;
$('voiceTest').onclick = () => {
  $('voiceHint').textContent = 'Synthesizing… the very first line takes a few seconds.';
  speak('I am Alcom, warden of the deep. You will hear me when you slack off.', { voice: $('voiceSelect').value, effect: $('effectSelect').value });
  setTimeout(() => { if (/Synthesizing/.test($('voiceHint').textContent)) $('voiceHint').textContent = 'Runs on this PC. Nothing is sent anywhere.'; }, 8000);
};
$('ollamaRefresh').onclick = loadOllamaModels;
$('pickModel').onclick = () => bridge.chooseModel();
$('pickSave').onclick = () => bridge.chooseAbyssal();

// ---------- the brain ----------
let nextMuseAt = Date.now() + 45000;
function decide() {
  const t = now();
  if (me.mode !== 'idle' || t < me.until || !chat.classList.contains('hidden')) return;
  if (t - lastInteraction > 20 * MIN && !diving()) { me.mode = 'sleep'; return; }
  const r = Math.random();
  if (settings.walking && r < 0.55) {
    const [w] = size;
    let target;
    do { target = rand(w * 0.4, W - w * 0.4); } while (Math.abs(target - me.x) < 140 && W > 500);
    me.target = target; me.mode = 'walk';
    return;
  }
  if (t > nextMuseAt && bubble.classList.contains('hidden')) {
    // an idle thought every few minutes, written fresh for this moment
    nextMuseAt = t + rand(2 * MIN, 4 * MIN);
    const muse = settings.liveLines !== false && bridge.muse ? bridge.muse(context()).catch(() => null) : Promise.resolve(null);
    muse.then(line => { if (bubble.classList.contains('hidden') && me.mode !== 'held' && chat.classList.contains('hidden')) say(line || pick(LINES.musing), { silent: settings.speakMusings === false }); });
  }
  else if (r < 0.75) oneShot(alcom.hasClip('wave') ? 'wave' : 'hop', 1);
  alcom.setFacing(0);
  me.until = t + rand(4000, 9000);
}

let last = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  const [w, h] = size;
  const speed = 70 * (w / 200);

  switch (me.mode) {
    case 'walk': {
      const dx = me.target - me.x;
      const dir = Math.sign(dx);
      alcom.setFacing(dir);
      me.x += dir * Math.min(Math.abs(dx), speed * dt);
      if (Math.abs(dx) < 3) { me.mode = 'idle'; alcom.setFacing(0); me.until = now() + rand(3000, 8000); }
      break;
    }
    case 'fall': {
      me.vy -= GRAVITY * dt;
      me.x += me.vx * dt; me.y += me.vy * dt;
      me.vx *= Math.pow(0.6, dt);
      const half = w * 0.35;
      if (me.x < half) { me.x = half; me.vx = -me.vx * 0.5; }
      if (me.x > W - half) { me.x = W - half; me.vx = -me.vx * 0.5; }
      if (me.y > H - h * 0.9) { me.y = H - h * 0.9; me.vy = -Math.abs(me.vy) * 0.3; }
      if (me.y <= 0) {
        me.y = 0;
        if (me.vy < -900) { me.vy = -me.vy * 0.28; me.vx *= 0.6; }
        else {
          me.vy = 0; me.vx = 0;
          me.mode = baseMode();
          oneShot('land', 0.35);
          if (!greeted) greet();
          else if (me.wasThrown) sayLive('thrown', {}, { expr: 'angry', wait: false });
          else if (Math.random() < 0.5) sayLive('dropped', {}, { expr: 'sad', ms: 2600, wait: false });
          me.wasThrown = false;
          me.until = now() + rand(2500, 5000);
        }
      }
      break;
    }
  }
  if (me.oneShot && now() > me.oneShotUntil) me.oneShot = null;
  alcom.setPose(me.oneShot || basePose());
  if (me.moodUntil && now() > me.moodUntil) { me.moodUntil = 0; alcom.setExpression(baseExpr()); }
  if (!me.moodUntil && alcom.expression !== baseExpr()) alcom.setExpression(baseExpr());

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

// ---------- commands from the tray ----------
bridge.onCmd(async ({ type, payload }) => {
  switch (type) {
    case 'start-dive': startDive(); break;
    case 'stop-dive': quitDive(); break;
    case 'open-chat': openChat(); break;
    case 'open-settings': openChat(); showSettings(true); break;
    case 'summon': me.x = W - size[0]; me.y = H * 0.55; me.vx = 0; me.vy = 0; me.mode = 'fall'; break;
    case 'settings': settings = payload; applySize(); updateDiveUI(); report(); if (!settings.walking && me.mode === 'walk') me.mode = 'idle'; break;
    case 'reload-model': modelInfo = payload; await alcom.load(payload); say(!payload ? 'Back to my old shell.' : /warden_/i.test(payload.name) ? `New armor: ${payload.name.replace(/ \(.*\)$/, '')}. It fits.` : 'There. That is more like me.', { expr: 'happy' }); if (!$('settingsView').classList.contains('hidden')) showSettings(true); break;
    case 'abyssal': onAbyssal(payload); break;
    case 'tts-progress': {
      const pct = Math.round(payload * 100);
      $('voiceHint').textContent = pct < 100 ? `Downloading his voice, ${pct}% (once, 90 MB)…` : 'Voice ready.';
      if (pct < 100 && !state.voiceDlNoted) { state.voiceDlNoted = true; say('Give me a moment. I am fetching my voice from the deep.', { silent: true }); }
      break;
    }
  }
});
bridge.onWorkArea(a => { W = a.width; H = a.height; place(); });
addEventListener('resize', () => { W = innerWidth; H = innerHeight; place(); });

// ---------- boot ----------
(async function boot() {
  const init = await bridge.init();
  settings = init.settings; state = init.state || {}; abyssal = init.abyssal || { linked: false };
  modelInfo = init.model;
  W = innerWidth || init.workArea.width; H = innerHeight || init.workArea.height;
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
  window.__mate = { me, alcom, say, startDive, quitDive, finishDive, openChat, closeChat, checkNag, state: () => state, setState: s => Object.assign(state, s), poke, showSettings };
})();

// ---------- browser preview (no Electron) ----------
function devBridge() {
  const q = new URLSearchParams(location.search);
  let s = { size: q.get('size') || 'medium', walking: q.get('walk') !== '0', voice: false, nagMinutes: 90, activeHours: [9, 23], diveMinutes: 45, claudeModel: 'claude-sonnet-5-5', brain: 'ollama', hasKey: q.get('key') !== '0' };
  const quests = [{ title: 'DSA: 3 problems', done: true }, { title: 'Workout', done: false }, { title: 'MyShell: pipes', done: false }, { title: 'Record a video', done: false }];
  return {
    init: async () => ({ settings: s, workArea: { x: 0, y: 0, width: innerWidth, height: innerHeight }, model: q.get('model') ? { main: q.get('model'), name: q.get('model'), anims: {}, rigAnims: q.get('anims') } : null, state: {}, abyssal: { linked: true, quests } }),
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
