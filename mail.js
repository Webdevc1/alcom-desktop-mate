// Real email through your own Gmail, with an "app password" (a separate 16-letter key that you can switch off any time).
// He writes a draft, reads it to you, and only sends it after "yes, send it". Reading: only who and what about, never marked as read.
const tls = require('tls');
const crypto = require('crypto');

const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');
const ADDRESS = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const oneLine = s => String(s || '').replace(/[\r\n\0]+/g, ' ').trim();
const word = s => (/^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s) + '?=');
const quoted = s => '"' + oneLine(s).replace(/[\\"]/g, '\\$&') + '"';

function connect({ host, port, tls: opt = {} }, wait = 20000) {
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host, port, servername: host, ...opt });
    let buf = '', want = null, dead = null;
    const fail = e => { dead = e; if (want) { const w = want; want = null; w.reject(e); } reject(e); };
    s.setEncoding('latin1'); s.setTimeout(wait, () => s.destroy(new Error('the mail server didn\'t answer')));
    s.on('error', fail); s.on('close', () => fail(new Error('the mail server hung up')));
    const check = () => { if (!want) return; const n = want.test(buf); if (n > 0) { const w = want, got = buf.slice(0, n); buf = buf.slice(n); want = null; w.resolve(got); } };
    s.on('data', d => { buf += d; if (buf.length > 4e6) s.destroy(new Error('too much mail at once')); check(); });
    // test(buffer) says how many letters make one whole answer, or 0
    const read = test => new Promise((res, rej) => { if (dead) return rej(dead); want = { test, resolve: res, reject: rej }; check(); });
    s.once('secureConnect', () => resolve({ write: t => s.write(t, 'utf8'), read, end: () => { s.removeAllListeners('close'); s.removeAllListeners('error'); s.on('error', () => { }); s.end(); } }));
  });
}
const whole = b => { const m = b.match(/^(?:\d{3}-[^\r\n]*\r\n)*\d{3}(?: [^\r\n]*)?\r\n/); return m ? m[0].length : 0; };

async function sendMail(account, { to, subject, body, fromName = '' }, server = { host: 'smtp.gmail.com', port: 465 }) {
  if (!ADDRESS.test(to) || !ADDRESS.test(account.user)) throw new Error('that is not a proper email address');
  const c = await connect(server);
  const step = async (line, ok, what) => { if (line !== null) c.write(line + '\r\n'); const r = await c.read(whole); if (!ok.test(r)) { const e = new Error(what || oneLine(r).slice(0, 160)); e.code = r.slice(0, 3); throw e; } return r; };
  try {
    await step(null, /^220/); await step('EHLO alcom.local', /^250/);
    await step('AUTH PLAIN ' + b64(`\0${account.user}\0${account.pass}`), /^235/, 'Gmail didn\'t accept the app password');
    await step(`MAIL FROM:<${account.user}>`, /^250/); await step(`RCPT TO:<${to}>`, /^25/, `Gmail refused the address ${to}`); await step('DATA', /^354/);
    const text = b64(String(body).replace(/\r?\n/g, '\r\n')).replace(/(.{76})/g, '$1\r\n');
    await step([`From: ${fromName ? word(oneLine(fromName)).startsWith('=?') ? word(oneLine(fromName)) : quoted(fromName) : ''} <${account.user}>`.replace(/^From:  </, 'From: <'), `To: <${to}>`, `Subject: ${word(oneLine(subject))}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
      `Message-ID: <${crypto.randomUUID()}@${account.user.split('@')[1]}>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', text, '.'].join('\r\n'), /^250/);
    try { c.write('QUIT\r\n'); } catch { }
  } finally { c.end(); }
}

const decode = s => String(s || '').replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (_, cs, k, v) => { const b = /b/i.test(k) ? Buffer.from(v, 'base64') : Buffer.from(v.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1'); try { return new TextDecoder(cs).decode(b); } catch { return b.toString('utf8'); } });
// The newest unread mails in your main tab: [{ from, subject }]
async function unread(account, most = 5, server = { host: 'imap.gmail.com', port: 993 }) {
  const c = await connect(server); let n = 0;
  const cmd = async (line, what) => { const tag = 'a' + ++n; c.write(`${tag} ${line}\r\n`); const r = await c.read(b => { const m = b.match(new RegExp(`(?:^|\\r\\n)${tag} (OK|NO|BAD)[^\\r\\n]*\\r\\n`)); return m ? m.index + m[0].length : 0; }); if (!new RegExp(`(?:^|\\r\\n)${tag} OK`).test(r)) throw new Error(what || oneLine(r).slice(-160)); return r; };
  try {
    await c.read(b => { const i = b.indexOf('\r\n'); return i < 0 ? 0 : i + 2; });
    await cmd(`LOGIN ${quoted(account.user)} ${quoted(account.pass)}`, 'Gmail didn\'t accept the app password');
    await cmd('EXAMINE INBOX');                                           // look, but change nothing
    const ids = ((await cmd('UID SEARCH X-GM-RAW "category:primary is:unread newer_than:7d"')).match(/\* SEARCH([ \d]*)/) || [, ''])[1].trim().split(/\s+/).filter(Boolean);
    if (!ids.length) return { count: 0, list: [] };
    const r = await cmd(`UID FETCH ${ids.slice(-most).join(',')} (BODY.PEEK[HEADER.FIELDS (FROM SUBJECT)])`);
    const list = [...r.matchAll(/\{(\d+)\}\r\n/g)].map(m => r.slice(m.index + m[0].length, m.index + m[0].length + +m[1]).replace(/\r\n[ \t]+/g, ' ')).map(h => {
      const f = k => decode(Buffer.from((h.match(new RegExp(`^${k}: *(.*)$`, 'im')) || [, ''])[1].trim(), 'latin1').toString('utf8')), from = f('From');
      return { from: (from.match(/^"?([^"<]+?)"? *</) || [, from.replace(/[<>]/g, '')])[1].slice(0, 60), subject: f('Subject').slice(0, 120) || '(no subject)' };
    }).reverse();
    return { count: ids.length, list };
  } finally { c.end(); }
}

// ---------- writing the draft ----------
const nums = t => (String(t).match(/\d+/g) || []);
async function draft(ask, { name, notes, me }) {
  const plain = String(notes).trim().replace(/^(that|saying that|saying|to say that|to say|about)\s+/i, m => (/about/i.test(m) ? 'This is about ' : '')), body0 = `Hi ${name},\n\n${plain[0]?.toUpperCase() || ''}${plain.slice(1)}${/[.!?]$/.test(plain) ? '' : '.'}\n\n${me}`;
  const simple = { subject: plain.replace(/[.!?].*$/, '').split(' ').slice(0, 7).join(' ').replace(/^./, c => c.toUpperCase()), body: body0 };
  const r = await ask('You write short emails for him. Use only what he said: add no facts, promises, dates, numbers, names or reasons of your own. Polite, plain, first person. Answer only with JSON: {"subject": "...", "body": "..."}. The body starts with a greeting and ends with his name.', `To: ${name}\nFrom: ${me}\nWhat he wants to say: ${notes}`);
  try {
    const m = JSON.parse(String(r).match(/\{[\s\S]*\}/)[0]), body = String(m.body).trim(), subject = oneLine(m.subject).slice(0, 120);
    const made = nums(body + ' ' + subject).some(n => !nums(notes).includes(n)) || /\[[^\]]*\]|https?:/i.test(body) && !/https?:/i.test(notes);        // an invented number, or "[your name]"
    if (body.length > 15 && body.length < 2500 && subject && !made) return { subject, body };
  } catch { }
  return simple;
}
module.exports = { sendMail, unread, draft, ADDRESS, decode };
