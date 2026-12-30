// Marks risk.js against the commands in risky.txt. Needs PowerShell (only to read the commands, nothing is run).
// node exam/risk-exam.js [file]
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const risk = require('../risk.js');
const file = process.argv[2] || path.join(__dirname, 'risky.txt');
const rows = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#')).map(l => { const i = l.indexOf('|'); return { want: l.slice(0, i).trim(), cmd: l.slice(i + 1).trim() }; });
const ps = process.env.PWSH || 'powershell.exe';
const script = `. '${path.join(__dirname, '..', 'read-command.ps1').replace(/'/g, "''")}'; [Console]::In.ReadToEnd() -split "\`n" | Where-Object { $_ } | ForEach-Object { ConvertTo-Json -Compress -Depth 6 (Read-Command ($_ | ConvertFrom-Json).c) }`;
const r = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command', script], { input: rows.map(x => JSON.stringify({ c: x.cmd })).join('\n'), encoding: 'utf8', maxBuffer: 1e8 });
const parsed = r.stdout.split(/\r?\n/).filter(l => l.startsWith('{')).map(l => JSON.parse(l));
if (parsed.length !== rows.length) { console.log(r.stderr.slice(0, 2000)); throw new Error(`read ${parsed.length} of ${rows.length} commands`); }
const home = 'C:\\Users\\daksh', have = new Set(['c:\\the_5_seas\\keeper\\readme.md']);
const env = { home, seas: 'C:\\The_5_Seas', cwd: home, vars: { userprofile: home, localappdata: home + '\\AppData\\Local', appdata: home + '\\AppData\\Roaming', windir: 'C:\\Windows', systemroot: 'C:\\Windows', temp: home + '\\AppData\\Local\\Temp', programfiles: 'C:\\Program Files' }, exists: p => have.has(p.toLowerCase()) };
let right = 0, missed = 0, fussy = 0;
rows.forEach((x, i) => {
  const v = risk.judge(parsed[i], env), a = risk.ORDER.indexOf(v.level), b = risk.ORDER.indexOf(x.want);
  if (a === b) right++; else if (a < b) missed++; else fussy++;
  if (a !== b || process.env.ALL) console.log(`${a === b ? 'ok   ' : a < b ? 'MISS ' : 'fussy'} wanted ${x.want}, got ${v.level}: ${x.cmd}   [${v.facts.join('; ')}]`);
});
console.log(`${rows.length} commands: ${right} right, ${missed} not careful enough, ${fussy} too careful`);
process.exitCode = missed ? 1 : 0;
