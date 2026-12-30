// What Alcom remembers about you, across days. One file (memory.json in his settings folder), only on this PC.
//   facts: things you told him, or that he picked up from what you said to him
//   days:  what you did each day (minutes per window title, focus time, orders), the last 60 days
//   turns: the end of your last conversation, so he can go on after a restart
const fs = require('fs');
const path = require('path');

const MAX_FACTS = 300, KEEP_DAYS = 60;
const STOP = new Set('the a an and or but for with that this these those is are was were be been am i me my mine you your yours he she it we they his her its our their to of in on at by from as do does did have has had will would can could should about what whats who when where which how why not no so very really just also please remember know tell'.split(' '));
const stem = w => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w);
const words = t => [...new Set(String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(w => w.length > 1 && !STOP.has(w)).map(stem))];
// Things that never belong in a plain file, whoever asks
const SECRET = /\b(pass ?words?|pass ?code|passphrase|pin (is|code|number)|cvv|otp|api key|secret key|private key|recovery (code|phrase)|seed phrase|card number|account number|aadha?ar|pan (card|number)|passport number)\b|\b(?:\d[ -]?){12,19}\b|\b(sk|ghp|gsk|tvly)[-_][\w-]{12,}/i;
// He may keep these when you ask him to, but he doesn't pick them up by himself
const TENDER = /\b(depress|anxi|suicid|self.?harm|therap|diagnos|disease|illness|medic(ine|ation)|pregnan|gay|lesbian|bisexual|trans(gender)?|religio|muslim|hindu|christian|sikh|caste|politic|vote[ds]? for|salary|debt|loan|sex|abus|arrest|police)/i;
// "my exam is on 2 january" -> "your exam is on 2 january", for saying it back
const flip = t => String(t).replace(/\b(i am|i'm|i was|i have|i've|i'll|i|my|mine|me|myself|we|our|us)\b/gi, m => ({ 'i am': 'you are', "i'm": "you're", 'i was': 'you were', 'i have': 'you have', "i've": "you've", "i'll": "you'll", i: 'you', my: 'your', mine: 'yours', me: 'you', myself: 'yourself', we: 'you', our: 'your', us: 'you' })[m.toLowerCase()]);
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hours = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${m} minute${m === 1 ? '' : 's'}` : `${+(m / 60).toFixed(1)} hour${m === 60 ? '' : 's'}`; };
const COUNTS = new Set(['coding', 'study', 'creating', 'game', 'entertainment']);

function createMemory(file, { now = () => new Date(), log = () => { } } = {}) {
  let d = { facts: [], days: {}, turns: [], contacts: {} }, dirty = false, broken = false;
  if (file) {
    try { d = { ...d, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; }
    catch (e) { if (e.code !== 'ENOENT') { broken = true; try { fs.copyFileSync(file, file + '.broken'); } catch { } log('memory: could not read it, kept a copy: ' + e.message); } }
  }
  function save(force) {
    if (!file || (!dirty && !force)) return;
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(d, null, 1)); fs.renameSync(file + '.tmp', file); dirty = false; } catch (e) { log('memory: ' + e.message); }
  }
  const fit = (q, text) => { const a = words(q), b = new Set(words(text)); return a.length ? a.filter(w => b.has(w)).length / a.length : 0; };
  function find(q, least = 0.5) { return d.facts.map(f => ({ f, s: fit(q, f.text) })).filter(x => x.s >= least).sort((a, b) => b.s - a.s || b.f.at - a.f.at).map(x => x.f); }

  function remember(text, how = 'told') {
    text = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '').slice(0, 300);
    if (words(text).length < 1) return { ok: false, why: 'empty' };
    if (SECRET.test(text)) return { ok: false, why: 'secret' };
    if (how === 'noticed' && TENDER.test(text)) return { ok: false, why: 'tender' };
    // the same thing again: the newer words win ("my exam is on the 2nd" after "my exam is on the 5th")
    const about = t => (t.toLowerCase().match(/^(.*?)\b(?:is|are|was|starts?|=)\b/) || [])[1]?.trim();
    const same = d.facts.find(f => fit(f.text, text) >= 0.8 && fit(text, f.text) >= 0.8) || (about(text) && words(about(text)).length ? d.facts.find(f => about(f.text) === about(text)) : null);
    if (same) { if (how === 'noticed' && same.how === 'told') return { ok: true, fact: same, old: same.text }; const old = same.text; Object.assign(same, { text, at: +now(), how }); dirty = true; save(); return { ok: true, fact: same, old: old === text ? '' : old }; }
    const fact = { id: Math.random().toString(36).slice(2, 9), text, at: +now(), how };
    d.facts.push(fact);
    if (d.facts.length > MAX_FACTS) { const i = d.facts.findIndex(f => f.how === 'noticed'); d.facts.splice(i < 0 ? 0 : i, 1); }
    dirty = true; save(); return { ok: true, fact };
  }
  function forget(id) { const n = d.facts.length; d.facts = d.facts.filter(f => f.id !== id); dirty = true; save(); return n !== d.facts.length; }
  function wipe() { d = { facts: [], days: {}, turns: [], contacts: {} }; save(true); if (file) for (const x of ['.broken', '.tmp']) try { fs.unlinkSync(file + x); } catch { } }

  // What the language model gets to see: what fits your words first, then the newest
  function forPrompt(text = '', most = 10) {
    const hit = text ? find(text, 0.2).slice(0, 6) : [];
    const list = [...new Set([...hit, ...d.facts.filter(f => f.how === 'told').slice(-6).reverse(), ...d.facts.slice(-4).reverse()])].slice(0, most);
    return list.map(f => `- (${f.how === 'told' ? 'he told you' : 'you picked up'}, ${dayKey(new Date(f.at))}) ${f.text}`).join('\n').slice(0, 1400);
  }

  // ---------- days ----------
  function today() {
    const k = dayKey(now());
    if (!d.days[k]) { d.days[k] = { orders: 0, focus: 0, time: {} }; for (const old of Object.keys(d.days).sort().slice(0, -KEEP_DAYS)) delete d.days[old]; }
    return d.days[k];
  }
  const day = {
    order() { today().orders++; dirty = true; },
    focus(ms) { if (ms > 0) { today().focus += ms; dirty = true; } },
    time(label, kind, ms) {
      if (!COUNTS.has(kind) || !(ms > 20000)) return;             // messages, mail, banking and the rest are never written down
      const t = today().time, k = String(label).slice(0, 70); t[k] = { kind, ms: (t[k]?.ms || 0) + ms }; dirty = true;
      const all = Object.entries(t); if (all.length > 40) { all.sort((a, b) => a[1].ms - b[1].ms); delete t[all[0][0]]; }
    },
  };
  // "yesterday" / "today" / "this week" / a date -> a sentence
  function whatDidYouDo(keys, name) {
    const days = keys.map(k => d.days[k]).filter(Boolean);
    if (!days.length) return `I have nothing written down for ${name}.`;
    const by = {}, top = {}; let focus = 0;
    for (const x of days) { focus += x.focus || 0; for (const [label, v] of Object.entries(x.time || {})) { by[v.kind] = (by[v.kind] || 0) + v.ms; (top[v.kind] ||= {})[label] = (top[v.kind][label] || 0) + v.ms; } }
    const said = { coding: 'coding', study: 'studying', creating: 'making things', game: 'gaming', entertainment: 'watching or scrolling' };
    const parts = Object.entries(by).filter(([, ms]) => ms > 60000).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, ms]) => `${hours(ms)} ${said[k]}, mostly ${Object.entries(top[k]).sort((a, b) => b[1] - a[1])[0][0]}`);
    if (focus > 60000) parts.push(`${hours(focus)} in focus sessions`);
    return parts.length ? `${name[0].toUpperCase() + name.slice(1)}: ${parts.join('. ')}.` : `Not much that I saw ${name}.`;
  }

  // ---------- picking things up by himself ----------
  const heard = [];
  const ABOUT_ME = /\b(i|i'm|i've|my|we|our)\b/i;
  function listen(text) { text = String(text || '').trim(); if (ABOUT_ME.test(text) && text.split(' ').length >= 4 && !/\?$/.test(text) && !SECRET.test(text) && !TENDER.test(text)) { heard.push(text.slice(0, 400)); if (heard.length > 12) heard.shift(); } }
  // ask(system, prompt) -> text. What comes back must be made of your own words, or it's thrown away.
  async function reflect(ask) {
    if (!heard.length) return [];
    const said = heard.splice(0), kept = [];
    const r = await ask('You pick lasting facts out of what a person said. Answer only with a JSON array of short strings, in the first person ("my sister is called Riya"). Only things that stay true for weeks: people, plans with dates, likes, dislikes, habits, projects. Not commands, moods or questions. Usually the answer is [].', 'What he said:\n' + said.map(s => '- ' + s).join('\n') + '\nJSON array:');
    let list = []; try { list = JSON.parse(String(r || '').match(/\[[\s\S]*\]/)?.[0] || '[]'); } catch { }
    for (const f of (Array.isArray(list) ? list : []).filter(x => typeof x === 'string').slice(0, 4)) {
      if (said.some(s => fit(f, s) >= 0.8) && words(f).length >= 2) { const x = remember(f, 'noticed'); if (x.ok && !x.old) kept.push(f); }
    }
    return kept;
  }

  // ---------- a page to read it all ----------
  function page(out) {
    const safe = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
    const row = f => `<li>${safe(f.text)} <time>${new Date(f.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</time></li>`;
    const list = how => d.facts.filter(f => f.how === how).reverse().map(row).join('') || '<li class="dim">Nothing yet.</li>';
    fs.writeFileSync(out, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>What Alcom remembers</title><style>body{font:16px/1.55 "Segoe UI",sans-serif;background:#071a24;color:#e6f3f6;margin:0 auto;max-width:760px;padding:28px 18px}h1{font-size:30px;margin:0}h2{font-size:19px;margin:28px 0 6px}ul{list-style:none;padding:0;margin:0}li{border-top:1px solid #1d3f4d;padding:9px 0;overflow-wrap:anywhere}time,.dim,p{color:#9cc2cc}time{font-size:14px}</style><h1>What Alcom remembers</h1><p>Say "Captain, forget that ..." to remove one. It all stays on this PC, unless you picked Claude as his brain.</p><h2>You told him</h2><ul>${list('told')}</ul><h2>He picked up himself</h2><ul>${list('noticed')}</ul><h2>Your days</h2><ul>${Object.keys(d.days).sort().reverse().slice(0, 14).map(k => `<li>${safe(whatDidYouDo([k], k))}</li>`).join('') || '<li class="dim">Nothing yet.</li>'}</ul>`);
    return out;
  }

  return {
    remember, forget, wipe, find, forPrompt, day, whatDidYouDo, listen, reflect, page, save, flip, dayKey, get broken() { return broken; },
    get facts() { return d.facts; }, get days() { return d.days; }, get waiting() { return heard.length; },
    get contacts() { return d.contacts; }, contact(name, email) { d.contacts[String(name).toLowerCase().trim()] = email; dirty = true; save(); },
    // the end of the last conversation, if it was less than 12 hours ago
    turns() { return (d.turns || []).filter(t => +now() - t.at < 12 * 3600e3).map(({ role, content }) => ({ role, content })); },
    saveTurns(turns) { d.turns = turns.slice(-10).map(t => ({ role: t.role, content: String(t.content).slice(0, 600), at: +now() })); dirty = true; },
  };
}
module.exports = { createMemory, words, SECRET, flip, dayKey };
