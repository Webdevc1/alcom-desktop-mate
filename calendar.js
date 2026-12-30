// His calendar: events and reminders you tell him (calendar.json, only on this PC), plus your Google Calendar to read.
// Google is read through its "secret address in iCal format". He can't write to it: for a new event he can open Google's own filled-in page.
const fs = require('fs');
const path = require('path');

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const NUM = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
const DAY = 86400000;
const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// ---------- "tomorrow at 5", "on friday evening", "2 january at 10:30 am" ----------
// Returns { at, allDay, dayGiven, rest } or null. rest = your words without the time.
function when(text, now = new Date()) {
  let t = ' ' + String(text || '').replace(/\s+/g, ' ').trim() + ' ', day = null, h = null, m = 0;
  const M = MONTHS.map(x => `${x}|${x.slice(0, 3)}`).join('|') + '|sept', D = DAYS.join('|');
  const cut = (re, f) => { const x = t.match(re); if (!x || f(x) === false) return false; t = t.slice(0, x.index) + ' ' + t.slice(x.index + x[0].length); return true; };
  const month = s => { const i = MONTHS.findIndex(x => x.startsWith(s.toLowerCase().slice(0, 3))); return i; };
  const date = (dd, mm, yy) => { const y = yy ? +yy : now.getFullYear(); let d = new Date(y, mm, +dd); if (d.getMonth() !== mm) return false; if (!yy && d < midnight(now)) d = new Date(y + 1, mm, +dd); day = d; };
  cut(/ (?:on |by )?(?:the )?day after tomorrow\b/i, () => { day = plus(now, 2); }) || cut(/ (?:for |on )?tomorrow\b/i, () => { day = plus(now, 1); }) || cut(/ (?:for )?today\b/i, () => { day = midnight(now); }) || cut(/ tonight\b/i, () => { day = midnight(now); if (h === null) h = -20; })
    || cut(new RegExp(` (?:on )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${M})\\b(?:,? (20\\d\\d))?`, 'i'), x => date(x[1], month(x[2]), x[3]))
    || cut(new RegExp(` (?:on )?(${M}) (?:the )?(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)(?:,? (20\\d\\d))?`, 'i'), x => date(x[2], month(x[1]), x[3]))
    || cut(new RegExp(` (?:on |by |this |coming |next )*(${D})\\b`, 'i'), x => { let n = (DAYS.indexOf(x[1].toLowerCase()) - now.getDay() + 7) % 7; if (!n) n = 7; day = plus(now, n); })
    || cut(/ in (\d+|one|two|three|four|five|six|seven) days?\b/i, x => { day = plus(now, NUM.indexOf(x[1].toLowerCase()) > 0 ? NUM.indexOf(x[1].toLowerCase()) : +x[1]); });
  const hour = s => (NUM.indexOf(String(s).toLowerCase()) > 0 ? NUM.indexOf(String(s).toLowerCase()) : +s);
  const H = `(\\d{1,2}|${NUM.slice(1).join('|')})`;
  let part = '';
  cut(/ (?:in the |this )?(morning|afternoon|evening|night)\b/i, x => { part = x[1].toLowerCase(); });
  const set = (hh, mm, ap) => {
    let x = hour(hh); if (x > 23 || +mm > 59) return false;
    ap = String(ap || '').replace(/[. ]/g, '').toLowerCase();
    if (!ap && x <= 12 && part) ap = part === 'morning' ? 'am' : x === 12 ? 'pm' : 'pm';
    if (ap === 'pm' && x < 12) x += 12; else if (ap === 'am' && x === 12) x = 0;
    else if (!ap && x >= 1 && x <= 7 && !/^0/.test(hh)) x += 12;                  // "at 5" is the afternoon
    h = x; m = +mm || 0;
  };
  cut(new RegExp(` (?:at |by |from )?${H}(?:[:.](\\d\\d))? ?(a\\.?m\\.?|p\\.?m\\.?)(?= |,|$)`, 'i'), x => set(x[1], x[2], x[3])) || cut(/ (?:at |by )?(\d{1,2}):(\d\d)\b/, x => set(x[1], x[2])) || cut(new RegExp(` (?:at|by) half past ${H}\\b`, 'i'), x => set(x[1], 30))
    || cut(/ (?:at )?noon\b/i, () => { h = 12; }) || cut(/ (?:at )?midnight\b/i, () => { h = 24; }) || cut(new RegExp(` (?:at|by) ${H}(?: o'?clock)?(?= |,|$)(?! (?:percent|%))`, 'i'), x => set(x[1], 0));
  if (h !== null && h < 0) h = part ? null : 20;
  if (h === null && part) h = { morning: 9, afternoon: 14, evening: 18, night: 20 }[part];
  if (!day && h === null) return null;
  const allDay = h === null, base = day || midnight(now);
  let at = new Date(base.getFullYear(), base.getMonth(), base.getDate(), allDay ? 0 : h, m);
  if (!day && at <= now) at = plus(at, 1), at.setHours(h, m);
  return { at, allDay, dayGiven: !!day, rest: t.replace(/\s+/g, ' ').replace(/^ (?:to |that |about )/i, ' ').trim().replace(/[ ,]+$|^[ ,]+/g, '').replace(/ (?:on|at|for|to|in)$/i, '') };
}

// ---------- reading a Google / iCal file ----------
// Local clock time in some zone -> the real moment
function inZone(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const shift = t => { try { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(t).map(x => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t; } catch { return -new Date(t).getTimezoneOffset() * 60000; } };
  let t = guess - shift(guess); t = guess - shift(t); return new Date(t);
}
function icsDate(params, v) {
  const m = v.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?/); if (!m) return null;
  const n = m.slice(1, 7).map(Number);
  if (!m[4]) return { at: new Date(n[0], n[1] - 1, n[2]), allDay: true, wall: n, tz: null };
  if (m[7]) return { at: new Date(Date.UTC(n[0], n[1] - 1, n[2], n[3], n[4], n[5])), wall: n, tz: 'UTC' };
  const tz = (params.match(/TZID=([^;:]+)/) || [])[1] || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return { at: inZone(...n, tz), wall: n, tz };
}
const text = v => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
function readIcs(src, from, to) {
  const out = [], moved = new Set();
  const events = String(src).replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1).map(b => {
    const e = { ex: [] };
    for (const line of b.split('END:VEVENT')[0].replace(/BEGIN:VALARM[\s\S]*?END:VALARM/g, '').split(/\r?\n/)) {
      const m = line.match(/^([A-Z-]+)((?:;[^:]*)?):(.*)$/); if (!m) continue;
      const [, k, p, v] = m;
      if (k === 'DTSTART') e.start = icsDate(p, v); else if (k === 'DTEND') e.end = icsDate(p, v); else if (k === 'SUMMARY') e.title = text(v); else if (k === 'LOCATION') e.where = text(v); else if (k === 'UID') e.uid = v;
      else if (k === 'STATUS') e.status = v; else if (k === 'RRULE') e.rule = Object.fromEntries(v.split(';').map(x => x.split('='))); else if (k === 'EXDATE') e.ex.push(...v.split(',').map(x => +icsDate(p, x)?.at)); else if (k === 'RECURRENCE-ID') e.of = +icsDate(p, v)?.at;
    }
    return e;
  }).filter(e => e.start);
  for (const e of events) if (e.of) moved.add(e.uid + e.of);
  const add = (e, at) => { if (at < to && at >= from && e.status !== 'CANCELLED') out.push({ title: e.title || 'something', at: +at, allDay: !!e.start.allDay, where: e.where || '', google: true, mins: e.end ? Math.round((e.end.at - e.start.at) / 60000) : 0 }); };
  for (const e of events) {
    if (!e.rule) { add(e, e.start.at); continue; }
    const r = e.rule, every = +r.INTERVAL || 1, w = e.start.wall, last = r.UNTIL ? +icsDate('', r.UNTIL).at + (r.UNTIL.length === 8 ? DAY : 0) : Infinity;
    const byday = (r.BYDAY || '').split(',').filter(Boolean).map(x => ({ n: parseInt(x) || 0, d: ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(x.slice(-2)) }));
    let left = +r.COUNT || Infinity;
    const start = Date.UTC(w[0], w[1] - 1, w[2]);                          // counted in calendar days, so clock changes don't move it
    for (let i = 0; i < 366 * 30 && left > 0; i++) {
      const c = new Date(start + i * DAY), dd = c.getUTCDate(), wd = c.getUTCDay(), months = (c.getUTCFullYear() - w[0]) * 12 + c.getUTCMonth() - (w[1] - 1);
      const inMonth = new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 1, 0)).getUTCDate();
      const nth = byday.some(b => b.d === wd && (!b.n || b.n === Math.ceil(dd / 7) || b.n === -Math.ceil((inMonth - dd + 1) / 7)));
      const s0 = new Date(start).getUTCDay(), week = Math.floor((i + (s0 + 6) % 7) / 7);                    // weeks start on Monday
      const hit = r.FREQ === 'DAILY' ? i % every === 0 && (!byday.length || nth) : r.FREQ === 'WEEKLY' ? week % every === 0 && (byday.length ? byday.some(b => b.d === wd) : wd === s0)
        : r.FREQ === 'MONTHLY' ? months % every === 0 && (byday.length ? nth : r.BYMONTHDAY ? r.BYMONTHDAY.split(',').some(x => +x === dd || +x < 0 && inMonth + +x + 1 === dd) : dd === w[2])
          : r.FREQ === 'YEARLY' ? months % (12 * every) === 0 && c.getUTCMonth() === w[1] - 1 && dd === w[2] : i === 0;
      if (!hit) continue;
      const at = e.start.allDay ? new Date(c.getUTCFullYear(), c.getUTCMonth(), dd) : inZone(c.getUTCFullYear(), c.getUTCMonth() + 1, dd, w[3], w[4], w[5], e.start.tz);
      if (at > last || at >= to) break;
      left--;
      if (!e.ex.includes(+at) && !moved.has(e.uid + +at)) add(e, at);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

// ---------- the calendar ----------
const clock = d => { d = new Date(d); return `${d.getHours() % 12 || 12}${d.getMinutes() ? ':' + String(d.getMinutes()).padStart(2, '0') : ''} ${d.getHours() < 12 ? 'am' : 'pm'}`; };
function dayName(at, now = new Date()) {
  const n = Math.round((midnight(new Date(at)) - midnight(now)) / DAY), d = new Date(at);
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 1 && n < 7 ? 'on ' + DAYS[d.getDay()][0].toUpperCase() + DAYS[d.getDay()].slice(1) : `on ${d.getDate()} ${MONTHS[d.getMonth()][0].toUpperCase() + MONTHS[d.getMonth()].slice(1)}`;
}
function createCalendar(file, { now = () => new Date(), log = () => { }, link = () => '', fetch: get = (...a) => fetch(...a) } = {}) {
  let d = { events: [], told: {} }, ics = '', icsAt = 0, icsWhy = '';
  if (file) try { d = { ...d, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (e) { if (e.code !== 'ENOENT') { try { fs.copyFileSync(file, file + '.broken'); } catch { } log('calendar: ' + e.message); } }
  const save = () => { if (!file) return; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(d, null, 1)); fs.renameSync(file + '.tmp', file); };
  async function refresh(force) {
    const url = link(); if (!url) { ics = ''; icsWhy = ''; return; }
    if (!force && +now() - icsAt < 10 * 60000) return;
    icsAt = +now();
    try {
      if (!/^https:\/\//i.test(url)) throw new Error('that is not an https address');
      const r = await get(url, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('HTTP ' + r.status);
      const t = await r.text(); if (!/BEGIN:VCALENDAR/.test(t)) throw new Error('that address has no calendar in it');
      ics = t; icsWhy = '';
    } catch (e) { icsWhy = e.message; log('calendar: Google: ' + e.message); }
  }
  function between(from, to) { return [...d.events.filter(e => e.at >= +from && e.at < +to), ...(ics ? readIcs(ics, from, to) : [])].sort((a, b) => a.at - b.at); }
  function add({ title, at, allDay = false, reminder = false }) {
    const e = { id: Math.random().toString(36).slice(2, 9), title, at: +at, allDay, reminder }; d.events.push(e);
    d.events = d.events.filter(x => x.at > +now() - 90 * DAY); save(); return e;
  }
  function remove(id) { const n = d.events.length; d.events = d.events.filter(e => e.id !== id); save(); return d.events.length < n; }
  const label = e => (e.allDay ? e.title : `${e.title} at ${clock(e.at)}`);
  // every 20 seconds: is it time to say something? Events 10 minutes before, reminders on the dot.
  function due() {
    const t = +now(), out = [];
    for (const e of between(new Date(t - 12 * 3600e3), new Date(t + 11 * 60000))) {
      if (e.allDay) continue;
      const key = (e.id || e.title) + e.at, first = e.at - (e.reminder ? 0 : 10 * 60000);
      if (d.told[key] || t < first || (!e.reminder && t > e.at + 60000)) continue;
      d.told[key] = t;
      const late = t - e.at > 5 * 60000, mins = Math.round((e.at - t) / 60000);
      out.push(e.reminder ? (late ? `I was off at ${clock(e.at)}. You wanted a reminder: ${e.title}.` : `Hey, reminder: ${e.title}.`) : mins > 0 ? `${e.title} is in ${mins} minute${mins === 1 ? '' : 's'}.` : `${e.title} is starting now.`);
    }
    if (out.length) { for (const k of Object.keys(d.told)) if (t - d.told[k] > 3 * DAY) delete d.told[k]; save(); }
    return out;
  }
  const googlePage = e => { const f = x => new Date(x).toISOString().replace(/[-:]|\.\d+/g, ''), p = n => String(n).padStart(2, '0'), s = new Date(e.at), n = plus(s, 1), day = x => `${x.getFullYear()}${p(x.getMonth() + 1)}${p(x.getDate())}`;
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.title)}&dates=${e.allDay ? `${day(s)}/${day(n)}` : `${f(e.at)}/${f(e.at + 3600e3)}`}`; };
  return { add, remove, between, refresh, due, label, googlePage, get events() { return d.events; }, get why() { return icsWhy; }, get linked() { return !!link(); } };
}
module.exports = { createCalendar, when, readIcs, clock, dayName, midnight, plus };
