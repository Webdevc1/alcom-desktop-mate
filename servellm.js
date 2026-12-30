// Your own engine as his brain. He starts ServeLLM (..\servellm) on its own port, waits until the model is on the
// graphics card, and closes it again for a game. ServeLLM speaks Ollama's API, so the rest of his code only sees
// another address. If it doesn't come up, he thinks with Ollama and says why.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 8137;                                    // not ServeLLM's usual 8000: your tests and benchmarks use that one
const URL = `http://127.0.0.1:${PORT}`;
const DIR = process.env.ALCOM_SERVELLM_DIR || path.join(__dirname, '..', 'servellm');
const MODELS = ['qwen3-1.7b', 'smollm2-1.7b'];        // the first one that is downloaded, unless the settings say another

function findPython() {
  if (process.env.ALCOM_SERVELLM_PYTHON) return process.env.ALCOM_SERVELLM_PYTHON;
  const e = process.env, home = e.USERPROFILE || '';
  return [path.join(home, '.conda'), path.join(home, 'anaconda3'), path.join(home, 'miniconda3'), path.join(e.ProgramData || '', 'anaconda3'), path.join(e.ProgramData || '', 'miniconda3'), path.join(e.LOCALAPPDATA || '', 'anaconda3'), path.join(e.LOCALAPPDATA || '', 'miniconda3')]
    .map(base => path.join(base, 'envs', 'servellm', 'python.exe')).find(p => fs.existsSync(p)) || '';
}
const has = model => { try { return fs.readdirSync(path.join(DIR, 'weights', model)).some(f => f.endsWith('.safetensors')); } catch { return false; } };
const pick = wanted => [wanted, ...MODELS].find(m => m && /^[\w.-]+$/.test(m) && has(m)) || '';

const wait = ms => new Promise(r => setTimeout(r, ms));
async function call(route, body, ms = 3000) {
  const res = await fetch(URL + route, { ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(ms) });
  return res.json();
}

const me = {
  URL, PORT, state: 'off', why: '', model: '', pick, proc: null, seconds: 0,
  log: () => { }, changed: () => { },
  get ready() { return me.state === 'ready'; },
  get starting() { return me.state === 'starting'; },

  async start(wanted = '') {
    if (me.state === 'starting' || me.state === 'ready') return me.ready;
    const model = pick(wanted), python = findPython(), t0 = Date.now();
    if (!fs.existsSync(path.join(DIR, 'serve.py'))) return fail('I can\'t find the servellm folder');
    if (!model) return fail('ServeLLM has no chat model yet. Run exam\\brain-exam.bat once, it downloads one');
    if (!python) return fail('I can\'t find the Python environment called servellm');
    const run = ++me._run;                            // a stop() in between makes this start give up
    set('starting', '', model);
    const args = ['serve.py', '--model', `weights/${model}`, '--port', String(PORT), '--lazy', '--keep-alive', '30m', '--max-seqs', '4', '--kv-cache-mb', '768',
      ...(process.env.ALCOM_SERVELLM_CPU ? [] : ['--device', 'cuda', '--dtype', 'float16', '--cuda-graph'])];
    fs.mkdirSync(path.join(__dirname, 'logs'), { recursive: true });
    const out = fs.openSync(path.join(__dirname, 'logs', 'servellm.log'), 'w');
    const p = me.proc = spawn(python, args, { cwd: DIR, windowsHide: true, stdio: ['ignore', out, out], env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' } });
    fs.close(out, () => { });
    let gone = '';
    p.on('error', e => { gone = e.message; });
    p.on('exit', code => {
      gone = gone || `it stopped (code ${code})`;
      if (me.proc !== p) return;                      // he closed it himself
      me.proc = null;
      if (me.state === 'ready') fail('ServeLLM stopped in the middle, see logs\\servellm.log');
    });
    try {
      for (let up = false; !up;) {                    // the web server first, then the model
        if (gone) throw new Error(gone);
        if (run !== me._run) return false;
        if (Date.now() - t0 > 90000) throw new Error('it took too long to start');
        await wait(300);
        up = await call('/health').then(h => h.status === 'ok', () => false);
      }
      await Promise.race([call('/api/generate', {}, 240000).then(r => { if (!r.done) throw new Error(r.error || r.detail || 'the model did not load'); }), (async () => { while (!gone) await wait(300); throw new Error(gone); })()]);
    } catch (e) {
      if (run !== me._run) return false;
      close(p);
      return fail(`ServeLLM didn't start: ${e.message}. See logs\\servellm.log`);
    }
    if (run !== me._run) return false;
    me.seconds = Math.round((Date.now() - t0) / 1000);
    set('ready', '', model);
    return true;
  },
  // Really closes it: the model, and also the gigabyte or so that Python and CUDA take by themselves.
  stop() { me._run++; const p = me.proc; me.proc = null; close(p); if (me.state !== 'off') set('off'); },
  _run: 0,
};
function close(p) { if (me.proc === p) me.proc = null; try { p?.kill(); } catch { } }
function set(state, why = '', model = me.model) { me.state = state; me.why = why; me.model = model; me.log(`servellm: ${state}${model ? ' ' + model : ''}${why ? ', ' + why : ''}${state === 'ready' ? ` after ${me.seconds} s` : ''}`); me.changed(me); }
function fail(why) { set('failed', why); return false; }

module.exports = me;
