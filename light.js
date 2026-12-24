// Light mode: what the keeper decided (..\keeper\state.json), so this app makes room for a game.
// If the keeper isn't running, the file goes stale and everything here works as it always did.
const fs = require('fs');
const path = require('path');

const FILE = process.env.KEEPER_STATE || path.join(__dirname, '..', 'keeper', 'state.json');
const STALE_MS = 15000;
const NORMAL = { mode: 'normal', game: '', fps: 60, hideAlcom: false, ai: { gpu: true, model: '' } };

let now = NORMAL;
const listeners = [];

function read() {
  let next = NORMAL;
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (Date.now() - s.at < STALE_MS) next = { ...NORMAL, mode: s.mode, game: s.game, fps: s.fps, hideAlcom: s.hideAlcom, ai: s.ai };
  } catch (e) { if (e instanceof SyntaxError) return; }      // caught mid-swap: look again in a moment
  const before = now; now = next;
  if (JSON.stringify(before) !== JSON.stringify(next)) for (const f of listeners) f(next, before);
}

// Every request to Ollama goes through here. Returns the request to send, or null when the AI should rest.
function request(body) {
  if (now.ai.gpu) return now.mode === 'normal' ? body : { ...body, keep_alive: '5m' };
  if (!now.ai.model) return null;
  return { ...body, model: now.ai.model, keep_alive: '2m', options: { ...body.options, num_gpu: 0, num_thread: 3, num_ctx: 2048 } };
}

// With no model picked in the settings, "the first one installed" can be a coding model someone just downloaded.
function pickModel(names) {
  return names.find(n => /^llama3\.1/.test(n)) || names.find(n => !/cod(e|er)|repopilot|embed|:1b/i.test(n)) || names[0] || '';
}

module.exports = {
  start(ms = 2000) { read(); return setInterval(read, ms); },
  on(f) { listeners.push(f); },
  get now() { return now; },
  get resting() { return !now.ai.gpu && !now.ai.model; },
  request, pickModel, _read: read,
};
