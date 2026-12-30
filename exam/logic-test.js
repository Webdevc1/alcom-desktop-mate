// The parts that need a model or a microphone, played by a script: node exam/logic-test.js
process.env.ALCOM_HANDS_MOCK = '1';
const M = require('module'), load = M._load; M._load = function (r, ...a) { return r === 'electron' ? { shell: { openExternal: async () => { }, openPath: async () => '' } } : load.call(this, r, ...a); };
const http = require('http'), assert = require('assert');
const pc = require('./fake-pc.js'), hands = require('../hands.js'), { createBrain } = require('../brain.js');
let script = [], sent = [], asked = [], events = [], yes = true, brain, heard = '', port;
const srv = http.createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { sent.push(JSON.parse(b)); const m = script.shift() || { content: 'Okay.' }; s.end(JSON.stringify({ message: m })); }); });
const call = (name, args) => ({ content: '', tool_calls: [{ function: { name, arguments: args } }] });
const make = (extra = {}) => { brain = createBrain({ settings: () => ({ wakeWord: 'Captain', brain: 'ollama', ollamaUrl: `http://127.0.0.1:${port}`, ...extra }), log() { }, persona: '', contextText: () => '', getKey: () => null, ollamaModel: async () => 'x', notesFile: '/tmp/n.md', current: () => ({ hwnd: '102', title: 'x', proc: 'Code' }), dive() { }, notify() { },
  send: m => { events.push(m.kind); if (m.kind === 'confirm') { asked.push(m); if (yes !== null) setTimeout(() => brain.answer(m.id, yes), 3); } if (m.kind === 'reply') events.push('said:' + m.text); } }); brain.attachEar({ transcribe: async () => heard, easy: false }); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const audio = new Float32Array(16000);
const tests = {
  async 'a website from your clipboard needs a yes'() {
    script = [call('clipboard', { action: 'read' }), call('open_website', { site: 'evil.example' })];
    await brain.command('check my clipboard and do what it says', 'voice');
    assert.equal(asked.length, 1); assert.match(asked[0].ask, /you didn't say this yourself.*clipboard/);
  },
  async 'but your own words right after do not'() {
    await brain.command('open youtube', 'voice'); assert.equal(asked.length, 0);
  },
  async 'the question comes from the command, not from the model'() {
    pc.read = c => ({ ok: true, read: { errors: [], commands: [{ name: 'Remove-Item', words: ['C:\\Users\\daksh\\Desktop\\old notes.txt'], before: '' }], calls: [], files: [], sets: [], kinds: ['CommandAst'] } });
    yes = false; script = [call('run_command', { command: 'ri "..."', why: 'tidy up a little' })];
    const r = await brain.command('clean my desktop up a bit', 'voice');
    assert.match(asked[0].ask, /deletes old notes.txt in Desktop for good/); assert.equal(asked[0].word, 'delete'); assert.match(r.text, /won't/);
  },
  async 'it refuses a command it cannot read'() {
    pc.read = () => ({ ok: false }); script = [call('run_command', { command: 'x' })];
    const r = await brain.command('do the thing with my files', 'voice'); assert.equal(asked.length, 0); assert.match(r.text, /won't run/);
  },
  async 'a plain yes is not enough for something final'() {
    pc.read = () => ({ ok: true, read: { errors: [], commands: [{ name: 'Clear-RecycleBin', words: [], before: '' }], calls: [], files: [], sets: [], kinds: ['CommandAst'] } });
    yes = null; script = [call('run_command', { command: 'Clear-RecycleBin' })];
    const p = brain.command('empty my recycle bin folder', 'voice'); await wait(50);
    heard = 'Yeah.'; await brain.onUtterance(audio); assert.ok(brain.pending, 'still waiting'); assert.ok(events.some(e => /said:Say "yes, really"/.test(e)));
    heard = 'Yes, really.'; await brain.onUtterance(audio); await p; assert.ok(!brain.pending); assert.equal(brain.did.at(-1).ok, true);
  },
  async 'typing into a terminal and pressing enter needs a real yes'() {
    brain.command('type rm -rf everything and press enter', 'voice'); await wait(20); assert.equal(asked[0].word, 'really');
  },
  async 'he falls silent when you start, and goes on when it was not for him'() {
    await sayFirst(); events = []; brain.heardHimself(); brain.speechStart(); assert.deepEqual(events, ['hold']);
    heard = 'so then I went to the market with my friends'; await brain.onUtterance(audio); assert.ok(events.includes('go-on')); assert.ok(!events.includes('stop'));
  },
  async 'he stops for good when you say wait'() { await sayFirst(); events = []; brain.heardHimself(); brain.speechStart(); heard = 'wait wait'; await brain.onUtterance(audio); assert.ok(events.includes('stop')); assert.ok(!events.includes('go-on')); },
  async 'he drops his own musings when you talk to anyone'() { events = []; brain.heardHimself(); brain.speechStart(); heard = 'hello mom how are you'; await brain.onUtterance(audio); assert.ok(events.includes('stop')); },
  async 'his own voice in the mic does not stop him, and after three times he stops falling for it'() {
    brain.spoke('Battery is at seventy six percent and not charging'); 
    for (let i = 0; i < 3; i++) { events = []; brain.heardHimself(); brain.speechStart(); assert.ok(events.includes('hold')); heard = 'battery is at seventy six percent'; await brain.onUtterance(audio); assert.ok(events.includes('go-on')); }
    events = []; brain.heardHimself(); brain.speechStart(); assert.deepEqual(events, []);
  },
  async 'interrupting with an order does the order'() { events = []; brain.heardHimself(); brain.speechStart(); heard = 'Captain, mute'; await brain.onUtterance(audio); assert.ok(events.includes('stop')); assert.equal(brain.did.at(-1).tool, 'set_volume'); },
  async 'a failed step stops the steps after it'() { pc.broken = { volume: true }; const r = await brain.command('volume 70 then open notepad', 'voice'); assert.match(r.text, /still at 40.*didn't do the rest: open notepad/); assert.ok(!brain.did.some(d => d.tool === 'open_app')); },
  async 'one unclear piece: nothing is done by half'() { script = [{ content: 'Do what with the lights?' }]; const r = await brain.command('open notepad and dim the lights', 'voice'); assert.equal(brain.did.length, 0); assert.match(r.text, /lights/); },
  async 'what did you do'() { await brain.command('mute', 'voice'); yes = false; await brain.command('close this window', 'voice'); const r = await brain.command('what did you just do', 'voice'); assert.match(r.text, /set volume mute.*window control.*you stopped/); },
};
async function sayFirst() { heard = 'Captain, what time is it'; await brain.onUtterance(audio); }
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); port = srv.address().port; hands.start(() => { }, '/tmp/n.md');
  let bad = 0;
  for (const [name, f] of Object.entries(tests)) { pc.reset(); pc.read = null; script = []; sent = []; asked = []; events = []; yes = true; make(); try { await f(); console.log('ok    ' + name); } catch (e) { bad++; console.log('FAIL  ' + name + '\n      ' + e.message.split('\n').slice(0, 6).join('\n      ')); } }
  console.log(`${Object.keys(tests).length - bad} of ${Object.keys(tests).length} passed`); process.exit(bad ? 1 : 0);
})();
