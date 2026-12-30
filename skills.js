// Orders that other projects bring along. A project puts an alcom.json next to its code:
//   { "app": "Undo button", "run": "alcom_undo.py",
//     "tools": [ { "name": "undo_last", "about": "...", "args": { "project": "which folder" }, "say": ["undo (?:that|the last change)(?: in (?<project>.+))?"], "ask": false } ] }
// "say" are the sentences that need no language model. The Python file gets one JSON line and answers with one:
//   { ok, say, result, proof: "yes"|"no", note, ask, again }     ask = a question; after your yes it is called again with sure: true and what was in again
// "names" (optional) are lists you can use inside "say": {project} stands for every way to say any of them, {raftkv} for just that one.
// "run" may also be a .mjs file: that runs with the Node that is inside this app.
// Only the projects named in skills.json are used, so a repo you download can't give him new orders by itself.
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const SEAS = process.env.ALCOM_SEAS || path.resolve(__dirname, '..');
const LIST = path.join(__dirname, 'skills.json');
let skills = [], python = null, titles = [];

// {project} -> every spoken name in that list. Anything else in braces, like \d{4}, stays as it is.
function filler(names = {}) {
  const said = {};
  for (const [list, items] of Object.entries(names)) { said[list] = Object.values(items).flatMap(x => x.say || []); for (const [k, x] of Object.entries(items)) said[k] = x.say || []; }
  return p => p.replace(/\{([a-z][\w-]*)\}/g, (m, k) => said[k]?.length ? `(?:${said[k].join('|')})` : m);
}

function load(log = () => { }) {
  skills = []; titles = [];
  let names = []; try { names = JSON.parse(fs.readFileSync(LIST, 'utf8')).projects || []; } catch { }
  for (const n of names) {
    const dir = path.join(SEAS, String(n).replace(/[^\w-]/g, ''));
    let s; try { s = JSON.parse(fs.readFileSync(path.join(dir, 'alcom.json'), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') log(`skills: ${n}: ${e.message}`); continue; }
    const file = path.join(dir, path.basename(String(s.run || '')));
    if (!fs.existsSync(file)) { log(`skills: ${n}: ${s.run} is missing`); continue; }
    const fill = filler(s.names);
    for (const x of Object.values(s.names?.project || {})) titles.push(x.title);
    for (const t of s.tools || []) {
      let say = []; try { say = (t.say || []).map(p => new RegExp('^(?:' + fill(p) + ')$', 'i')); } catch (e) { log(`skills: ${t.name}: ${e.message}`); continue; }
      skills.push({ ...t, say, app: s.app || n, dir, file, words: bag([t.name, t.about, s.app || n, ...Object.values(t.args || {}), ...(t.say || []).map(fill)].join(' ')) });
    }
  }
  if (skills.length) log(`skills: ${skills.length} orders from ${new Set(skills.map(s => s.app)).size} projects`);
  return skills;
}
// the tools in the form the language model gets
const tools = (list = skills) => list.map(t => ({ type: 'function', function: { name: t.name, description: t.about, parameters: { type: 'object', properties: Object.fromEntries(Object.entries(t.args || {}).map(([k, d]) => [k, { type: 'string', description: d }])), required: t.need || [] } } }));
// A small model gets confused, and forgets, when it has to read fifty tools. So it only gets the ones that share words with what he said.
const STOP = new Set('the and for with what whats how why when where which this that these those you your can could would please one all any some not now today last own his him from into out get got have has did does are was were its yes'.split(' '));
function bag(text) { return new Set(String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 2 && !STOP.has(w)).map(w => w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w)); }
function relevant(text, most = 6) {
  const said = [...bag(text)];
  return skills.map((t, i) => ({ t, i, fit: said.filter(w => t.words.has(w)).length })).filter(x => x.fit).sort((a, b) => b.fit - a.fit || a.i - b.i).slice(0, most).map(x => x.t);
}
const get = name => skills.find(t => t.name === name);
function match(text) {
  for (const t of skills) for (const re of t.say) { const m = text.match(re); if (m) return { tool: t.name, args: Object.fromEntries(Object.entries(m.groups || {}).filter(([, v]) => v !== undefined)) }; }
  return null;
}
function findPython() {
  if (python) return python;
  if (process.platform !== 'win32') return (python = ['python3']);
  const home = process.env.USERPROFILE || '';
  for (const p of [['py', '-3'], ['python'], [home + '\\anaconda3\\python.exe'], [home + '\\miniconda3\\python.exe']]) {
    try { if (spawnSync(p[0], [...p.slice(1), '-c', 'import sys'], { windowsHide: true, timeout: 8000 }).status === 0) return (python = p); } catch { }
  }
  return null;
}
function run(name, args = {}) {
  const t = get(name), js = t && /\.mjs$/.test(t.file), py = js ? [process.execPath] : findPython();
  if (!t) return Promise.resolve({ ok: false, result: `there is no order called ${name}` });
  if (!py) return Promise.resolve({ ok: false, result: 'I couldn\'t find Python' });
  return new Promise(resolve => {
    const p = spawn(py[0], [...py.slice(1), ...(js ? [] : ['-I']), t.file], { cwd: t.dir, windowsHide: true, env: { ...process.env, PYTHONUTF8: '1', ...(js ? { ELECTRON_RUN_AS_NODE: '1' } : {}) } });
    let out = '', err = '', over = false;
    const end = r => { if (over) return; over = true; clearTimeout(timer); resolve(r); };
    const timer = setTimeout(() => { p.kill(); end({ ok: false, result: `${t.app} took too long` }); }, (t.seconds || 20) * 1000);
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
    p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err = (err + d).slice(-600); });
    p.on('error', e => end({ ok: false, result: e.message }));
    p.on('close', () => { const line = out.trim().split('\n').pop(); try { end(JSON.parse(line)); } catch { end({ ok: false, result: `${t.app} didn't answer: ${err.trim().split('\n').pop() || 'nothing came back'}` }); } });
    p.stdin.on('error', () => { }); p.stdin.end(JSON.stringify({ tool: name, args }) + '\n');
  });
}
module.exports = { load, tools, get, match, run, relevant, bag, projects: () => titles };
