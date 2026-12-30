// Talk to him from your phone, anywhere, through your own private Telegram bot.
// Your PC asks Telegram for new messages; nothing on your PC is opened to the internet. Only the one person who typed the pairing code is heard.
// What you write to him and what he answers goes through Telegram's servers.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// command(text) -> { text }     answer(id, yes) / answerText(text) -> bool     owner() / setOwner(id)
function createPhone({ token, owner, setOwner, command, answer, answerText, log = () => { }, changed = () => { }, base = 'https://api.telegram.org', fetch: get = (...a) => fetch(...a), now = Date.now }) {
  let on = false, offset = 0, state = 'off', why = '', bot = '', code = '', codeAt = 0, tries = 0, stopper = null, chain = Promise.resolve();
  const set = (s, w = '') => { if (s === state && w === why) return; state = s; why = w; changed(); };
  const newCode = () => { code = String(crypto.randomInt(100000, 1000000)); codeAt = now(); tries = 0; changed(); };
  async function api(method, body = {}, ms = 20000) {
    const form = body instanceof FormData, signal = AbortSignal.any([AbortSignal.timeout(ms), ...(stopper ? [stopper.signal] : [])]);
    let r; try { r = await get(`${base}/bot${token()}/${method}`, { method: 'POST', ...(form ? { body } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), signal }); }
    catch (e) { throw new Error(e.name === 'TimeoutError' ? 'timed out' : 'no connection'); }                // never let the address, with the token in it, reach the log
    const d = await r.json().catch(() => ({}));
    if (!d.ok) { const e = new Error(d.description || 'HTTP ' + r.status); e.code = d.error_code || r.status; e.after = d.parameters?.retry_after; throw e; }
    return d.result;
  }
  async function send(text, extra = {}) {
    if (!on || !owner()) return false;
    const all = String(text || '').match(/[\s\S]{1,3900}/g) || [];
    try { for (const [i, part] of all.entries()) await api('sendMessage', { chat_id: owner(), text: part, link_preview_options: { is_disabled: true }, ...(i === all.length - 1 ? extra : {}) }); return true; } catch (e) { log('phone: ' + e.message); return false; }
  }
  // "you sure?" on the phone. Something final has no button: it has to be typed.
  const ask = m => send(`${m.ask}${m.detail ? `\n\n${m.detail}` : ''}${m.word && m.word !== 'send' ? `\n\nType: yes, ${m.word === 'delete' ? 'delete it' : 'really'}` : ''}`,
    { reply_markup: { inline_keyboard: [[...(m.word && m.word !== 'send' ? [] : [{ text: m.word === 'send' ? 'Send it' : 'Do it', callback_data: 'y:' + m.id }]), { text: 'No', callback_data: 'n:' + m.id }]] } });
  async function sendFile(file, kind = 'document') {
    const f = new FormData(); f.append('chat_id', String(owner())); f.append(kind, new Blob([Buffer.isBuffer(file) ? file : fs.readFileSync(file)]), Buffer.isBuffer(file) ? 'screen.png' : path.basename(file));
    await api(kind === 'photo' ? 'sendPhoto' : 'sendDocument', f, 120000);
  }
  async function handle(u) {
    const cb = u.callback_query, m = u.message, who = cb?.from || m?.from; if (!who) return;
    const mine = owner() && String(who.id) === String(owner());
    if (cb) { if (!mine) return; const [k, id] = String(cb.data).split(':'); const ok = answer(id, k === 'y'); api('answerCallbackQuery', { callback_query_id: cb.id, ...(ok ? {} : { text: 'Too late, that question is gone.' }) }).catch(() => { }); if (cb.message) api('editMessageReplyMarkup', { chat_id: owner(), message_id: cb.message.message_id }).catch(() => { }); return; }
    if (m.chat?.type !== 'private') return;
    const text = String(m.text || '').trim();
    if (!mine) {
      if (owner()) return;                                                 // a stranger found the bot: silence
      if (now() - codeAt > 15 * 60000) newCode();
      if (text.replace(/\D/g, '') === code && tries < 5) { setOwner(who.id); code = ''; set('on'); await send('Paired. It\'s just you and me here. Tell me what to do, like "open YouTube", "how are my projects" or "what\'s on today".'); return; }
      if (/\d{6}/.test(text) && ++tries >= 5) { newCode(); log('phone: five wrong codes, made a new one'); }
      await api('sendMessage', { chat_id: m.chat.id, text: 'Type the 6-digit code from Alcom\'s settings on your PC.' }).catch(() => { });
      return;
    }
    if (!text) { await send('I can only read text here. The microphone on your phone\'s keyboard works well.'); return; }
    if (/^\/start\b/.test(text)) { await send('Hey, I\'m here. What do you need?'); return; }
    if (now() / 1000 - m.date > 180) { await send(`I was off when you wrote "${text.slice(0, 60)}". Say it again if you still want it.`); return; }
    if (answerText(text)) return;                                          // a typed yes or no
    // one after the other, and the listening goes on so that a "yes" can arrive
    chain = chain.then(async () => { api('sendChatAction', { chat_id: owner(), action: 'typing' }).catch(() => { }); const r = await command(text.replace(/^(hey )?(captain|alcom)[, ]+/i, '')); if (r?.text) await send(r.text); }).catch(e => { log('phone: ' + e.message); return send('Something broke on my side. It\'s in my log.'); });
  }
  async function loop() {
    let wait = 2000;
    while (on) {
      try {
        if (!bot) { bot = (await api('getMe')).username; if (!owner()) newCode(); set(owner() ? 'on' : 'pairing'); }
        const list = await api('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] }, 65000);
        wait = 2000; set(owner() ? 'on' : 'pairing');
        for (const u of list) { offset = u.update_id + 1; if (on) await handle(u); }
      } catch (e) {
        if (!on) break;
        if (e.code === 401 || e.code === 404) { set('error', 'Telegram doesn\'t know that bot token'); on = false; break; }
        set('error', e.code === 409 ? 'another program is using this bot' : 'can\'t reach Telegram, trying again'); log('phone: ' + e.message);
        await new Promise(r => setTimeout(r, (e.after || 0) * 1000 || wait)); wait = Math.min(60000, wait * 2);
      }
    }
  }
  return {
    start() { if (on || !token()) return; on = true; bot = ''; stopper = new AbortController(); set('starting'); loop(); },
    stop() { on = false; stopper?.abort(); stopper = null; set('off'); },
    unpair() { setOwner(null); if (on) { newCode(); set('pairing'); } },
    send, ask, sendFile, get state() { return { state, why, bot, code: state === 'pairing' ? code : '', paired: !!owner() }; },
  };
}
module.exports = { createPhone };
