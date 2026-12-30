// Did it really happen? After doing something, he looks at the PC instead of trusting that "no error" means "done".
//   before(name, args)            what it looked like before
//   after(name, args, was, r)     { proof: 'yes' | 'no' | 'unknown', note }
const wait = ms => new Promise(r => setTimeout(r, ms));

function createProof({ windows, call, read, norm, score }) {
  // Keep looking until it's true or time is up. Apps take a while to show a window.
  async function until(test, ms, every = 250) {
    const end = Date.now() + ms;
    for (;;) { const v = await test(); if (v) return v; if (Date.now() >= end) return null; await wait(every); }
  }
  const yes = (note = '') => ({ proof: 'yes', note }), no = note => ({ proof: 'no', note }), unknown = (note = '') => ({ proof: 'unknown', note });
  const ids = list => new Set(list.map(w => w.hwnd));
  const fits = (w, name) => score(name, w.proc) >= 0.6 || score(name, w.title) >= 0.6 || norm(w.title).includes(norm(name)) || (norm(name).split(' ')[0].length > 2 && norm(w.proc).startsWith(norm(name).split(' ')[0]));

  return {
    async before(name, args) {
      if (name === 'open_app' || name === 'open_folder' || name === 'open_file' || name === 'open_website' || name === 'search_web') return { list: await windows() };
      if (name === 'media_control' && args.action !== 'status') { const r = await call('media', { action: 'status' }); return { media: r.ok ? r.sessions : null }; }
      if (name === 'save_note') return { size: read.size() };
      return {};
    },
    async after(name, args, was, r) {
      if (!r.ok) return no(r.result);
      switch (name) {
        case 'open_app': {
          const app = r.name || args.name, old = ids(was.list || []);
          const w = await until(async () => { const l = await windows(); return l.find(x => fits(x, app) && !old.has(x.hwnd)) || l.find(x => fits(x, app) && !x.min) || l.find(x => fits(x, args.name) && !x.min); }, 9000);
          if (w) return yes();
          const fresh = (await windows()).filter(x => !old.has(x.hwnd));
          return fresh.length ? unknown(`a window called "${fresh[0].title.slice(0, 40)}" opened`) : no(`I started ${app}, but no window showed up after 9 seconds`);
        }
        case 'open_folder': case 'open_file': case 'open_website': case 'search_web': {
          const old = new Map((was.list || []).map(w => [w.hwnd, w.title]));
          const w = await until(async () => (await windows()).find(x => !old.has(x.hwnd) || old.get(x.hwnd) !== x.title), 5000);
          return w ? yes() : unknown('I didn\'t see a window change');            // it may have been open already
        }
        case 'window_control': {
          const h = args._window?.hwnd; if (!h) return unknown();
          if (args.action === 'close') return await until(async () => !(await windows()).some(x => x.hwnd === h), 4000) ? yes() : no('it\'s still open, maybe it\'s asking you to save');
          const want = args.action === 'minimize';
          if (args.action === 'minimize' || args.action === 'restore' || args.action === 'maximize') return await until(async () => { const x = (await windows()).find(y => y.hwnd === h); return x && x.min === want; }, 1500) ? yes() : no('the window didn\'t move');
          if (args.action === 'focus') { const f = await until(async () => { const s = await call('foreground'); return s.ok ? (String(s.hwnd) === String(h)) || null : 'no idea'; }, 1500); return f === 'no idea' ? unknown() : f ? yes() : no('Windows kept another window in front'); }
          return unknown();
        }
        case 'set_volume': {
          const s = await call('volume_get'); if (!s.ok) return unknown();
          if (args.action === 'mute' || args.action === 'unmute') return s.muted === (args.action === 'mute') ? yes() : no('the sound didn\'t change');
          if (args.action === 'set') return Math.abs(s.level - Math.round(+args.level || 0)) <= 2 ? yes() : no(`the volume is still at ${s.level}`);
          return yes();
        }
        case 'set_brightness': { const s = await call('brightness_get'); return !s.ok ? unknown() : Math.abs(s.level - Math.round(+args.level)) <= 5 ? yes() : no(`the brightness is still at ${s.level}`); }
        case 'media_control': {
          if (args.action === 'status' || !was.media) return unknown();
          const app = r.app, find = l => l.find(x => x.app === app) || l[0];
          const want = { play: 'Playing', pause: 'Paused' }[args.action];
          const old = find(was.media) || {};
          const s = await until(async () => { const q = await call('media', { action: 'status' }); if (!q.ok) return 'no idea'; const x = find(q.sessions || []); if (!x) return null;
            if (want) return x.status === want || null; if (args.action === 'next' || args.action === 'previous') return x.title !== old.title || null; return x.status !== old.status || null; }, 2500);
          return s === 'no idea' ? unknown() : s ? { ...yes(), now: s.title } : no(want === 'Playing' ? 'the player still isn\'t playing' : want ? 'the player is still going' : 'the song didn\'t change');
        }
        case 'clipboard': { if (args.action !== 'write') return yes(); const s = await call('clipboard_get'); return s.ok && String(s.text).trim() === String(args.text || '').trim() ? yes() : no('the clipboard has something else on it'); }
        case 'save_note': return read.size() > was.size && read.tail().includes(String(args.text || '').trim().slice(-60)) ? yes() : no('the note isn\'t in the file');
        case 'delete_file': return (await call('exists', { path: args.path })).exists === false ? yes() : no('the file is still there');
        case 'type_text': case 'power': case 'focus_session': return unknown();
        default: return r.proof ? { proof: r.proof, note: r.note || '' } : unknown();
      }
    },
  };
}
module.exports = { createProof };
