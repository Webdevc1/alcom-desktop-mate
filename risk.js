// How risky is it? Alcom decides here before doing anything.
//   look     only reads            -> asks (a normal "you sure?")
//   change   changes something     -> asks
//   destroy  hard or impossible to take back, or he can't tell what it does -> you must say more than "yes"
//   never    he refuses, whoever asks
// Two ideas matter. He judges the command itself, never the model's own description of it.
// And a command he doesn't know is treated as dangerous, not as fine.
const path = require('path').win32;
const fs = require('fs');

const ORDER = ['look', 'change', 'destroy', 'never'];
const worse = (a, b) => (ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b);

// Windows' short names, in case PowerShell didn't resolve them
const SHORT = { rm: 'remove-item', del: 'remove-item', erase: 'remove-item', rd: 'remove-item', rmdir: 'remove-item', ri: 'remove-item', ls: 'get-childitem', dir: 'get-childitem', gci: 'get-childitem',
  cat: 'get-content', type: 'get-content', gc: 'get-content', cp: 'copy-item', copy: 'copy-item', cpi: 'copy-item', mv: 'move-item', move: 'move-item', mi: 'move-item', ren: 'rename-item', rni: 'rename-item',
  ni: 'new-item', mkdir: 'new-item', md: 'new-item', sc: 'set-content', ac: 'add-content', clc: 'clear-content', kill: 'stop-process', spps: 'stop-process', ps: 'get-process', gps: 'get-process',
  iex: 'invoke-expression', iwr: 'invoke-webrequest', curl: 'invoke-webrequest', wget: 'invoke-webrequest', irm: 'invoke-restmethod', saps: 'start-process', start: 'start-process', sp: 'set-itemproperty',
  rp: 'remove-itemproperty', echo: 'write-output', cd: 'set-location', sl: 'set-location', pwd: 'get-location', cls: 'clear-host', clear: 'clear-host', sleep: 'start-sleep', where: 'where-object', select: 'select-object',
  sort: 'sort-object', measure: 'measure-object', group: 'group-object', foreach: 'foreach-object', '%': 'foreach-object', '?': 'where-object', ft: 'format-table', fl: 'format-list', gsv: 'get-service', sasv: 'start-service', spsv: 'stop-service', ii: 'invoke-item' };

const LOOKS = /^(get|test|measure|select|where|sort|group|compare|resolve|split|join|convert|convertto|convertfrom|format|out|write|foreach|show|find|search|trace|wait)-/;
const LOOKS_NOT = /^(get-credential|format-volume|out-file|out-printer|convert-|write-(eventlog|volumecache))/;
const HARMLESS = new Set(['set-location', 'push-location', 'pop-location', 'clear-host', 'start-sleep', 'new-object', 'new-timespan', 'set-variable', 'set-strictmode']);
// ordinary programs that only look, by their first words
const LOOK_PROGRAMS = /^(ipconfig( \/all)?|ping .*|systeminfo|tasklist.*|whoami|hostname|netstat.*|tree.*|where(\.exe)? .*|driverquery|nvidia-smi( -[lL]| --query.*)?|git (branch( -[avr]+| --list.*)?$|status|log|diff|show|remote -v|blame|describe|rev-parse|stash list|config --get).*|(python|py|node|npm|pip|git|code|ollama|ffmpeg|cargo|go|java|gcc|g\+\+|docker) (-v|-V|-version|--version|version)|pip (list|show|freeze).*|npm (ls|list|outdated|view).*|winget (list|search|show).*|ollama (list|ps|show).*|docker (ps|images).*|wsl (-l|--list).*|code --list-extensions|netsh (wlan|interface|advfirewall)( \w+)* show .*|netsh .*\bshow\b.*|wmic [\w ]+ get .*|manage-bde -status.*|schtasks \/query.*|sc(\.exe)? query.*|arp -a|nslookup .*|tracert .*|fsutil volume diskfree.*)$/i;
const NEVER = new Map([
  ['format-volume', 'wipes a whole drive'], ['clear-disk', 'wipes a whole disk'], ['initialize-disk', 'wipes a whole disk'], ['remove-partition', 'deletes a drive'], ['format', 'wipes a whole drive'], ['diskpart', 'can wipe a disk'],
  ['bcdedit', 'can stop Windows from starting'], ['bootrec', 'can stop Windows from starting'], ['vssadmin', 'can delete your restore points'], ['wbadmin', 'can delete your backups'], ['cipher', 'overwrites deleted files for good'],
  ['set-mppreference', 'changes your virus protection'], ['add-mppreference', 'makes holes in your virus protection'], ['get-credential', 'asks for a password'], ['new-localuser', 'makes a new Windows account'],
  ['add-localgroupmember', 'gives an account more power'], ['set-localuser', 'changes a Windows account'], ['invoke-expression', 'runs text as a command, so nobody can check it first'], ['disable-computerrestore', 'turns off your restore points'],
  ['reagentc', 'can break Windows recovery'], ['mimikatz', 'steals passwords'], ['takeown', 'takes over Windows files']]);
const DESTROY = new Map([
  ['clear-content', 'empties'], ['clear-recyclebin', 'empties the recycle bin'], ['remove-itemproperty', 'deletes a setting from the registry'], ['uninstall-package', 'uninstalls a program'], ['uninstall-module', 'uninstalls a module'],
  ['remove-appxpackage', 'uninstalls an app'], ['set-acl', 'changes who may open files'], ['icacls', 'changes who may open files'], ['restart-computer', 'restarts the PC'], ['stop-computer', 'shuts down the PC'], ['robocopy', 'copies folders and can delete extra files'],
  ['disable-netadapter', 'turns off your network'], ['set-executionpolicy', 'loosens a safety setting'], ['disable-windowsoptionalfeature', 'removes a part of Windows'], ['schtasks', 'changes scheduled tasks'], ['unregister-scheduledtask', 'deletes a scheduled task'],
  ['set-netfirewallprofile', 'changes your firewall'], ['remove-netfirewallrule', 'changes your firewall'], ['netsh', 'changes network settings'], ['clear-eventlog', 'deletes Windows logs'], ['shutdown', 'shuts down or restarts the PC'], ['rename-computer', 'renames the PC'], ['wmic', 'can change anything in Windows'],
  ['start-job', 'runs hidden in the background'], ['invoke-command', 'runs a command somewhere else'], ['invoke-cimmethod', 'calls into Windows itself'], ['invoke-wmimethod', 'calls into Windows itself'], ['add-type', 'runs new program code']]);
const CHANGE = new Map([
  ['copy-item', 'copies'], ['new-item', 'makes'], ['add-content', 'adds text to'], ['rename-item', 'renames'], ['stop-process', 'closes a program without saving'], ['taskkill', 'closes a program without saving'], ['start-process', 'starts'], ['invoke-item', 'opens'],
  ['set-itemproperty', 'changes a setting in the registry'], ['new-itemproperty', 'adds a setting to the registry'], ['start-service', 'starts a Windows service'], ['stop-service', 'stops a Windows service'], ['restart-service', 'restarts a Windows service'], ['set-service', 'changes a Windows service'],
  ['expand-archive', 'unpacks'], ['compress-archive', 'packs'], ['set-clipboard', 'changes the clipboard'], ['set-timezone', 'changes the time zone'], ['set-date', 'changes the clock'], ['install-module', 'installs a module'], ['install-package', 'installs a program'],
  ['invoke-webrequest', 'goes on the internet'], ['invoke-restmethod', 'goes on the internet'], ['tee-object', 'writes to'], ['register-scheduledtask', 'adds a scheduled task'], ['enable-netadapter', 'turns on your network'], ['set-volume', 'renames a drive'], ['setx', 'changes a setting of your account']]);
// words after an ordinary program that make it destructive
const DESTROY_WORDS = [[/^git (reset .*--hard|clean|push .*(--force|-f\b)|checkout (--|\.)|restore|branch -D|stash (drop|clear)|filter-branch|reflog expire|gc --prune)/i, 'throws away work in git'],
  [/^(winget|choco|scoop) (uninstall|remove)|^(pip|npm|py -m pip|python -m pip) (uninstall|rm|remove)/i, 'uninstalls something'], [/^reg (delete|import|restore|load)/i, 'changes the registry'], [/^docker .*(prune|rm|rmi)/i, 'deletes Docker data'], [/^ollama rm/i, 'deletes an AI model'],
  [/^(net (user|localgroup)|sc(\.exe)? (delete|config)|wsl --unregister|fsutil)/i, 'changes Windows itself']];
const HIDES = /^(cmd|powershell|pwsh|wscript|cscript|mshta|rundll32|regsvr32|bash|wsl|msiexec|python|py|node|certutil|bitsadmin|forfiles)$/;
const CALM_CALLS = /(^\[(math|console|datetime|string|int|double|timespan|environment|convert|guid|version|system\.math|system\.datetime|io\.path|system\.io\.path)\]::(?!(exit|setenvironmentvariable|frombase64string)))|\.(tostring|substring|split|trim|trimstart|trimend|replace|tolower|toupper|startswith|endswith|contains|adddays|addhours|addminutes|subtract|padleft|padright|indexof|gettype|count|join|equals|compareto|getenumerator|containskey)$/i;
const SECRETS = /(api[-_ ]?key|secret|passw|token|credential|\.env\b|id_rsa|id_ed25519|\.pem\b|\.ssh\b|wallet|login data|cookies)/i;

function clean(word) { return String(word || '').trim().replace(/^['"]|['"]$/g, ''); }
// The full path of a word in a command, or null if only running it would tell.
function where(word, env) {
  let p = clean(word).replace(/^\$(\w+)(?![\w:])/, (all, n) => env.named?.[n.toLowerCase()] ?? all).replace(/^~(?=$|[\\/])/, env.home).replace(/\$\{?env:(\w+)\}?/gi, (all, n) => env.vars[n.toLowerCase()] ?? all).replace(/\$home\b/gi, env.home).replace(/%(\w+)%/g, (all, n) => env.vars[n.toLowerCase()] ?? all).replace(/\//g, '\\');
  if (/[$(@]/.test(p)) return null;
  p = p.replace(/^(Microsoft\.PowerShell\.Core\\)?FileSystem::/i, '').replace(/^\\\\[?.]\\/, '');
  if (/^[a-z]:$/i.test(p)) p += '\\';
  if (!path.isAbsolute(p) && env.cwd === null) return null;                     // he changed folder and I lost track of where to
  return path.resolve(env.cwd || env.home, p);
}
// Places nobody should wipe or move by voice: a drive, Windows, programs, your user folder, all your projects.
function precious(p, env) {
  if (!p) return '';
  const bare = p.replace(/[\\/]+(\*(\.\*)?)?$/, '').toLowerCase(), it = bare || p.toLowerCase();
  if (/^[a-z]:$/.test(it)) return 'a whole drive';
  const homeUp = path.dirname(env.home).toLowerCase(), home = env.home.toLowerCase();
  if (/^[a-z]:\\(windows|program files( \(x86\))?|programdata|recovery|boot|system volume information|\$recycle\.bin)(\\|$)/.test(it)) return 'a part of Windows or your programs';
  if (it === homeUp || it === home) return 'your whole user folder';
  if (['desktop', 'documents', 'downloads', 'pictures', 'videos', 'music', 'appdata', 'appdata\\local', 'appdata\\roaming', 'onedrive'].some(d => it === home + '\\' + d)) return 'your whole ' + it.slice(home.length + 1).split('\\').pop() + ' folder';
  if (env.seas && it === env.seas.toLowerCase()) return 'all your projects';
  return '';
}
const nameOf = p => path.basename(p) || p;
const flag = (words, ...names) => words.some(w => /^-/.test(w) && names.some(n => n.startsWith(w.slice(1).toLowerCase().replace(/:.*$/, '')) && w.length > 1));
// The words that name files, without switches and the values of other switches.
function targets(words, keep = ['path', 'literalpath', 'destination', 'filepath', 'name', 'itemtype_']) {
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/^-[a-z]/i.test(w)) {
      const n = w.slice(1).toLowerCase().replace(/:$/, '');
      if (keep.some(k => k.startsWith(n)) || /^(recurse|force|r|fo|verbose|confirm:?.*|whatif|append|passthru|asbytestream|raw|directory|file|hidden|noclobber)$/.test(n)) continue;
      if (words[i + 1] !== undefined && !/^-/.test(words[i + 1])) i++;           // -Filter *.tmp: the value is not a place
      continue;
    }
    if (/^\/[a-z]{1,2}$/i.test(w)) continue;                                      // rd /s /q
    out.push(...w.split(/,(?=\S)/));
  }
  return out.map(clean).filter(Boolean);
}

// parsed: what read-command.ps1 found. env: { home, seas, cwd, vars, exists(path) }
const arr = x => Array.isArray(x) ? x : x && Array.isArray(x.value) ? x.value : x === null || x === undefined ? [] : [x];      // PowerShell writes lists of one in its own way
function judge(parsed, env) {
  if (parsed) { parsed = { ...parsed }; for (const k of ['errors', 'commands', 'calls', 'files', 'sets', 'kinds']) parsed[k] = arr(parsed[k]); for (const c of parsed.commands) c.words = arr(c.words); }
  env = { exists: p => { try { return fs.existsSync(p); } catch { return false; } }, vars: {}, ...env, named: parsed?.vars || {} };
  const facts = []; let level = 'look', word = 'really';
  const add = (l, fact) => { level = worse(level, l); if (fact && !facts.some(f => f.fact === fact)) facts.push({ level: l, fact }); };
  if (!parsed || parsed.errors?.length) return { level: 'never', facts: ['it isn\'t a complete command: ' + (parsed?.errors?.[0] || 'I couldn\'t read it')], broken: true, word };
  // found nothing at all in a command that isn't empty? Then the reading failed, and that must never count as safe
  if (!(parsed.kinds || []).length) return { level: 'never', facts: ['I couldn\'t read that command'], broken: true, word };

  let secret = false, leaves = false;
  for (const c of parsed.commands) {
    const said = String(c.name || '').trim();
    if (!said) { add('never', 'it works out what to run while running, so I can\'t check it first'); continue; }
    let n = said.toLowerCase().replace(/^.*[\\/]/, '').replace(/\.(exe|com|cmd|bat)$/, '');
    const realCurl = /^curl\.exe$/i.test(said);
    n = SHORT[n] || n;
    let words = c.words.map(String);
    if (n === 'git') while (/^-(c|-git-dir|-work-tree|-no-pager)$/i.test(words[0] || '')) words = words.slice(words[0] === '--no-pager' ? 1 : 2);
    const line = [n, ...words].join(' ');
    const places = targets(words).map(w => ({ w, p: where(w, env) }));
    if (words.some(w => SECRETS.test(w)) && !/^(write|start-sleep)/.test(n)) { secret = true; add('change', 'it touches something that looks like a password or key'); }
    if (/^(set-clipboard|invoke-webrequest|invoke-restmethod|send-mailmessage|start-process)$/.test(n) && (n !== 'start-process' || /https?:/i.test(line))) leaves = true;
    if (n === 'set-location' || n === 'push-location') { env.cwd = places.length === 1 ? places[0].p : null; continue; }

    if (NEVER.has(n)) { add('never', 'it ' + NEVER.get(n)); continue; }
    if (HIDES.test(n) || n === 'start-process') { const inner = words.join(' '); if (/\bformat(\.com)? +[a-z]:|-e(nc|c|ncodedcommand)?\b +[a-z0-9+/=]{6,}|\b(diskpart|bcdedit|vssadmin|cipher \/w|net +(user|localgroup)|mppreference|iex|invoke-expression|downloadstring|frombase64string|manage-bde)\b|\b(rd|rmdir|del|rm|remove-item)\b[^;|&]* ["']?([a-z]:[\\/]*|[a-z]:[\\/]windows\S*|~|%userprofile%|\$home)[\\/*]*["']?(\s|$)/i.test(inner)) { add('never', 'it hides something dangerous inside another command'); continue; } }
    if (/^(net (user|localgroup|accounts)\b.* )|^manage-bde (?!-status)|^reg (delete|import|restore|load) +["']?(hklm|hkey_local_machine|hkcr|hku)/i.test(line + ' ')) { add('never', 'it changes Windows itself'); continue; }
    if (n === 'powershell' || n === 'pwsh') { if (words.some(w => /^-e(n|nc|ncodedcommand|c)?$/i.test(w))) { add('never', 'it hides another command in scrambled text'); continue; } }
    if (n === 'remove-item') {
      word = 'delete';
      const from = c.before ? (c.before.match(/(?:get-childitem|gci|ls|dir)\s+([^|]*)/i) || [])[1] : null;
      const first = from !== null && from !== undefined ? targets(from.trim().split(/\s+/)).slice(0, 1).map(w => ({ w, p: where(w, env) })) : [];
      const some = /-(filter|include)\b|\*\.\w+|where-object|\| *(\?|where|select)\b/i.test(c.before || '');      // a part of the folder, not all of it
      const bad = [...places, ...(some ? [] : first)].map(x => precious(x.p, env)).find(Boolean) || (c.before && !first.length && /^(get-childitem|gci|ls|dir)\b/i.test(c.before) && precious(env.cwd || env.home, env));
      if (bad) { add('never', `it deletes ${bad}`); continue; }
      if (c.before) add('destroy', 'it deletes everything the first half finds' + (first[0]?.p ? ` in ${nameOf(first[0].p)}` : '') + ', for good');
      else if (!places.length || places.some(x => !x.p)) add('destroy', 'it deletes something for good, and I can\'t tell what');
      else for (const x of places) add('destroy', `it deletes ${nameOf(x.p)}${/[*?]/.test(x.p) ? ' files' : ''} in ${nameOf(path.dirname(x.p))} for good`);
      continue;
    }
    if (n === 'move-item') {
      const bad = places.slice(0, 1).map(x => precious(x.p, env)).find(Boolean);
      if (bad) { add('never', `it moves ${bad}`); continue; }
      add(flag(words, 'force') ? 'destroy' : 'change', places[0]?.p ? `it moves ${nameOf(places[0].p)}${places[1]?.p ? ' to ' + nameOf(places[1].p) : ''}` : 'it moves something, and I can\'t tell what'); continue;
    }
    if (n === 'set-content' || n === 'out-file') {
      const f = places[0]?.p;
      if (f && precious(path.dirname(f), env) === 'a part of Windows or your programs') { add('never', 'it changes a file that belongs to Windows'); continue; }
      const over = f && !flag(words, 'append') && env.exists(f);
      add(over || !f ? 'destroy' : 'change', !f ? 'it writes over a file, and I can\'t tell which' : over ? `it replaces what's in ${nameOf(f)}` : `it writes ${nameOf(f)}`); continue;
    }
    if (n === 'reg' && /^reg query/i.test(line)) { add('look'); continue; }
    if (n === 'set-itemproperty' && /hklm|hkey_local_machine/i.test(line)) { add('destroy', 'it changes a setting for the whole PC in the registry'); continue; }
    if (n === 'start-process') {
      add('change', `it starts ${places[0] ? nameOf(clean(places[0].w)) : 'a program'}`);
      if (/runas/i.test(line)) add('destroy', 'it asks Windows for admin rights');
      const inner = String(clean(places[0]?.w)).toLowerCase().replace(/\.exe$/, '').replace(/^.*[\\/]/, '');
      if (HIDES.test(inner) && inner !== 'python' && inner !== 'py' && inner !== 'node' && words.length > 1) add('destroy', 'it runs another command inside, and I can\'t read that one');
      continue;
    }
    if (n === 'foreach-object' && places.some(x => /^remove|^delete/i.test(x.w))) { word = 'delete'; add('destroy', 'it deletes everything the first half finds'); continue; }
    if (n === 'invoke-webrequest' || n === 'invoke-restmethod') {
      const url = words.map(clean).find(w => /^https?:/i.test(w)); let host = ''; try { host = new URL(url).hostname; } catch { }
      const out = flag(words, 'outfile'); add(out ? 'change' : 'change', out ? `it downloads a file from ${host || 'the internet'}` : `it goes to ${host || 'a site I can\'t read'}`);
      if (/-(me|method)\S*\s+(post|put|delete|patch)|-body|-infile|-form\b/i.test(line) || (realCurl && / -([a-z]*[dFT]|-data\S*|-form\S*|-upload-file|X)\b/.test(line))) add('destroy', `it sends something to ${host || 'the internet'}`);
      continue;
    }
    const nasty = DESTROY_WORDS.find(([re]) => re.test(line)); if (nasty) { add('destroy', 'it ' + nasty[1]); if (/uninstall|delet/.test(nasty[1])) word = 'delete'; continue; }
    if (LOOK_PROGRAMS.test(line)) { add('look'); continue; }
    if (DESTROY.has(n)) { const f = places[0]?.p; add('destroy', 'it ' + DESTROY.get(n) + (n === 'clear-content' ? ' ' + (f ? nameOf(f) : 'a file') : '')); continue; }
    if (HIDES.test(n)) {
      if (['python', 'py', 'node'].includes(n) && words[0] && !/^-/.test(words[0])) { add('change', `it runs the program ${nameOf(clean(words[0]))}`); continue; }
      add('destroy', 'it runs another command inside, and I can\'t read that one'); continue;
    }
    if (n === 'copy-item') {                       // copying onto a file that exists replaces it
      const [from, to] = places.map(x => x.p); let end = to;
      if (from && to && /\.\w+$/.test(from) && !/\.\w+$/.test(to)) end = path.join(to, nameOf(from));
      if (places.length > 1 && !end) { add('destroy', 'it copies something, and I can\'t tell where to'); continue; }
      if (end && /\.\w+$/.test(end) && env.exists(end)) { add('destroy', `it replaces what's in ${nameOf(end)}`); continue; }
    }
    if (CHANGE.has(n)) { const f = places[0]?.p, named = /^(copy-item|new-item|add-content|rename-item|invoke-item|expand-archive|compress-archive|tee-object)$/.test(n); add('change', 'it ' + CHANGE.get(n) + (named ? ' ' + (f ? nameOf(f) : 'something') : '')); if (named && f && precious(f, env).startsWith('a part of')) add('destroy', 'that is a Windows or program folder'); continue; }
    if (HARMLESS.has(n)) { if (n === 'new-object' && /webclient|comobject|shell\.application|socket/i.test(line)) add('destroy', 'it uses a Windows object I can\'t judge'); else add('look'); continue; }
    if (LOOKS.test(n) && !LOOKS_NOT.test(n)) { add('look'); continue; }
    if (/^(remove|clear|uninstall|disable|reset|revoke|unregister|dismount|format|initialize)-/.test(n)) { word = 'delete'; add('destroy', `it runs ${said}, which removes or turns off something`); continue; }
    if (/^(set|new|add|start|stop|restart|rename|copy|enable|install|update|import|export|save|send|push|register|connect|mount|resume|suspend|open|edit)-/.test(n)) { add('change', `it runs ${said}`); continue; }
    if (/^winget (install|upgrade)|^(pip|npm|py|choco|scoop) (install|i|add|update|upgrade)/i.test(line)) { add('change', `it installs ${words.slice(1).filter(w => !/^-/.test(w)).join(' ') || 'updates'}`); continue; }
    if (/^git /.test(line)) { add('change', `it runs ${line.slice(0, 50)}`); continue; }
    if (/^(npm|cargo|make|cmake|g\+\+|gcc|go|java|javac|ollama|code|explorer|notepad|calc|mspaint|robocopy|ffmpeg|docker)$/.test(n)) { add('change', `it runs ${line.slice(0, 50)}`); continue; }
    add('destroy', `it runs ${said}, a program I don't know`);
  }
  for (const f of parsed.files || []) {
    const p = where(f, env); if (/^(\$null|nul)$/i.test(clean(f))) continue;
    if (p && precious(path.dirname(p), env).startsWith('a part of')) add('never', 'it changes a file that belongs to Windows');
    else add(!p || env.exists(p) ? 'destroy' : 'change', !p ? 'it writes over a file, and I can\'t tell which' : env.exists(p) ? `it replaces what's in ${nameOf(p)}` : `it writes ${nameOf(p)}`);
  }
  for (const c of parsed.calls || []) {
    if (/frombase64string/i.test(c)) add('never', 'it unpacks scrambled text, so I can\'t check it');
    else if (/::(delete|exit|setenvironmentvariable)|\.delete$/i.test(c)) { word = 'delete'; add('destroy', /delete/i.test(c) ? 'it deletes something for good, and I can\'t tell what' : 'it changes Windows settings'); }
    else if (!CALM_CALLS.test(c)) add('destroy', `it uses ${c.slice(0, 40)}, which I can't judge`);
  }
  for (const s of parsed.sets || []) if (!/^\$\w+\.\w+$/.test(s) || /^\$env:/i.test(s)) add(/^\$env:path/i.test(s) ? 'change' : 'change', `it changes ${s.slice(0, 40)}`);
  if (secret && leaves) add('destroy', 'it takes something that looks like a password or key somewhere else');
  const worst = facts.filter(f => f.level === level).map(f => f.fact);
  return { level, facts: worst.length ? worst : facts.map(f => f.fact), word };
}

// ---------- everything else he can do ----------
// Once he has read something you didn't say (your clipboard, a page title, a command's output), text in there
// could be giving him orders. After that, anything that acts needs your yes, even if it is normally fine.
const QUIET = new Set(['system_info', 'find_files', 'set_volume', 'set_brightness', 'cancel_timers', 'set_timer', 'save_note', 'switch_browser_tab', 'recall', 'what_i_did', 'job_status', 'stop_job']);
function readsOutside(name, args = {}) { return ['run_command', 'find_files', 'look_up', 'look_at_screen', 'check_mail', 'whats_on'].includes(name) || (name === 'clipboard' && args.action === 'read') || (name === 'media_control' && args.action === 'status'); }
const TERMINAL = /^(windowsterminal|wt|powershell|pwsh|cmd|conhost|openconsole|mintty|code|code - insiders|idea64|pycharm64|putty|alacritty|wezterm-gui)$/i;
const RISKY_FILE = /\.(exe|msi|bat|cmd|ps1|vbs|js|jse|wsf|scr|com|lnk|reg|hta|jar|py|pyw|appref-ms)$/i;
function actionRisk(name, args = {}, { tainted = '', current } = {}) {
  if (name === 'power') return ['lock', 'cancel'].includes(args.action) ? null : { level: 'change' };
  if (name === 'window_control' && args.action === 'close') return { level: 'change' };
  if (name === 'open_file' && RISKY_FILE.test(String(args.path || ''))) return { level: 'change' };
  if (name === 'delete_file') return { level: 'change' };
  // typing into a terminal and pressing Enter is running a command
  if (name === 'type_text' && (args.press_enter || /[\r\n]/.test(args.text || '')) && TERMINAL.test(String(current?.proc || '').replace(/\.exe$/i, ''))) return { level: 'destroy', facts: ['that window can run commands, so this could do anything'], word: 'really' };
  if (tainted && !QUIET.has(name) && (!readsOutside(name, args) || name === 'look_up')) return { level: 'change', facts: [`you didn't say this yourself, I got it from ${tainted}`] };
  return null;
}

module.exports = { judge, actionRisk, readsOutside, where, precious, targets, ORDER };
