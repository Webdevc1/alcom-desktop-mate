// Alcom as an assistant: hears "Alcom, ...", works out what you want, does it, and
// asks "you sure?" before anything risky. Typed chat goes through the same path.

const hands = require('./hands.js');
const { wake, wakeAnywhere, maybeWake } = require('./ear.js');
const light = require('./light.js');

const CONFIRM_MS = 25000, AWAKE_MS = 8000;
const pickOne = a => a[Math.floor(Math.random() * a.length)];

// ---------- quick commands that don't need the language model ----------
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, sixty: 60, half: 0.5 };
const toNum = s => { s = String(s || '').trim().toLowerCase(); return NUM[s] ?? parseFloat(s); };
function tidy(text) {
  return String(text || '').toLowerCase().replace(/[.!?,]+$/g, '').replace(/[“”"]/g, '').replace(/\s+/g, ' ').trim()
    .replace(/^(please |can you |could you |would you |will you |hey |yo |okay |ok |um |uh |gonna |go ahead and |i want you to |i need you to )+/g, '')
    .replace(/[,.!?]*( please| for me| now| real quick| quickly| okay| ok| thanks| thank you| man| bro| dude)+$/g, '').replace(/[.!?,]+$/g, '').trim();
}
// words whisper often writes instead of "pause" / "unpause"
function fixHearing(t) {
  return t.replace(/\b(un ?post|un ?pose|un ?paws|un ?pours|un ?pods|un ?pots|on (pause|pods|pots|paws|post|pose)|an (pause|pods|paws)|un pause|unpaws|unpost)\b/g, 'unpause')
    .replace(/^(post|pose|paws|pours|pause's|paul's|pawn|porsche)\b/, 'pause')
    .replace(/\b(post|pose|paws) (the |my )?(music|song|video|track|it|spotify|youtube)\b/g, 'pause $2$3').replace(/\s+/g, ' ');
}
// Near misses of "pause" / "unpause" right before a music word ("unpods the music", "pods it").
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const NOT_PAUSE = new Set(['play', 'plays', 'put', 'pick', 'push', 'pull', 'pump', 'pipe', 'pin', 'please', 'paste', 'post it', 'print', 'press', 'pass']);
function nearMiss(t) {
  const w = t.split(' '), first = w[0] || '', next = w.slice(1).join(' ');
  if (!/^(the |my )?(music|song|video|track|it|this|spotify|youtube( music)?)\b/.test(next) && w.length > 1) return t;
  if (/^(un|on|an|in)p/.test(first) && first !== 'unpause' && lev(first, 'unpause') <= 3) return ['unpause', ...w.slice(1)].join(' ');
  if (/^p/.test(first) && first !== 'pause' && !NOT_PAUSE.has(first) && /[sztd]$/.test(first) && lev(first, 'pause') <= 3) return ['pause', ...w.slice(1)].join(' ');
  return t;
}
function quick(text) {
  const t = nearMiss(fixHearing(tidy(text)));
  let m;
  if (/^(stop|stop talking|shut up|be quiet|quiet|never ?mind|cancel|forget it|nothing)$/.test(t)) return { stop: true };
  if (/^(what('s| is) the time|what time is it|time)( now)?$/.test(t)) return { tool: 'system_info', args: { what: 'time' } };
  if (/^(what('s| is) (the )?(date|day)( today)?|what day is it|today's date)$/.test(t)) return { tool: 'system_info', args: { what: 'date' } };
  if (/^(how much )?battery( left| level| status)?$|^how('s| is) (the |my )?battery/.test(t)) return { tool: 'system_info', args: { what: 'battery' } };
  // music: "unpause", "go to the YouTube Music tab and play the music", "pause spotify"
  const player = (t.match(/\b(youtube music|yt music|spotify|youtube|apple music|vlc)\b/) || [])[1]?.replace('yt music', 'youtube music') || '';
  const musicy = /\b(music|song|songs|track|video|it|this|that|playback|playing|youtube music|yt music|spotify|youtube)\b/.test(t);
  if (/^(unpause|resume|continue|play|start)( (the )?(music|song|video|track|it|this|that|spotify|youtube|youtube music|playing))?$/.test(t) || (/\b(unpause|resume|un-pause|continue playing|start playing|play (the |my )?(music|song)|turn (the )?music (back )?on)\b/.test(t) && musicy))
    return { tool: 'media_control', args: { action: 'play', app: player } };
  if (/^(pause|stop)( (the )?(music|song|video|track|it|this|that|spotify|youtube|youtube music|playing))?$/.test(t) || (/\b(pause|stop the music|stop playing|turn (the )?music off)\b/.test(t) && musicy))
    return { tool: 'media_control', args: { action: 'pause', app: player } };
  if (/^what('s| is) (playing|this song|the song|on)( right now| now)?$|^what song is (this|playing)$/.test(t)) return { tool: 'media_control', args: { action: 'status' } };
  let mt;
  if ((mt = t.match(/^(?:go to|switch to|open|bring up) (?:the |my )?(.+?) tab(?: (?:in|on) (?:my |the )?(?:chrome|browser|edge))?$/))) return { tool: 'switch_browser_tab', args: { name: mt[1] } };
  if (/^(next|skip)( (the )?(song|track|video|one|this))?$|^skip (this|it)$|^play the next (song|one|track)$/.test(t)) return { tool: 'media_control', args: { action: 'next' } };
  if (/^(previous|last|go back)( (song|track|video|one))?$|^play the (previous|last) (song|one|track)$/.test(t)) return { tool: 'media_control', args: { action: 'previous' } };
  if ((m = t.match(/^(?:set |turn |put )?(?:the )?(?:volume|sound)(?: to| at)? (\d{1,3})(?: ?%| percent)?$/))) return { tool: 'set_volume', args: { action: 'set', level: +m[1] } };
  if (/^(turn (it|the volume|the sound|the music) up|volume up|louder|increase (the )?volume)$/.test(t)) return { tool: 'set_volume', args: { action: 'up' } };
  if (/^(turn (it|the volume|the sound|the music) down|volume down|quieter|lower (the )?volume|decrease (the )?volume)$/.test(t)) return { tool: 'set_volume', args: { action: 'down' } };
  if (/^mute( (it|the sound|the volume|the pc|everything))?$/.test(t)) return { tool: 'set_volume', args: { action: 'mute' } };
  if (/^unmute( (it|the sound|the volume|the pc))?$/.test(t)) return { tool: 'set_volume', args: { action: 'unmute' } };
  if ((m = t.match(/^(?:set |turn |put )?(?:the )?(?:screen )?brightness(?: to| at)? (\d{1,3})(?: ?%| percent)?$/))) return { tool: 'set_brightness', args: { level: +m[1] } };
  if (/^lock( (the|my))? (pc|computer|screen|laptop)$|^lock it$/.test(t)) return { tool: 'power', args: { action: 'lock' } };
  if (/^cancel (the )?(shutdown|restart)$/.test(t)) return { tool: 'power', args: { action: 'cancel' } };
  if (/^(shut ?down|turn off)( (the|my))? (pc|computer|laptop)$/.test(t)) return { tool: 'power', args: { action: 'shutdown' } };
  if (/^restart( (the|my))? (pc|computer|laptop)$/.test(t)) return { tool: 'power', args: { action: 'restart' } };
  if (/^(show (me )?(the )?desktop|minimi[sz]e (all|everything)( windows)?)$/.test(t)) return { tool: 'window_control', args: { action: 'show_desktop' } };
  if ((m = t.match(/^(minimi[sz]e|maximi[sz]e|close)( this| it| the current)?( window| app| tab)?$/))) return { tool: 'window_control', args: { action: /^mini/.test(m[1]) ? 'minimize' : /^maxi/.test(m[1]) ? 'maximize' : 'close', target: 'current' } };
  if ((m = t.match(/^(?:switch to|go to|focus|bring up) (.+?)(?: window)?$/)) && !/\.(com|org|in|io|dev)\b/.test(m[1])) return { tool: 'window_control', args: { action: 'focus', target: m[1] }, softApp: m[1] };
  if ((m = t.match(/^(?:set )?(?:a )?timer (?:for )?(\w+(?: five)?|\d+(?:\.\d+)?) (second|sec|minute|min|hour)s?(?: (?:for|to) (.+))?$/))) {
    const n = toNum(m[1]); if (n > 0) return { tool: 'set_timer', args: { in_minutes: m[2].startsWith('s') ? n / 60 : m[2].startsWith('h') ? n * 60 : n, label: m[3] || '' } };
  }
  if ((m = t.match(/^remind me (?:in|after) (\w+|\d+) (minute|min|hour|second)s? (?:to |that |about )?(.+)$/))) {
    const n = toNum(m[1]); if (n > 0) return { tool: 'set_timer', args: { in_minutes: m[2].startsWith('h') ? n * 60 : m[2].startsWith('s') ? n / 60 : n, label: m[3] } };
  }
  if ((m = t.match(/^(?:start|begin) (?:a |my )?(?:focus )?(?:dive|session|focus session)(?: for (\d+) minutes?)?$/))) return { tool: 'focus_session', args: { action: 'start', minutes: m[1] ? +m[1] : undefined } };
  if (/^(stop|end|quit) (the |my )?(dive|focus session|session)$/.test(t)) return { tool: 'focus_session', args: { action: 'stop' } };
  if ((m = t.match(/^(?:play|search(?: for)?|look up|find) (.+) on youtube$/))) return { tool: 'search_web', args: { query: m[1], where: 'youtube' } };
  if ((m = t.match(/^(?:search|google|look up|search for)(?: for)? (.+?)(?: on (google|github|wikipedia|amazon|reddit|stack ?overflow))?$/))) return { tool: 'search_web', args: { query: m[1], where: (m[2] || 'google').replace(' ', '') } };
  if ((m = t.match(/^(?:open|launch|start|run|fire up|pull up|bring up|go to) (?:up )?(.+)$/))) return { open: m[1].replace(/^the /, '').replace(/ (app|application|please)$/, '') };
  if ((m = t.match(/^(?:take a note|note down|write down|make a note)(?: that)?:? (.+)$/))) return { tool: 'save_note', args: { text: m[1] } };
  return null;
}

// ---------- what he says after doing it ----------
function cannedReply(name, args, r) {
  if (!r.ok) return null;
  switch (name) {
    case 'open_app': return pickOne([`Opening ${r.name || args.name}.`, `Here's ${r.name || args.name}.`, `Alright, ${r.name || args.name}.`]);
    case 'open_website': { let h = ''; try { h = new URL(r.result.replace(/^opened /, '')).hostname.replace(/^www\./, ''); } catch { } return h ? `Opening ${h}.` : 'On it.'; }
    case 'search_web': return args.where === 'youtube' ? `Here's YouTube for ${args.query}.` : `Searching for ${args.query}.`;
    case 'run_launcher_script': return `Running ${String(r.result).match(/"(.+?)"/)?.[1] || args.name}.`;
    case 'media_control': {
      if (args.action === 'status') return r.say || null;
      const what = r.what ? `, ${r.what}` : '';
      return { play: `Playing${what}.`, pause: 'Paused.', play_pause: pickOne(['Done.', 'Got it.']), next: `Skipped${what ? ` to ${r.what}` : ''}.`.replace('Skipped to ,', 'Skipped to'), previous: 'Going back.', stop: 'Stopped.' }[args.action] || 'Done.';
    }
    case 'switch_browser_tab': return `Switched to ${args.name}.`;
    case 'set_volume': return args.action === 'mute' ? 'Muted.' : args.action === 'unmute' ? 'Sound\'s back.' : `Volume's at ${String(r.result).match(/\d+/)?.[0] || '?'}.`;
    case 'set_brightness': return `Brightness at ${Math.round(+args.level)}.`;
    case 'window_control': return { minimize: 'Minimized.', maximize: 'Maximized.', restore: 'There.', focus: 'Switched.', close: 'Closed it.', show_desktop: 'There\'s your desktop.', bring_back_all: 'Windows are back.' }[args.action] || 'Done.';
    case 'type_text': return 'Typed it.';
    case 'clipboard': return args.action === 'write' ? 'Copied.' : null;
    case 'set_timer': case 'cancel_timers': return r.say || 'Done.';
    case 'system_info': {
      if (args.what === 'time') return `It's ${r.result.replace(/^time: /, '')}.`;
      if (args.what === 'date') return `It's ${r.result.replace(/^date: /, '')}.`;
      if (args.what === 'battery') return /no battery/.test(r.result) ? 'I can\'t find a battery on this thing.' : `Battery's at ${r.result.replace(/^battery /, '').replace('%', ' percent')}.`;
      return null;
    }
    case 'power': return { lock: 'Locking it.', sleep: 'Night night.', restart: 'Restarting in ten seconds. Say cancel the shutdown if you change your mind.', shutdown: 'Shutting down in ten seconds. Say cancel the shutdown if you change your mind.', sign_out: 'Signing you out.', cancel: 'Cancelled it.' }[args.action];
    case 'open_folder': return 'Here you go.';
    case 'open_file': return 'Opening it.';
    case 'save_note': return pickOne(['Noted.', 'Wrote it down.', 'Got it, saved.']);
    case 'focus_session': return null;      // the dive itself says something
    default: return null;
  }
}
// tools whose output he has to read and explain
const NEEDS_WORDS = new Set(['find_files', 'run_command', 'clipboard_read', 'system_info_all']);

// Small local models call a tool for everything once they have tools, so plain questions and
// chit-chat go to the model without them.
const ACTION = /\b(open|close|launch|start|stop|play|pause|resume|skip|set|turn|search|google|look up|run|show|hide|find|type|copy|paste|clipboard|mute|unmute|volume|brightness|lock|shut ?down|restart|reboot|sleep|sign out|install|uninstall|kill|delete|remove|create|make a (folder|file|note)|move|rename|minimi[sz]e|maximi[sz]e|switch|focus|remind|timer|note|download|check (my|the)|battery|cpu|gpu|ram|memory|disk|storage|space left|wifi|network|ip address|bluetooth|screenshot|folder|file|launcher|script|session|dive|version|installed|running|process|uptime|on my (pc|computer|laptop)|my (pc|computer|laptop))\b/i;
function looksLikeChat(text) {
  const t = tidy(text);
  if (ACTION.test(t)) return false;
  return /^(what|why|how|who|when|where|which|is|are|do|does|did|can you explain|explain|tell me|teach|help me understand|should|would|could|i think|i feel|i am|i'm|hey|hi|hello|yo|thanks|thank you|lol|haha|good|nice|cool|ok|okay)\b/.test(t) || t.split(' ').length > 25;
}

// What whisper should expect to hear: his name and the usual commands (a hint, not a filter).
function commandPrompt(Name, awake) {
  return `${awake ? '' : `Hey ${Name}. `}${Name}, pause the music. ${Name}, unpause the music. Resume. Next song. Previous song. Volume up. Volume down. Mute. ` +
    `Open YouTube. Open Chrome. Open VS Code. Switch to Discord. Close this window. What time is it? Set a timer for ten minutes. Yes. No.`;
}

// ---------- yes / no ----------
function yesNo(text) {
  const t = tidy(text).replace(/^alcom,? ?/, '');
  if (/^(yes|yeah|yea|yep|yup|ya|sure|do it|go ahead|go for it|confirm|confirmed|okay|ok|affirmative|please do|absolutely|of course|correct|right|definitely|let's go|yes please)\b/.test(t)) return true;
  if (/^(no|nope|nah|don'?t|do not|cancel|stop|never ?mind|wait|abort|negative|hold on|not now)\b/.test(t)) return false;
  return null;
}

function createBrain(o) {
  // o: { settings(), send(kind, payload), log(), persona, contextText(), current(), getKey(), ollamaModel(), notesFile, dive(action, minutes), notify(title, body) }
  const turns = [];
  let pending = null, awakeUntil = 0, busy = false, ear = null, noTools = false, echoAt = 0;
  const spoken = [];      // what he said lately, so he doesn't answer his own voice
  const words = t => String(t || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2);
  function isMyOwnVoice(t) {
    const w = words(t); if (!w.length) return false;
    return spoken.some(s => Date.now() - s.at < 30000 && w.filter(x => s.words.has(x)).length / w.length >= 0.6);
  }
  const say = (text, extra = {}) => o.send({ kind: 'reply', text, ...extra });

  // ---------- timers ----------
  const timers = [];
  const timerApi = {
    add({ in_minutes, at_time, label = '' }) {
      let ms;
      if (at_time && /^\d{1,2}:\d{2}$/.test(String(at_time).trim())) {
        const [h, mi] = String(at_time).trim().split(':').map(Number);
        const d = new Date(); d.setHours(h, mi, 0, 0); if (d <= new Date()) d.setDate(d.getDate() + 1);
        ms = d - new Date();
      } else ms = (+in_minutes || 0) * 60000;
      if (!(ms > 0) || ms > 7 * 24 * 3600e3) return { ok: false, result: 'need a time for the timer' };
      const id = Math.random().toString(36).slice(2);
      const at = Date.now() + ms;
      const t = setTimeout(() => {
        const i = timers.findIndex(x => x.id === id); if (i >= 0) timers.splice(i, 1);
        const text = label ? `Hey, reminder: ${label}.` : 'Hey, your timer\'s done.';
        o.notify('Alcom', text);
        say(text, { chime: true, expr: 'happy' });
      }, ms);
      timers.push({ id, at, label, t });
      const human = ms < 60000 ? `${Math.round(ms / 1000)} seconds` : ms < 3600e3 ? `${Math.round(ms / 60000)} minute${Math.round(ms / 60000) === 1 ? '' : 's'}`
        : at_time ? `${new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : `${+(ms / 3600e3).toFixed(1)} hours`;
      return { ok: true, result: `timer set for ${human}${label ? ` (${label})` : ''}`, say: at_time ? `Okay, I'll remind you at ${human}.` : label ? `Okay, I'll remind you in ${human}.` : `Timer set, ${human}.` };
    },
    clear() { const n = timers.length; for (const x of timers) clearTimeout(x.t); timers.length = 0; return { ok: true, result: `cancelled ${n} timer(s)`, say: n ? 'Cancelled your timers.' : 'You had no timers.' }; },
    list() { return timers.map(x => `${x.label || 'timer'} at ${new Date(x.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`); },
  };
  const ctx = () => ({ current: o.current(), timers: timerApi, dive: o.dive, notesFile: o.notesFile });

  // ---------- "you sure?" ----------
  // ---------- turn the music down while he listens ----------
  let duck = null;
  async function duckOn() {
    if (o.settings().duckMusic === false) return;
    if (duck) { clearTimeout(duck.safety); duck.safety = setTimeout(duckOff, 30000); return; }
    duck = { level: null, touched: false, safety: setTimeout(duckOff, 30000) };    // never leave it down for long
    const r = await hands.volumeGet();
    if (!duck) return;
    if (!r.ok || r.muted || !(r.level > 8)) { clearTimeout(duck.safety); duck = null; return; }
    duck.level = r.level;
    await hands.volumeSet(Math.max(3, r.level * 0.25));
    o.log(`turned the volume down from ${r.level}% while listening`);
  }
  async function duckOff() {
    const d = duck; duck = null;
    if (!d) return;
    clearTimeout(d.safety);
    if (d.level === null || d.touched) return;       // you changed the volume yourself: leave it
    await hands.volumeSet(d.level);
    o.log(`put the volume back to ${d.level}%`);
  }

  function confirm(q, source) {
    duckOn();
    return new Promise(resolve => {
      if (pending) { pending.resolve(false); }
      const id = Math.random().toString(36).slice(2);
      const done = async yes => { if (!pending || pending.id !== id) return; clearTimeout(pending.timer); pending = null; o.send({ kind: 'confirm-done', id, yes }); await duckOff(); resolve(yes); };
      pending = { id, resolve: done, timer: setTimeout(() => { done(false); say('Okay, I\'ll leave it.'); }, CONFIRM_MS), source };
      o.send({ kind: 'confirm', id, ask: q.ask, detail: q.detail || '', source });
    });
  }
  function answer(id, yes) { if (pending && (!id || pending.id === id)) pending.resolve(!!yes); }

  // One tool, with the "you sure?" step when it's risky.
  async function runTool(name, args, source) {
    if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = {}; } }
    args = args || {};
    o.log(`tool ${name} ${JSON.stringify(args).slice(0, 300)}`);
    const tool = hands.TOOLS.find(t => t.function.name === name);
    if (!tool) return { ok: false, result: `there is no tool called ${name}` };
    for (const [k, spec] of Object.entries(tool.function.parameters.properties || {})) {
      if (!spec.enum || args[k] === undefined || args[k] === '') continue;
      let v = String(args[k]).toLowerCase().trim();
      if (!spec.enum.includes(v)) v = fixHearing(v).replace(/^unpause$|^resume$|^continue$|^start$/, 'play').replace(/^pause.*/, 'pause').replace(/^skip$/, 'next').replace(/^back$|^prev$/, 'previous');
      if (!spec.enum.includes(v)) return { ok: false, result: `"${args[k]}" is not a valid ${k} for ${name}; use one of: ${spec.enum.join(', ')}` };
      args = { ...args, [k]: v };
    }
    if (hands.needsConfirm(name, args)) {
      let resolved = {};
      if (name === 'window_control') {
        const w = await hands.findWindow(args.target, o.current());
        if (!w) return { ok: false, result: `couldn't find a window for "${args.target || 'current'}"` };
        args = { ...args, _window: w }; resolved = w;
      }
      const yes = await confirm(hands.confirmText(name, args, resolved), source);
      if (!yes) return { ok: false, declined: true, result: 'he said no, so it was NOT done' };
    }
    if (name === 'set_volume' && duck) duck.touched = true;
    const r = await hands.exec(name, args, ctx());
    r._args = args;
    o.log(`  -> ${r.ok ? 'ok' : 'failed'}: ${String(r.result).slice(0, 200)}`);
    return r;
  }

  // ---------- the language model, with tools ----------
  function systemPrompt() {
    const scripts = hands.launcherScripts().map(s => s.name);
    const tl = timerApi.list();
    return o.persona + `

You are also his assistant: you can actually control his Windows PC with the tools you have.
- He calls you "${o.settings().wakeWord || 'Captain'}" or "Alcom" to give you orders; both names are you.
- When he asks you to do something on the PC, call the right tool. Don't just say how to do it.
- Only say you did something if the tool result says it worked. If a tool failed or he said no, say so plainly.
- His words come from speech recognition, which sometimes garbles them ("unpods", "post the music"). If the request is unclear or could mean opposite things, do NOT guess and do NOT call a tool: ask one short question, like "Pause or play?" or "Which app?".
- If he asks for something your tools can't do, use run_command with a PowerShell command, if that's safe and sensible.
- Risky things (run_command, shutting down, restarting, closing windows) make the app ask him "you sure?" first. Just call the tool.
- Your reply is spoken out loud: 1-2 short, casual sentences. No lists, no markdown, no emojis, unless he asks for detail or code.
- If he just asks a question or chats, answer normally without tools.
${scripts.length ? `His Quick Launcher scripts: ${scripts.join(', ')}.` : ''}${tl.length ? `\nTimers running: ${tl.join('; ')}.` : ''}

Right now:
${o.contextText()}`;
  }

  async function ollamaCall(messages, useTools) {
    const s = o.settings();
    if (light.resting) return { error: 'resting' };
    if (!light.now.ai.gpu) useTools = false;       // the small model chats fine but is not trusted with your PC
    const model = await o.ollamaModel();
    if (!model) return { error: 'ollama-down' };
    const res = await fetch(s.ollamaUrl.replace(/\/$/, '') + '/api/chat', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(light.request({ model, stream: false, keep_alive: '30m', options: { temperature: 0.3, num_predict: 400 }, messages, ...(useTools ? { tools: hands.TOOLS } : {}) })),
      signal: AbortSignal.timeout(120000),
    }).catch(e => ({ ok: false, status: 0, _err: e }));
    if (res._err) return { error: /ECONNREFUSED|fetch failed/i.test(res._err.message + (res._err.cause?.code || '')) ? 'ollama-down' : 'network', message: res._err.message };
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (useTools && /does not support tools/i.test(data.error || '')) { noTools = true; return ollamaCall(messages, false); }
      return { error: 'api', message: data.error || `HTTP ${res.status}` };
    }
    const msg = data.message || {};
    let calls = (msg.tool_calls || []).map((c, i) => ({ id: 'c' + i, name: c.function?.name, args: c.function?.arguments }));
    let text = (msg.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    // small models sometimes write the call as text instead
    if (!calls.length && useTools && /^\s*[{[]/.test(text)) {
      try {
        let j = JSON.parse(text.replace(/^```(json)?|```$/g, '').trim()); if (!Array.isArray(j)) j = [j];
        const c = j.filter(x => x && x.name && hands.TOOLS.some(t => t.function.name === x.name)).map((x, i) => ({ id: 'c' + i, name: x.name, args: x.parameters || x.arguments || {} }));
        if (c.length) { calls = c; text = ''; msg.content = ''; msg.tool_calls = c.map(x => ({ function: { name: x.name, arguments: x.args } })); }
      } catch { }
    }
    return { text, calls, raw: msg };
  }

  async function claudeCall(system, messages) {
    const key = o.getKey();
    if (!key) return { error: 'no-key' };
    const s = o.settings();
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: s.claudeModel, max_tokens: 700, system, messages,
        tools: hands.TOOLS.map(t => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters })),
      }),
      signal: AbortSignal.timeout(60000),
    }).catch(e => ({ ok: false, _err: e }));
    if (res._err) return { error: 'network', message: res._err.message };
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: res.status === 401 ? 'bad-key' : 'api', message: data?.error?.message || `HTTP ${res.status}` };
    const blocks = data.content || [];
    return { text: blocks.filter(b => b.type === 'text').map(b => b.text).join('\n').trim(), calls: blocks.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, args: b.input })), raw: blocks };
  }

  async function think(text, source) {
    const claude = o.settings().brain === 'claude';
    const sys = systemPrompt();
    const msgs = claude ? [...turns.slice(-10), { role: 'user', content: text }]
      : [{ role: 'system', content: sys }, ...turns.slice(-10), { role: 'user', content: text }];
    const done = [];
    for (let round = 0; round < 4; round++) {
      const r = claude ? await claudeCall(sys, msgs) : await ollamaCall(msgs, !noTools && !(round === 0 && looksLikeChat(text)));
      if (r.error) return { error: r.error, message: r.message, done };
      if (!r.calls.length) return { text: r.text, done };
      if (claude) msgs.push({ role: 'assistant', content: r.raw }); else msgs.push({ role: 'assistant', content: r.raw.content || '', tool_calls: r.raw.tool_calls });
      const results = [];
      for (const c of r.calls) {
        const key = c.name + JSON.stringify(c.args);
        const prev = done.find(d => d.key === key);
        const res = prev ? { ok: prev.r.ok, result: 'already done: ' + prev.r.result } : await runTool(c.name, c.args, source);
        if (!prev) done.push({ key, name: c.name, args: typeof c.args === 'string' ? {} : c.args || {}, r: res });
        results.push({ c, res });
      }
      if (claude) msgs.push({ role: 'user', content: results.map(({ c, res }) => ({ type: 'tool_result', tool_use_id: c.id, content: String(res.result) })) });
      else for (const { c, res } of results) msgs.push({ role: 'tool', content: String(res.result), tool_name: c.name });
      // simple actions: answer right away instead of asking the model again
      if (results.every(({ res }) => res.declined)) return { text: 'Okay, I won\'t.', done };
      const needWords = results.some(({ c, res }) => !res.ok || NEEDS_WORDS.has(c.name) || (c.name === 'clipboard' && (c.args?.action !== 'write')) || (c.name === 'system_info' && !['time', 'date', 'battery'].includes(c.args?.what)));
      if (!needWords) {
        const lines = results.map(({ c, res }) => cannedReply(c.name, res._args || c.args || {}, res)).filter(Boolean);
        return { text: [...new Set(lines)].join(' ') || 'Done.', done };
      }
    }
    return { text: done.length ? 'Done.' : 'Hm, I got stuck on that one.', done };
  }

  // ---------- one command, from voice or chat ----------
  async function command(text, source = 'chat') {
    text = String(text || '').trim();
    if (!text) return { text: '' };
    busy = true; o.send({ kind: 'thinking', on: true, source });
    try {
      let out;
      const q = quick(text);
      if (q?.stop) { o.send({ kind: 'stop' }); out = { text: source === 'voice' ? '' : 'Okay.' }; }
      else if (q?.tool) {
        let r = await runTool(q.tool, q.args, source);
        // "switch to X" when X isn't open: open it instead
        if (!r.ok && q.softApp && !r.declined) { r = await runTool('open_app', { name: q.softApp }, source); out = { text: r.declined ? 'Okay, I won\'t.' : cannedReply('open_app', { name: q.softApp }, r) || `I couldn't find ${q.softApp}.` }; }
        else out = { text: r.declined ? 'Okay, I won\'t.' : cannedReply(q.tool, q.args, r) ?? (r.ok ? 'Done.' : `Couldn't do that: ${r.result}`) };
      } else if (q?.open && await quickOpen(q.open, source).then(r => (out = r))) {
        // handled
      } else {
        out = await think(text, source);
      }
      if (out.error) return out;
      if (out.text) { turns.push({ role: 'user', content: text }, { role: 'assistant', content: out.text }); while (turns.length > 20) turns.shift(); }
      return out;
    } finally { busy = false; o.send({ kind: 'thinking', on: false, source }); }
  }
  // "open X": a launcher script, an app or a website, without the model when it's clear
  async function quickOpen(what, source) {
    if (!hands.siteUrl(what) && /^my /.test(what)) what = what.replace(/^my /, '');
    const scripts = hands.launcherScripts();
    const s = scripts.find(x => hands.score(what, x.name) >= 0.8 || hands.score(what.replace(/ (script|setup)$/, ''), x.name.replace(/ (script|setup)$/i, '')) >= 0.95);
    if (s) { const r = await runTool('run_launcher_script', { name: s.name }, source); return { text: cannedReply('run_launcher_script', { name: s.name }, r) || `Couldn't run ${s.name}.` }; }
    const site = hands.siteUrl(what);
    const isDomain = /\.[a-z]{2,}$/.test(what.replace(/\s+dot\s+/g, '.'));
    if (isDomain) { const r = await runTool('open_website', { site: what }, source); return { text: cannedReply('open_website', {}, r) || 'Opened it.' }; }
    const a = await hands.findApp(what);
    if (a) { const r = await runTool('open_app', { name: what }, source); return { text: cannedReply('open_app', { name: a.Name }, r) || `Couldn't open ${a.Name}.` }; }
    if (site) { const r = await runTool('open_website', { site: what }, source); return { text: cannedReply('open_website', {}, r) || 'Opened it.' }; }
    if (hands.norm(what) && /^(downloads?|documents|desktop|pictures|videos|music|projects|5 seas)( folder)?$/.test(hands.norm(what))) {
      const r = await runTool('open_folder', { folder: hands.norm(what).replace(/ folder$/, '') }, source); return { text: r.ok ? 'Here you go.' : `Couldn't open that folder.` };
    }
    return null;   // let the model figure it out
  }

  // ---------- the ears ----------
  function attachEar(e) { ear = e; }
  function listenNow() {
    awakeUntil = Date.now() + AWAKE_MS;
    o.send({ kind: 'listening', on: true, until: awakeUntil });
    duckOn();
    setTimeout(() => { if (Date.now() >= awakeUntil) { o.send({ kind: 'listening', on: false }); if (!pending && !busy) duckOff(); } }, AWAKE_MS + 50);
  }
  async function onUtterance(audio) {
    if (!ear) return;
    const s = o.settings();
    const secs = audio.length / 16000;
    // he was talking during this: his own voice may be in it, so look for "Alcom" anywhere
    const echo = Date.now() - echoAt < secs * 1000 + 600;
    // the wake word (Captain by default); "Alcom" still works too
    const main = String(s.wakeWord || 'captain').trim() || 'captain';
    const names = [...new Set([main.toLowerCase(), 'alcom'])];
    const Name = main[0].toUpperCase() + main.slice(1);
    const findWake = t => (echo ? wakeAnywhere(t, names) : wake(t, names));
    try {
      if (pending) {
        const t = await ear.transcribe(audio, 'Yes. Yeah, do it. No. Nah, cancel.');
        if (s.earTest) o.send({ kind: 'test', text: t });
        const yn = yesNo(echo ? (wakeAnywhere(t, names) ?? t.replace(/^.*\?\s*/, '')) : t);
        if (yn !== null) answer(pending.id, yn);
        return;
      }
      if (busy) { o.log('ignored a sentence: still busy with the last command'); return; }
      const awake = Date.now() < awakeUntil;
      const first = t => String(t || '').split(/\s+/).slice(0, 2).join(' ');
      let text;
      if (ear.easy && !awake && !echo && !s.earTest) {
        // recording or gaming: a cheap glance at the first two seconds of every sentence
        const head = await ear.transcribe(audio.subarray(0, Math.round(16000 * 2.2)), `Hey ${Name}. ${Name}, pause the music.`, { glance: true });
        if (!maybeWake(head, names)) { o.log(`ignored ${secs.toFixed(1)}s of speech (no wake word; it started "${first(head)}")`); return; }
      } else if (!awake && !echo && secs > 4.5 && !s.earTest) {
        // he only answers to "Alcom ...", so check just the start of long sentences
        const head = await ear.transcribe(audio.subarray(0, 16000 * 3), `Hey ${Name}.`);
        if (findWake(head) === null) { o.log(`ignored ${secs.toFixed(1)}s of speech (no wake word; it started "${first(head)}")`); return; }
      }
      text = await ear.transcribe(audio, commandPrompt(Name, awake));
      if (s.earTest) o.send({ kind: 'test', text });
      if (!text) return;
      if (echo && isMyOwnVoice(text)) { o.log('ignored my own voice'); return; }
      let cmd;
      if (awake) cmd = findWake(text) ?? text;
      else {
        cmd = findWake(text);
        if (cmd === null) { o.log(`ignored ${secs.toFixed(1)}s of speech (no wake word; it started "${first(text)}")`); return; }
      }
      o.send({ kind: 'stop' });          // you're talking to him: he shuts up and listens
      await duckOff();                   // music back up before doing anything (so "volume up" starts from the real level)
      if (cmd.replace(/[^a-z0-9]/gi, '').length >= 2) o.log(`heard: "${cmd}"`);
      if (cmd.replace(/[^a-z0-9]/gi, '').length < 2) { o.log('heard his name: listening'); listenNow(); return; }     // just "Captain": he's listening
      awakeUntil = 0; o.send({ kind: 'listening', on: false });
      o.send({ kind: 'heard', text: cmd });
      const out = await command(cmd, 'voice');
      if (out.error) say(errorLine(out), { expr: 'sad' });
      else if (out.text) {
        say(out.text);
        // he asked you something: keep listening for the answer, no "Captain" needed
        if (/\?\s*$/.test(out.text) && !out.done?.length) setTimeout(listenNow, Math.min(6000, 900 + out.text.length * 55));
      }
    } catch (e) { o.log('ear: ' + e.message); }
  }

  return { command, answer, listenNow, onUtterance, attachEar, heardHimself: () => { echoAt = Date.now(); },
    spoke: t => { spoken.push({ at: Date.now(), words: new Set(words(t)) }); while (spoken.length > 6) spoken.shift(); }, timers: timerApi, quick, yesNo, get pending() { return pending; } };
}

function errorLine(r) {
  return r.error === 'resting' ? 'My big brain is off while you play, so I can only do the simple stuff.'
    : r.error === 'ollama-down' ? 'I can\'t reach Ollama right now, so I can only do the simple stuff. Is it running?'
    : r.error === 'no-key' ? 'I need a Claude API key for that. Put one in the gear menu.'
      : r.error === 'bad-key' ? 'That Claude key got rejected.'
        : `Something broke: ${r.message || r.error}`;
}

module.exports = { createBrain, quick, yesNo, errorLine, looksLikeChat };
