// A pretend PC for the exam: windows open and close, the volume moves, music plays. Nothing real happens.
// Set broken = { launch: true } and so on to make an action silently fail, and see if he notices.
const HOME = 'C:\\Users\\daksh', SEAS = 'C:\\The_5_Seas';
const APPS = [['Google Chrome', 'chrome'], ['Visual Studio Code', 'Code'], ['Spotify', 'Spotify'], ['Discord', 'Discord'], ['OBS Studio (64bit)', 'obs64'], ['Task Manager', 'Taskmgr'], ['Notepad', 'notepad'], ['Calculator', 'CalculatorApp'], ['Steam', 'steam'], ['Terminal', 'WindowsTerminal'],
  ['Claude', 'claude'], ['Warudo', 'Warudo'], ['DaVinci Resolve', 'Resolve'], ['Snipping Tool', 'SnippingTool'], ['Paint', 'mspaint'], ['Command Prompt', 'cmd'], ['Windows PowerShell', 'powershell'], ['Microsoft Edge', 'msedge'], ['EVE Online', 'exefile'], ['Monster Hunter Wilds', 'MonsterHunterWilds'], ['Word', 'WINWORD'], ['Excel', 'EXCEL'], ['Blender 5.0', 'blender'], ['Clock', 'Time']];
const FILES = [HOME + '\\Desktop\\old notes.txt', HOME + '\\Downloads\\resume.pdf', HOME + '\\Downloads\\setup.exe', HOME + '\\Documents\\resume 2026.docx', SEAS + '\\keeper\\README.md', HOME + '\\Desktop\\test'];
const start = () => ({ next: 200, front: '102', volume: 40, muted: false, bright: 70, clip: 'hello from the clipboard', gone: new Set(), media: { app: 'chrome.exe', title: 'Lofi Girl Radio', artist: 'Lofi Girl', status: 'Playing' }, windows: [{ h: '101', p: 'chrome', t: 'Two Sum - LeetCode - Google Chrome' }, { h: '102', p: 'Code', t: 'main.js - alcom-mate - Visual Studio Code' }, { h: '103', p: 'Spotify', t: 'Spotify Premium' }, { h: '104', p: 'Discord', t: 'general - Discord' }] });
let s = start();
const pc = {
  HOME, SEAS, VARS: { userprofile: HOME, temp: HOME + '\\AppData\\Local\\Temp', windir: 'C:\\Windows' }, broken: {}, read: null,
  reset() { s = start(); pc.broken = {}; }, get state() { return s; },
  exists: p => FILES.some(f => f.toLowerCase() === String(p).toLowerCase()) && !s.gone.has(String(p).toLowerCase()),
  skill: (name, args) => ({ ok: true, result: `${name} ${Object.values(args).join(' ')}`, say: 'Done.' }),       // never starts a real project from the exam
  find: words => FILES.filter(f => words.every(w => f.toLowerCase().includes(w)) && !s.gone.has(f.toLowerCase())),
  did(kind, what) {
    if (kind === 'launch' && !pc.broken.launch) { const a = APPS.find(x => x[0] === what), w = s.windows.find(x => x.p === a[1]); if (w) { w.min = false; s.front = w.h; } else { const h = String(s.next++); s.windows.unshift({ h, p: a[1], t: a[0] }); s.front = h; } }
    if (kind === 'url' && !pc.broken.url) { const w = s.windows.find(x => x.p === 'chrome'); const t = `${new URL(what).hostname} ${s.next++} - Google Chrome`; if (w) w.t = t; else s.windows.unshift({ h: String(s.next++), p: 'chrome', t }); }
    if (kind === 'spawn') { const h = String(s.next++); s.windows.unshift({ h, p: String(what).replace(/\.exe$/, ''), t: String(what) }); }
  },
  call(op, a) {
    const ok = x => ({ ok: true, ...x }), w = s.windows.find(x => x.h === String(a.hwnd));
    switch (op) {
      case 'start_apps': return ok({ apps: APPS.map(([Name, AppID]) => ({ Name, AppID })) });
      case 'windows': return ok({ windows: s.windows.map(x => `${x.h}|${x.p}|${x.t}|${x.min ? 'min' : ''}`) });
      case 'foreground': return ok({ hwnd: s.front });
      case 'window': if (pc.broken.window) return ok(); if (!w) return { ok: false, error: 'no such window' };
        if (a.action === 'close') s.windows = s.windows.filter(x => x !== w); else if (a.action === 'minimize') w.min = true; else { w.min = false; s.front = w.h; } return ok();
      case 'minimize_all': s.windows.forEach(x => { x.min = true; }); return ok();
      case 'undo_minimize_all': s.windows.forEach(x => { x.min = false; }); return ok();
      case 'volume_get': return ok({ level: s.volume, muted: s.muted });
      case 'volume_set': if (!pc.broken.volume) { s.volume = a.level; s.muted = false; } return ok({ level: s.volume });
      case 'volume_step': s.volume = Math.max(0, Math.min(100, s.volume + a.by)); return ok({ level: s.volume });
      case 'mute_set': s.muted = a.muted; return ok({ muted: s.muted });
      case 'brightness': if (!pc.broken.brightness) s.bright = a.level; return ok();
      case 'brightness_get': return ok({ level: s.bright });
      case 'media': { const was = { ...s.media };
        if (!pc.broken.media) { if (a.action === 'play') s.media.status = 'Playing'; if (a.action === 'pause' || a.action === 'stop') s.media.status = 'Paused'; if (a.action === 'toggle') s.media.status = s.media.status === 'Playing' ? 'Paused' : 'Playing'; if (a.action === 'next' || a.action === 'previous') s.media.title = 'Song ' + s.next++; }
        return ok({ sessions: [{ ...s.media }], ...(a.action === 'status' ? {} : { target: was }) }); }
      case 'clipboard_get': return ok({ text: s.clip });
      case 'clipboard_set': s.clip = a.text; return ok();
      case 'sysinfo': return ok({ battery: 76, charging: false, ramUsedPct: 71, ramTotalGB: 15.7, cpuPct: 18, diskFreeGB: 120.4, uptimeHours: 5.2 });
      case 'exists': return ok({ exists: pc.exists(a.path) });
      case 'recycle': if (!pc.broken.recycle) s.gone.add(String(a.path).toLowerCase()); return ok();
      case 'read_command': return pc.read ? pc.read(a.command) : { ok: false, error: 'no PowerShell here' };
      default: return ok();
    }
  },
};
module.exports = pc;
