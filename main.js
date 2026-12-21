// Alcom desktop mate — Electron main process.
// One see-through window covers the work area (screen minus taskbar). It lets
// clicks pass through everywhere except over Alcom and his speech/chat panels.

const {
  app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, Notification,
  globalShortcut, dialog, protocol, net, safeStorage, shell, utilityProcess,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');

const APP_DIR = __dirname;
const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-5-5';

// Your Abyssal System. If it's here, Alcom wears your equipped warden armor.
const ABYSSAL_GUESS = 'C:\\The_5_Seas\\abyssal-system';
const ABYSSAL_MODELS = path.join(ABYSSAL_GUESS, 'game', 'public', 'models');
// Alcom himself (Alcom_v4.vrm from Warudo) plus the shared animation clips.
const APP_MODELS = path.join(APP_DIR, 'models');

protocol.registerSchemesAsPrivileged([
  { scheme: 'mate', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

if (!app.requestSingleInstanceLock()) { app.quit(); }
// Taskbar: own icon, and stacks under the pinned 'Alcom' icon (same ID as the shortcut).
const TASKBAR_ID = 'The5Seas.Alcom';
if (process.platform === 'win32') app.setAppUserModelId(TASKBAR_ID);
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.showInactive(); } });

let win = null;
let tray = null;
let mateState = { diving: false, walking: true, visible: true };

// ---------- settings ----------
const userDir = () => app.getPath('userData');
const settingsFile = () => path.join(userDir(), 'settings.json');
const stateFile = () => path.join(userDir(), 'state.json');

const DEFAULTS = {
  modelPath: null,          // a .glb file or a folder of .glb files
  size: 'medium',           // small | medium | large
  walking: true,
  voice: true,              // speak out loud
  ttsVoice: 'bm_george',
  voiceEffect: 'abyss',     // none | deep | abyss
  voiceSpeed: 1.0,
  liveLines: true,          // Alcom writes his own lines with Ollama
  watchActivity: true,      // read the active window's title to give advice
  adviceMinutes: 8,
  speakMusings: true,
  climbWindows: true,       // climb and sit on open windows (Windows only)
  nagMinutes: 90,           // nag if no dive started for this long
  activeHours: [9, 23],     // nags only between these hours
  diveMinutes: 45,
  claudeModel: DEFAULT_CLAUDE_MODEL,
  brain: 'ollama',          // ollama (free, on this PC) | claude (API key)
  ollamaUrl: 'http://127.0.0.1:11434',
  ollamaModel: '',          // empty = first model Ollama has installed
  abyssalSave: null,        // JSON file with your quests
  apiKeyEnc: null,
  apiKeyPlain: null,        // only used if Windows encryption is unavailable
};

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}
let settings = null;
function loadSettings() {
  settings = { ...DEFAULTS, ...readJSON(settingsFile(), {}) };
  // the old robotic voice was off by default; the new one starts on
  if (!settings.voiceV2) { settings.voice = true; settings.voiceV2 = true; saveSettings(); }
}
function saveSettings() { writeJSON(settingsFile(), settings); }
function publicSettings() {
  const { apiKeyEnc, apiKeyPlain, ...rest } = settings;
  return { ...rest, hasKey: !!getKey() };
}

function getKey() {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  if (settings.apiKeyEnc && safeStorage.isEncryptionAvailable()) {
    try { return safeStorage.decryptString(Buffer.from(settings.apiKeyEnc, 'base64')); } catch { return null; }
  }
  return settings.apiKeyPlain || null;
}
function setKey(key) {
  key = (key || '').trim();
  if (!key) { settings.apiKeyEnc = null; settings.apiKeyPlain = null; }
  else if (safeStorage.isEncryptionAvailable()) {
    settings.apiKeyEnc = safeStorage.encryptString(key).toString('base64');
    settings.apiKeyPlain = null;
  } else { settings.apiKeyPlain = key; }
  saveSettings();
}

// ---------- model discovery ----------
const ANIM_WORDS = {
  idle: ['idle', 'breath', 'stand'],
  walk: ['walk', 'run', 'swim'],
  victory: ['victory', 'celebrat', 'cheer', 'jump', 'dance', 'win'],
  defeated: ['defeat', 'die', 'death', 'sad', 'lose', 'fail'],
  typing: ['typing', 'type', 'work', 'keyboard'],
  pushups: ['pushup', 'push_up', 'push-up', 'push'],
  wave: ['wave', 'greet', 'hello'],
  sit: ['sit'],
  fall: ['fall'],
};
function animKind(name) {
  const n = name.toLowerCase();
  for (const [kind, words] of Object.entries(ANIM_WORDS)) {
    if (words.some(w => n.includes(w))) return kind;
  }
  return null;
}
let modelRoot = null;
function listGlbs(dir, depth = 0, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 2 && !['node_modules', '.git', 'dist', 'release'].includes(e.name)) listGlbs(p, depth + 1, out);
    else if (/\.(glb|gltf|vrm)$/i.test(e.name)) out.push(p);
  }
  return out;
}
const ARMOR_NAMES = { I: 'Scrapdiver', II: 'Reefguard', III: 'Lanternbearer', IV: 'Megalodon Plate', V: 'Trenchborn', VI: 'Leviathan Regalia', VII: 'Abyssal Monarch' };
let shownTier = null;

function discoverModel() {
  // Nothing chosen: Alcom himself.
  const p = settings.modelPath || (fs.existsSync(APP_MODELS) ? APP_MODELS : null);
  if (!p || !fs.existsSync(p)) { modelRoot = null; return null; }
  let main = null; let files = [];
  if (fs.statSync(p).isDirectory()) {
    modelRoot = p; files = listGlbs(p);
    const wardens = files.filter(f => /^warden_[IVX]+\.glb$/i.test(path.basename(f)));
    if (wardens.length) {
      const tier = readAbyssal().armorTier || 'I';
      main = wardens.find(f => path.basename(f).toLowerCase() === `warden_${tier}.glb`.toLowerCase()) || wardens[0];
    } else {
      const candidates = files.filter(f => !animKind(path.basename(f)) && !/anims|judge|hammer/i.test(path.basename(f)));
      main = candidates.filter(f => /\.vrm$/i.test(f)).sort().reverse().find(f => /alcom/i.test(path.basename(f)))
        || candidates.find(f => /alcom|model|base|mesh|character|body/i.test(path.basename(f)))
        || candidates.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0]
        || files[0];
    }
  } else {
    modelRoot = path.dirname(p); main = p; files = listGlbs(modelRoot, 1);
  }
  if (!main) return null;
  const url = f => 'mate://model/' + path.relative(modelRoot, f).split(path.sep).map(encodeURIComponent).join('/');
  const anims = {};
  let rigAnims = null;
  for (const f of files) {
    if (f === main) continue;
    if (/^anims\.glb$/i.test(path.basename(f))) { rigAnims = url(f); continue; }
    const k = animKind(path.basename(f));
    if (k && !anims[k]) anims[k] = url(f);
  }
  if (!rigAnims && fs.existsSync(path.join(APP_MODELS, 'anims.glb'))) rigAnims = 'mate://app/models/anims.glb';
  const m = path.basename(main).match(/^warden_([IVX]+)\.glb$/i);
  shownTier = m ? m[1].toUpperCase() : null;
  return { main: url(main), name: m ? `${ARMOR_NAMES[shownTier] || shownTier} (${path.basename(main)})` : path.basename(main), anims, rigAnims };
}

// ---------- Abyssal System quests ----------
// The save format isn't known yet, so this looks for any list of objects that
// have a title-like field and a done-like field.
function extractQuests(data) {
  let best = null;
  const titleOf = o => o.title ?? o.name ?? o.text ?? o.label ?? o.quest;
  const doneOf = o => o.done ?? o.completed ?? o.complete ?? o.finished ?? (o.status ? /done|complete/i.test(o.status) : undefined);
  function visit(v, key, depth) {
    if (depth > 6 || v == null) return;
    if (Array.isArray(v)) {
      const items = v.filter(o => o && typeof o === 'object' && typeof titleOf(o) === 'string' && doneOf(o) !== undefined);
      if (items.length) {
        const score = items.length + (/quest/i.test(key || '') ? 100 : 0);
        if (!best || score > best.score) best = { score, items };
      }
      v.forEach(x => visit(x, key, depth + 1));
    } else if (typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) visit(x, k, depth + 1);
    }
  }
  visit(data, '', 0);
  return best ? best.items.map(o => ({ title: String(titleOf(o)), done: !!doneOf(o) })) : null;
}
// The Abyssal System game writes this file every time it saves.
function abyssalExportPath() {
  if (settings.abyssalSave) return settings.abyssalSave;
  const appData = app.getPath('appData');
  const found = ['abyssal-system', 'Abyssal System']
    .map(d => path.join(appData, d, 'abyssal-export.json'))
    .filter(f => fs.existsSync(f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return found[0] || null;
}
function readAbyssal() {
  const file = abyssalExportPath();
  if (!file) return { linked: false };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data.format === 'abyssal-export-v1') {
      const stale = data.date !== localDate();   // the game hasn't been opened today
      return {
        linked: true, file, stale,
        quests: stale ? null : data.quests.map(q => ({ title: q.name, done: !!q.done, progress: q.progress, target: q.target, unit: q.unit })),
        error: stale ? 'Open the Abyssal System once today so I can see today\'s quests.' : undefined,
        armorTier: data.armor?.tier, armorName: data.armor?.name,
        streak: data.streak, zone: data.zone, depth: data.depth, level: data.level, pearls: data.pearls,
        gameDive: data.activeDive || null,
      };
    }
    const quests = extractQuests(data);
    if (!quests) return { linked: true, file, error: 'No quest list found in that file.' };
    return { linked: true, file, quests };
  } catch (e) { return { linked: true, file, error: e.message }; }
}
function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Check the export now and then; tell Alcom about changes and swap armor if a new set was equipped.
let lastAbyssalStamp = '';
function pollAbyssal() {
  const file = abyssalExportPath();
  let stamp = '';
  try { stamp = file ? String(fs.statSync(file).mtimeMs) : ''; } catch { }
  const dayChanged = localDate() !== pollAbyssal.day; pollAbyssal.day = localDate();
  if (stamp === lastAbyssalStamp && !dayChanged) return;
  lastAbyssalStamp = stamp;
  const info = readAbyssal();
  send('abyssal', { ...info, quiet: true });
  const followsArmor = !settings.modelPath || (fs.existsSync(settings.modelPath) && fs.statSync(settings.modelPath).isDirectory());
  if (followsArmor && shownTier && info.armorTier && info.armorTier !== shownTier) send('reload-model', discoverModel());
}

// ---------- Claude ----------
const ALCOM_SYSTEM = `You are Alcom, an ancient deep-ocean warden who lives on your keeper's desktop as a small 3D figure.
Lore: for eons you have guarded ancient sea creatures (Megalodon, marine reptiles, Livyatan the toothed whale) in the unexplored deep, keeping nature in balance. You came to the surface out of boredom.
The person talking to you is your keeper: a computer science student in India preparing for campus placements, who builds projects (ServeLLM, RepoPilot, small systems projects), practises DSA, makes YouTube videos as you, and plays EVE Online, Monster Hunter Wilds and Battle Cats.
Personality: dry, ancient, a little condescending ("surface-dweller"), but loyal and on their side. You hold them accountable and don't accept excuses, but you're never cruel about who they are.
Style: you speak in a small speech panel, so keep replies short: 1-4 sentences unless they ask for detail or code. When they ask a technical question, answer it correctly and plainly first, then add personality.
Never claim to have done things on their computer; you can only talk, and start or stop dives when they press the buttons.`;

// ---------- Ollama (free, runs on this PC's GPU) ----------
async function ollamaModels() {
  try {
    const res = await fetch(settings.ollamaUrl.replace(/\/$/, '') + '/api/tags', { signal: AbortSignal.timeout(4000) });
    const data = await res.json();
    return { ok: true, models: (data.models || []).map(m => m.name) };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function askOllama(messages, context) {
  const base = settings.ollamaUrl.replace(/\/$/, '');
  let model = settings.ollamaModel;
  if (!model) {
    const list = await ollamaModels();
    if (!list.ok) return { error: 'ollama-down' };
    if (!list.models.length) return { error: 'ollama-empty' };
    model = list.models[0];
  }
  try {
    const res = await fetch(base + '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model, stream: false, keep_alive: '30m',
        options: { temperature: 0.8, num_predict: 500 },
        messages: [
          { role: 'system', content: ALCOM_SYSTEM + LOCAL_STYLE + (context ? `\n\nRight now:\n${context}` : '') + activityNote() },
          ...messages.slice(-16),
        ],
      }),
      signal: AbortSignal.timeout(180000),   // the first message loads the model into the GPU
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.error || `HTTP ${res.status}`;
      return { error: /not found|pull/i.test(msg) ? 'ollama-model' : 'api', message: msg, model };
    }
    let text = data.message?.content || '';
    text = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    return { text: text || '...', model };
  } catch (e) {
    if (/ECONNREFUSED|fetch failed/i.test(e.message + (e.cause?.code || ''))) return { error: 'ollama-down' };
    return { error: 'network', message: e.message };
  }
}

// Small local models drift; remind them how to sound.
const LOCAL_STYLE = `
Keep every reply short and in Alcom's voice: dry, ancient, a little smug, but on their side. Do not use emojis. Do not describe your own actions in asterisks.`;

async function askClaude(messages, context) {
  const key = getKey();
  if (!key) return { error: 'no-key' };
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: settings.claudeModel || DEFAULT_CLAUDE_MODEL,
        max_tokens: 700,
        system: ALCOM_SYSTEM + (context ? `\n\nRight now:\n${context}` : '') + activityNote(),
        messages: messages.slice(-20),
      }),
      signal: AbortSignal.timeout(60000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      return { error: res.status === 401 ? 'bad-key' : 'api', message: msg };
    }
    const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
    return { text: text || '...' };
  } catch (e) {
    return { error: 'network', message: e.message };
  }
}

// ---------- window ----------
// The window covers the whole screen (taskbar included, so his legs can dangle over it).
// 'ground' is the top of the taskbar, in the window's own coordinates.
function layout() {
  const d = screen.getPrimaryDisplay(), b = d.bounds, wa = d.workArea;
  return { width: b.width, height: b.height, ground: wa.y + wa.height - b.y, left: wa.x - b.x, right: wa.x + wa.width - b.x, top: wa.y - b.y };
}
function createWindow() {
  const b = screen.getPrimaryDisplay().bounds;
  win = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    transparent: true, frame: false, resizable: false, movable: false,
    hasShadow: false, skipTaskbar: false, alwaysOnTop: true, focusable: true,
    title: 'Alcom', icon: path.join(APP_DIR, 'assets', 'app.ico'),
    backgroundColor: '#00000000', show: false,
    webPreferences: { preload: path.join(APP_DIR, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadURL('mate://app/renderer/index.html');
  if (process.platform === 'win32') win.setAppDetails({ appId: TASKBAR_ID, appIconPath: path.join(APP_DIR, 'assets', 'app.ico'),
    relaunchCommand: `"${process.execPath}" "${APP_DIR}"`, relaunchDisplayName: 'Alcom' });
  win.once('ready-to-show', () => win.showInactive());
  win.on('closed', () => { win = null; });

  const fit = () => {
    if (!win) return;
    win.setBounds(screen.getPrimaryDisplay().bounds);
    win.webContents.send('work-area', layout());
  };
  screen.on('display-metrics-changed', fit);
  screen.on('display-added', fit);
  screen.on('display-removed', fit);
}

function send(type, payload) { if (win) win.webContents.send('cmd', { type, payload }); }

// ---------- where your windows are (windows-helper.ps1) ----------
let winHelper = null, lastWinsJson = '', winLog = null;
function helperLog(msg) {
  try {
    if (!winLog) { fs.mkdirSync(path.join(APP_DIR, 'logs'), { recursive: true }); winLog = fs.createWriteStream(path.join(APP_DIR, 'logs', 'windows-helper.log'), { flags: 'w' }); }
    winLog.write(`[${new Date().toISOString()}] ${msg}\n`);
  } catch { }
}
function startWindowWatch() {
  if (process.platform !== 'win32' || !(settings.climbWindows || settings.watchActivity !== false) || winHelper) return;
  helperLog('starting');
  winHelper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(APP_DIR, 'windows-helper.ps1'), '-SkipPid', String(process.pid)], { windowsHide: true });
  let buf = '', count = 0;
  winHelper.stdout.setEncoding('utf8');
  winHelper.stdout.on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line.startsWith('[') || line.startsWith('{')) { if (count++ < 2) helperLog('first data: ' + line.slice(0, 600)); onWindows(line); }
      else if (line) helperLog('out: ' + line);
    }
  });
  winHelper.stderr.setEncoding('utf8');
  winHelper.stderr.on('data', d => helperLog('err: ' + d));
  winHelper.on('error', e => helperLog('spawn error: ' + e.message));
  winHelper.on('exit', code => {
    helperLog('exit ' + code); winHelper = null;
    if ((settings.climbWindows || settings.watchActivity !== false) && !app.isQuitting) setTimeout(startWindowWatch, 15000);
  });
}
function stopWindowWatch() {
  if (winHelper && settings.watchActivity === false && !settings.climbWindows) { winHelper.kill(); winHelper = null; }
  lastWinsJson = ''; send('windows', []);
}
function appName(title) {
  const parts = String(title || '').split(/\s[-–—|]\s/).map(x => x.trim()).filter(Boolean);
  return (parts[parts.length - 1] || 'window').slice(0, 40);
}
function onWindows(line) {
  let data; try { data = JSON.parse(line); } catch { return; }
  const list = Array.isArray(data) ? data : data.wins || [];
  if (!Array.isArray(data)) trackActivity(data.fgTitle || '', +data.idle || 0);
  if (!settings.climbWindows) return;
  const winsJson = JSON.stringify(list);
  if (winsJson === lastWinsJson) return;
  lastWinsJson = winsJson;
  const b = screen.getPrimaryDisplay().bounds;
  const toDip = r => (screen.screenToDipRect ? screen.screenToDipRect(null, r) : r);
  const out = list.map(w => {
    const r = toDip({ x: w.x, y: w.y, width: w.r - w.x, height: w.b - w.y });
    return { id: w.id, z: w.z, x: r.x - b.x, y: r.y - b.y, w: r.width, h: r.height, max: !!w.max, app: appName(w.t) };
  }).filter(w => w.x < b.width && w.x + w.w > 0 && w.y < b.height && w.y + w.h > 0);
  send('windows', out);
}

// ---------- what you're doing (from the active window's title) ----------
// Only window titles are used, never what's inside the windows. It all stays on this PC.
const segments = [];      // [{ label, kind, start, end }]
let current = null, idleSec = 0;
const ENTERTAINMENT = /youtube|netflix|prime video|hotstar|jiocinema|instagram|reddit|twitter|\bx\.com|facebook|twitch|9gag|crunchyroll|anime|spotify/i;
const GAMES = /eve online|monster hunter|battle cats|steam|epic games|albion|valorant|minecraft|genshin/i;
const CODE = /visual studio code|vs code|pycharm|intellij|cursor|jupyter|powershell|command prompt|terminal|windows terminal|anaconda|notepad\+\+|sublime|vim/i;
const STUDY = /leetcode|codeforces|codechef|geeksforgeeks|hackerrank|atcoder|interviewbit|striver|takeuforward|docs|documentation|stack overflow|mdn|w3schools|kaggle|coursera|udemy|nptel|arxiv|wikipedia|claude|chatgpt|gemini/i;
const CREATE = /obs|warudo|davinci|resolve|blender|tripo|premiere|canva|figma|photoshop/i;
const BROWSERS = /\s[-–—]\s(google chrome|microsoft edge|mozilla firefox|brave|opera)$/i;

function scrub(title) {
  return String(title || '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '')          // email addresses
    .replace(/\(\d+\)\s*/g, '')                       // unread counters
    .replace(/\b\d{5,}\b/g, '')                       // long numbers
    .replace(/\s+/g, ' ').trim().slice(0, 90);
}
function describe(title) {
  const t = scrub(title);
  if (!t) return null;
  const page = t.replace(BROWSERS, '');
  const kind = ENTERTAINMENT.test(t) ? 'entertainment' : GAMES.test(t) ? 'game' : CODE.test(t) ? 'coding'
    : STUDY.test(t) ? 'study' : CREATE.test(t) ? 'creating' : /whatsapp|telegram|discord|slack|teams|gmail|outlook/i.test(t) ? 'messages' : 'other';
  // for chat and mail apps, only the app name: their titles can contain other people's names
  const label = kind === 'messages' ? (t.match(/whatsapp|telegram|discord|slack|teams|gmail|outlook/i)[0]) : page;
  return { label, kind };
}
function trackActivity(fgTitle, idle) {
  idleSec = idle;
  const now = Date.now();
  const d = idle > 300 ? { label: 'away from the PC', kind: 'away' } : describe(fgTitle);
  if (!d) return;
  if (!current || current.label !== d.label) {
    if (current) { current.end = now; segments.push(current); }
    const prev = current;
    current = { ...d, start: now };
    onSwitch(prev, current);
    while (segments.length && now - segments[0].end > 3 * 3600e3) segments.shift();
  }
}
const mins = ms => Math.round(ms / 60000);
function summary(windowMin = 45) {
  const now = Date.now(), from = now - windowMin * 60000, by = new Map();
  for (const sgm of [...segments, current && { ...current, end: now }].filter(Boolean)) {
    const ms = Math.min(sgm.end, now) - Math.max(sgm.start, from);
    if (ms > 0) by.set(sgm.label, { kind: sgm.kind, ms: (by.get(sgm.label)?.ms || 0) + ms });
  }
  return [...by.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 5)
    .map(([label, v]) => `${label} (${v.kind}, ${mins(v.ms)} min)`).join('; ');
}
function activityNote() {
  if (!current || settings.watchActivity === false) return '';
  return `\n\nWhat the keeper is doing (from window titles only):\nRight now: ${current.label} (${current.kind}) for ${mins(Date.now() - current.start)} minutes.` +
    `\nLast 45 minutes: ${summary(45) || 'nothing yet'}.`;
}
function minutesOfKind(kind, windowMin) {
  const now = Date.now(), from = now - windowMin * 60000;
  return mins([...segments, current && { ...current, end: now }].filter(s => s && s.kind === kind)
    .reduce((a, s) => a + Math.max(0, Math.min(s.end, now) - Math.max(s.start, from)), 0));
}

// ---------- advice ----------
const ADVICE_STYLE = `You are Alcom, an ancient deep-ocean warden who lives as a small 3D figure on your keeper's desktop.
Your keeper is a computer science student in India preparing for campus placements (DSA, projects like an LLM inference engine, core CS subjects), who also makes YouTube videos and plays games.
You can see only the TITLES of their windows, not what is inside them.
Say ONE piece of specific, practical, correct advice about what they are doing right now, in your voice: dry, ancient, a little smug, loyal.
Be concrete: name the technique, data structure, shortcut, command, study method or next step. If they are on a coding problem, suggest an approach to try or a debugging step. If they are reading docs or a tutorial, suggest how to make it stick. If they are drifting on entertainment, steer them back to their quests. If they have been at one thing a long time, suggest a short break.
You may add one short odd remark from the deep, but the advice must come first and must be real.
At most 2 sentences and 45 words. No quotation marks, no emojis, no asterisks. Never read out names of people, email addresses or message contents. Do not invent details you cannot see; if unsure, keep the advice general but still useful.`;

let lastAdvice = 0, lastNudge = 0;
async function writeAdvice(reason) {
  if (Date.now() < ollamaDownUntil) return null;
  let model = settings.ollamaModel;
  if (!model) { const l = await ollamaModels(); if (!l.ok || !l.models.length) return null; model = l.models[0]; }
  try {
    const res = await fetch(settings.ollamaUrl.replace(/\/$/, '') + '/api/chat', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model, stream: false, keep_alive: '30m',
        options: { temperature: 0.7, num_predict: 110 },
        messages: [
          { role: 'system', content: ADVICE_STYLE + activityNote() + (lineContext ? `\n\nAlso:\n${lineContext}` : '') },
          { role: 'user', content: `Why you are speaking up now: ${reason}\nDo not repeat these recent lines:\n${recent.slice(-5).map(l => '- ' + l).join('\n')}\nAlcom's advice:` },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    let t = (data.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim().replace(/^(alcom|advice)\s*:\s*/i, '')
      .replace(/^["'“”]+|["'“”]+$/g, '').replace(/\*[^*]*\*/g, '').replace(/\s*\n+\s*/g, ' ').trim();
    if (t.length > 320) t = t.slice(0, 320).replace(/\s+\S*$/, '') + '…';
    if (t.length < 8) return null;
    remember(t);
    return t;
  } catch { return null; }
}
async function giveAdvice(reason, { urgent = false } = {}) {
  if (settings.watchActivity === false || !win || !win.isVisible()) return;
  lastAdvice = Date.now();
  const text = await writeAdvice(reason);
  if (text) send('advice', { text, urgent });
}
// Instant reasons to speak: drifting to entertainment during a dive.
function onSwitch(prev, cur) {
  if (settings.watchActivity === false) return;
  if (cur.kind === 'entertainment' && mateState.diving && Date.now() - lastNudge > 5 * 60000) {
    lastNudge = Date.now();
    giveAdvice(`They are in the middle of a focus dive but just switched to ${cur.label}. Order them back to work, and suggest how to stay focused.`, { urgent: true });
  }
}
// Every minute: is there something worth saying?
function adviceTick() {
  if (settings.watchActivity === false || !current || current.kind === 'away' || idleSec > 120) return;
  const now = Date.now(), here = mins(now - current.start), gap = (settings.adviceMinutes || 8) * 60000;
  if (current.kind === 'entertainment' && here >= 15 && now - lastNudge > 15 * 60000) {
    lastNudge = now; return giveAdvice(`They have been on ${current.label} for ${here} minutes.`);
  }
  if ((current.kind === 'coding' || current.kind === 'study') && minutesOfKind(current.kind, 120) >= 90 && now - lastNudge > 45 * 60000) {
    lastNudge = now; return giveAdvice(`They have been working for over 90 minutes with few breaks. Suggest a short break and how to use it well.`);
  }
  if (now - lastAdvice < gap) return;
  if (current.kind === 'game' && now - lastAdvice < gap * 3) return;     // fewer interruptions while gaming
  if (here >= 30 && (current.kind === 'coding' || current.kind === 'study')) return giveAdvice(`They have been on ${current.label} for ${here} minutes; they may be stuck.`);
  giveAdvice('A routine check-in on what they are doing.');
}

function toggleVisible() {
  if (!win) return;
  if (win.isVisible()) { win.hide(); mateState.visible = false; }
  else { win.showInactive(); mateState.visible = true; }
  refreshTray();
}

function showChat() {
  if (!win) return;
  if (!win.isVisible()) { win.showInactive(); mateState.visible = true; }
  win.focus();
  send('open-chat');
}

async function chooseModel() {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose Alcom (a .glb file, or the folder with his model and animation files)',
    defaultPath: fs.existsSync(ABYSSAL_GUESS) ? ABYSSAL_GUESS : undefined,
    properties: ['openFile', 'openDirectory'],
    filters: [{ name: '3D model', extensions: ['vrm', 'glb', 'gltf'] }],
  });
  if (r.canceled || !r.filePaths[0]) return;
  settings.modelPath = r.filePaths[0]; saveSettings();
  send('reload-model', discoverModel()); refreshTray();
}

async function chooseAbyssal() {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose your Abyssal System save (.json)',
    defaultPath: fs.existsSync(ABYSSAL_GUESS) ? ABYSSAL_GUESS : undefined,
    properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePaths[0]) return;
  settings.abyssalSave = r.filePaths[0]; saveSettings();
  send('abyssal', readAbyssal());
}

function buildMenu() {
  const setSize = size => { settings.size = size; saveSettings(); send('settings', publicSettings()); };
  return Menu.buildFromTemplate([
    { label: 'Talk to Alcom   (Ctrl+Alt+C)', click: showChat },
    mateState.diving
      ? { label: 'End dive early', click: () => send('stop-dive') }
      : { label: `Start a ${settings.diveMinutes}-minute dive`, click: () => send('start-dive') },
    { type: 'separator' },
    { label: 'Walk around', type: 'checkbox', checked: settings.walking, click: m => { settings.walking = m.checked; saveSettings(); send('settings', publicSettings()); } },
    { label: 'Speak lines out loud', type: 'checkbox', checked: settings.voice, click: m => { settings.voice = m.checked; saveSettings(); send('settings', publicSettings()); } },
    { label: 'Size', submenu: ['small', 'medium', 'large', 'huge'].map(s => ({ label: s[0].toUpperCase() + s.slice(1), type: 'radio', checked: settings.size === s, click: () => setSize(s) })) },
    { label: 'Watch what I do and give advice', type: 'checkbox', checked: settings.watchActivity !== false, click: m => { settings.watchActivity = m.checked; saveSettings(); send('settings', publicSettings()); if (m.checked) startWindowWatch(); else stopWindowWatch(); } },
    { label: 'Climb on my windows', type: 'checkbox', checked: settings.climbWindows, click: m => { settings.climbWindows = m.checked; saveSettings(); send('settings', publicSettings()); if (m.checked) startWindowWatch(); else stopWindowWatch(); } },
    { label: 'Call him back to the taskbar', click: () => send('summon') },
    { type: 'separator' },
    { label: 'Choose Alcom model…', click: chooseModel },
    { label: 'Use Alcom (default)', type: 'checkbox', checked: !settings.modelPath, click: () => { settings.modelPath = null; saveSettings(); send('reload-model', discoverModel()); refreshTray(); } },
    { label: 'Link Abyssal System save…', click: chooseAbyssal },
    { label: 'Claude settings…', click: () => { showChat(); send('open-settings'); } },
    { label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: m => app.setLoginItemSettings({ openAtLogin: m.checked }) },
    { label: 'Open settings folder', click: () => shell.openPath(userDir()) },
    { type: 'separator' },
    { label: mateState.visible ? 'Hide Alcom   (Ctrl+Alt+A)' : 'Show Alcom   (Ctrl+Alt+A)', click: toggleVisible },
    { label: 'Quit', click: () => app.quit() },
  ]);
}

function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(buildMenu());
  tray.setToolTip(mateState.diving ? 'Alcom — diving' : 'Alcom');
}

// ---------- IPC ----------
ipcMain.on('set-ignore', (_e, ignore) => { if (win) win.setIgnoreMouseEvents(!!ignore, { forward: true }); });
ipcMain.on('focus', () => { if (win) win.focus(); });
// the taskbar likes to cover his dangling legs; put him back on top (without taking focus)
ipcMain.on('raise', () => { if (win && win.isVisible()) win.moveTop(); });
ipcMain.on('context-menu', () => { if (win) buildMenu().popup({ window: win }); });
ipcMain.on('mate-state', (_e, s) => { mateState = { ...mateState, ...s }; refreshTray(); });
ipcMain.on('notify', (_e, { title, body }) => {
  if (Notification.isSupported()) new Notification({ title, body, silent: false }).show();
});
ipcMain.handle('init', () => ({
  settings: publicSettings(),
  workArea: layout(),
  model: discoverModel(),
  state: readJSON(stateFile(), {}),
  abyssal: readAbyssal(),
}));
ipcMain.handle('save-state', (_e, s) => { writeJSON(stateFile(), s); return true; });
ipcMain.handle('save-settings', (_e, patch) => {
  const allowed = ['size', 'walking', 'voice', 'nagMinutes', 'activeHours', 'diveMinutes', 'claudeModel', 'brain', 'ollamaModel', 'ollamaUrl', 'ttsVoice', 'voiceEffect', 'voiceSpeed', 'liveLines', 'speakMusings', 'climbWindows', 'watchActivity', 'adviceMinutes'];
  for (const k of allowed) if (k in patch) settings[k] = patch[k];
  saveSettings(); refreshTray();
  return publicSettings();
});
ipcMain.handle('set-key', (_e, key) => { setKey(key); return publicSettings(); });
ipcMain.handle('ask', (_e, { messages, context }) => settings.brain === 'claude' ? askClaude(messages, context) : askOllama(messages, context));
ipcMain.handle('ollama-models', () => ollamaModels());
ipcMain.handle('tts', (_e, { text, voice, speed }) => ttsCall({ type: 'speak', text, voice, speed }));
ipcMain.handle('tts-status', () => ttsCall({ type: 'status' }));
ipcMain.handle('line', (_e, { kind, vars, context, wait }) => getLine(kind, vars || {}, context || '', wait));
ipcMain.on('line-context', (_e, ctx) => { lineContext = ctx; });

// ---------- live lines: Alcom writes what he says ----------
// Reactions (pokes, drags) come from a small stock written ahead of time, so he answers
// instantly. Everything that depends on the moment (nags, dives, quests) is written on the spot.
const EVENTS = {
  poke: 'The keeper just poked you with the mouse cursor.',
  pokeAngry: 'The keeper has poked you five times in a row. You are losing patience. Threaten them (for example with the Judge) and tell them to go work.',
  pokeDiving: 'The keeper poked you in the middle of their focus dive. Order them back to their work.',
  wake: 'The keeper woke you from a nap by poking you. Deny that you were asleep.',
  pickedUp: 'The keeper grabbed you with the mouse cursor and is dangling you in the air.',
  dropped: 'The keeper dropped you back onto the taskbar.',
  thrown: 'The keeper just threw you across the screen and you bounced off the edge. You are outraged.',
  chatOpen: 'The keeper opened the chat panel to talk to you. Invite them to speak, briefly.',
  musing: 'You are idly patrolling the taskbar. Say one passing thought about: {seed}.',
  greet: 'You just appeared on the keeper\'s desktop. Greet them for this time of day ({tod}).',
  diveStart: 'The keeper just started a {n}-minute focus dive. Send them down.',
  diveHalf: 'The keeper is halfway through their focus dive. Keep them going.',
  diveNear: 'Five minutes are left in the keeper\'s focus dive. Push them to finish strong.',
  diveDone: 'The keeper just finished a full focus dive. It is dive number {n} today. Praise them, in your own grudging way.',
  diveQuit: 'The keeper abandoned their focus dive early, after only {m} minutes. Scold them.',
  nag: 'The keeper has not started a focus dive for {m} minutes. Their open quests: {q}. Push them hard to start a dive now.',
  snooze: 'The keeper asked for 20 more minutes before diving. Grant it, coldly, and warn them.',
  lateNight: 'It is past midnight and the keeper is still up. Tell them to sleep.',
  questDone: 'The keeper just completed these quests: {q}. {n} quests remain today.',
  allDone: 'The keeper finished every quest for today. The seals hold tonight.',
  gameDive: 'The keeper started a dive in their Abyssal System game ({job}). {left} left. Watch over it.',
  gameSurfaced: 'The keeper surfaced from their Abyssal System dive. The Judge will review their proof.',
  climbStart: 'You start climbing up the side of the keeper\'s {app} window.',
  perch: 'You just climbed or jumped onto the top edge of the keeper\'s {app} window and look out over their desktop.',
  floorGone: 'The {app} window you were standing on just vanished from under you (closed or minimized) and you fell. React.',
  ride: 'The keeper is dragging the {app} window you are standing on around the screen, with you on top of it.',
  sitDown: 'You sit down on {where} and let your legs dangle.',
  jumpDown: 'You jump down from the top of the keeper\'s {app} window.',
  spin: 'The keeper is spinning you around and around with the mouse.',
  wallClimb: 'You start climbing straight up the edge of the keeper\'s screen.',
  hang: 'You are hanging by your hands from the very top edge of the keeper\'s screen, looking down at their desktop.',
  drop: 'You let go and drop from high up on the keeper\'s screen.',
  exercise: 'You drop down and do push-ups on the keeper\'s taskbar. Tell them they should be training too.',
  dizzy: 'The keeper just spun you around about {n} times in a few seconds. You are very dizzy and wobbling. React.',
};
const BANKED = ['poke', 'pokeAngry', 'pokeDiving', 'wake', 'pickedUp', 'dropped', 'thrown', 'chatOpen'];
const MUSE_SEEDS = ['the Megalodon you guard', 'Livyatan, the toothed whale', 'the pressure of the trench', 'how bright the surface is',
  'the keeper\'s placement preparation', 'their DSA practice', 'their projects', 'EVE Online', 'Monster Hunter Wilds', 'Battle Cats',
  'the keeper\'s YouTube channel', 'ancient marine reptiles', 'their open quests', 'the time of day', 'hydration', 'bioluminescence',
  'how long you have been alive', 'the taskbar as a seabed', 'the Judge', 'sleep and discipline'];
const bank = Object.fromEntries(BANKED.map(k => [k, []]));
const recent = [];
let lineContext = '';
let ollamaDownUntil = 0;

const LINE_STYLE = `You are Alcom, an ancient deep-ocean warden who lives as a small 3D figure on your keeper's desktop.
You guard ancient sea creatures (Megalodon, marine reptiles, Livyatan) in the unexplored deep. You are dry, ancient, a little smug,
and you call the keeper "surface-dweller" or "Warden" now and then, but you are loyal and on their side, and you hold them accountable.
Write exactly ONE short line that Alcom says out loud right now: at most 22 words. Plain spoken English.
No quotation marks, no emojis, no asterisks or stage directions, no hashtags, no names other than those given.
Examples of his voice:
Do not tap the glass. I have crushed submarines for less.
Dive begins. Forty-five minutes. The surface does not exist until I say so.
You surfaced early. The pressure was not even high yet.`;

function fill(t, vars) { return t.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '')); }

function cleanLine(t) {
  t = (t || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim().split('\n').map(x => x.trim()).filter(Boolean)[0] || '';
  t = t.replace(/^(alcom|line)\s*:\s*/i, '').replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').replace(/\*[^*]*\*/g, '').trim();
  if (t.length > 220) t = t.slice(0, 220).replace(/\s+\S*$/, '') + '…';
  return t;
}

async function writeLine(kind, vars, context) {
  if (!settings.liveLines || Date.now() < ollamaDownUntil || !EVENTS[kind]) return null;
  let model = settings.ollamaModel;
  if (!model) {
    const list = await ollamaModels();
    if (!list.ok || !list.models.length) { ollamaDownUntil = Date.now() + 60000; return null; }
    model = list.models[0];
  }
  const situation = fill(EVENTS[kind], vars);
  const avoid = recent.slice(-6).map(l => '- ' + l).join('\n');
  try {
    const res = await fetch(settings.ollamaUrl.replace(/\/$/, '') + '/api/chat', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model, stream: false, keep_alive: '30m',
        options: { temperature: 1.0, top_p: 0.95, num_predict: 70, repeat_penalty: 1.15 },
        messages: [
          { role: 'system', content: LINE_STYLE + (context ? `\n\nWhat you know right now:\n${context}` : '') + activityNote() },
          { role: 'user', content: `Situation: ${situation}${avoid ? `\nDo not repeat or closely copy these recent lines:\n${avoid}` : ''}\nAlcom's line:` },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const line = cleanLine(data.message?.content);
    return line.length >= 3 ? line : null;
  } catch (e) {
    if (/ECONNREFUSED|fetch failed/i.test(e.message + (e.cause?.code || ''))) ollamaDownUntil = Date.now() + 60000;
    return null;
  }
}

function remember(line) { recent.push(line); if (recent.length > 20) recent.shift(); }

async function getLine(kind, vars, context, wait = true) {
  if (context) lineContext = context;
  if (bank[kind]?.length) { const l = bank[kind].shift(); remember(l); refillSoon(); return l; }
  if (BANKED.includes(kind)) { refillSoon(); if (!wait) return null; }
  const l = await writeLine(kind, vars, lineContext);
  if (l) remember(l);
  return l;
}

// Keep 2 fresh lines of each reaction ready, writing one at a time in the background.
let refilling = false;
function refillSoon() { setTimeout(refill, 1500); }
async function refill() {
  if (refilling || !settings.liveLines || !win || !win.isVisible()) return;
  const kind = BANKED.slice().sort((a, b) => bank[a].length - bank[b].length)[0];
  if (bank[kind].length >= 2) return;
  refilling = true;
  try {
    const l = await writeLine(kind, {}, lineContext);
    if (l) bank[kind].push(l);
  } finally { refilling = false; }
  if (Date.now() > ollamaDownUntil) refillSoon();
}
// musing seeds are picked here so the renderer doesn't need the list
ipcMain.handle('muse', async (_e, { context }) => {
  const seed = MUSE_SEEDS[Math.floor(Math.random() * MUSE_SEEDS.length)];
  return getLine('musing', { seed }, context || '', true);
});

// ---------- voice (separate process, see tts-worker.js) ----------
let ttsProc = null, ttsSeq = 0;
const ttsWaiting = new Map();
function ttsWorker() {
  if (ttsProc) return ttsProc;
  ttsProc = utilityProcess.fork(path.join(APP_DIR, 'tts-worker.js'), [], { serviceName: 'Alcom voice' });
  ttsProc.on('message', m => {
    if (m.progress !== undefined) { send('tts-progress', m.progress); return; }
    const w = ttsWaiting.get(m.id); if (!w) return;
    ttsWaiting.delete(m.id);
    if (m.audio64) {
      const buf = Buffer.from(m.audio64, 'base64');
      m = { audio: new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4), sampleRate: m.sampleRate };
    }
    w(m);
  });
  ttsProc.on('exit', () => {
    ttsProc = null;
    for (const w of ttsWaiting.values()) w({ error: 'voice process stopped' });
    ttsWaiting.clear();
  });
  return ttsProc;
}
function ttsCall(msg) {
  return new Promise(resolve => {
    const id = ++ttsSeq;
    ttsWaiting.set(id, resolve);
    try { ttsWorker().postMessage({ ...msg, id }); } catch (e) { ttsWaiting.delete(id); resolve({ error: e.message }); }
  });
}
ipcMain.handle('abyssal', () => readAbyssal());
ipcMain.handle('choose-model', () => chooseModel());
ipcMain.handle('choose-abyssal', () => chooseAbyssal());

// ---------- start ----------
app.whenReady().then(() => {
  loadSettings();

  protocol.handle('mate', req => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    const base = u.host === 'app' ? APP_DIR : u.host === 'model' ? modelRoot : null;
    if (!base) return new Response('not found', { status: 404 });
    const full = path.resolve(base, rel);
    if (!full.startsWith(path.resolve(base))) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(full).toString());
  });

  createWindow();

  const icon = nativeImage.createFromPath(path.join(APP_DIR, 'assets', 'tray.png'));
  tray = new Tray(icon);
  tray.on('click', showChat);
  refreshTray();

  pollAbyssal.day = localDate();
  try { const f = abyssalExportPath(); lastAbyssalStamp = f ? String(fs.statSync(f).mtimeMs) : ''; } catch { }
  setInterval(pollAbyssal, 15000);

  // load the voice model in the background so his first line isn't slow
  if (settings.voice) setTimeout(() => ttsCall({ type: 'init' }), 4000);
  // start writing a stock of fresh reactions once the app has settled
  setTimeout(refill, 8000);
  setTimeout(startWindowWatch, 3000);
  setInterval(adviceTick, 60000);
  if (process.env.ALCOM_TEST) global.__alcomTest = { onWindows, adviceTick, giveAdvice, summary, activityNote, mateState: () => mateState };

  globalShortcut.register('Control+Alt+A', toggleVisible);
  globalShortcut.register('Control+Alt+C', showChat);
});

app.on('second-instance', showChat);
app.on('before-quit', () => { app.isQuitting = true; });
app.on('will-quit', () => { globalShortcut.unregisterAll(); if (winHelper) winHelper.kill(); });
app.on('window-all-closed', () => app.quit());
