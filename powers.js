// What he can do beyond the PC: remember, look things up, see your screen, calendar, mail, long jobs, and his phone side.
// Same shape as the orders in skills.js: "say" are the sentences that need no language model, "about" is what the model reads.
// run(args, how) -> { ok, say, ask, detail, word, again }     ask = a question first; after your yes it runs again with sure: true and what was in again
const fs = require('fs');
const path = require('path');
const { bag } = require('./skills.js');
const { when, clock, dayName, midnight, plus } = require('./calendar.js');
const { flip, dayKey } = require('./memory.js');
const mail = require('./mail.js');

let D = null;            // { memory, calendar, lookup, sight, jobs, phone, ask, account(), me(), setCity(), openUrl(), openPath(), findFiles(), capture(), seas }
const NOW = () => D?.now?.() || new Date();
const DAYWORD = '(?:today|tonight|tomorrow|the day after tomorrow|day after tomorrow|(?:on |this |next )?(?:mon|tues|wednes|thurs|fri|satur|sun)day|this week|next week|this weekend|on .+)';
const BIG = /\b(exam|test|interview|birthday|anniversary|trip|flight|train|deadline|meeting|appointment|class|lecture|assessment|viva|submission|presentation|contest|match|party|wedding|dinner|lunch|call|session)\b/i;
const no = say => ({ ok: false, say });
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1));

// "tomorrow" / "this week" / "on 2 january" -> [from, to, how to call it]
function range(words) {
  const n = NOW(), t = String(words || 'today').toLowerCase(), d0 = midnight(n);
  if (/yesterday/.test(t)) return [plus(n, -1), d0, 'yesterday'];
  if (/last week/.test(t)) return [plus(n, -7), d0, 'the last seven days'];
  if (/next week/.test(t)) { const mon = plus(n, (8 - n.getDay()) % 7 || 7); return [mon, plus(mon, 7), 'next week']; }
  if (/weekend/.test(t)) { const sat = plus(n, (6 - n.getDay() + 7) % 7); return [n.getDay() === 0 ? d0 : sat, plus(n.getDay() === 0 ? n : sat, n.getDay() === 0 ? 1 : 2), 'this weekend']; }
  if (/week/.test(t)) return [d0, plus(n, 7), 'the next seven days'];
  const w = when(t, n); if (!w) return [d0, plus(n, 1), 'today'];
  const from = midnight(w.at); return [from, plus(from, 1), dayName(from, n)];
}
// Your people: the addresses you gave him, and Magic Box's address book
function people() {
  const out = Object.entries(D.memory.contacts).map(([name, email]) => ({ name: name.replace(/\b\p{L}/gu, c => c.toUpperCase()), email, calls: [name] }));
  try {
    const part = fs.readFileSync(path.join(D.seas, 'magic-box', 'address-book.txt'), 'utf8').split(/^\[people\]\s*$/m)[1]?.split(/^\[/m)[0] || '';
    for (const l of part.split('\n')) { const [name, email, also = ''] = l.split('=').map(x => x.trim()); if (name && mail.ADDRESS.test(email || '') && !/@example\.com$/i.test(email)) out.push({ name, email, calls: [name, ...also.split(',')].map(x => x.trim().toLowerCase()).filter(Boolean) }); }
  } catch { }
  return out;
}
function whoIs(notes) {
  const t = String(notes).replace(/^(?:to|for)\s+/i, '').replace(/^my\s+/i, ''), low = t.toLowerCase();
  const all = people().flatMap(p => p.calls.map(c => ({ p, c }))).filter(x => low === x.c || low.startsWith(x.c) && /[^\p{L}\p{N}]/u.test(low[x.c.length])).sort((a, b) => b.c.length - a.c.length);
  const best = all.filter(x => x.c.length === all[0]?.c.length), emails = new Set(best.map(x => x.p.email));
  if (emails.size > 1) return { several: best.map(x => x.p.name) };
  if (best[0]) return { ...best[0].p, rest: t.slice(best[0].c.length).replace(/^[\s,:]+/, '') };
  return { unknown: t.split(/\s+/)[0].replace(/[,:]$/, '') };
}
const events = (from, to) => D.calendar.between(from, to).filter(e => !e.reminder || e.at > +NOW());

const POWERS = [
  // ---------- memory ----------
  { name: 'set_city', about: 'Save which city he lives in, for the weather.', args: { city: 'the city' }, need: ['city'], say: ['my city is (?<city>[\\p{L} .-]{2,40})', 'i live in (?<city>[\\p{L} .-]{2,40})'],
    run: a => { D.setCity(a.city.trim()); return { ok: true, say: `Got it, ${a.city.trim()}.`, proof: 'yes' }; } },
  { name: 'save_contact', about: 'Save someone\'s email address.', args: { name: 'who', email: 'the address' }, need: ['name', 'email'], say: ['(?:my )?(?<name>[\\p{L} .]{2,40}?)(?:\'s|s\'|s)? (?:e-?mail|mail)(?: address| id)? is (?<email>\\S+@\\S+)', 'save (?<name>[\\p{L} .]{2,40}?)(?:\'s)? (?:e-?mail|mail)(?: address| id)?(?: as|:)? (?<email>\\S+@\\S+)'],
    run: a => { const e = a.email.replace(/[.,;]+$/, ''); if (!mail.ADDRESS.test(e)) return no('That doesn\'t look like an email address.'); D.memory.contact(a.name, e); return { ok: true, say: `Saved ${a.name}'s address.`, proof: 'yes' }; } },
  { name: 'remember', about: 'Remember a lasting fact he tells you to remember, in his own words.', args: { fact: 'the fact, first person, e.g. my exam is on 2 january' }, need: ['fact'], say: ['(?:remember|don\'t forget|do not forget|keep in mind|never forget) (?:that |this[:,]? )?(?!to$|when |what |how |who |where |the time )(?<fact>.{4,})'],
    run: a => { const r = D.memory.remember(a.fact); return r.ok ? { ok: true, say: r.old ? `Updated. I had "${flip(r.old)}" before.` : 'Okay, I\'ll remember that.', proof: 'yes' } : no(r.why === 'secret' ? 'That looks like a password or a number I shouldn\'t keep. Use a password manager for that.' : 'What should I remember?'); } },
  { name: 'forget', about: 'Forget something he told you.', args: { what: 'what to forget' }, need: ['what'], say: ['forget (?:that |about |the fact that |what i said about )?(?!it$|that$)(?<what>.{3,})'],
    run: a => {
      if (a.id) { const ok = a.id === '*' ? (D.memory.wipe(), true) : D.memory.forget(a.id); return ok ? { ok: true, say: a.id === '*' ? 'Everything\'s gone. Hi, I\'m Alcom.' : 'Forgotten.', proof: 'yes' } : no('That was gone already.'); }
      if (/^(everything|all of it|it all)( about me| you know.*)?$/i.test(a.what)) return { ask: 'You sure? I\'d forget everything about you: facts, your days and people\'s addresses. Say "yes, delete it" if you mean it.', word: 'delete', again: { id: '*' } };
      const f = D.memory.find(a.what, 0.5)[0]; return f ? { ask: `Should I forget this: "${flip(f.text)}"?`, again: { id: f.id } } : no('I don\'t remember anything like that.');
    } },
  { name: 'recall', about: 'What you remember about him, or about something he told you before.', args: { about: 'the subject, or empty for everything' }, say: ['what do you (?:remember|know)(?: about (?<about>.+))?', 'do you remember (?!when i |what i did)(?:my |what i said about )?(?<about>.+)', '(?:what|who|when|where)(?:\'s| is| are|s) (?<about>my .+)'],
    fits: (a, t) => /^(what do you|do you)/i.test(t) ? !/my projects$/.test(a.about || '') : !!D && D.memory.find(a.about, 0.99).length > 0,
    run: a => {
      const q = String(a.about || '').replace(/^(me|myself|everything)$/i, ''), f = q ? D.memory.find(q, 0.5).slice(0, 3) : D.memory.facts.slice(-5).reverse();
      if (!f.length) return { ok: true, say: q ? 'You haven\'t told me anything about that.' : 'Not much yet. Tell me things with "remember that ...".' };
      const s = f.map(x => flip(x.text).replace(/^./, c => c.toUpperCase())).join('. ') + '.'; return { ok: true, say: q ? s : `${s}${D.memory.facts.length > 5 ? ` And ${D.memory.facts.length - 5} more. The full list is in my menu.` : ''}` };
    } },
  { name: 'what_i_did', about: 'What he did on a day: coding, studying, gaming, focus time.', args: { day: 'today, yesterday, last week, or a date' }, say: ['what did i (?:do|get done|work on) (?<day>today|yesterday|this week|last week|on .+|(?:last )?(?:mon|tues|wednes|thurs|fri|satur|sun)day)', 'how was my (?<day>day|week)', 'how (?:much|long) did i (?:work|code|study|play)(?: for)? (?<day>today|yesterday|this week|last week)'],
    run: a => {
      const t = String(a.day || 'today').toLowerCase(), n = NOW(); let keys, name;
      if (/week/.test(t)) { keys = [...Array(7)].map((_, i) => dayKey(plus(n, -i))); name = 'the last seven days'; }
      else if (/^(today|day)$/.test(t)) { keys = [dayKey(n)]; name = 'today'; } else if (/yesterday/.test(t)) { keys = [dayKey(plus(n, -1))]; name = 'yesterday'; }
      else { const w = when(t.replace(/^last /, ''), n); if (!w) return no('Which day?'); let d = w.at; while (d > n) d = /day$/.test(t) ? plus(d, -7) : new Date(d.getFullYear() - 1, d.getMonth(), d.getDate()); keys = [dayKey(d)]; name = dayName(d, n); }
      return { ok: true, say: D.memory.whatDidYouDo(keys, name) };
    } },
  // ---------- long jobs ----------
  { name: 'job_status', about: 'How the long job is going.', say: ['(?:how(?:\'s| is)|what about) (?:the|that|your|my) (?:job|research|report)(?: going| coming along| doing)?', 'are you done(?: with (?:the|that) (?:job|research|report))?', 'is the (?:job|research|report) (?:done|ready|finished)'], run: () => ({ ok: true, say: D.jobs.status() }) },
  { name: 'stop_job', about: 'Stop the long job.', say: ['(?:stop|cancel|drop|quit) (?:the|that|your) (?:job|research|report)'], run: () => ({ ok: true, say: D.jobs.halt() }) },
  { name: 'continue_job', about: 'Go on with the unfinished job.', say: ['(?:continue|resume|go on with|finish) (?:the|that|your) (?:job|research|report)'], run: () => ({ ok: true, say: D.jobs.resume() }) },
  { name: 'open_report', about: 'Open the report of the last job.', say: ['(?:open|show me|show|read) (?:the|that|your|my) (?:last )?report'],
    run: async (a, how) => { const f = D.jobs.report; if (!f) return no('There\'s no report yet.'); if (how.source === 'phone') { await D.phone.sendFile(f); return { ok: true, say: 'Here it is.' }; } await D.openPath(f); return { ok: true, say: 'Here it is.' }; } },
  { name: 'start_job', about: 'Start a long job on his own: research something over several steps, read files, compare, and write a report.', args: { goal: 'the whole job in his words' }, need: ['goal'], say: ['(?:do some |do )?research (?:on |about |into )?(?<goal>.{6,})', '(?:start|do|here\'s) (?:a |this )?(?:long |big |new )?job[:,]? (?:to )?(?<goal>.{6,})', '(?:write|make|give)(?: me)? (?:a |the )?report (?:on|about) (?<goal>.{4,})'],
    run: a => (a.sure ? D.jobs.start(a.goal, a.plan) : D.jobs.propose(a.goal)) },
  // ---------- eyes ----------
  { name: 'look_at_screen', about: 'Look at the window he is using and answer a question about it, such as an error he sees.', args: { question: 'what he wants to know' }, say: ['(?<question>what(?:\'s| is|s) (?:this|that)(?: error| message| code| thing)?(?: on (?:my|the) screen)?)', '(?<question>what(?:\'s| is|s) on (?:my|the) screen)', '(?:look at|check|see) (?:my|the|this) screen(?:(?: and|,) (?<question>.+))?', '(?<question>(?:explain|fix|solve|translate|summari[sz]e|help me with) (?:this|that|the)(?: error| message| code| screen| page| problem| question| text)?(?: on (?:my|the) screen)?)', '(?<question>what does (?:this|that|it)(?: error| message| code)? (?:say|mean|do)|what am i looking at|why (?:is|does) (?:this|it) (?:not work(?:ing)?|fail(?:ing)?|crash(?:ing)?|an error))'],
    run: a => D.sight.look(/^(?:what(?:'s| is|s) (?:this|that|on (?:my|the) screen)|what am i looking at)$/i.test(a.question || '') ? '' : a.question) },
  // ---------- phone only ----------
  { name: 'send_screenshot', phone: true, about: 'Send a picture of the window on his PC to his phone.', say: ['(?:send|show|take|give)(?: me)? (?:a |the |my )?(?:screenshot|screen)(?: of (?:my|the) (?:pc|screen|laptop))?'],
    run: async a => { if (!a.sure) return { ask: 'I\'d send a picture of the window that\'s open on your PC through Telegram. Okay?', again: {} }; const s = await D.capture(); if (!s) return no('I don\'t send that window: it could be messages, a login or money. Or there is none.'); await D.phone.sendFile(s.png, 'photo'); return { ok: true, say: 'That\'s your screen right now.', proof: 'yes' }; } },
  { name: 'send_file', phone: true, about: 'Send one of his files to his phone.', args: { words: 'part of the file name' }, need: ['words'], say: ['send me (?:the |my )?(?<words>.+?)(?: file| document| pdf)?'],
    run: async a => {
      const { HIDDEN } = require('./jobs.js');
      if (a.path) { if (!a.sure || HIDDEN.test(a.path)) return no('I don\'t send that one.'); if (fs.statSync(a.path).size > 49e6) return no('That file is too big for Telegram.'); await D.phone.sendFile(a.path); return { ok: true, say: 'Sent.', proof: 'yes' }; }
      const f = D.findFiles(a.words).find(x => !HIDDEN.test(x) && fs.statSync(x).isFile()); return f ? { ask: `Send you ${path.basename(f)} through Telegram?`, detail: f, again: { path: f } } : no(`I found no file like "${a.words}".`);
    } },
  // ---------- mail ----------
  { name: 'check_mail', about: 'Which new unread emails he has.', say: ['(?:any|do i have(?: any)?|check|read|check for|show me)(?: my)?(?: any)?(?: new| unread)* (?:e-?mails?|mails?)', '(?:any )?new (?:e-?mails?|mails?)', 'did (?:anyone|anybody) (?:e-?mail|mail) me'],
    run: async () => { const c = D.account(); if (!c) return no('Connect your Gmail first: gear menu, Connections.'); const r = await mail.unread(c, 5, D.imap); return { ok: true, say: r.count ? `${r.count === 1 ? 'One new mail' : r.count + ' new mails'}. ${r.list.map(m => `${m.from}: ${m.subject}`).join('. ')}.` : 'No new mail.' }; } },
  { name: 'write_mail', about: 'Write an email from his points, read it to him, and send it after his yes.', args: { notes: 'who it is for and what it should say, in his own words' }, need: ['notes'], say: ['(?:write|send|draft)(?: an?| the)? (?:e-?mail|mail) (?<notes>(?:to|for) .+)', '(?:e-?mail|mail) (?!box|app|client|settings|tab|address)(?<notes>\\S+ .+)'],
    run: async a => {
      const c = D.account(); if (!c) return no('Connect your Gmail first: gear menu, Connections. It takes two minutes.');
      if (a.to) { if (!a.sure) return no('I need your yes for that.'); await mail.sendMail(c, { to: a.to, subject: a.subject, body: a.body, fromName: D.me() }, D.smtp); return { ok: true, say: `Sent to ${a.name}.`, proof: 'yes' }; }
      const w = whoIs(a.notes); if (w.several) return no(`Do you mean ${w.several.join(' or ')}? Say it again with the full name.`);
      if (w.unknown) return no(`I don't have an address for ${w.unknown}. Type this in my chat once: ${w.unknown}'s email is name@example.com`);
      if (!w.rest) return no(`What should I tell ${w.name}?`);
      const m = await mail.draft(D.ask, { name: w.name.split(' ')[0], notes: w.rest, me: D.me() }), one = m.body.replace(/\s+/g, ' ');
      return { ask: `To ${w.name}, about ${m.subject}. ${one.length > 350 ? one.slice(0, 350).replace(/\s\S*$/, '') + ', and so on' : one} Say "yes, send it" if it's good.`, detail: `To: ${w.name} <${w.email}>\nSubject: ${m.subject}\n\n${m.body}`, word: 'send', again: { to: w.email, name: w.name, subject: m.subject, body: m.body } };
    } },
  // ---------- calendar ----------
  { name: 'open_in_google', about: 'Put the last event into Google Calendar, by opening its filled-in page.', say: ['(?:put|add|open|save) (?:it|that|this)(?: in| on| to| into)? (?:my )?google(?: calendar)?(?: too| as well)?'], run: async () => { const e = D.calendar.events.at(-1); if (!e) return no('There\'s no event yet.'); await D.openUrl(D.calendar.googlePage(e)); return { ok: true, say: 'Here\'s the page. Press Save.' }; } },
  { name: 'cancel_event', about: 'Remove an event or reminder from his calendar.', args: { what: 'which one' }, need: ['what'], say: ['(?:cancel|remove|delete) (?:the |my )?(?<what>.+?)(?: event| reminder| appointment)', '(?:cancel|remove|delete|take) (?:the |my )?(?<what>.+?)(?: off| from) (?:my |the )calendar', '(?:cancel|remove) (?:the |my )?(?<what>.+)'],
    fits: (a, t) => (/(event|reminder|appointment|calendar)$/i.test(t) || !!D && D.calendar.events.some(e => e.at > +NOW() && e.title.toLowerCase().includes(a.what.toLowerCase()))) && !/^all\b/.test(a.what),
    run: a => { if (a.id) return D.calendar.remove(a.id) ? { ok: true, say: 'It\'s off your calendar.', proof: 'yes' } : no('That was gone already.'); const w = a.what.toLowerCase().split(' '), e = D.calendar.events.filter(x => x.at > +NOW() - 3600e3).sort((x, y) => x.at - y.at).find(x => w.every(k => x.title.toLowerCase().includes(k)));
      return e ? { ask: `Take "${D.calendar.label(e)}", ${dayName(e.at, NOW())}, off your calendar?`, again: { id: e.id } } : no(D.calendar.linked ? 'I don\'t have that one myself. If it\'s in Google Calendar, you need to remove it there.' : 'I don\'t have that in your calendar.'); } },
  { name: 'add_event', about: 'Put an event with a day or time in his calendar, or remind him at a day and time. Not for "in 10 minutes": that is set_timer.', args: { text: 'what and when, in his words, e.g. dentist tomorrow at 5 pm', reminder: 'yes if he asked to be reminded' }, need: ['text'],
    say: ['(?<reminder>remind) me (?!in \\w+ (?:second|minute|min|hour)|when |if )(?:to |that |about )?(?<text>.+)', '(?:add|put|schedule|book|create|set up|note)(?: an?| the| my)? (?:new )?(?:event[:,]? )?(?<text>.+)', '(?:i have|i\'ve got|i got|there\'s|there is)(?: an?| the| my)? (?<text>.+)'],
    fits: (a, t) => { const w = when(a.text, NOW()); return !!w && (/^remind/i.test(t) ? true : /^(i |there)/i.test(t) ? w.dayGiven && BIG.test(a.text) : w.dayGiven || !w.allDay && /calendar|meeting|call|class|event/i.test(a.text)); },
    run: a => {
      const n = NOW(), w = when(String(a.text).replace(/ (?:to|on|in|into) (?:my |the )?calendar\b/i, ''), n), rem = !!a.reminder; if (!w) return no('When is it?');
      const title = (w.rest || 'something').replace(/^(?:an?|the|my) /i, '').replace(/^./, c => (rem ? c : c.toUpperCase())); let { at, allDay } = w;
      if (rem && allDay) { at = new Date(at.getFullYear(), at.getMonth(), at.getDate(), 9); allDay = false; }
      if (!allDay && at < n || allDay && at < midnight(n)) return no('That time is already over.');
      const e = D.calendar.add({ title, at, allDay, reminder: rem });
      return { ok: true, say: rem ? `Okay, I'll remind you ${dayName(at, n)} at ${clock(at)}.` : `Got it: ${D.calendar.label(e)}, ${dayName(at, n)}.${D.calendar.linked ? ' Say "put it in Google" if you want it there too.' : ''}`, proof: 'yes' };
    } },
  { name: 'whats_on', about: 'What is in his calendar on a day.', args: { day: 'today, tomorrow, this week, or a date' }, say: [`(?:what(?:'s| is|s)|show me what's) on (?:my (?:calendar|schedule|plate) ?)?(?:for )?(?<day>${DAYWORD})`, '(?:what(?:\'s| is|s) (?:on )?my|show(?: me)? my|check my) (?:calendar|schedule|plan)(?: like)?(?: for)?(?: (?<day>.+))?', `(?:what do i have|do i have (?:anything|something|plans)|am i (?:free|busy))(?: planned| on)?(?: for)?(?: (?<day>${DAYWORD}))?`, `any (?:plans|events)(?: for)? (?<day>${DAYWORD})`, 'when(?:\'s| is) my (?<next>next .+|.+)'],
    fits: (a, t) => !a.next || /^next (event|meeting|thing|appointment)$/i.test(a.next) || !!D && D.calendar.between(NOW(), plus(NOW(), 60)).some(e => e.title.toLowerCase().includes(a.next.toLowerCase().replace(/^next /, ''))),
    run: async a => {
      await D.calendar.refresh(); const n = NOW(), sorry = D.calendar.why ? ` I couldn't read your Google Calendar though: ${D.calendar.why}.` : '';
      if (a.next) { const k = a.next.toLowerCase().replace(/^next /, ''), e = events(n, plus(n, 60)).find(x => /^(event|meeting|thing|appointment)$/.test(k) || x.title.toLowerCase().includes(k)); return { ok: true, say: (e ? `${e.title}: ${dayName(e.at, n)}${e.allDay ? '' : ` at ${clock(e.at)}`}.` : 'I don\'t see one in the next two months.') + sorry }; }
      const [from, to, name] = range(a.day), l = events(from, to), many = to - from > 1.5 * 86400000;
      if (!l.length) return { ok: true, say: `Nothing on ${name === 'today' || name === 'tomorrow' ? name : 'your calendar ' + name}.` + sorry };
      return { ok: true, say: `${name[0].toUpperCase() + name.slice(1)}: ${list(l.slice(0, 6).map(e => D.calendar.label(e) + (many ? ' ' + dayName(e.at, n) : '')))}${l.length > 6 ? `, and ${l.length - 6} more` : ''}.` + sorry };
    } },
  // ---------- the web ----------
  { name: 'look_up', about: 'Find something out online and tell him the answer: facts, news, weather, prices, how to fix an error. Use this for anything recent or that you are not sure of.', args: { question: 'the full question' }, need: ['question'],
    say: ['(?:look up|look into|find out|check online|check the internet for)(?: online)? (?!.* on (?:youtube|google|github|wikipedia|amazon|reddit|stack ?overflow|maps)$)(?<question>.+)', '(?<question>(?:what(?:\'s| is|s)|how(?:\'s| is|s)) (?:the )?(?:weather|temperature|forecast)\\b.*)', '(?<question>(?:will it|is it going to|does it|is it) rain(?:ing)?\\b.*|do i need an umbrella.*|how (?:hot|cold) is it\\b.*)', '(?:what(?:\'s| is|s)|tell me|any|give me|show me) (?<question>(?:the )?(?:latest |new |today\'s )?news(?: (?:on|about|in|from) (?!my stocks).+)?)', '(?<question>who won .+|(?:what(?:\'s| is|s) the|how much is the) (?:price|cost) of .+|how much (?:does|do|is|are) .+ (?:cost|worth)|when (?:is|does|did|will) .+ (?:come out|coming out|release|releasing|released|launch|start)|(?:who|what)(?:\'s| is|s) the (?:current|latest|newest) .+)'],
    fits: (a, t) => !/\bmy (stocks|projects|repo)\b/i.test(t), run: async a => D.lookup.answer(a.question) },
];
for (const p of POWERS) { p.args ||= {}; p.need ||= []; p.res = p.say.map(s => new RegExp('^(?:' + s + ')$', 'iu')); p.words = bag([p.name, p.about, ...Object.values(p.args)].join(' ')); }

// your words with their capitals, without "hey", "please" and the full stop
const clean = t => String(t || '').replace(/[“”"]/g, '').replace(/\s+/g, ' ').trim().replace(/^(?:(?:please|can you|could you|would you|will you|hey|yo|okay|ok|um|uh|i want you to|i need you to)[, ]+)+/i, '').replace(/[.!?,]+$/, '').replace(/[, ]+(?:please|for me|thanks|thank you|man|bro|dude)$/i, '').trim();
function match(text, raw, source) {
  const own = clean(raw || text);
  for (const p of POWERS) { if (p.phone && source !== 'phone') continue; for (const re of p.res) { const m = own.match(re) || String(text).match(re); if (!m) continue; const args = Object.fromEntries(Object.entries(m.groups || {}).filter(([, v]) => v)); if (!p.fits || p.fits(args, own)) return { tool: p.name, args }; } }
  return null;
}
const get = name => POWERS.find(p => p.name === name);
const tools = (l = POWERS) => l.filter(p => !p.phone).map(p => ({ type: 'function', function: { name: p.name, description: p.about, parameters: { type: 'object', properties: Object.fromEntries(Object.entries(p.args).map(([k, d]) => [k, { type: 'string', description: d }])), required: p.need } } }));
function relevant(text, most = 4) {
  const said = [...bag(text)], up = get('look_up');
  const hit = POWERS.filter(p => !p.phone && p !== up).map(p => ({ p, n: said.filter(w => p.words.has(w)).length })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, most).map(x => x.p);
  return [...hit, up];                                                     // looking things up is always possible
}
async function run(name, args, how = {}) {
  const p = get(name); if (!D) return no('That part of me isn\'t started.'); if (p.phone && how.source !== 'phone') return no('That only works from your phone.');
  // only a yes sets these, never the language model
  const a = how.sure ? args : Object.fromEntries(Object.entries(args || {}).filter(([k]) => k in p.args || k === 'next'));
  for (const k of p.need) if (!how.sure && !String(a[k] || '').trim()) return no(`I need to know: ${p.args[k]}.`);
  try { const r = await p.run(a, how); return { ...r, result: r.say || r.ask || 'done' }; } catch (e) { return { ...no(`That didn't work: ${e.message}.`), result: e.message }; }
}
module.exports = { start: d => { D = d; }, match, get, tools, relevant, run, POWERS, range, whoIs };
