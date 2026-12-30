// Everything he did on the PC: one line per action in logs\actions.jsonl, and a page to read it.
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, 'logs', 'actions.jsonl'), PAGE = path.join(__dirname, 'logs', 'what-he-did.html');
const PRIVATE = new Set(['clipboard', 'type_text', 'write_mail', 'look_at_screen', 'check_mail', 'remember', 'recall', 'forget', 'save_contact']);          // what you copy or type isn't written down

function record(e) {
  try {
    const x = { ...e, args: Object.fromEntries(Object.entries(e.args || {}).filter(([k]) => !k.startsWith('_'))) };
    if (PRIVATE.has(x.tool)) { x.args = { action: x.args.action, letters: String(x.args.text || '').length }; x.result = ''; if (x.tool !== 'clipboard') x.heard = x.tool.replace(/_/g, ' ') + ' …'; }
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    if (fs.existsSync(FILE) && fs.statSync(FILE).size > 2e6) fs.renameSync(FILE, FILE + '.old');
    fs.appendFileSync(FILE, JSON.stringify(x) + '\n');
  } catch { }
}
const safe = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
function page() {
  let rows = [];
  try { rows = fs.readFileSync(FILE, 'utf8').trim().split('\n').slice(-400).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse(); } catch { }
  const how = r => r.risk === 'never' ? ['Refused', 'bad'] : r.said === 'no' ? ['You said no', 'dim'] : !r.ok ? ['Failed', 'bad'] : r.proof === 'no' ? ['Didn\'t work', 'bad'] : r.proof === 'yes' ? ['Checked, it worked', 'good'] : ['Done, couldn\'t check', 'dim'];
  const html = `<!doctype html><meta charset="utf-8"><title>What Alcom did</title><meta name="viewport" content="width=device-width"><style>
body{font:16px/1.5 "Segoe UI",sans-serif;background:#071a24;color:#e6f3f6;margin:0;padding:28px max(5vw,16px)}h1{font-size:30px;margin:0 0 4px}p{color:#9cc2cc;margin:0 0 20px}
article{border-top:1px solid #1d3f4d;padding:12px 0;display:grid;grid-template-columns:150px minmax(0,1fr) 180px;gap:4px 20px}time,.dim{color:#9cc2cc}.good{color:#7ff0c0}.bad{color:#ffab91}code{display:block;overflow-wrap:anywhere;color:#9cc2cc;font:14px Consolas,monospace}
@media(max-width:700px){article{grid-template-columns:1fr}}</style><h1>What Alcom did</h1><p>${rows.length ? 'The newest first. What you type or copy is not written down.' : 'Nothing yet. Tell him to do something.'}</p>` +
    rows.map(r => { const [t, c] = how(r); return `<article><time>${safe(new Date(r.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</time><div>${safe(r.heard || '(from the chat)')}<code>${safe(r.tool.replace(/_/g, ' '))} ${safe(Object.values(r.args || {}).filter(v => v !== undefined && v !== '').join(', '))}</code>${r.note || (!r.ok && r.result) ? `<code>${safe(r.note || r.result)}</code>` : ''}</div><span class="${c}">${t}</span></article>`; }).join('');
  fs.mkdirSync(path.dirname(PAGE), { recursive: true }); fs.writeFileSync(PAGE, html); return PAGE;
}
module.exports = { record, page };
