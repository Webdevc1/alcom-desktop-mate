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
          { role: 'system', content: ALCOM_SYSTEM + LOCAL_STYLE + (context ? `\n\nRight now:\n${context}` : '') },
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
        system: ALCOM_SYSTEM + (context ? `\n\nRight now:\n${context}` : ''),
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
function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    x: wa.x, y: wa.y, width: wa.width, height: wa.height,
    transparent: true, frame: false, resizable: false, movable: false,
    hasShadow: false, skipTaskbar: true, alwaysOnTop: true, focusable: true,
    backgroundColor: '#00000000', show: false,
    webPreferences: { preload: path.join(APP_DIR, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadURL('mate://app/renderer/index.html');
  win.once('ready-to-show', () => win.showInactive());
  win.on('closed', () => { win = null; });

  const fit = () => {
    if (!win) return;
    const a = screen.getPrimaryDisplay().workArea;
    win.setBounds(a);
    win.webContents.send('work-area', a);
  };
  screen.on('display-metrics-changed', fit);
  screen.on('display-added', fit);
  screen.on('display-removed', fit);
}

function send(type, payload) { if (win) win.webContents.send('cmd', { type, payload }); }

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
ipcMain.on('context-menu', () => { if (win) buildMenu().popup({ window: win }); });
ipcMain.on('mate-state', (_e, s) => { mateState = { ...mateState, ...s }; refreshTray(); });
ipcMain.on('notify', (_e, { title, body }) => {
  if (Notification.isSupported()) new Notification({ title, body, silent: false }).show();
});
ipcMain.handle('init', () => ({
  settings: publicSettings(),
  workArea: screen.getPrimaryDisplay().workArea,
  model: discoverModel(),
  state: readJSON(stateFile(), {}),
  abyssal: readAbyssal(),
}));
ipcMain.handle('save-state', (_e, s) => { writeJSON(stateFile(), s); return true; });
ipcMain.handle('save-settings', (_e, patch) => {
  const allowed = ['size', 'walking', 'voice', 'nagMinutes', 'activeHours', 'diveMinutes', 'claudeModel', 'brain', 'ollamaModel', 'ollamaUrl', 'ttsVoice', 'voiceEffect', 'voiceSpeed'];
  for (const k of allowed) if (k in patch) settings[k] = patch[k];
  saveSettings(); refreshTray();
  return publicSettings();
});
ipcMain.handle('set-key', (_e, key) => { setKey(key); return publicSettings(); });
ipcMain.handle('ask', (_e, { messages, context }) => settings.brain === 'claude' ? askClaude(messages, context) : askOllama(messages, context));
ipcMain.handle('ollama-models', () => ollamaModels());
ipcMain.handle('tts', (_e, { text, voice, speed }) => ttsCall({ type: 'speak', text, voice, speed }));
ipcMain.handle('tts-status', () => ttsCall({ type: 'status' }));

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

  globalShortcut.register('Control+Alt+A', toggleVisible);
  globalShortcut.register('Control+Alt+C', showChat);
});

app.on('second-instance', showChat);
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
