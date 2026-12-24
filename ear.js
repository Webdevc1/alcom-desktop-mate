// Alcom's ears. Everything runs on this PC; no audio ever leaves it.
//   mic (renderer) -> 16 kHz frames -> Silero VAD (finds where you start and stop talking)
//   -> whisper.cpp server on 127.0.0.1 (turns that bit of speech into text)
// Nothing is recorded or saved: each bit of speech is transcribed and thrown away.

const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const EventEmitter = require('events');

const DIR = path.join(__dirname, 'models', 'ear');
const VAD_MODEL = path.join(DIR, 'silero_vad_v5.onnx');
const BIN_DIR = path.join(DIR, 'whisper');
// whisper.cpp (MIT) Windows CPU build, and the base English model
const WHISPER_ZIP_URL = 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip';
const MODELS = {
  'base.en': { file: 'ggml-base.en.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin', size: 147964211 },
  'small.en': { file: 'ggml-small.en.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin', size: 487614201 },
};
const PORT = 8178;
const RATE = 16000, FRAME = 512;          // Silero v5 wants 512-sample frames at 16 kHz (32 ms)
const CONTEXT = 64;

// ---------- downloads ----------
async function download(url, dest, onProgress, expect) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`download failed (${res.status}) for ${path.basename(dest)}`);
  const total = +res.headers.get('content-length') || expect || 0;
  const tmp = dest + '.part';
  const out = fs.createWriteStream(tmp);
  let got = 0;
  for await (const chunk of res.body) {
    if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
    got += chunk.length;
    if (total) onProgress && onProgress(Math.min(1, got / total));
  }
  await new Promise((r, j) => out.end(e => (e ? j(e) : r())));
  fs.renameSync(tmp, dest);
}
function findFile(dir, name, depth = 0) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) if (e.isFile() && e.name.toLowerCase() === name.toLowerCase()) return path.join(dir, e.name);
  if (depth < 3) for (const e of entries) if (e.isDirectory()) { const f = findFile(path.join(dir, e.name), name, depth + 1); if (f) return f; }
  return null;
}
function unzip(zip, dest) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`],
    { windowsHide: true, timeout: 120000 }, err => (err ? reject(err) : resolve()));
  });
}

// ---------- WAV for whisper ----------
function wav(samples) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  return buf;
}

class Ear extends EventEmitter {
  constructor({ log = () => { }, model = 'base.en', threads, easy = false } = {}) {
    super();
    this.log = log; this.modelName = MODELS[model] ? model : 'base.en';
    this.threads = threads || 4;
    this.easy = easy;       // game or recording mode: a small model and quick glances (see light.js)
    this.ready = false; this.server = null; this.vad = null;
    this.pending = new Float32Array(0);
    this.ctx = new Float32Array(CONTEXT);
    this.reset();
    // Tunables: how sure the VAD must be, and how much silence ends a sentence.
    this.startProb = 0.55; this.stopProb = 0.35;
    this.endSilenceMs = 750; this.minSpeechMs = 250; this.maxMs = 15000; this.prerollMs = 320;
  }

  reset() {
    this.talking = false; this.speech = []; this.silentMs = 0; this.speechMs = 0; this.preroll = []; this.hot = 0;
  }

  // Download what's missing (once), load the VAD, start whisper. Progress: { stage, progress }.
  async setup(onProgress = () => { }) {
    if (this.ready) return;
    if (this._setup) return this._setup;
    this._setup = (async () => {
      const ort = require('onnxruntime-node');
      this.ort = ort;
      this.vad = await ort.InferenceSession.create(VAD_MODEL, { executionProviders: ['cpu'], intraOpNumThreads: 1, interOpNumThreads: 1 });
      this.sr = new ort.Tensor('int64', BigInt64Array.from([16000n]), []);
      this.state = new ort.Tensor('float32', new Float32Array(256), [2, 1, 128]);
      if (process.env.ALCOM_WHISPER_URL) { this.base = process.env.ALCOM_WHISPER_URL; this.ready = true; return; }   // tests
      if (process.platform !== 'win32') throw new Error('Speech recognition here is set up for Windows only.');

      let exe = findFile(BIN_DIR, 'whisper-server.exe');
      if (!exe) {
        onProgress({ stage: 'Downloading speech recognition (9 MB, once)', progress: 0 });
        const zip = path.join(DIR, 'whisper-bin-x64.zip');
        await download(WHISPER_ZIP_URL, zip, p => onProgress({ stage: 'Downloading speech recognition (9 MB, once)', progress: p }), 9168428);
        await unzip(zip, BIN_DIR);
        try { fs.unlinkSync(zip); } catch { }
        exe = findFile(BIN_DIR, 'whisper-server.exe');
        if (!exe) throw new Error('whisper-server.exe was not in the download');
      }
      const small = this.easy && fs.existsSync(path.join(DIR, MODELS['base.en'].file));
      const m = MODELS[small ? 'base.en' : this.modelName];
      const modelFile = path.join(DIR, m.file);
      if (!fs.existsSync(modelFile)) {
        const label = `Downloading the speech model (${Math.round(m.size / 1e6)} MB, once)`;
        onProgress({ stage: label, progress: 0 });
        await download(m.url, modelFile, p => onProgress({ stage: label, progress: p }), m.size);
      }
      onProgress({ stage: 'Starting speech recognition', progress: 1 });
      await this.startServer(exe, modelFile);
      this.ready = true;
    })();
    try { await this._setup; } finally { this._setup = null; }
  }

  startServer(exe, modelFile) {
    return new Promise((resolve, reject) => {
      this.base = `http://127.0.0.1:${PORT}`;
      const args = ['-m', modelFile, '--host', '127.0.0.1', '--port', String(PORT), '-t', String(this.threads)];
      this.log('whisper: starting ' + path.basename(exe) + ' ' + args.join(' '));
      const p = spawn(exe, args, { cwd: path.dirname(exe), windowsHide: true });
      this.server = p;
      let done = false;
      const finish = err => { if (done) return; done = true; clearInterval(poll); err ? reject(err) : resolve(); };
      // whisper prints a lot for every sentence; only keep its start-up messages
      const out = d => { if (!this.ready) this.log('whisper: ' + String(d).trim().slice(0, 300)); else if (/error|fail/i.test(String(d))) this.log('whisper: ' + String(d).trim().slice(0, 300)); };
      p.stdout.on('data', out);
      p.stderr.on('data', out);
      p.on('error', e => finish(e));
      p.on('exit', code => {
        this.log('whisper: exited ' + code); this.server = null; this.ready = false;
        finish(new Error('speech recognition stopped (code ' + code + ')'));
        this.emit('down');
      });
      const t0 = Date.now();
      const poll = setInterval(async () => {
        try { const r = await fetch(this.base + '/', { signal: AbortSignal.timeout(800) }); if (r.status < 500) finish(); } catch { }
        if (Date.now() - t0 > 60000) finish(new Error('speech recognition did not start'));
      }, 500);
    });
  }

  stop() { if (this.server) { try { this.server.kill(); } catch { } this.server = null; } this.ready = false; }

  // Feed 16 kHz mono samples. A gap (the mic paused) cuts any half-sentence.
  // Frames are queued and run one at a time, in order (the VAD keeps state between frames).
  feed(samples, gap = false) {
    if (!this.vad) return Promise.resolve();
    this.queue = this.queue || [];
    if (this.queue.length > 400) this.queue.splice(0, this.queue.length - 400);   // fell behind: drop the oldest
    this.queue.push([samples, gap]);
    if (!this.draining) this.draining = this.drain().finally(() => { this.draining = null; });
    return this.draining;
  }
  async drain() {
    while (this.queue.length) { const [f, g] = this.queue.shift(); await this.feedNow(f, g); }
  }
  async feedNow(samples, gap) {
    this.samplesIn = (this.samplesIn || 0) + samples.length; this.firstAt = this.firstAt || Date.now();
    if (gap) { this.reset(); this.pending = new Float32Array(0); }
    const all = new Float32Array(this.pending.length + samples.length);
    all.set(this.pending); all.set(samples, this.pending.length);
    let i = 0;
    for (; i + FRAME <= all.length; i += FRAME) await this.frame(all.subarray(i, i + FRAME));
    this.pending = all.slice(i);
  }

  async frame(f) {
    const input = new Float32Array(CONTEXT + FRAME);
    input.set(this.ctx); input.set(f, CONTEXT);
    this.ctx = f.slice(-CONTEXT);
    let p = 0;
    try {
      const out = await this.vad.run({ input: new this.ort.Tensor('float32', input, [1, input.length]), state: this.state, sr: this.sr });
      this.state = out.stateN; p = out.output.data[0];
    } catch (e) { this.log('vad: ' + e.message); return; }
    this.lastProb = p;
    const ms = FRAME / RATE * 1000;
    const copy = Float32Array.from(f);
    if (!this.talking) {
      this.preroll.push(copy);
      while (this.preroll.length * ms > this.prerollMs) this.preroll.shift();
      this.hot = p > this.startProb ? this.hot + 1 : 0;
      if (this.hot >= 2) {          // two frames in a row: someone's talking
        this.talking = true; this.speech = [...this.preroll]; this.preroll = []; this.silentMs = 0; this.speechMs = this.hot * ms;
        this.emit('speech-start');
      }
      return;
    }
    this.speech.push(copy);
    if (p < this.stopProb) this.silentMs += ms; else { this.silentMs = 0; this.speechMs += ms; }
    const total = this.speech.length * ms;
    if (this.silentMs >= this.endSilenceMs || total >= this.maxMs) {
      const chunks = this.speech, speechMs = this.speechMs;
      this.reset();
      if (speechMs < this.minSpeechMs) { this.emit('speech-end', null); return; }
      const n = chunks.reduce((a, c) => a + c.length, 0), audio = new Float32Array(n);
      let o = 0; for (const c of chunks) { audio.set(c, o); o += c.length; }
      if (process.env.ALCOM_EAR_DUMP) fs.writeFileSync(path.join(process.env.ALCOM_EAR_DUMP, `utt-${Date.now()}.wav`), wav(audio));
      this.emit('speech-end', audio);
      this.emit('utterance', audio);
    }
  }

  // Speech -> text. prompt nudges whisper toward words it should expect (like "Alcom").
  // glance: only look at a short window. Enough to notice his name, about 18 times cheaper.
  async transcribe(audio, prompt = '', { glance = false } = {}) {
    if (!this.ready) throw new Error('speech recognition is not ready');
    const form = new FormData();
    form.append('file', new Blob([wav(audio)], { type: 'audio/wav' }), 'speech.wav');
    form.append('response_format', 'json');
    form.append('temperature', '0');
    if (prompt) form.append('prompt', prompt);
    if (this.easy) {
      // whisper always works on 30 seconds, mostly silence. audio_ctx (50 per second) tells it how much is real.
      form.append('audio_ctx', String(glance ? 256 : Math.min(1500, Math.max(768, Math.ceil(audio.length / RATE * 50) + 100))));
      if (glance) form.append('temperature_inc', '0');     // one try, no second guesses
    }
    const res = await fetch(this.base + '/inference', { method: 'POST', body: form, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error('whisper HTTP ' + res.status);
    const data = await res.json().catch(() => ({}));
    return clean(data.text || '');
  }
}

// whisper's habits: [BLANK_AUDIO], (music), stray "Thank you." on noise
function clean(t) {
  t = String(t).replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(thank you\.?|thanks for watching!?|you|bye\.?|\.+)$/i.test(t)) return '';
  return t;
}

// ---------- the wake word ----------
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// How whisper tends to spell each wake word when it mishears it.
const SOUNDS_LIKE = {
  captain: new Set(['captain', 'captin', 'capten', 'captan', 'kaptain', 'kapitan', 'capitan', 'captian', 'capn', 'capin', 'captains', 'captainn', 'kepten', 'capton', 'cabtain']),
  alcom: new Set(['alcom', 'alcomb', 'alcome', 'alcoms', 'alcomm', 'alkom', 'alcon', 'alkon', 'alcam', 'alkam', 'alcum', 'alkum', 'alcohm', 'alcolm', 'elcom', 'alcorn',
    'alcombe', 'allcom', 'olcom', 'malcolm', 'malcom', 'malcon', 'algum', 'algom', 'algam', 'alcorm', 'alecom', 'alkhum', 'allcome', 'alcalm', 'alcohn', 'alcoma', 'arcom', 'olcum', 'alkhom']),
};
const LEADS = new Set(['hey', 'hi', 'ok', 'okay', 'yo', 'oi', 'so', 'um', 'uh', 'hello']);
const cleanWord = w => String(w || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function sounds(w, word) {
  if (!w) return false;
  if (w === word || SOUNDS_LIKE[word]?.has(w)) return true;
  return w.length >= 4 && word.length >= 4 && lev(w, word) <= (word.length >= 6 ? 1 : 1);
}
// Returns the rest of the sentence after the wake word ("Captain, open YouTube" -> "open YouTube"),
// or null if he wasn't called. names: the wake word, or a list of them.
function wake(text, names = ['captain', 'alcom']) {
  const list = (Array.isArray(names) ? names : [names]).map(cleanWord).filter(Boolean);
  const rawWords = String(text || '').replace(/-/g, ' ').split(/\s+/)
    .filter(t => /[a-z0-9]/i.test(t));
  const words = rawWords.map(t => t.toLowerCase().replace(/'s\b/g, '').replace(/[^a-z0-9]/g, ''));
  let i = 0;
  while (i < words.length && i < 2 && LEADS.has(words[i])) i++;
  for (let k = i; k < Math.min(words.length, i + 1); k++) {     // the wake word has to come first
    const one = words[k], two = one + (words[k + 1] || '');
    for (const word of list) {
      let used = 0;
      if (sounds(one, word)) used = 1;
      else if (words[k + 1] && one.length <= 4 && sounds(two, word)) used = 2;
      if (used) return rawWords.slice(k + used).join(' ').replace(/^[\s,.!?;:-]+/, '').trim();
    }
  }
  return null;
}

// Same, but the wake word can be anywhere (used when his own voice may come first).
function wakeAnywhere(text, names) {
  const words = String(text || '').replace(/-/g, ' ').split(/\s+/).filter(t => /[a-z0-9]/i.test(t));
  for (let i = 0; i < words.length; i++) {
    const r = wake(words.slice(i).join(' '), names);
    if (r !== null) return r;
  }
  return null;
}

// Could this be his name? Generous on purpose: a wrong "maybe" only costs a proper second listen.
function maybeWake(text, names = ['captain', 'alcom']) {
  if (wake(text, names) !== null) return true;
  const w = String(text || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  for (let k = 0; k < Math.min(3, w.length); k++) {
    const one = w[k], two = one + (w[k + 1] || '');
    for (const name of names.map(cleanWord)) {
      const far = name.length >= 6 ? 3 : 2;
      if (one.length >= 4 && lev(one, name) <= far) return true;
      if (two.length >= 6 && lev(two, name) <= 3) return true;
    }
  }
  return false;
}

module.exports = { Ear, wake, wakeAnywhere, maybeWake, clean, MODELS, RATE };
