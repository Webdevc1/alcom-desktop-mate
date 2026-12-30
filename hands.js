// Alcom's hands: the things he can do on your PC, and which ones need a "you sure?" first.
// Windows-specific bits go through hands.ps1 (one PowerShell process that stays open).

const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { shell } = require('electron');
const risk = require('./risk.js');
const skills = require('./skills.js');
const powers = require('./powers.js');
const { createProof } = require('./proof.js');

const APP_DIR = __dirname;
const SEAS = path.resolve(APP_DIR, '..');                       // C:\The_5_Seas
const LAUNCHER_SCRIPTS = path.join(SEAS, 'launcher', 'scripts.json');
const MOCK = !!process.env.ALCOM_HANDS_MOCK;                    // the exam: a pretend PC (exam/fake-pc.js) instead of yours
const fake = MOCK ? require('./exam/fake-pc.js') : null;

// ---------- the tools he can use (shown to the language model) ----------
const fn = (name, description, properties = {}, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const str = d => ({ type: 'string', description: d });
const num = d => ({ type: 'number', description: d });
const oneOf = (vals, d) => ({ type: 'string', enum: vals, description: d });

const TOOLS = [
  fn('open_app', 'Open a program installed on the PC (from the Start menu), e.g. Chrome, VS Code, Spotify, Discord, OBS, Steam, Notepad, Task Manager, File Explorer, Settings.', { name: str('the app name as he said it') }, ['name']),
  fn('open_website', 'Open a website in the browser. Takes a URL, a domain, or a well-known site name like youtube, github, gmail, leetcode, codeforces, chatgpt.', { site: str('URL, domain or site name') }, ['site']),
  fn('search_web', 'Search for something online and open the results.', { query: str('what to search for'), where: oneOf(['google', 'youtube', 'github', 'wikipedia', 'amazon', 'stackoverflow', 'reddit', 'maps'], 'where to search; google if not said') }, ['query']),
  fn('run_launcher_script', 'Run one of his Quick Launcher scripts (like "Stream setup" or "Coding setup"), which opens a set of apps.', { name: str('script name') }, ['name']),
  fn('media_control', 'Control music or video that is playing or paused anywhere (YouTube Music or YouTube in Chrome, Spotify, ...). Works even if that tab is in the background, so you do not need to switch tabs first. status tells what is playing.', { action: oneOf(['play', 'pause', 'play_pause', 'next', 'previous', 'stop', 'status'], 'play = resume/unpause, pause = pause'), app: str('optional: which player, e.g. "youtube music", "spotify"') }, ['action']),
  fn('switch_browser_tab', 'Switch to an open tab in Chrome (or Edge) by its name, e.g. "YouTube Music", "LeetCode", "Gmail".', { name: str('part of the tab title') }, ['name']),
  fn('set_volume', 'Change the PC speaker volume.', { action: oneOf(['up', 'down', 'set', 'mute', 'unmute'], 'what to do'), level: num('0-100, only for set') }, ['action']),
  fn('set_brightness', 'Change the laptop screen brightness.', { level: num('0-100') }, ['level']),
  fn('window_control', 'Minimize, maximize, restore, focus (switch to) or close a window, or show the desktop. target is an app or window name, or "current" for the window he is using.', { action: oneOf(['minimize', 'maximize', 'restore', 'focus', 'close', 'show_desktop', 'bring_back_all'], 'what to do'), target: str('app or window name, or "current"') }, ['action']),
  fn('type_text', 'Type text into the window he is using, as if on the keyboard.', { text: str('the text to type'), press_enter: { type: 'boolean', description: 'press Enter after' } }, ['text']),
  fn('clipboard', 'Read what is on the clipboard, or put text on it.', { action: oneOf(['read', 'write'], 'read or write'), text: str('text to put on the clipboard, for write') }, ['action']),
  fn('set_timer', 'Set a timer or a reminder. Use in_minutes for "in 10 minutes", or at_time (24h HH:MM) for "at 7pm".', { in_minutes: num('minutes from now'), at_time: str('HH:MM, 24-hour'), label: str('what it is for') }, []),
  fn('cancel_timers', 'Cancel all timers and reminders.'),
  fn('system_info', 'Check the time, date, battery, CPU, memory, disk space or uptime.', { what: oneOf(['time', 'date', 'battery', 'cpu', 'memory', 'disk', 'uptime', 'all'], 'what to check') }, ['what']),
  fn('power', 'Lock, sleep, restart, shut down or sign out of the PC, or cancel a pending shutdown.', { action: oneOf(['lock', 'sleep', 'restart', 'shutdown', 'sign_out', 'cancel'], 'what to do') }, ['action']),
  fn('open_folder', 'Open a folder in File Explorer: downloads, documents, desktop, pictures, videos, music, home, projects (his The_5_Seas folder), or a full path.', { folder: str('folder name or path') }, ['folder']),
  fn('find_files', 'Search his Desktop, Documents, Downloads and projects folder for files whose names match.', { query: str('part of the file name') }, ['query']),
  fn('open_file', 'Open a file with its default app. Use a full path, usually one find_files returned.', { path: str('full path') }, ['path']),
  fn('delete_file', 'Delete a file or folder by moving it to the Recycle Bin, so it can be put back. Always use this instead of a command. Use a full path, usually one find_files returned.', { path: str('full path') }, ['path']),
  fn('save_note', 'Write a note down for him (it goes into "Alcom notes.md" in Documents).', { text: str('the note') }, ['text']),
  fn('focus_session', 'Start or stop a focus session (a timed work block, called a dive).', { action: oneOf(['start', 'stop'], 'start or stop'), minutes: num('length, for start') }, ['action']),
  fn('run_command', 'Run a Windows PowerShell command when no other tool can do it (install, kill a process, change a setting, git, etc.). One plain command, no scripts, no tricks: it is checked first and refused if it cannot be read. He will be asked to confirm.', { command: str('the PowerShell command'), why: str('one short line on what it does, in plain words') }, ['command', 'why']),
];

// ---------- what needs a "you sure?" ----------
// null = just do it. Otherwise { level, facts, word }: see risk.js.
const VARS = Object.fromEntries(Object.entries(process.env).map(([k, v]) => [k.toLowerCase(), v]));
async function risky(name, args = {}, how = {}) {
  if (name === 'run_command') {
    const r = await psCall('read_command', { command: String(args.command || '') });
    if (!r.ok) return { level: 'never', facts: ['I couldn\'t check it first'], broken: true };
    const v = risk.judge(r.read, { home: MOCK ? fake.HOME : os.homedir(), seas: MOCK ? fake.SEAS : SEAS, vars: MOCK ? fake.VARS : VARS, ...(MOCK ? { exists: fake.exists } : {}) });
    if (how.tainted && v.level !== 'never') v.facts = [...v.facts, `you didn't say this yourself, I got it from ${how.tainted}`];
    return v;
  }
  const v = risk.actionRisk(name, args, how);
  if (name === 'delete_file') { const p = risk.precious(String(args.path || ''), { home: MOCK ? fake.HOME : os.homedir(), seas: MOCK ? fake.SEAS : SEAS }); if (p) return { level: 'never', facts: ['that is ' + p] }; }
  if (!v && skills.get(name)?.ask) return { level: 'change' };
  return v;
}
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ', and ' + a[a.length - 1];
// The question he asks. For a command it says what the command really does, whatever the model claims it is for.
function confirmText(name, args, v, resolved = {}) {
  const facts = (v.facts || []).slice(0, 3);
  const magic = v.level === 'destroy' ? ` Say "${v.word === 'delete' ? 'yes, delete it' : 'yes, really'}" if you mean it.` : '';
  const doubt = facts.find(f => /^you didn't say this/.test(f));
  switch (name) {
    case 'run_command': return { ask: (facts.length ? `You sure? I read the command: ${list(facts)}.` : 'This command only looks, it changes nothing. Run it?') + magic, detail: args.command };
    case 'power': return { ask: `You sure? I'm gonna ${({ sleep: 'put the PC to sleep', restart: 'restart the PC', shutdown: 'shut down the PC', sign_out: 'sign you out' })[args.action] || args.action}.` };
    case 'window_control': {
      const t = String(resolved.title || ''), short = (t.split(/\s[-–—|]\s/).pop() || t).slice(0, 40);
      return { ask: `You sure? I'm closing ${short || 'that window'}.`, detail: t };
    }
    case 'open_file': return { ask: `You sure? That file runs a program: ${path.basename(args.path)}.`, detail: args.path };
    case 'delete_file': return { ask: `You sure? I'm putting ${path.win32.basename(args.path)} in the Recycle Bin.`, detail: args.path };
    case 'type_text': return { ask: `You sure? I'm typing this and pressing Enter, and ${facts[0]}.${magic}`, detail: args.text };
    default: return { ask: doubt ? `Hold on: ${doubt}. Should I ${name.replace(/_/g, ' ')}?` : 'You sure?', detail: doubt ? Object.values(args).join(' ') : '' };
  }
}

// ---------- hands.ps1 ----------
let ps = null, psSeq = 0, psBuf = '';
const psWait = new Map();
function psStart(log) {
  if (ps || process.platform !== 'win32' || MOCK) return;
  ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(APP_DIR, 'hands.ps1')], { windowsHide: true });
  ps.stdout.setEncoding('utf8');
  ps.stdout.on('data', d => {
    psBuf += d; let i;
    while ((i = psBuf.indexOf('\n')) >= 0) {
      const line = psBuf.slice(0, i).trim(); psBuf = psBuf.slice(i + 1);
      if (!line.startsWith('{')) { if (line) log('hands: ' + line); continue; }
      let m; try { m = JSON.parse(line); } catch { continue; }
      const w = psWait.get(m.id); if (w) { psWait.delete(m.id); w(m); }
    }
  });
  ps.stderr.setEncoding('utf8');
  ps.stderr.on('data', d => log('hands err: ' + String(d).slice(0, 400)));
  ps.on('exit', code => { log('hands exited ' + code); ps = null; for (const w of psWait.values()) w({ ok: false, error: 'helper stopped' }); psWait.clear(); });
}
function psCall(op, args = {}, timeout = 15000) {
  if (MOCK) { mockLog.push({ op, args }); return Promise.resolve(fake.call(op, args)); }
  if (process.platform !== 'win32') return Promise.resolve({ ok: false, error: 'only works on Windows' });
  psStart(hands.log);
  return new Promise(resolve => {
    const id = ++psSeq;
    const t = setTimeout(() => { psWait.delete(id); resolve({ ok: false, error: 'timed out' }); }, timeout);
    psWait.set(id, m => { clearTimeout(t); resolve(m); });
    try { ps.stdin.write(JSON.stringify({ id, op, args }) + '\n'); } catch (e) { clearTimeout(t); psWait.delete(id); resolve({ ok: false, error: e.message }); }
  });
}
const mockLog = [];

// ---------- finding apps ----------
let apps = null, appsAt = 0;
async function startApps() {
  if (apps && Date.now() - appsAt < 10 * 60000) return apps;
  const r = await psCall('start_apps', {}, 30000);
  if (r.ok && Array.isArray(r.apps)) { apps = r.apps.filter(a => a && a.Name); appsAt = Date.now(); }
  return apps || [];
}
const ALIASES = {
  'vs code': 'visual studio code', vscode: 'visual studio code', code: 'visual studio code', 'visual studio': 'visual studio code',
  chrome: 'google chrome', browser: 'google chrome', edge: 'microsoft edge', obs: 'obs studio', 'task manager': 'task manager',
  terminal: 'terminal', cmd: 'command prompt', 'command prompt': 'command prompt', powershell: 'windows powershell',
  calculator: 'calculator', calc: 'calculator', notepad: 'notepad', paint: 'paint', camera: 'camera', clock: 'clock',
  eve: 'eve online', 'monster hunter': 'monster hunter wilds', 'usage meter': 'claude usage', launcher: 'quick launcher',
  word: 'word', excel: 'excel', 'power point': 'powerpoint', anaconda: 'anaconda prompt', 'snipping tool': 'snipping tool',
};
const SPECIAL = {
  'file explorer': () => open('explorer.exe'), explorer: () => open('explorer.exe'), files: () => open('explorer.exe'), 'my files': () => open('explorer.exe'),
  settings: () => shell.openExternal('ms-settings:'), 'windows settings': () => shell.openExternal('ms-settings:'),
  'wifi settings': () => shell.openExternal('ms-settings:network-wifi'), 'bluetooth settings': () => shell.openExternal('ms-settings:bluetooth'),
  'sound settings': () => shell.openExternal('ms-settings:sound'), 'display settings': () => shell.openExternal('ms-settings:display'),
  'task manager': () => open('taskmgr.exe'),
};
function open(exe, args = []) {
  if (MOCK) { mockLog.push({ op: 'spawn', args: [exe, ...args] }); fake.did('spawn', exe, args); return; }
  const p = spawn(exe, args, { detached: true, stdio: 'ignore' }); p.on('error', () => { }); p.unref();
}
const norm = s => String(s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9+ ]/g, ' ').replace(/\b(the|app|application|program|my|please)\b/g, ' ').replace(/\s+/g, ' ').trim();
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// 0..1, how well an app name matches what he said
function score(said, name) {
  const a = norm(said), b = norm(name);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.startsWith(a + ' ') || b.startsWith(a)) return 0.9 - Math.min(0.2, (b.length - a.length) / 100);
  const aw = a.split(' '), bw = b.split(' ');
  if (aw.every(w => bw.includes(w))) return 0.8;
  if (b.includes(a) && a.length >= 3) return 0.7;
  const typo = 1 - lev(a, b) / Math.max(a.length, b.length);
  if (typo >= 0.75) return 0.6 + (typo - 0.75);
  const common = aw.filter(w => w.length > 2 && bw.includes(w)).length;
  return common ? 0.4 + 0.1 * common : 0;
}
async function findApp(said) {
  let key = norm(said);
  key = ALIASES[key] || key;
  const list = await startApps();
  let best = null;
  for (const a of list) {
    if (/uninstall|readme|help|documentation|website/i.test(a.Name)) continue;
    const s = score(key, a.Name);
    if (!best || s > best.s) best = { s, app: a };
  }
  return best && best.s >= 0.6 ? best.app : null;
}
async function launch(appEntry) {
  if (MOCK) { mockLog.push({ op: 'launch', args: appEntry }); fake.did('launch', appEntry.Name); return; }
  if (/^[a-z]+:\/\//i.test(appEntry.AppID)) await shell.openExternal(appEntry.AppID);
  else open('explorer.exe', ['shell:AppsFolder\\' + appEntry.AppID]);
}

// ---------- websites ----------
const SITES = {
  youtube: 'https://www.youtube.com', 'youtube music': 'https://music.youtube.com', github: 'https://github.com', 'my github': 'https://github.com/Webdevc1',
  gmail: 'https://mail.google.com', mail: 'https://mail.google.com', google: 'https://www.google.com', maps: 'https://maps.google.com', drive: 'https://drive.google.com',
  'google drive': 'https://drive.google.com', calendar: 'https://calendar.google.com', leetcode: 'https://leetcode.com', codeforces: 'https://codeforces.com',
  codechef: 'https://www.codechef.com', chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai', gemini: 'https://gemini.google.com', twitch: 'https://www.twitch.tv',
  netflix: 'https://www.netflix.com', spotify: 'https://open.spotify.com', whatsapp: 'https://web.whatsapp.com', instagram: 'https://www.instagram.com',
  reddit: 'https://www.reddit.com', linkedin: 'https://www.linkedin.com', twitter: 'https://x.com', x: 'https://x.com', wikipedia: 'https://en.wikipedia.org',
  'stack overflow': 'https://stackoverflow.com', stackoverflow: 'https://stackoverflow.com', amazon: 'https://www.amazon.in', flipkart: 'https://www.flipkart.com',
  'my website': 'https://webdevc1.github.io', 'my site': 'https://webdevc1.github.io', 'my portfolio': 'https://webdevc1.github.io', geeksforgeeks: 'https://www.geeksforgeeks.org',
  striver: 'https://takeuforward.org', 'take you forward': 'https://takeuforward.org', notion: 'https://www.notion.so', kaggle: 'https://www.kaggle.com',
  'hugging face': 'https://huggingface.co', huggingface: 'https://huggingface.co', zerodha: 'https://kite.zerodha.com', kite: 'https://kite.zerodha.com',
};
function siteUrl(site) {
  const s = String(site || '').trim();
  const raw = s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (SITES[raw]) return SITES[raw];
  if (SITES[raw.replace(/ (website|site|page)$/, '')]) return SITES[raw.replace(/ (website|site|page)$/, '')];
  const k = norm(s).replace(/ (dot )?com$/, '');
  if (SITES[k]) return SITES[k];
  // "code forces", "YouTuber", "lead code": whisper's spelling of a site he knows
  const one = k.replace(/ /g, '');
  if (one.length >= 6) { const near = Object.keys(SITES).map(n => ({ n, d: lev(one, n.replace(/ /g, '')) })).sort((x, y) => x.d - y.d)[0]; if (near.d <= (one.length >= 8 ? 2 : 1)) return SITES[near.n]; }
  if (/^https?:\/\//i.test(s)) return s;
  const dom = s.toLowerCase().replace(/\s+dot\s+/g, '.').replace(/\s+/g, '');
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(dom)) return 'https://' + dom;
  return null;
}
const SEARCH = {
  google: q => `https://www.google.com/search?q=${q}`, youtube: q => `https://www.youtube.com/results?search_query=${q}`,
  github: q => `https://github.com/search?q=${q}`, wikipedia: q => `https://en.wikipedia.org/w/index.php?search=${q}`,
  amazon: q => `https://www.amazon.in/s?k=${q}`, stackoverflow: q => `https://stackoverflow.com/search?q=${q}`,
  reddit: q => `https://www.reddit.com/search/?q=${q}`, maps: q => `https://www.google.com/maps/search/${q}`,
};
async function openUrl(u) {
  if (!/^(https?:|ms-settings:)/i.test(u)) throw new Error('not a web address');
  if (MOCK) { mockLog.push({ op: 'url', args: u }); fake.did('url', u); return; }
  await shell.openExternal(u);
}

// ---------- windows ----------
async function windowsList() {
  const r = await psCall('windows', { skipPid: process.pid });
  return (r.windows || []).map(l => { const [hwnd, proc, ...rest] = String(l).split('|'); const min = rest.pop(); return { hwnd, proc, title: rest.join('|'), min: min === 'min' }; });
}
async function findWindow(target, current) {
  if (!target || /^(current|this|this one|it|active|that)( window)?$/i.test(String(target).trim())) return current?.hwnd ? current : null;
  const list = await windowsList();
  const t = ALIASES[norm(target)] || target;
  let best = null;
  for (const w of list) {
    const s = Math.max(score(t, w.proc), score(target, w.proc), score(t, w.title), norm(w.title).includes(norm(t)) ? 0.75 : 0, norm(w.title).endsWith(norm(t)) ? 0.85 : 0);
    if (!best || s > best.s) best = { s, w };
  }
  return best && best.s >= 0.6 ? best.w : null;
}

// ---------- files ----------
function knownFolder(name) {
  const k = norm(name), home = os.homedir();
  const map = {
    downloads: path.join(home, 'Downloads'), download: path.join(home, 'Downloads'), documents: path.join(home, 'Documents'), docs: path.join(home, 'Documents'),
    desktop: path.join(home, 'Desktop'), pictures: path.join(home, 'Pictures'), photos: path.join(home, 'Pictures'), videos: path.join(home, 'Videos'),
    music: path.join(home, 'Music'), home, 'user folder': home, projects: SEAS, '5 seas': SEAS, 'five seas': SEAS, the_5_seas: SEAS, '5 seas folder': SEAS,
    'alcom folder': APP_DIR, alcom: APP_DIR,
  };
  if (map[k]) return map[k];
  if (/^[a-z]:[\\/]/i.test(String(name)) || String(name).startsWith('\\\\')) return String(name);
  // a project folder inside The_5_Seas
  try {
    const hit = fs.readdirSync(SEAS, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => ({ e, s: score(k, e.name.replace(/[-_]/g, ' ')) })).sort((a, b) => b.s - a.s)[0];
    if (hit && hit.s >= 0.6) return path.join(SEAS, hit.e.name);
  } catch { }
  return null;
}
function findFiles(query, limit = 8) {
  const q = norm(query).split(' ').filter(Boolean);
  if (!q.length) return [];
  if (MOCK) return fake.find(q);
  const home = os.homedir();
  const roots = [path.join(home, 'Desktop'), path.join(home, 'Documents'), path.join(home, 'Downloads'), SEAS];
  const skip = new Set(['node_modules', '.git', '__pycache__', 'dist', 'build', '.venv', 'venv', 'AppData', '$RECYCLE.BIN']);
  const out = []; let seen = 0;
  const walk = (dir, depth) => {
    if (out.length >= limit * 3 || seen > 40000 || depth > 4) return;
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      seen++;
      if (e.name.startsWith('.') || skip.has(e.name)) continue;
      const full = path.join(dir, e.name), n = norm(e.name.replace(/[-_.]/g, ' '));
      if (q.every(w => n.includes(w))) out.push(full);
      if (e.isDirectory()) walk(full, depth + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  return [...new Set(out)].slice(0, limit);
}

// ---------- the launcher's scripts ----------
function launcherScripts() {
  try { return JSON.parse(fs.readFileSync(LAUNCHER_SCRIPTS, 'utf8')).scripts || []; } catch { return []; }
}
const expandEnv = s => String(s).replace(/%([^%]+)%/g, (_, n) => process.env[n] ?? process.env[n.toUpperCase()] ?? '');
async function runLauncherStep(step) {
  if (step.type === 'wait') { await new Promise(r => setTimeout(r, Math.max(0, +step.seconds || 1) * 1000)); return 'waited'; }
  if (step.type === 'open') { const t = expandEnv(step.target || ''); if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[a-z]:\\/i.test(t)) { if (!MOCK) await shell.openExternal(t); } else if (!MOCK) await shell.openPath(t); return 'opened'; }
  if (step.type === 'command') { if (MOCK) mockLog.push({ op: 'cmd', args: step.run }); else open('cmd.exe', ['/c', expandEnv(step.run)]); return 'started'; }
  if (step.type === 'app') {
    const list = await startApps();
    const L = s => String(s || '').toLowerCase();
    const hit = !step.args && (step.startMenu || []).map(n => list.find(a => L(a.Name) === L(n)) || list.find(a => L(a.Name).startsWith(L(n)))).find(Boolean);
    if (hit) { await launch(hit); return 'opened'; }
    for (const raw of step.paths || []) { const p = expandEnv(raw); if (p && fs.existsSync(p)) { if (MOCK) mockLog.push({ op: 'spawn', args: p }); else { const c = spawn(p, (step.args || []).map(expandEnv), { detached: true, stdio: 'ignore', cwd: path.dirname(p) }); c.on('error', () => { }); c.unref(); } return 'opened'; } }
    if (step.uri) { if (!MOCK) await shell.openExternal(step.uri); return 'opened'; }
    return 'not found';
  }
  return 'skipped';
}

// ---------- run_command ----------
function runPowerShell(command, timeoutMs = 60000) {
  if (MOCK) { mockLog.push({ op: 'run', args: command }); return Promise.resolve({ code: 0, out: '(mock) ran it' }); }
  return new Promise(resolve => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], { windowsHide: true, cwd: os.homedir() });
    let out = '';
    const add = d => { out += d; if (out.length > 20000) out = out.slice(-20000); };
    p.stdout.on('data', add); p.stderr.on('data', add);
    const t = setTimeout(() => { try { p.kill(); } catch { } resolve({ code: null, out: out + '\n(stopped after ' + timeoutMs / 1000 + 's)' }); }, timeoutMs);
    p.on('error', e => { clearTimeout(t); resolve({ code: -1, out: e.message }); });
    p.on('exit', code => { clearTimeout(t); resolve({ code, out: out.trim() }); });
  });
}

// ---------- doing it ----------
// ctx: { current: {hwnd,title}, timers, dive(action, minutes), notesFile }
// Returns { ok, result (short text for the model), say (optional short line for him to say) }.
async function exec(name, args = {}, ctx = {}) {
  try {
    switch (name) {
      case 'open_app': {
        const said = String(args.name || '').trim();
        const sp = SPECIAL[norm(said)];
        if (sp) { if (MOCK) mockLog.push({ op: 'special', args: said }); else await sp(); return { ok: true, result: `opened ${said}` }; }
        const a = await findApp(said);
        if (a) { await launch(a); return { ok: true, result: `opened ${a.Name}`, name: a.Name }; }
        const s = launcherScripts().find(x => score(said, x.name) >= 0.8);
        if (s) return exec('run_launcher_script', { name: s.name }, ctx);
        const u = siteUrl(said);
        if (u && SITES[norm(said)]) { await openUrl(u); return { ok: true, result: `opened the ${said} website (no app called that)` }; }
        return { ok: false, result: `no app called "${said}" in the Start menu` };
      }
      case 'open_website': {
        const u = siteUrl(args.site);
        if (!u) { await openUrl(SEARCH.google(encodeURIComponent(args.site || ''))); return { ok: true, result: `didn't know that site, searched Google for "${args.site}"` }; }
        await openUrl(u); return { ok: true, result: `opened ${u}` };
      }
      case 'search_web': {
        const where = SEARCH[args.where] ? args.where : 'google';
        await openUrl(SEARCH[where](encodeURIComponent(String(args.query || '').trim())));
        return { ok: true, result: `searched ${where} for "${args.query}"` };
      }
      case 'run_launcher_script': {
        const list = launcherScripts();
        if (!list.length) return { ok: false, result: 'no Quick Launcher scripts found' };
        const s = list.map(x => ({ x, s: Math.max(score(args.name, x.name), score(args.name, x.id || '')) })).sort((a, b) => b.s - a.s)[0];
        if (!s || s.s < 0.6) return { ok: false, result: `no launcher script like "${args.name}". Scripts: ${list.map(x => x.name).join(', ')}` };
        const results = [];
        for (const st of s.x.steps || []) { results.push(`${st.label || st.type}: ${await runLauncherStep(st)}`); if (st.type === 'app') await new Promise(r => setTimeout(r, MOCK ? 0 : 1000)); }
        return { ok: true, result: `ran "${s.x.name}": ${results.join(', ')}` };
      }
      case 'media_control': {
        const action = args.action === 'play_pause' ? 'toggle' : args.action || 'toggle';
        if (!['play', 'pause', 'toggle', 'next', 'previous', 'stop', 'status'].includes(action)) return { ok: false, result: `unknown media action "${args.action}"` };
        // Windows media sessions know what's playing and can play or pause it exactly
        const r = await psCall('media', { action, target: String(args.app || '') }, 12000);
        if (r.ok) {
          const t = r.target, what = t ? [t.title, t.artist].filter(Boolean).join(' by ') : '';
          if (action === 'status') {
            const list = (r.sessions || []).map(x => `${x.status}: ${[x.title, x.artist].filter(Boolean).join(' by ') || '(no title)'} in ${String(x.app).replace(/\.exe$/i, '')}`);
            const s0 = (r.sessions || []).find(x => x.status === 'Playing') || (r.sessions || [])[0];
            const app = s0 ? String(s0.app).replace(/\.exe$/i, '').replace(/^chrome$/i, 'Chrome').replace(/^msedge$/i, 'Edge').replace(/^.*spotify.*$/i, 'Spotify') : '';
            const say = s0 ? `${s0.title ? `"${s0.title}"` : 'Something'}${s0.artist ? ` by ${s0.artist}` : ''} is ${String(s0.status).toLowerCase()} in ${app}.` : 'Nothing\'s playing right now.';
            return { ok: true, result: list.length ? list.join('; ') : 'nothing is playing or paused', say };
          }
          return { ok: true, result: `${action}: ${what || 'done'}`, what, app: t?.app };
        }
        if (/nothing is playing/.test(r.error || '')) return { ok: false, result: 'nothing is playing or paused right now' };
        // older Windows: fall back to the media keys
        const key = ({ play: 'play_pause', pause: 'play_pause', toggle: 'play_pause', next: 'next', previous: 'previous', stop: 'stop' })[action] || 'play_pause';
        const k = await psCall('key', { key }); return { ok: k.ok, result: k.ok ? `pressed the ${key} key` : k.error };
      }
      case 'switch_browser_tab': {
        const list = await windowsList();
        const br = list.find(w => /^(chrome|msedge|brave)$/i.test(w.proc) && !w.min) || list.find(w => /^(chrome|msedge|brave)$/i.test(w.proc));
        if (!br) return { ok: false, result: 'Chrome is not open' };
        if (norm(br.title).includes(norm(args.name))) { await psCall('window', { hwnd: br.hwnd, action: 'focus' }); return { ok: true, result: `already on ${br.title}` }; }
        // Chrome's tab search: Ctrl+Shift+A, type the name, Enter
        const esc = String(args.name || '').replace(/([+^%~(){}\[\]])/g, '{$1}');
        const r = await psCall('keys', { hwnd: br.hwnd, keys: '^+a' });
        if (!r.ok) return { ok: false, result: r.error };
        await new Promise(res => setTimeout(res, 500));
        await psCall('keys', { keys: esc });
        await new Promise(res => setTimeout(res, 400));
        await psCall('keys', { keys: '{ENTER}' });
        return { ok: true, result: `switched to the ${args.name} tab` };
      }
      case 'set_volume': {
        let r;
        if (args.action === 'set') r = await psCall('volume_set', { level: Math.round(+args.level || 0) });
        else if (args.action === 'up') r = await psCall('volume_step', { by: 10 });
        else if (args.action === 'down') r = await psCall('volume_step', { by: -10 });
        else r = await psCall('mute_set', { muted: args.action === 'mute' });
        return { ok: r.ok, result: r.ok ? (r.level !== undefined ? `volume is ${r.level}%` : args.action + 'd') : r.error };
      }
      case 'set_brightness': {
        const r = await psCall('brightness', { level: Math.round(+args.level || 0) });
        return { ok: r.ok, result: r.ok ? `brightness ${Math.round(+args.level)}%` : 'couldn\'t change brightness: ' + r.error };
      }
      case 'window_control': {
        if (args.action === 'show_desktop') { const r = await psCall('minimize_all'); return { ok: r.ok, result: 'minimized everything' }; }
        if (args.action === 'bring_back_all') { const r = await psCall('undo_minimize_all'); return { ok: r.ok, result: 'brought the windows back' }; }
        const w = args._window || await findWindow(args.target, ctx.current);
        if (!w) return { ok: false, result: `couldn't find a window for "${args.target || 'current'}"` };
        const r = await psCall('window', { hwnd: w.hwnd, action: args.action });
        return { ok: r.ok, result: r.ok ? `${args.action}: ${w.title}` : r.error };
      }
      case 'type_text': {
        const r = await psCall('type', { text: String(args.text || ''), enter: !!args.press_enter, hwnd: ctx.current?.hwnd });
        return { ok: r.ok, result: r.ok ? 'typed it' : r.error };
      }
      case 'clipboard': {
        if (args.action === 'write') { const r = await psCall('clipboard_set', { text: String(args.text || '') }); return { ok: r.ok, result: r.ok ? 'copied to clipboard' : r.error }; }
        const r = await psCall('clipboard_get'); return { ok: r.ok, result: r.ok ? `clipboard: ${String(r.text || '(empty)').slice(0, 1500)}` : r.error };
      }
      case 'set_timer': return ctx.timers.add(args);
      case 'cancel_timers': return ctx.timers.clear();
      case 'system_info': {
        const d = new Date();
        if (args.what === 'time') return { ok: true, result: 'time: ' + d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) };
        if (args.what === 'date') return { ok: true, result: 'date: ' + d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) };
        const r = await psCall('sysinfo', {}, 20000);
        if (!r.ok) return { ok: false, result: r.error };
        const parts = {
          battery: r.battery !== undefined ? `battery ${r.battery}%${r.charging ? ', charging' : ', not charging'}` : 'no battery found',
          cpu: `CPU at ${r.cpuPct}%`, memory: `RAM ${r.ramUsedPct}% used of ${r.ramTotalGB} GB`, disk: `C: drive has ${r.diskFreeGB} GB free`, uptime: `on for ${r.uptimeHours} hours`,
        };
        return { ok: true, result: args.what === 'all' ? Object.values(parts).join('; ') : parts[args.what] || Object.values(parts).join('; ') };
      }
      case 'power': {
        const cmds = {
          lock: ['rundll32.exe', ['user32.dll,LockWorkStation']], sleep: ['rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']],
          restart: ['shutdown.exe', ['/r', '/t', '10']], shutdown: ['shutdown.exe', ['/s', '/t', '10']], sign_out: ['shutdown.exe', ['/l']], cancel: ['shutdown.exe', ['/a']],
        };
        const c = cmds[args.action]; if (!c) return { ok: false, result: 'unknown power action' };
        // give him a second to finish talking first
        setTimeout(() => open(c[0], c[1]), args.action === 'lock' || args.action === 'cancel' ? 600 : 2500);
        return { ok: true, result: args.action === 'restart' || args.action === 'shutdown' ? `${args.action} in about 10 seconds (say "cancel the shutdown" to stop it)` : `${args.action}: done` };
      }
      case 'open_folder': {
        const f = knownFolder(args.folder);
        if (!f) return { ok: false, result: `don't know a folder called "${args.folder}"` };
        if (!MOCK) { const err = await shell.openPath(f); if (err) return { ok: false, result: err }; } else mockLog.push({ op: 'folder', args: f });
        return { ok: true, result: `opened ${f}` };
      }
      case 'find_files': {
        const hits = findFiles(args.query);
        return { ok: true, result: hits.length ? 'found:\n' + hits.join('\n') : `nothing named like "${args.query}"`, files: hits };
      }
      case 'open_file': {
        const p = String(args.path || '');
        if (!(MOCK ? fake.exists(p) : fs.existsSync(p))) return { ok: false, result: 'that file does not exist' };
        if (!MOCK) { const err = await shell.openPath(p); if (err) return { ok: false, result: err }; } else mockLog.push({ op: 'file', args: p });
        return { ok: true, result: `opened ${path.basename(p)}` };
      }
      case 'delete_file': {
        const p = String(args.path || '');
        const r = await psCall('exists', { path: p });
        if (r.ok && !r.exists) return { ok: false, result: 'that file does not exist' };
        const d = await psCall('recycle', { path: p }, 60000);
        return { ok: d.ok, result: d.ok ? `${path.win32.basename(p)} is in the Recycle Bin` : d.error };
      }
      case 'save_note': {
        const file = ctx.notesFile;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.appendFileSync(file, `- ${new Date().toLocaleString('en-IN')}: ${String(args.text || '').trim()}\n`);
        return { ok: true, result: `saved to ${path.basename(file)}` };
      }
      case 'focus_session': {
        ctx.dive(args.action, args.minutes);
        return { ok: true, result: args.action === 'start' ? `started a ${args.minutes || 'default-length'} minute focus session` : 'stopped the focus session' };
      }
      case 'run_command': {
        const r = await runPowerShell(String(args.command || ''));
        return { ok: r.code === 0, result: `exit code ${r.code}. output:\n${(r.out || '(none)').slice(-2500)}` };
      }
      default: {
        if (powers.get(name)) return MOCK && fake.skill ? fake.skill(name, args) : await powers.run(name, args, { source: ctx.source, sure: ctx.sure });
        if (!skills.get(name)) return { ok: false, result: `no tool called ${name}` };
        if (MOCK && fake.skill) return fake.skill(name, args);
        const r = await skills.run(name, args);
        return { ...r, result: r.result || r.say || (r.ok ? 'done' : 'it failed') };
      }
    }
  } catch (e) {
    return { ok: false, result: 'failed: ' + (e.message || e) };
  }
}

let notesFile = '';
const proof = createProof({
  windows: () => windowsList(), call: (op, args) => psCall(op, args), norm, score,
  read: { size: () => { try { return fs.statSync(notesFile).size; } catch { return 0; } }, tail: () => { try { return fs.readFileSync(notesFile, 'utf8').slice(-4000); } catch { return ''; } } },
});

const hands = {
  get TOOLS() { return [...TOOLS, ...powers.tools(), ...skills.tools().filter(t => !powers.get(t.function.name))]; },
  toolsFor: text => [...TOOLS, ...powers.tools(powers.relevant(text, 3)), ...skills.tools(skills.relevant(text, 4)).filter(t => !powers.get(t.function.name))],        // for the small local model: only what fits these words
  risky, confirmText, exec, findApp, findWindow, siteUrl, launcherScripts, startApps, score, norm, mockLog, knownFolder, findFiles, openUrl, SEAS,
  // look before, do it, look again
  before: (name, args) => proof.before(name, args).catch(() => ({})),
  after: (name, args, was, r) => proof.after(name, args, was, r).catch(() => ({ proof: 'unknown', note: '' })),
  log: () => { },
  volumeGet: () => psCall('volume_get'),
  volumeSet: level => psCall('volume_set', { level: Math.round(level) }),
  start(log, notes) { hands.log = log || hands.log; notesFile = notes || notesFile; skills.load(hands.log); psStart(hands.log); startApps().catch(() => { }); },
  stop() { if (ps) { try { ps.kill(); } catch { } ps = null; } },
};
module.exports = hands;
