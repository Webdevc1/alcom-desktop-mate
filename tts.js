// Alcom's voice: Kokoro-82M (Apache-2.0) running locally on the CPU with onnxruntime.
// Text normalisation and phoneme clean-up follow kokoro-js (Apache-2.0).
const path = require('path');
const fs = require('fs');

const DIR = path.join(__dirname, 'models', 'voice');
const MODEL = path.join(DIR, 'kokoro-v1.0.int8.onnx');
const MODEL_URL = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx';

const VOICES = {
  bm_george: 'George (British, deep)',
  bm_lewis: 'Lewis (British, gravelly)',
  bm_fable: 'Fable (British, storyteller)',
  bm_daniel: 'Daniel (British, calm)',
  am_fenrir: 'Fenrir (American, rough)',
  am_michael: 'Michael (American, warm)',
  am_onyx: 'Onyx (American, low)',
  am_puck: 'Puck (American, lively)',
  am_echo: 'Echo (American)',
  am_eric: 'Eric (American)',
  am_liam: 'Liam (American)',
  am_adam: 'Adam (American)',
};

let ort = null, phonemize = null, session = null, vocab = null, loading = null;
const voiceCache = new Map();

function status() {
  return { ready: !!session, hasModel: fs.existsSync(MODEL), voices: VOICES };
}

async function download(onProgress) {
  fs.mkdirSync(DIR, { recursive: true });
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const total = +res.headers.get('content-length') || 92361271;
  const tmp = MODEL + '.part';
  const out = fs.createWriteStream(tmp);
  let got = 0;
  for await (const chunk of res.body) {
    out.write(chunk); got += chunk.length;
    onProgress && onProgress(got / total);
  }
  await new Promise((r, j) => out.end(e => (e ? j(e) : r())));
  fs.renameSync(tmp, MODEL);
}

async function init(onProgress) {
  if (session) return;
  if (loading) return loading;
  loading = (async () => {
    if (!fs.existsSync(MODEL)) await download(onProgress);
    ort = require('onnxruntime-node');
    ({ phonemize } = require('phonemizer'));
    vocab = JSON.parse(fs.readFileSync(path.join(DIR, 'vocab.json'), 'utf8'));
    session = await ort.InferenceSession.create(MODEL, { executionProviders: ['cpu'], graphOptimizationLevel: 'all' });
  })();
  try { await loading; } finally { loading = null; }
}

function voiceData(name) {
  if (!VOICES[name]) name = 'bm_george';
  if (!voiceCache.has(name)) {
    const b = fs.readFileSync(path.join(DIR, 'voices', name + '.bin'));
    voiceCache.set(name, new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4));
  }
  return voiceCache.get(name);
}

// ---------- text -> phonemes (after kokoro-js) ----------
function splitNum(e) {
  if (e.includes('.')) return e;
  if (e.includes(':')) { const [a, t] = e.split(':').map(Number); return t === 0 ? `${a} o'clock` : t < 10 ? `${a} oh ${t}` : `${a} ${t}`; }
  const a = parseInt(e.slice(0, 4), 10);
  if (a < 1100 || a % 1000 < 10) return e;
  const t = e.slice(0, 2), r = parseInt(e.slice(2, 4), 10), n = e.endsWith('s') ? 's' : '';
  if (a % 1000 >= 100 && a % 1000 <= 999) { if (r === 0) return `${t} hundred${n}`; if (r < 10) return `${t} oh ${r}${n}`; }
  return `${t} ${r}${n}`;
}
function money(e) {
  const a = e[0] === '$' ? 'dollar' : 'pound';
  if (isNaN(Number(e.slice(1)))) return `${e.slice(1)} ${a}s`;
  if (!e.includes('.')) return `${e.slice(1)} ${a}${e.slice(1) === '1' ? '' : 's'}`;
  const [t, r] = e.slice(1).split('.'), n = parseInt(r.padEnd(2, '0'), 10);
  return `${t} ${a}${t === '1' ? '' : 's'} and ${n} ${e[0] === '$' ? (n === 1 ? 'cent' : 'cents') : (n === 1 ? 'penny' : 'pence')}`;
}
const point = e => { const [a, t] = e.split('.'); return `${a} point ${t.split('').join(' ')}`; };
const PUNCT = ';:,.!?¡¿—…"«»“”(){}[]';
const PUNCT_RE = new RegExp(`(\\s*[${PUNCT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}]+\\s*)+`, 'g');

function normalize(e) {
  return e.replace(/[‘’]/g, "'").replace(/«/g, '“').replace(/»/g, '”').replace(/[“”]/g, '"')
    .replace(/\(/g, '«').replace(/\)/g, '»').replace(/[^\S \n]/g, ' ').replace(/  +/, ' ')
    .replace(/(?<=\n) +(?=\n)/g, '').replace(/\bD[Rr]\.(?= [A-Z])/g, 'Doctor')
    .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, 'Mister').replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, 'Miss')
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, 'Mrs').replace(/\betc\.(?! [A-Z])/gi, 'etc')
    .replace(/\b(y)eah?\b/gi, "$1e'a")
    .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, splitNum)
    .replace(/(?<=\d),(?=\d)/g, '')
    .replace(/[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi, money)
    .replace(/\d*\.\d+/g, point).replace(/(?<=\d)-(?=\d)/g, ' to ').replace(/(?<=\d)S/g, ' S')
    .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S").replace(/(?<=X')S\b/g, 's')
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, m => m.replace(/\./g, '-'))
    .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, '-').trim();
}

async function toPhonemes(text, british) {
  text = normalize(text);
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(PUNCT_RE)) {
    if (last < m.index) parts.push({ p: false, t: text.slice(last, m.index) });
    if (m[0].length) parts.push({ p: true, t: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ p: false, t: text.slice(last) });
  const lang = british ? 'en' : 'en-us';
  const out = (await Promise.all(parts.map(async ({ p, t }) => (p ? t : (await phonemize(t, lang)).join(' '))))).join('');
  let ph = out.replace(/ʲ/g, 'j').replace(/r/g, 'ɹ').replace(/x/g, 'k').replace(/ɬ/g, 'l')
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ').replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z');
  if (!british) ph = ph.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di');
  return ph.trim();
}

// Split into sentences, then pack them so no piece goes past the model's 510 tokens.
function chunks(text) {
  const sentences = text.replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]+["')\]]*|[^.!?…]+$/g) || [text];
  const out = []; let cur = '';
  for (const s of sentences.map(x => x.trim()).filter(Boolean)) {
    if ((cur + ' ' + s).length > 220 && cur) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
  }
  if (cur) out.push(cur);
  return out;
}

// Returns a Float32Array of 24 kHz mono audio for one piece of text.
async function synthOne(text, voice, speed) {
  await init();
  const ph = await toPhonemes(text, voice.startsWith('b'));
  let ids = [...ph].map(c => vocab[c]).filter(v => v !== undefined);
  if (!ids.length) return new Float32Array(0);
  if (ids.length > 510) ids = ids.slice(0, 510);
  const v = voiceData(voice);
  const off = 256 * Math.min(ids.length, 509);
  const feeds = {
    tokens: new ort.Tensor('int64', BigInt64Array.from([0, ...ids, 0].map(BigInt)), [1, ids.length + 2]),
    style: new ort.Tensor('float32', v.slice(off, off + 256), [1, 256]),
    speed: new ort.Tensor('float32', Float32Array.from([speed]), [1]),
  };
  const { audio } = await session.run(feeds);
  return audio.data;
}

module.exports = { init, status, chunks, synthOne, VOICES, SAMPLE_RATE: 24000 };
