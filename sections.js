/* YG Fund – dashboard, To-Do list, fundraiser accounts, shuls.
   Loaded BEFORE app.js; only defines functions (uses app.js globals at call time). */
'use strict';

// ---------- tasks: private / two people ----------
const myKey = () => (myEmail || '').toLowerCase();
// A private task is seen only by the person who made it (UI filter + RLS on events, see SETUP.sql).
const taskVisible = x => x && x.title && !x.del && (!x.priv || (x.owner || '').toLowerCase() === myKey()) && (x.area || 'fund') === (AREA || 'fund');   // tuition tasks (area 'tu') only in the tuition area
// owner (v1.84): a task can be for several people – `whos` [names]; who/who2 = the first two (older tasks only have those)
const taskWhos = x => Array.isArray(x.whos) ? x.whos.filter(Boolean) : [x.who, x.who2].filter(Boolean);
const taskMine = x => taskWhos(x).includes(me);
// owner (v1.52): office work shows a task only once its day has come (no date = right away)
const taskDue = x => !x.due || x.due <= todayS();
// when a task "arrives" for the 🔔 popup / seen marks: created, or the start of its day if that is later
const taskArr = x => { const d = x.due ? new Date(x.due + 'T00:00:00').toISOString() : ''; let a = (x.created || '') > d ? (x.created || '') : d; const s = (x.sent || {})[me]; return s && s > a ? s : a; };   // v2.61: sent on to me later = arrives then
// owner (v1.85): "אחראי" (who calls an account) can be several people – acct.asg [names]; acct.assigned = the first
const acctWhos = st => { st = st || {}; return Array.isArray(st.asg) ? st.asg.filter(Boolean) : [st.assigned].filter(Boolean); };
const asgP = l => { l = [...new Set((l || []).filter(Boolean))]; return { assigned: l[0] || '', asg: l }; };
const taskWho = x => taskWhos(x).join(' + ') || 'נישט צוגעטיילט';
// Every event on a private task carries priv+owner, so the database never shows it to others.
// Each team member has a colour (order of the team list); a task shows the colour of the one who asked for it.
// No red in the palette (red means "owes"); the admin can pick each user's colour in Settings (setting ucol {name: colour}).
const UCOL = ['#2f6fd6', '#7b3fc4', '#2e9d5b', '#e08a00', '#1aa3a3', '#c2378f', '#6b7a1f', '#8a5a2b', '#4a4fbf', '#0f7c4c'];
const userColor = n => { const o = (SET().ucol || {})[n]; if (o) return o; const i = USERS().indexOf(n); return i < 0 ? '#9aa0ab' : UCOL[i % UCOL.length]; };
const userChip = n => n ? `<span class="uchip" style="--uc:${userColor(n)}">${esc(n)}</span>` : '';
const taskCat = x => x.cat || (x.code || x.rc || x.fm ? 'call' : 'proj');   // 📞 calls / 📋 projects
async function emitTask(id, p) {
  const cur = S.task[id];
  if (!cur) p = Object.assign({ from: me, created: new Date().toISOString() }, p);   // who asked, and when (for the 🔔)
  if (cur && cur.priv && p.priv === undefined) p = Object.assign({ priv: true, owner: cur.owner }, p);
  if (('who' in p || 'who2' in p) && !('whos' in p)) {   // old-style writes (row dropdown, renames): keep the others
    const old = cur ? taskWhos(cur) : [];
    p = Object.assign({}, p, { whos: ['who' in p ? p.who : old[0], 'who2' in p ? p.who2 : old[1], ...old.slice(2)] });
  }
  if ('whos' in p) { const w = [...new Set((p.whos || []).filter(Boolean))]; p = Object.assign({}, p, { whos: w, who: w[0] || '', who2: w[1] || '' }); }
  await emit('task', id, p);
}
// One "for whom" field (owner, v1.84): a button with the chosen names that opens a scroll-down list of checkboxes.
// whoPick(id, [names]) → HTML; whoPickVals(id) → [names]. Nothing checked = not assigned.
function whoPick(id, sel) {
  sel = sel || [];
  return `<div class="wpick" id="${id}"><button type="button" class="wpbtn" onclick="wpOpen('${id}',event)"><span class="wpsum"></span><b>▾</b></button>
   <div class="wplist">${USERS().map(u => `<label style="--uc:${userColor(u)}"><input type="checkbox" value="${esc(u)}" ${sel.includes(u) ? 'checked' : ''} onchange="wpSum('${id}')"> ${esc(u)}</label>`).join('')}</div></div>`;
}
function whoPickVals(id) { return [...document.querySelectorAll('#' + id + ' .wplist input:checked')].map(x => x.value); }
function wpSum(id) { const e = document.getElementById(id); if (!e || !e.querySelector('.wpsum')) return; const v = whoPickVals(id); e.querySelector('.wpsum').innerHTML = v.length ? v.map(userChip).join(' ') : '<span class="dim">נישט צוגעטיילט</span>'; }
function wpInit(root) { (root || document).querySelectorAll('.wpick').forEach(e => wpSum(e.id)); }
function wpOpen(id, ev) {
  ev.stopPropagation(); const e = document.getElementById(id), on = !e.classList.contains('on');
  document.querySelectorAll('.wpick.on').forEach(x => x.classList.remove('on'));
  e.classList.toggle('on', on);
  if (!window._wpDoc) { window._wpDoc = 1; document.addEventListener('click', x => { if (!x.target.closest('.wpick')) document.querySelectorAll('.wpick.on').forEach(y => y.classList.remove('on')); }); }
}

// ---------- HOME / DASHBOARD ----------
// v2.57 (owner): the fund dashboard's year runs Cheshvan to Cheshvan (Tishrei counts with the year before it),
// like the tuition billing year (tuSY). Reports keep the plain Jewish year.
const chY = d => { const h = validD(d) ? HEB.parts(d) : null; return !h ? 0 : h.m === 'Tishri' ? h.y - 1 : h.y; };
function vHome() {
  const Y = {}, now = chY(todayS());
  JD.payments.forEach(p => { if (p[9]) return; const y = chY(p[2]); if (y && y <= now) Y[y] = (Y[y] || 0) + p[3]; });
  homeHero(Object.keys(Y).map(y => ({ y: +y, t: Y[y] })).sort((a, b) => b.y - a.y), 'אריינגעקומען פון חשון', now);
  cpHome();
}

// ---------- TO-DO LIST ----------
function todoRow(id, x) {
  const t = todayS(), late = x.due && x.due < t ? daysBetween(x.due, t) : 0;
  const a = x.code ? IDX.by.get(+x.code) : null;
  const fr = x.from && x.from !== x.who ? x.from : '';
  return `<div class="task" style="${x.done ? 'opacity:.5;' : ''}${x.from ? 'border-left:6px solid ' + userColor(x.from) + ';' : ''}"><div class="chk" title="געטון" onclick="${x.done ? `taskUndo('${id}')` : `taskDone('${id}')`}">${x.done ? '✓' : ''}</div>
   <div><div class="t">${x.priv ? '<span class="tag gray">🔒 פריוואט</span> ' : ''}${taskWhos(x).length > 1 ? '<span class="tag custom">👥 ' + taskWhos(x).length + '</span> ' : ''}<a class="tsubj" onclick="taskView('${id}')" title="Click to see everything">${esc(taskSubj(x))}${taskMore(x) ? ' <span class="tmore">▸</span>' : ''}</a>
    ${a ? `· <a class="name" onclick="${x.area === 'tu' || AREA === 'tu' ? 'tuOpen' : 'openAcct'}(${x.code})">${esc(a.h || a.n)}</a>` : ''} ${x.pri === 'hi' ? '<span class="tag hi">דרינגענד</span>' : ''}
    ${late ? `<span class="tag late">שפעט ${late} טעג</span>` : (x.due === t && !x.done ? '<span class="tag ask">היינט</span>' : '')}</div>
   <div class="m"><span>📅 ${x.due ? fmtDual(x.due) : 'אן א דאטום'}</span><span>${taskCat(x) === 'call' ? '📞' : '📋'}</span><span>👤 ${taskWhos(x).map(userChip).join(' + ') || 'נישט צוגעטיילט'}</span>${fr ? `<span>פון ${userChip(fr)}</span>` : ''}${x.note ? `<span title="${esc(x.note)}">📝</span>` : ''}${(x.fwd || []).length ? `<span title="${esc(x.fwd.map(f => (f.by || '') + ' → ' + (f.to || []).join(' + ')).join(' · '))}">➡️ ${x.fwd.length}</span>` : ''}${x.repeat && FREQ[x.repeat] ? `<span>🔁 ${FREQ[x.repeat][0]}</span>` : ''}${x.done ? `<span>✓ ${fmtD(x.doneAt)}</span>` : ''}${x.fm ? frTaskLive(x) : ''}</div>${x.pics && x.pics.length ? `<div class="tpics">${picThumbs(x.pics)}</div>` : ''}</div>
   <div class="acts">${x.rc ? `<button class="btn gold sm" onclick="rcOpenTask('${id}')">🖨️ Open receipts</button>` : ''}${x.fm ? `<button class="btn gold sm" onclick="frMailTask('${id}')">✉️ Send to office</button>` : ''}${x.stm ? `<button class="btn gold sm" onclick="stOpenTask()">📄 Open statements</button>` : ''}${x.done ? '' : `<button class="btn sm" onclick="taskDone('${id}')">✓ Done</button>`}<button class="btn ghost sm" onclick="taskForm('${id}')">Edit</button></div></div>`;
}
function vTodo() {
  markSeen(); seenServer();
  const all = Object.entries(S.task).filter(([, x]) => taskVisible(x));
  const later = all.filter(([, x]) => !x.done && !taskDue(x));
  const open = all.filter(([, x]) => !x.done && (ui.todoLater || taskDue(x)));
  const F = {
    mine: ['מיינע', x => taskMine(x)],
    only: ['נאר איך', x => taskWhos(x).join() === me],
    priv: ['🔒 פריוואט', x => x.priv],
    two: ['👥 אפאר באניצער', x => taskWhos(x).length > 1],
    none: ['נישט צוגעטיילט', x => !taskWhos(x).length],
    all: ['אלע', () => true]
  };
  const f = F[ui.todoF] ? ui.todoF : 'mine';
  const C = ui.todoC || '', inC = x => !C || taskCat(x) === C;
  let L = ui.todoDone ? all.filter(([, x]) => x.done && F[f][1](x) && inC(x)).sort((a, b) => (b[1].doneAt || '').localeCompare(a[1].doneAt || ''))
    : open.filter(([, x]) => F[f][1](x) && inC(x)).sort((a, b) => (a[1].due || '9999').localeCompare(b[1].due || '9999') || (b[1].pri === 'hi') - (a[1].pri === 'hi'));
  $('#main').innerHTML = `<div class="row"><div><h2>🗂️ אפיס ארבעט</h2><p class="sub">אלע זאכן וואס מ'דארף טון. 🔒 פריוואט = נאר דער וואס האט עס געמאכט זעט עס. 👥 = פאר צוויי באניצער צוזאמען.</p></div><div class="spacer"></div>
   <button class="btn ghost" onclick="taskPhoto()" title="א נייע אפיס ארבעט מיט א פיקטשער פון טעלעפאן">📷 New from photo</button><button class="btn gold" onclick="taskForm()">+ New item</button></div>
  <div class="chips" style="margin-bottom:8px">${[['', '🗂️ אלעס'], ['call', '📞 קאלן'], ['proj', '📋 פראיעקטן']].map(([k, l]) => `<button class="chip big ${C === k ? 'on' : ''}" onclick="ui.todoC='${k}';vTodo()">${l} (${open.filter(([, x]) => F[f][1](x) && (!k || taskCat(x) === k)).length})</button>`).join('')}
   <span class="dim" style="font-size:12px;margin-inline-start:10px">${USERS().map(userChip).join(' ')}</span></div>
  <div class="row"><div class="chips">${Object.entries(F).map(([k, [l, fn]]) => `<button class="chip ${f === k ? 'on' : ''}" onclick="ui.todoF='${k}';vTodo()">${l} (${open.filter(([, x]) => fn(x)).length})</button>`).join('')}</div>
   <div class="spacer"></div><label style="font-size:13px;display:flex;gap:6px;align-items:center"><input type="checkbox" ${ui.todoLater ? 'checked' : ''} onchange="ui.todoLater=this.checked;vTodo()"> 📅 ווייז אויך שפעטערדיגע (${later.length})</label><label style="font-size:13px;display:flex;gap:6px;align-items:center"><input type="checkbox" ${ui.todoDone ? 'checked' : ''} onchange="ui.todoDone=this.checked;vTodo()"> ווייז וואס איז שוין געטון</label></div>
  ${L.slice(0, 300).map(([id, x]) => todoRow(id, x)).join('') || `<div class="empty">${ui.todoDone ? 'גארנישט' : '🎉 אלעס געטון!'}</div>`}`;
  picInit($('#main'));
  subjFill(L.slice(0, 300));
}
async function taskUndo(id) { await emitTask(id, { done: false }); render(); }

// ---------- 🤖 Short AI subject + full view + send on to another user (v2.61, owner) ----------
// Every task row shows a short subject (task.subj, made by the Edge Function `subj` through an AI model) instead of
// the whole text; a click opens taskView: the full text, note, pictures, and "➡️ Send to another user", which adds
// people to the task (whos) and records it (fwd [{to, by, at, msg}], sent {name: time} so the 🔔 pops up for them).
// A short title (≤ 6 words, ≤ 45 letters) is its own subject. Without an AI key the first words are shown.
const subjText = x => [x.title || '', x.note ? 'נאטיץ: ' + x.note : ''].filter(Boolean).join('\n');
const subjShort = x => { const t = (x.title || '').trim(); return t.length <= 45 && t.split(/\s+/).length <= 6; };
const taskSubj = x => {
  if (x.subj && x.subjOf === subjText(x)) return x.subj;
  const t = (x.title || '').trim();
  if (subjShort(x)) return t;
  const w = t.split(/\s+/).slice(0, 6).join(' ');
  return (w.length > 45 ? w.slice(0, 45) : w) + '…';
};
const taskMore = x => !!(x.note || x.pics && x.pics.length || !subjShort(x) || (x.fwd || []).length);
const _subjAsked = new Set(); let _subjOff = false, _subjBusy = false;
async function subjFill(L) {
  if (_subjOff || _subjBusy || !sb) return;
  const need = L.filter(([id, x]) => !subjShort(x) && !(x.subj && x.subjOf === subjText(x)) && !_subjAsked.has(id + '|' + subjText(x))).slice(0, 25);
  if (!need.length) return;
  need.forEach(([id, x]) => _subjAsked.add(id + '|' + subjText(x)));
  _subjBusy = true;
  try {
    const { data, error } = await sb.functions.invoke('subj', { body: { items: need.map(([id, x]) => ({ id, text: subjText(x) })) } });
    if (error || !data) throw error || new Error('no answer');
    if (data.error === 'nokey') { _subjOff = true; return; }
    if (data.error) throw new Error(data.error);
    let n = 0;
    for (const [id, x] of need) { const v = data.subj && data.subj[id]; if (v) { await emitTask(id, { subj: v, subjOf: subjText(x) }); n++; } }
    if (n && view === 'todo') vTodo();
  } catch (e) { console.warn('subj', e); _subjOff = true; }   // try again after a reload
  finally { _subjBusy = false; }
}
function taskView(id) {
  const x = S.task[id]; if (!x) return;
  const a = x.code ? IDX.by.get(+x.code) : null, has = taskWhos(x);
  const others = USERS().filter(u => !has.includes(u));
  modal(`<div class="row"><h2 style="margin:0">${esc(taskSubj(x))}</h2><div class="spacer"></div>${x.pri === 'hi' ? '<span class="tag hi">דרינגענד</span>' : ''}</div>
  <div class="tvfull">${esc(x.title || '')}</div>
  ${x.note ? `<div class="tvnote">📝 ${esc(x.note)}</div>` : ''}
  ${x.pics && x.pics.length ? `<div class="tpics">${picThumbs(x.pics)}</div>` : ''}
  <div class="m tvmeta"><span>📅 ${x.due ? fmtDual(x.due) : 'אן א דאטום'}</span><span>👤 ${has.map(userChip).join(' + ') || 'נישט צוגעטיילט'}</span>${x.from ? `<span>פון ${userChip(x.from)}</span>` : ''}${x.created ? `<span>🕓 ${engDT(x.created)}</span>` : ''}${a ? `<span><a class="name" onclick="closeM();${x.area === 'tu' || AREA === 'tu' ? 'tuOpen' : 'openAcct'}(${x.code})">${esc(a.h || a.n)}</a></span>` : ''}</div>
  ${(x.fwd || []).length ? `<div class="tvfwd">${x.fwd.map(f => `<div>➡️ ${userChip(f.by)} → ${(f.to || []).map(userChip).join(' + ')} <small class="dim">${f.at ? engDT(f.at) : ''}</small>${f.msg ? ` · ${esc(f.msg)}` : ''}</div>`).join('')}</div>` : ''}
  ${x.priv ? '' : others.length ? `<div class="tvsend"><b>➡️ Send to another user</b>
   <div class="grid2" style="margin-top:6px"><div class="f">${whoPick('tvw', [])}</div><label class="f"><input id="tvmsg" placeholder="א ווארט צו זיי (אפציאנאל)"></label></div>
   <div class="row" style="justify-content:flex-end;margin-top:6px"><button class="btn gold sm" onclick="taskSend('${id}')">➡️ Send</button></div></div>` : ''}
  <div class="row" style="justify-content:flex-end;margin-top:14px">${x.done ? '' : `<button class="btn sm" onclick="closeM();taskDone('${id}')">✓ Done</button>`}<button class="btn ghost sm" onclick="taskForm('${id}')">Edit</button><button class="btn ghost sm" onclick="closeM()">Close</button></div>`, 'narrow');
  const ps = document.querySelector('#modal .tpics'); if (ps) picInit(ps);
  // the 'tvw' picker lists only people not on the task yet
  const l = document.querySelector('#tvw .wplist'); if (l) l.querySelectorAll('label').forEach(e => { if (has.includes(e.querySelector('input').value)) e.remove(); });
}
async function taskSend(id) {
  const x = S.task[id], to = whoPickVals('tvw');
  if (!to.length) { toast('Pick who to send it to'); return; }
  const at = new Date().toISOString(), msg = ($('#tvmsg').value || '').trim();
  const sent = Object.assign({}, x.sent || {}); to.forEach(n => sent[n] = at);
  await emitTask(id, { whos: taskWhos(x).concat(to), sent, fwd: (x.fwd || []).concat([{ to, by: me, at, msg }]) });
  closeM(); render(); toast('✓ Sent to ' + to.join(' + '));
}

// ---------- 📷 Pictures on office work (v1.94, owner: send a picture from the phone to the To-do list) ----------
// Task p.pics = [{path, name, at, by}]. Each picture is made smaller in the browser (max 1600 px, JPEG) and kept in
// Storage (bucket jls, taskpics/<task id>-<ms>-<n>.bin, octet-stream, 3 tries – like the invoices). On a phone the
// file box offers the camera or the gallery. Shown as small pictures on the row; a click opens it big.
const PIC_MAX = 1600, _picUrl = new Map();
async function picShrink(f) {
  try {
    const bm = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const k = Math.min(1, PIC_MAX / Math.max(bm.width, bm.height)), c = document.createElement('canvas');
    c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
    c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    return b && b.size < f.size ? b : f;
  } catch (e) { return f; }   // a format the browser cannot draw: keep the original file
}
async function picUpload(id, files) {
  const out = [];
  for (let n = 0; n < files.length; n++) {
    const f = files[n];
    if (!/^image\//.test(f.type) && !/\.(jpe?g|png|gif|webp|heic|heif)$/i.test(f.name)) continue;
    busy('לייגט ארויף פיקטשער ' + (n + 1) + ' פון ' + files.length + '...');
    const b = await picShrink(f), path = 'taskpics/' + id + '-' + Date.now() + '-' + n + '.bin';
    let up;
    for (let k = 1; k <= 3; k++) {
      up = await sb.storage.from('jls').upload(path, b, { contentType: 'application/octet-stream', upsert: true });
      if (!up.error) break;
      if (k < 3) await new Promise(r => setTimeout(r, 1500 * k));
    }
    if (up.error) { busy(false); throw new Error('ארויפלייגן דעם פיקטשער (3 מאל פרובירט): ' + up.error.message); }
    out.push({ path, name: f.name || 'photo.jpg', type: b.type || f.type || 'image/jpeg', at: new Date().toISOString(), by: me });
    _picUrl.set(path, Promise.resolve(URL.createObjectURL(b)));
  }
  busy(false);
  return out;
}
function picGet(path, type) {
  if (!_picUrl.has(path)) _picUrl.set(path, (async () => {
    const { data, error } = await sb.storage.from('jls').download(path);
    if (error) { _picUrl.delete(path); throw error; }
    return URL.createObjectURL(new Blob([data], { type: type || 'image/jpeg' }));
  })());
  return _picUrl.get(path);
}
const picThumbs = (pics, del) => (pics || []).map((x, i) => `<span class="tpic"><img data-pic="${esc(x.path)}" data-type="${esc(x.type || '')}" alt="📷" onclick="picView(this)">${del ? `<b title="Remove" onclick="picDel(${i})">✕</b>` : ''}</span>`).join('');
function picInit(root) {
  (root || document).querySelectorAll('img[data-pic]:not([src])').forEach(im => picGet(im.dataset.pic, im.dataset.type).then(u => { im.src = u; }).catch(() => { im.alt = '⚠️'; }));
}
function picView(im) {
  if (!im.src) return;
  let o = document.getElementById('picov');
  if (!o) { o = document.createElement('div'); o.id = 'picov'; o.onclick = () => o.classList.remove('on'); document.body.appendChild(o); }
  o.innerHTML = `<img src="${im.src}"><span>✕ Close</span>`; o.classList.add('on');
}
// in the task form: new files waiting to be uploaded (window._picNew) and saved ones still kept (window._picKeep)
function picFormHTML(x) {
  window._picKeep = (x.pics || []).slice(); window._picNew = [];
  return `<div class="f" style="grid-column:1/-1"><span>📷 פיקטשערס</span><div class="tpics" id="tpics"></div>
   <div class="row" style="margin:6px 0 0;gap:8px"><label class="btn ghost sm">📷 Camera<input type="file" id="tpcam" accept="image/*" capture="environment" hidden onchange="picAdd(this)"></label>
   <label class="btn ghost sm">🖼️ Gallery<input type="file" id="tpf" accept="image/*" multiple hidden onchange="picAdd(this)"></label></div></div>`;
}
function picFormDraw() {
  const e = $('#tpics'); if (!e) return;
  e.innerHTML = picThumbs(window._picKeep, true) + window._picNew.map((f, i) => `<span class="tpic"><img src="${f._u || (f._u = URL.createObjectURL(f))}" onclick="picView(this)"><b title="Remove" onclick="picDelNew(${i})">✕</b></span>`).join('');
  picInit(e);
}
function picAdd(inp) { window._picNew.push(...inp.files); inp.value = ''; picFormDraw(); }
function picDel(i) { window._picKeep.splice(i, 1); picFormDraw(); }
function picDelNew(i) { window._picNew.splice(i, 1); picFormDraw(); }
// 📷 + New item from a picture: open the form and the picture box at once (same click, so the phone allows it)
function taskPhoto() { taskForm(); const i = $('#tpf'); if (i) i.click(); }

// ---------- FUNDRAISER ACCOUNTS ----------
const RH5787 = '2026-09-12';
// skipFrom (v2.40): treat that already-sent period as not sent – today's numbers, for sending its office e-mail again
function fundCalc(skipFrom) {
  const FM = skipFrom ? Object.assign({}, S.frmail, { [skipFrom]: {} }) : S.frmail;
  const s = SET(), pct = s.frPct != null ? +s.frPct : 40, start = s.frStart || RH5787, t = todayS();
  const income = [];
  if (JD) JD.payments.forEach(p => { if (validD(p[2]) && p[2] >= start && p[2] <= t && !p[9]) income.push({ d: p[2], amt: p[3], code: p[1], num: p[0], src: 'JLS' }); });
  Object.entries(S.frin).forEach(([id, x]) => { if (!x.del && x.date >= start) income.push({ d: x.date, amt: +x.amt || 0, note: x.note, id, src: 'app' }); });
  const exempt = Object.entries(S.frex || {}).filter(([, x]) => !x.del && x.date >= start).map(([id, x]) => Object.assign({ id }, x, { amt: +x.amt || 0 })).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  // Dinner expenses: subtracted from the income before the fundraisers' % (in the 2 weeks of their date)
  const expenses = Object.entries(S.frexp || {}).filter(([, x]) => !x.del && validD(x.date)).map(([id, x]) => Object.assign({ id }, x, { amt: +x.amt || 0, ded: expDed(x), hy: +x.hy || expYearOf(x.date) })).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const paid = Object.entries(S.fr).filter(([, x]) => !x.del).map(([id, x]) => Object.assign({ id }, x)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const periods = [];
  if (t >= start) {
    const n = Math.floor(daysBetween(start, t) / 14);
    for (let k = 0; k <= n; k++) periods.push({ k, from: addDays(start, 14 * k), to: addDays(start, 14 * k + 13), income: 0, count: 0, ex: 0, exp: 0, owed: 0, paid: 0, bal: 0, late: 0, lateN: 0 });
  }
  frPlace(income, periods, start, FM);
  income.forEach(i => { const p = periods[i.pk]; if (p) { p.income += i.amt; p.count++; if (i.late) { p.late += i.amt; p.lateN++; } } });
  exempt.forEach(e => { const p = periods[Math.floor(daysBetween(start, e.date) / 14)]; if (p) p.ex += e.amt; });
  // v2.43 (owner): each dinner expense is deducted in the 2 weeks of its date (frExpPlace); one that comes in for a
  // period already sent goes to the next not-yet-sent period. What a period's income cannot cover carries on to the next.
  const expByYear = {}; expenses.forEach(e => { expByYear[e.hy] = (expByYear[e.hy] || 0) + e.ded; });   // v1.74: only the part to deduct (`ded`)
  const expK = frExpPlace(expenses, periods, start, FM), expYears = {};
  let cumO = 0, cumP = 0, carry = 0;
  periods.forEach(p => {
    p.hy = expYearOf(p.from);
    const m = FM[p.from] || {}, base = p.income - p.ex, avail = carry + (expK[p.k] || 0);
    // a settled (sent) period keeps the expenses it had when sent (frmail.exp)
    const ded = m.sent && m.exp != null ? +m.exp || 0 : Math.max(0, Math.min(Math.max(base, 0), avail));
    p.exp = ded; p.expIn = expK[p.k] || 0; carry = Math.max(0, avail - ded);
    const Y = expYears[p.hy] || (expYears[p.hy] = { hy: p.hy, total: expByYear[p.hy] || 0, covered: 0 }); Y.covered += ded;
    p.owed = (base - ded) * pct / 100;
    p.paid = paid.filter(x => x.date >= p.from && x.date <= p.to).reduce((s, x) => s + (+x.amt || 0), 0);
    cumO += p.owed; cumP += p.paid; p.bal = cumO - cumP;
  });
  const totPaid = paid.reduce((s, x) => s + (+x.amt || 0), 0), totIn = income.reduce((s, i) => s + i.amt, 0), totEx = exempt.reduce((s, x) => s + x.amt, 0);
  Object.keys(expByYear).forEach(y => { if (!expYears[y]) expYears[y] = { hy: +y, total: expByYear[y], covered: 0 }; });
  Object.values(expYears).forEach(Y => { Y.left = Math.max(0, Y.total - Y.covered); });
  const totExp = periods.reduce((s, p) => s + p.exp, 0);   // what was taken off so far
  const totOwed = periods.reduce((s, p) => s + p.owed, 0);
  return { pct, start, income, paid, exempt, expenses, expYears, totExp, periods, totIn, totEx, totOwed, totPaid, balance: totOwed - totPaid, cur: periods[periods.length - 1] };
}
// v2.00 (owner): a 2-week period whose office e-mail was sent (`frmail[from].sent`) is SETTLED and never changes:
// its `nums` = the JLS PaymentNums it held when it was sent. A JLS payment that shows up later with a date inside a
// settled period (entered late in JLS) counts in the first not-yet-settled period after it (`i.late`), so the
// fundraisers still get their %. Sets i.pk = the index of the period the item counts in. Same code in the fundmail function.
function frPlace(income, periods, start, frmail) {
  const kOf = {}, sentK = new Set(), snapK = new Set(), inSnap = new Map();
  periods.forEach(p => { kOf[p.from] = p.k; const m = frmail[p.from]; if (m && m.sent) { sentK.add(p.k); if (Array.isArray(m.nums)) { snapK.add(p.k); m.nums.forEach(n => inSnap.set(+n, p.k)); } } });
  const nextOpen = k => { for (let j = k + 1; j < periods.length; j++) if (!sentK.has(j)) return j; return periods.length - 1; };
  income.forEach(i => {
    const k = Math.floor(daysBetween(start, i.d) / 14); i.pk = k; i.late = false;
    if (i.src !== 'JLS') return;
    if (inSnap.has(+i.num)) { i.pk = inSnap.get(+i.num); i.late = i.pk !== k; return; }
    if (snapK.has(k)) { i.pk = nextOpen(k); i.late = i.pk !== k; }
  });
}
// v2.43 (owner): dinner expenses by date. Each expense counts in the 2 weeks of its date (before the start → the first,
// after today → the current). A sent period's `xids` = the expenses it held when sent; an expense dated in a sent period but
// not in its xids (entered later) goes to the first not-yet-sent period after it. Sent periods from before v2.43 (no xids):
// if they took off expenses (exp > 0) they hold the ones dated in them; with exp 0 they hold none.
// Sets e.pk on every expense; returns the amount (ded) per period index. Same code in the fundmail function.
function frExpPlace(expenses, periods, start, frmail) {
  const out = {}, n = periods.length; if (!n) return out;
  const sentK = new Set(), xin = new Map(), legacy = new Set();
  periods.forEach(p => { const m = frmail[p.from]; if (m && m.sent) { sentK.add(p.k); if (Array.isArray(m.xids)) m.xids.forEach(id => xin.set(String(id), p.k)); else if (+m.exp > 0) legacy.add(p.k); } });
  const nextOpen = k => { for (let j = k + 1; j < n; j++) if (!sentK.has(j)) return j; return n - 1; };
  expenses.forEach(e => {
    let k = Math.min(n - 1, Math.max(0, Math.floor(daysBetween(start, e.date) / 14)));
    if (xin.has(String(e.id))) k = xin.get(String(e.id));
    else if (sentK.has(k) && !legacy.has(k)) k = nextOpen(k);
    e.pk = k; out[k] = (out[k] || 0) + e.ded;
  });
  return out;
}
const frXids = (F, k) => F.expenses.filter(e => e.pk === k).map(e => e.id);
// The JLS PaymentNums counted in period k (saved with the office e-mail, see frPlace)
const frNums = (F, k) => F.income.filter(i => i.src === 'JLS' && i.pk === k).map(i => i.num);
// Sent periods from before v2.00 have no `nums` yet: save what they hold now, once (the best we know)
async function frSnapFix() {
  if (!JD) return;
  const F = fundCalc();
  for (const p of F.periods) { const m = S.frmail[p.from]; if (m && m.sent && (!Array.isArray(m.nums) || m.exp == null || !Array.isArray(m.xids))) await emit('frmail', p.from, Object.assign(Array.isArray(m.nums) ? {} : { nums: frNums(F, p.k) }, m.exp == null ? { exp: r2(p.exp) } : {}, Array.isArray(m.xids) ? {} : { xids: frXids(F, p.k) })); }
}
// v2.01 (owner): the 2-week to-do shows the period's numbers live (new donations / dinner expenses update it) until it is sent
function frTaskLive(x) {
  if (!x || !x.fm || !JD) return '';
  const m = S.frmail[x.fm.from] || {};
  if (m.sent) return `<span class="tag ok">✉️ געשיקט ${fmtD(m.sent)} · ${money(m.amount)}</span>`;
  const F = fundCalc(), p = F.periods.find(q => q.from === x.fm.from); if (!p) return '';
  return `<span title="ווערט דערהיינטיגט אליין ביז עס ווערט געשיקט">⟳ ${money(p.income)} (${p.count})${p.ex ? ' · אן %: −' + money(p.ex) : ''}${p.exp ? ' · 🍽️ −' + money(p.exp) : ''} · ${F.pct}% = <b>${money(p.owed)}</b>${p.late ? ' · +' + money(p.late) + ' שפעט' : ''}</span>${jlsFresh(p) ? '' : '<span class="tag late">JLS נישט דערהיינטיגט</span>'}`;
}
// JLS is up to date for a period when it was imported after the period's last day (New York date)
const jlsDay = () => JD && JD.importedAt ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(JD.importedAt)) : '';
const jlsFresh = p => jlsDay() > p.to;
function vFund() {
  const F = fundCalc();
  $('#main').innerHTML = `<div class="row"><div><h2>פאנדרעיזינג חשבונות</h2><p class="sub">פון יעדן דאלער וואס קומט אריין זינט ${fmtDual(F.start)} באקומען די פאנדרעיזערס <b>${F.pct}%</b>. עס ווערט אויסגערעכנט יעדע 2 וואכן. די באצאלונגען צו זיי ווערן אראפגערעכנט.</p></div><div class="spacer"></div>
   ${SET().frAuto ? `<span class="tag ok" title="ווערט געשיקט אליין ${SET().frAutoDays != null ? SET().frAutoDays : 2} טעג נאך די 2 וואכן">⏰ אויטאמאטיש</span>` : ''}<button class="btn" onclick="frMailForm()">✉️ Email the office</button><button class="btn ghost" onclick="xlsFund()">⬇ Excel</button><button class="btn ghost" onclick="fundSettings()" title="${F.pct}% · ${fmtD(F.start)}">⚙️ Settings</button><button class="btn ghost" onclick="frInForm()">+ Income (not in JLS)</button><button class="btn ghost" onclick="frExForm()">+ Amount without %</button><button class="btn gold" onclick="frForm()">+ Paid the fundraisers</button></div>
  <div class="stats">
   <div class="stat"><b>${money(F.totIn)}</b><span>אריינגעקומען זינט ${fmtD(F.start)}</span></div>
   ${F.totEx ? `<div class="stat"><b>${money(F.totEx)}</b><span>אן פראצענט (אראפגערעכנט)</span></div>` : ''}
   <div class="stat"><b>${money(F.totExp)}</b><span>🍽️ דינער עקספענסעס – שוין אראפגערעכנט</span></div>
   <div class="stat"><b>${money(F.totOwed)}</b><span>${F.pct}% קומט די פאנדרעיזערס</span></div>
   <div class="stat"><b>${money(F.totPaid)}</b><span>שוין באצאלט (${F.paid.length} מאל)</span></div>
   <div class="stat"><b class="${F.balance > 0.009 ? 'bal' : 'zero'}">${money(F.balance)}</b><span>${F.balance >= 0 ? 'נאך שולדיג' : 'איבערבאצאלט'}</span></div></div>
  <p class="sub">💡 די JLS באצאלונגען זענען ביז דער לעצטער דערהיינטיגונג (${engD(calIso(new Date(JD.importedAt)))}). דערהיינטיגט פון JLS כדי עס זאל זיין גענוי.</p>
  <div class="cols"><div><h3>יעדע 2 וואכן</h3>
   <table><thead><tr><th>תקופה</th><th>באצאל.</th><th>אריינגעקומען</th>${F.totEx ? '<th>אן %</th>' : ''}${F.totExp ? '<th>🍽️ עקספענסעס</th>' : ''}<th>${F.pct}%</th><th>באצאלט</th><th>באלאנס</th><th></th></tr></thead><tbody>
   ${F.periods.slice().reverse().map(p => `<tr><td style="font-size:13px;white-space:nowrap">${fmtD(p.from)} –<br>${fmtD(p.to)}${p === F.cur ? ' <span class="tag ask">יעצט</span>' : ''}</td><td class="num">${p.count}</td><td class="num">${money(p.income)}${p.late ? `<br><span class="tag ask" title="${p.lateN} באצאלונגען מיט א דאטום פון א פריערדיגע (שוין פארעכנטע) תקופה, שפעטער אריין אין JLS">+${money(p.late)} שפעט</span>` : ''}</td>${F.totEx ? `<td class="num">${p.ex ? '−' + money(p.ex) : ''}</td>` : ''}${F.totExp ? `<td class="num">${p.exp ? '−' + money(p.exp) : ''}</td>` : ''}<td class="num"><b>${money(p.owed)}</b></td><td class="num">${p.paid ? money(p.paid) : ''}</td><td class="num ${p.bal > 0.009 ? 'bal' : 'zero'}">${money(p.bal)}</td><td><button class="btn ghost sm" onclick="frPeriod(${p.k})">Show</button> <button class="btn ghost sm" title="שיק אימעיל צום אפיס" onclick="frMailForm(${p.k})">✉️</button>${(S.frmail[p.from] || {}).sent ? `<br><span class="tag ok">✉️ ${fmtD(S.frmail[p.from].sent)}</span>` : ''}</td></tr>`).join('') || `<tr><td colspan="9" class="empty">הייבט זיך אן ${fmtD(F.start)}</td></tr>`}
   </tbody></table></div>
  <div><h3>באצאלונגען צו די פאנדרעיזערס</h3>
   <table><thead><tr><th>טאג</th><th>סכום</th><th>צו וועמען</th><th>נאטיץ</th><th></th></tr></thead><tbody>
   ${F.paid.map(x => `<tr><td class="num">${fmtD(x.date)}</td><td class="num"><b>${money(x.amt)}</b></td><td>${esc(x.to || '')}</td><td style="font-size:13px">${esc(x.note || '')}<br><small class="dim">${esc(x.by || '')}</small></td><td><button class="btn ghost sm" onclick="frForm('${x.id}')">Edit</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">נאך גארנישט באצאלט</td></tr>'}
   </tbody></table>
   ${F.exempt.length ? `<h3>סכומים אן פראצענט</h3><table><tbody>${F.exempt.map(x => `<tr><td class="num">${fmtD(x.date)}</td><td class="num">−${money(x.amt)}</td><td style="font-size:13px">${esc(x.note || '')}</td><td><button class="btn ghost sm" onclick="frExForm('${x.id}')">Edit</button></td></tr>`).join('')}</tbody></table>` : ''}
   ${Object.values(S.frin).some(x => !x.del) ? `<h3>אריינקומען וואס איז נישט אין JLS</h3><table><tbody>${Object.entries(S.frin).filter(([, x]) => !x.del).sort((a, b) => b[1].date.localeCompare(a[1].date)).map(([id, x]) => `<tr><td class="num">${fmtD(x.date)}</td><td class="num">${money(x.amt)}</td><td style="font-size:13px">${esc(x.note || '')}</td><td><button class="btn ghost sm" onclick="frInForm('${id}')">Edit</button></td></tr>`).join('')}</tbody></table>` : ''}
  </div></div>`;   // dinner expenses: only through the side menu (owner, v1.92)
  const qi = null;
  if (qi) { if (ui._expFocus) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); ui._expFocus = false; } let tm; qi.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { ui.expQ = qi.value; ui._expFocus = true; vFund(); }, 300); }; }
}
function frPeriod(k) {
  const F = fundCalc(), p = F.periods[k]; if (!p) return;
  const L = F.income.filter(i => i.pk === p.k).sort((a, b) => a.d.localeCompare(b.d));
  modal(`<div class="row"><h2 style="margin:0">${fmtD(p.from)} – ${fmtD(p.to)}</h2><div class="spacer"></div><button class="btn ghost sm" onclick="closeM()">✕</button></div>
   <div class="row"><button class="btn ghost sm" onclick="xlsPeriod(${k})">⬇ Excel</button></div>
   <p class="sub">${p.count} באצאלונגען · ${money(p.income)}${p.ex ? ' · אן פראצענט: −' + money(p.ex) : ''}${p.exp ? ' · 🍽️ עקספענסעס: −' + money(p.exp) : ''} · ${F.pct}% = <b>${money(p.owed)}</b></p>
   <div class="scroll" style="max-height:60vh"><table><thead><tr><th>טאג</th><th>נאמען</th><th>סכום</th><th>${F.pct}%</th></tr></thead><tbody>
   ${L.map(i => `<tr><td class="num">${fmtD(i.d)}${i.late ? ' <span class="tag ask" title="פון א פריערדיגע תקופה וואס איז שוין פארעכנט">שפעט</span>' : ''}</td><td>${i.code ? `<a class="name" onclick="closeM();openAcct(${i.code})">${esc(acctName(i.code))}</a>` : esc(i.note || 'אריינקומען')}</td><td class="num">${money(i.amt)}</td><td class="num">${money(i.amt * F.pct / 100)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">גארנישט</td></tr>'}
   </tbody></table></div>`);
}
function frForm(id) {
  const x = id ? S.fr[id] : { date: todayS(), amt: '', to: '', note: '' };
  const names = [...new Set(Object.values(S.fr).map(v => v.to).filter(Boolean))];
  modal(`<h2>${id ? 'ענדער באצאלונג' : 'באצאלט די פאנדרעיזערס'}</h2><div class="grid2">
   <label class="f">טאג${dateField('fd', x.date)}</label>
   <label class="f">סכום $<input id="fa" type="number" step="0.01" value="${esc(x.amt)}"></label>
   <label class="f">צו וועמען<input id="ft" list="frnames" value="${esc(x.to || '')}"><datalist id="frnames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
   <label class="f">נאטיץ (טשעק נומער א.א.וו.)<input id="fn" value="${esc(x.note || '')}"></label></div>
   <div class="row" style="justify-content:flex-end;margin-top:14px">${id ? `<button class="btn red" onclick="frDel('fr','${id}')">Delete</button><div class="spacer"></div>` : ''}<button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="frSave('${id || ''}')">Save</button></div>`, 'narrow');
  setTimeout(() => $('#fa').focus(), 50);
}
async function frSave(id) {
  const amt = +$('#fa').value; if (!amt) { $('#fa').focus(); return; }
  await emit('fr', id || uid(), { date: $('#fd').value || todayS(), amt, to: $('#ft').value.trim(), note: $('#fn').value.trim(), by: me, del: false });
  closeM(); render(); toast('✓ Saved – deducted');
}
function frInForm(id) {
  const x = id ? S.frin[id] : { date: todayS(), amt: '', note: '' };
  modal(`<h2>אריינקומען וואס איז נישט אין JLS</h2><p class="sub">נאר אויב דאס געלט ווערט <b>נישט</b> פארשריבן אין JLS (אנדערש ווערט עס צוויי מאל גערעכנט).</p><div class="grid2">
   <label class="f">טאג${dateField('id_', x.date)}</label>
   <label class="f">סכום $<input id="ia" type="number" step="0.01" value="${esc(x.amt)}"></label>
   <label class="f" style="grid-column:1/-1">פון וועמען / נאטיץ<input id="in_" value="${esc(x.note || '')}"></label></div>
   <div class="row" style="justify-content:flex-end;margin-top:14px">${id ? `<button class="btn red" onclick="frDel('frin','${id}')">Delete</button><div class="spacer"></div>` : ''}<button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="frInSave('${id || ''}')">Save</button></div>`, 'narrow');
}
async function frInSave(id) {
  const amt = +$('#ia').value; if (!amt) { $('#ia').focus(); return; }
  await emit('frin', id || uid(), { date: $('#id_').value || todayS(), amt, note: $('#in_').value.trim(), del: false });
  closeM(); render(); toast('✓ Saved');
}
function frExForm(id) {
  const x = id ? S.frex[id] : { date: todayS(), amt: '', note: '' };
  modal(`<h2>סכום אן פראצענט</h2><p class="sub">אויף דעם סכום באקומען די פאנדרעיזערס <b>נישט</b> קיין פראצענט. עס ווערט אראפגערעכנט פון דעם אריינגעקומענעם געלט אין די 2 וואכן פון דעם טאג.</p><div class="grid2">
   <label class="f">טאג${dateField('xd', x.date)}</label>
   <label class="f">סכום $<input id="xa" type="number" step="0.01" value="${esc(x.amt)}"></label>
   <label class="f" style="grid-column:1/-1">פאר וואס / נאטיץ<input id="xn" value="${esc(x.note || '')}"></label></div>
   <div class="row" style="justify-content:flex-end;margin-top:14px">${id ? `<button class="btn red" onclick="frDel('frex','${id}')">Delete</button><div class="spacer"></div>` : ''}<button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="frExSave('${id || ''}')">Save</button></div>`, 'narrow');
  setTimeout(() => $('#xa').focus(), 50);
}
async function frExSave(id) {
  const amt = +$('#xa').value; if (!amt) { $('#xa').focus(); return; }
  await emit('frex', id || uid(), { date: $('#xd').value || todayS(), amt, note: $('#xn').value.trim(), del: false });
  closeM(); render(); toast('✓ Saved');
}
// ---------- Excel downloads (fundraisers, shul) ----------
// One row per donor: how many gifts, total, and the fundraisers' share
function donorRows(F, list) {
  const m = new Map();
  list.forEach(i => { const k = i.code || ('~' + (i.note || 'אריינקומען')); const o = m.get(k) || { code: i.code, note: i.note, n: 0, t: 0, dates: [] }; o.n++; o.t += i.amt; o.dates.push(i.d); m.set(k, o); });
  return [['#', 'נאמען', 'English', 'טעלעפאן', 'וויפיל נדבות', 'סך הכל', F.pct + '%', 'טעג']].concat([...m.values()].sort((a, b) => b.t - a.t).map(o => { const a = o.code ? IDX.by.get(o.code) : null; return [o.code || '', a ? (a.h || a.n) : (o.note || 'אריינקומען'), a ? a.n : '', a && a.ph[0] ? a.ph[0][1] : '', o.n, r2(o.t), r2(o.t * F.pct / 100), o.dates.sort().join(', ')]; }));
}
function incomeRows(F, list) {
  return [['טאג', 'טאג (אידיש)', '#', 'נאמען', 'English', 'סכום', F.pct + '%', 'פון']].concat(list.map(i => { const a = i.code ? IDX.by.get(i.code) : null; return [i.d, hebD(i.d), i.code || '', a ? (a.h || a.n) : (i.note || ''), a ? a.n : '', r2(i.amt), r2(i.amt * F.pct / 100), i.src === 'JLS' ? (i.late ? 'JLS – שפעט אריין (פון א פארעכנטע תקופה)' : 'JLS') : 'מאנועל']; }));
}
function xlsFund() {
  const F = fundCalc();
  xlsx([
    { name: 'סך הכל', rows: [['', 'סכום'], ['אריינגעקומען זינט ' + F.start, r2(F.totIn)], ['אן פראצענט', r2(F.totEx)], ['דינער עקספענסעס', r2(F.totExp)], [F.pct + '% פאר די פאנדרעיזערס', r2(F.totOwed)], ['שוין באצאלט', r2(F.totPaid)], ['נאך שולדיג', r2(F.balance)], ['דערהיינטיגט פון JLS', engDT(JD.importedAt)]], widths: [34, 20] },
    { name: 'יעדע 2 וואכן', rows: [['פון', 'ביז', 'פון (אידיש)', 'ביז (אידיש)', 'באצאלונגען', 'אריינגעקומען', 'אן פראצענט', F.pct + '%', 'באצאלט', 'באלאנס']].concat(F.periods.map(p => [p.from, p.to, hebD(p.from), hebD(p.to), p.count, r2(p.income), r2(p.ex), r2(p.owed), r2(p.paid), r2(p.bal)])) },
    { name: 'באצאלט פאנדרעיזערס', rows: [['טאג', 'טאג (אידיש)', 'סכום', 'צו וועמען', 'נאטיץ', 'ארייןגעלייגט דורך']].concat(F.paid.map(x => [x.date, hebD(x.date), r2(x.amt), x.to || '', x.note || '', x.by || ''])) },
    { name: 'אן פראצענט', rows: [['טאג', 'טאג (אידיש)', 'סכום', 'נאטיץ']].concat(F.exempt.map(x => [x.date, hebD(x.date), r2(x.amt), x.note || ''])) },
    { name: 'דינער עקספענסעס', rows: expRows(F.expenses) },
    { name: 'אלע אריינגעקומענע', rows: incomeRows(F, F.income.slice().sort((a, b) => a.d.localeCompare(b.d))) }
  ], 'fundraising-' + todayS() + '.xlsx');
}
function xlsPeriod(k) {
  const F = fundCalc(), p = F.periods[k]; if (!p) return;
  xlsx([{ name: p.from + ' - ' + p.to, rows: incomeRows(F, F.income.filter(i => i.pk === p.k).sort((a, b) => a.d.localeCompare(b.d))) }], 'fundraising-' + p.from + '.xlsx');
}
function xlsShul(id) {
  const s = S.shul[id], L = Object.entries(S.acct).filter(([, st]) => st.shul === id).map(([c]) => +c).filter(c => IDX.by.has(c));
  xlsx([{ name: s.name, rows: [['#', 'נאמען', 'English', 'טעלעפאן', 'אדרעס', 'YG סך הכל', 'לעצטע מתנה']].concat(L.map(c => { const a = IDX.by.get(c), g = IDX.yg.get(c) || {}; return [c, a.h || a.n, a.n, (a.ph[0] || [])[1], a.a, r2(g.total), g.last || '']; })) }], 'shul-' + todayS() + '.xlsx');
}
async function frDel(k, id) { if (!confirm('אויסמעקן?')) return; await emit(k, id, { del: true }); closeM(); render(); }
function fundSettings() {
  const F = fundCalc();
  modal(`<div dir="ltr" style="text-align:left"><h2>⚙️ Fundraising settings</h2><div class="grid2">
   <label class="f">Percentage for the fundraisers<input id="fp" type="number" min="0" max="100" step="0.5" value="${F.pct}"></label>
   <label class="f">Starting from (first day of the first 2 weeks)${dateField('fs', F.start)}</label></div>
   <p class="sub" style="margin-top:8px">Rosh Hashana 5787 = ${fmtD(RH5787)}. Every 2 weeks from that day is a new period.</p>
   <h3>✉️ E-mail to the office (checks for the fundraisers)</h3>
   <div class="grid2"><label class="f" style="grid-column:1/-1">Office e-mail(s) – several separated by commas<input id="fo" style="direction:ltr" value="${esc(SET().frOffice || '')}" placeholder="office@example.com"></label>
   <label class="f" style="grid-column:1/-1">CC – more e-mails (optional), separated by commas<input id="fcc" style="direction:ltr" value="${esc(SET().frCc || '')}"></label>
   <label style="display:flex;gap:8px;align-items:center;font-size:14px;grid-column:1/-1"><input type="checkbox" id="fau" ${SET().frAuto ? 'checked' : ''}> <span><b>⏰ Send automatically</b> every 2 weeks (Supabase sends it by itself – see the setup steps)</span></label>
   <label class="f">Send ... days after the 2 weeks end<input id="fad" type="number" min="0" max="10" value="${SET().frAutoDays != null ? SET().frAutoDays : 2}"></label>
   <label class="f">Who gets the reminder every 2 weeks<select id="fw">${USERS().map(u => `<option ${u === frMailWho() ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></label>
   <label class="f" style="grid-column:1/-1">Subject<input id="fsj" dir="auto" value="${esc(SET().frMailSubject || FR_SUBJ_DEF)}"></label>
   <label class="f" style="grid-column:1/-1">Text ({from} {to} {count} {income} {exempt} {expenses} {pct} {amount} {paid} {balance})<textarea id="fbd" dir="auto" rows="8">${esc(SET().frMailBody || FR_BODY_DEF)}</textarea></label></div>
   <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="fundSaveSet()">Save</button></div></div>`, 'narrow');
}
async function fundSaveSet() {
  const pct = +$('#fp').value; if (!(pct >= 0 && pct <= 100)) { $('#fp').focus(); return; }
  await emit('settings', 's', { frPct: pct, frStart: $('#fs').value || RH5787, frOffice: $('#fo').value.trim(), frCc: $('#fcc').value.trim(), frAuto: $('#fau').checked, frAutoDays: Math.max(0, Math.min(10, +$('#fad').value || 0)), frMailWho: $('#fw').value, frMailSubject: $('#fsj').value.trim(), frMailBody: $('#fbd').value.trim() });
  closeM(); render(); toast('✓ Saved');
}

// ---------- SHULS ----------
const shulList = () => Object.entries(S.shul).filter(([, x]) => !x.del).map(([id, x]) => Object.assign({ id }, x)).sort((a, b) => (a.ord || 0) - (b.ord || 0) || (a.name || '').localeCompare(b.name || ''));
const shulName = id => (S.shul[id] && !S.shul[id].del) ? S.shul[id].name : '';
function nextWed(s) { const d = parse(s); return addDays(s, (3 - d.getDay() + 7) % 7); }
const shulStart = () => SET().shulStart || nextWed(todayS());
// Every second Wednesday from shulStart, the next active shul in order.
// v1.72 (owner): the Wednesday rotation is off unless setting shulRot is true (button on the shuls page)
const shulRotOn = () => SET().shulRot === true;
function shulSchedule(n) {
  if (!shulRotOn()) return [];
  const act = shulList().filter(x => !x.paused); if (!act.length) return [];
  const st = shulStart(), t = todayS();
  let k = t > st ? Math.ceil(daysBetween(st, t) / 14) : 0;
  const out = [];
  for (let i = 0; i < n; i++, k++) out.push({ k, date: addDays(st, 14 * k), s: act[k % act.length] });
  return out;
}
// 🕍 Shul details (v1.71, owner's Excel "Location List"): name (Yiddish, else English), eng, short, nusach, addr,
// city, zip, rabbi, phone, type. Sort/search on the shuls page (ui.shSort 'ord'|'heb'|'eng'|'zip'|'city', ui.shQ).
const shulZip = s => s.zip || ((String(s.addr || '').match(/\b(\d{5})(?:-\d{4})?\b(?!.*\b\d{5}\b)/) || [])[1] || '');
const shulCity = s => s.city || ((String(s.addr || '').split(',')[1] || '').trim());
function shulAddrFix(raw) {   // "92 wallabout st,Williamsburg,NY,USA,11249" → "92 wallabout st, Williamsburg, NY 11249"
  const parts = String(raw || '').split(',').map(x => x.trim()).filter(x => x && !/^usa$/i.test(x));
  const zip = (parts.find(x => /^\d{5}(-\d{4})?$/.test(x)) || '');
  const rest = parts.filter(x => x !== zip), st = rest.length > 2 && /^[A-Z]{2}$/.test(rest[rest.length - 1]) ? rest.pop() : '';
  return { addr: rest.join(', ') + (st || zip ? ', ' + [st, zip].filter(Boolean).join(' ') : ''), city: rest[1] || '', zip: zip.slice(0, 5) };
}
async function shulImport(file) {
  if (!file) return;
  try {
    const rows = await xlsxRead(file); if (rows.length < 2) { toast('⚠️ Empty file'); return; }
    const H = rows[0].map(h => String(h).trim().toLowerCase()), ix = (...ns) => { for (const n of ns) { const i = H.indexOf(n); if (i >= 0) return i; } return -1; };
    const c = { eng: ix('location', 'name', 'english name'), heb: ix('location jewish', 'jewish name', 'yiddish', 'hebrew'), nus: ix('nusach'), addr: ix('address'), rabbi: ix('rabbi'), phone: ix('phone'), short: ix('short name'), type: ix('type') };
    if (c.eng < 0 && c.heb < 0) { toast('⚠️ No "Location" column'); return; }
    const L = shulList(), byKey = new Map(); L.forEach(s => { [s.eng, s.name].forEach(k => k && byKey.set(String(k).trim().toLowerCase(), s.id)); });
    let ord = Math.max(0, ...L.map(s => s.ord || 0)), add = 0, upd = 0; const ev = [];
    for (const r of rows.slice(1)) {
      const g = i => i >= 0 ? String(r[i] == null ? '' : r[i]).trim() : '';
      const eng = g(c.eng), heb = g(c.heb); if (!eng && !heb) continue;
      const A = shulAddrFix(g(c.addr));
      const p = { name: heb || eng, eng, short: g(c.short), nusach: g(c.nus), addr: A.addr, city: A.city, zip: A.zip, rabbi: g(c.rabbi), phone: g(c.phone), type: g(c.type), del: false };
      const id = byKey.get(eng.toLowerCase()) || byKey.get((heb || '').toLowerCase());
      if (id) { ev.push({ k: 'shul', eid: id, p }); upd++; } else { p.ord = ++ord; p.paused = false; ev.push({ k: 'shul', eid: uid(), p }); add++; }
    }
    if (!ev.length) { toast('⚠️ No shuls found in the file'); return; }
    if (!SET().shulStart) ev.push({ k: 'settings', eid: 's', p: { shulStart: shulStart() } });
    await bulkEmit(ev, add + ' new shuls, ' + upd + ' updated');
  } catch (e) { toast('⚠️ ' + (e.message || e)); }
}
function vShuls() {
  const L = shulList(), sch = shulSchedule(Math.max(8, L.length)), stats = {};
  Object.entries(S.acct).forEach(([c, st]) => { if (st.shul) { const o = stats[st.shul] || (stats[st.shul] = { n: 0, t: 0 }); o.n++; o.t += (IDX.yg.get(+c) || {}).total || 0; } });
  const nextOf = id => (sch.find(v => v.s.id === id) || {}).date;
  const so = ui.shSort || 'ord', V = qVars(ui.shQ || '');
  const hay = s => qNorm([s.name, s.eng, s.short, s.addr, s.rabbi, s.phone, shulZip(s), s.nusach].join(' '));
  let T = L.map((s, i) => Object.assign({ _n: i + 1 }, s)).filter(s => !(ui.shQ || '').trim() || qHit(V, hay(s)));
  const cmp = { heb: (a, b) => (a.name || '').localeCompare(b.name || '', 'he'), eng: (a, b) => (a.eng || a.name || '').localeCompare(b.eng || b.name || ''),
    zip: (a, b) => (shulZip(a) || '99999').localeCompare(shulZip(b) || '99999') || (a.name || '').localeCompare(b.name || '', 'he'),
    city: (a, b) => (shulCity(a) || 'zz').localeCompare(shulCity(b) || 'zz') || (a.name || '').localeCompare(b.name || '', 'he') }[so];
  if (cmp) T = T.slice().sort(cmp);
  const chip = (k, l) => `<button class="chip ${so === k ? 'on' : ''}" onclick="ui.shSort='${k}';vShuls()">${l}</button>`;
  $('#main').innerHTML = `<div class="row"><div><h2>שולן</h2><p class="sub">${shulRotOn() ? 'יעדע צווייטע מיטוואך קומט ארויף די קומענדיגע שול אויף דער ליסטע (לויט דער ריי). ' : ''}ביי יעדן נדבן קען מען אויסקלייבן אין וועלכע שול מ'האט אים געטראפן.</p></div><div class="spacer"></div>
   <button class="btn ghost" onclick="shulRotToggle()" title="Every second Wednesday, the next shul on the list">📅 Wednesday rotation: <b>${shulRotOn() ? 'On' : 'Off'}</b></button>${shulRotOn() ? `<button class="btn ghost" onclick="shulStartForm()">📅 Started: ${fmtD(shulStart())}</button>` : ''}<label class="btn ghost">📥 Import Excel<input type="file" accept=".xlsx" hidden onchange="shulImport(this.files[0]);this.value=''"></label><button class="btn ghost" onclick="shulXls()">⬇ Excel</button><button class="btn gold" onclick="shulForm()">+ New shul</button></div>
  ${sch.length ? `<div class="banner">🕍 <div><b>${sch[0].date === todayS() ? 'היינט' : 'קומענדיגע מיטוואך, ' + fmtDual(sch[0].date)}</b>: <b class="big">${esc(sch[0].s.name)}</b><br>${mapA(sch[0].s.addr, '')} ${sch[0].s.addr ? `<a class="name" style="font-size:13px" target="_blank" href="https://maps.google.com/?q=${encodeURIComponent(sch[0].s.addr)}">🗺️ מאפע</a>` : ''}</div></div>` : ''}
  <div class="cols shcols${shulRotOn() ? '' : ' norot'}"><div><h3>אלע שולן (די ריי)</h3>
   <div class="row" style="margin:0 0 8px;flex-wrap:wrap"><input class="search" placeholder="🔍 Search…" value="${esc(ui.shQ || '')}" oninput="ui.shQ=this.value;clearTimeout(window._shT);window._shT=setTimeout(()=>{vShuls();const e=document.querySelector('#main input.search');if(e){e.focus();e.setSelectionRange(e.value.length,e.value.length)}},250)" style="flex:1;min-width:180px">
    <span class="sub" style="margin:0">Sort:</span>${chip('ord', 'די ריי')}${chip('heb', 'א-ב')}${chip('eng', 'A-Z')}${chip('zip', 'Zip')}${chip('city', 'City')}<span class="sub" style="margin:0">${T.length} שולן</span></div>
   <table><thead><tr><th>#</th><th>שול</th><th>Zip</th><th>רב / טעלעפאן</th><th>נדבנים</th>${shulRotOn() ? '<th>קומענדיג</th>' : ''}<th></th></tr></thead><tbody>
   ${T.map(s => `<tr style="${s.paused ? 'opacity:.5' : ''}"><td class="num">${s._n}</td><td><a class="name" onclick="shulDonors('${s.id}')">${esc(s.name)}</a>${s.eng && s.eng !== s.name ? ` <small class="dim ltr">${esc(s.eng)}</small>` : ''}${s.nusach ? ` <span class="tag gray">${esc(s.nusach)}</span>` : ''}${s.paused ? ' <span class="tag gray">אפגעשטעלט</span>' : ''}<br><span style="font-size:12px">${mapA(s.addr, '')}</span>${s.notes ? `<div class="sub" style="margin:2px 0 0">${esc(s.notes)}</div>` : ''}</td>
    <td class="num" style="font-size:13px">${esc(shulZip(s))}<br><small class="dim">${esc(shulCity(s))}</small></td>
    <td style="font-size:13px">${esc(s.rabbi || '')}${s.phone ? `<br><span class="phn">${callBtn(s.phone)} ${esc(s.phone)}</span>` : ''}</td>
    <td class="num">${(stats[s.id] || {}).n || 0}<br><small class="dim">${money((stats[s.id] || {}).t || 0)}</small></td>${shulRotOn() ? `<td style="font-size:13px">${s.paused ? '' : fmtD(nextOf(s.id))}</td>` : ''}
    <td><div class="acts">${so === 'ord' && !(ui.shQ || '').trim() ? `<button class="btn ghost sm" title="ארויף" onclick="shulMove('${s.id}',-1)">▲</button><button class="btn ghost sm" title="אראפ" onclick="shulMove('${s.id}',1)">▼</button>` : ''}<button class="btn ghost sm" onclick="shulForm('${s.id}')">Edit</button></div></td></tr>`).join('') || '<tr><td colspan="5" class="empty">נאך קיין שולן – דריקט "+ נייע שול"</td></tr>'}
   </tbody></table></div>
  <div${shulRotOn() ? '' : ' style="display:none"'}><h3>מיטוואכן</h3><table><tbody>${sch.map(v => `<tr><td style="white-space:nowrap">${fmtDual(v.date)}</td><td><b>${esc(v.s.name)}</b></td></tr>`).join('') || '<tr><td class="empty">—</td></tr>'}</tbody></table></div></div>`;
}
function shulForm(id) {
  const x = id ? S.shul[id] : { name: '', addr: '', notes: '', paused: false };
  const fld = (fid, l, v, ltr) => `<label class="f">${l}<input id="${fid}" value="${esc(v || '')}"${ltr ? ' style="direction:ltr"' : ''}></label>`;
  modal(`<h2>${id ? 'ענדער שול' : 'נייע שול'}</h2><div class="grid2">
   <label class="f" style="grid-column:1/-1">נאמען פון דער שול<input id="sn" value="${esc(x.name)}"></label>
   ${fld('se', 'English name', x.eng, 1)}${fld('ssh', 'Short name', x.short, 1)}
   <label class="f" style="grid-column:1/-1">אדרעס<input id="sa" value="${esc(x.addr || '')}" style="direction:ltr"></label>
   ${fld('sz', 'Zip', shulZip(x), 1)}${fld('sc', 'City', shulCity(x), 1)}${fld('sr', 'רב', x.rabbi)}${fld('sph', 'טעלעפאן', x.phone, 1)}${fld('snu', 'נוסח', x.nusach)}
   <label class="f" style="grid-column:1/-1">נאטיץ (גבאי, צייטן א.א.וו.)<input id="snt" value="${esc(x.notes || '')}"></label>
   <label style="display:flex;gap:8px;align-items:center;font-size:14px"><input type="checkbox" id="sp" ${x.paused ? 'checked' : ''}> אפגעשטעלט (נישט אריין אין דער ריי)</label></div>
   <div class="row" style="justify-content:flex-end;margin-top:14px">${id ? `<button class="btn red" onclick="shulDel('${id}')">Delete</button><div class="spacer"></div>` : ''}<button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="shulSave('${id || ''}')">Save</button></div>`, 'narrow');
  setTimeout(() => $('#sn').focus(), 50);
}
async function shulSave(id) {
  const name = $('#sn').value.trim(); if (!name) { $('#sn').focus(); return; }
  const v = id => ($('#' + id) ? $('#' + id).value.trim() : '');
  const p = { name, addr: v('sa'), notes: v('snt'), paused: $('#sp').checked, del: false, eng: v('se'), short: v('ssh'), zip: v('sz'), city: v('sc'), rabbi: v('sr'), phone: v('sph'), nusach: v('snu') };
  if (!id) { p.ord = Math.max(0, ...shulList().map(s => s.ord || 0)) + 1; if (!SET().shulStart) await emit('settings', 's', { shulStart: shulStart() }); }
  await emit('shul', id || uid(), p);
  closeM(); render(); toast('✓ Saved');
}
async function shulRotToggle() {
  const on = !shulRotOn();
  if (on && !confirm('Turn on the Wednesday rotation? Every second Wednesday the next shul on the list comes up.')) return;
  await emit('settings', 's', Object.assign({ shulRot: on }, on && !SET().shulStart ? { shulStart: shulStart() } : {}));
  render(); toast(on ? '✓ Rotation on' : '✓ Rotation off');
}
async function shulDel(id) { if (!confirm('אויסמעקן די שול?')) return; await emit('shul', id, { del: true }); closeM(); render(); }
async function shulMove(id, dir) {
  const L = shulList(), i = L.findIndex(s => s.id === id), j = i + dir;
  if (j < 0 || j >= L.length) return;
  [L[i], L[j]] = [L[j], L[i]];
  for (let n = 0; n < L.length; n++) if ((L[n].ord || 0) !== n + 1) await emit('shul', L[n].id, { ord: n + 1 });
  render();
}
function shulStartForm() {
  modal(`<h2>📅 ווען הייבט זיך אן די ריי?</h2><p class="sub">קלייבט א מיטוואך. פון דעמאלט, יעדע 2 וואכן, קומט ארויף די קומענדיגע שול.</p>
   <label class="f">ערשטע מיטוואך${dateField('ss', shulStart())}</label>
   <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="shulStartSave()">Save</button></div>`, 'narrow');
}
async function shulStartSave() {
  const v = $('#ss').value; if (!v) return;
  if (parse(v).getDay() !== 3) { toast('⚠️ דאס איז נישט קיין מיטוואך'); return; }
  await emit('settings', 's', { shulStart: v }); closeM(); render(); toast('✓ Saved');
}
function shulDonors(id) {
  const s = S.shul[id], L = Object.entries(S.acct).filter(([, st]) => st.shul === id).map(([c]) => +c).filter(c => IDX.by.has(c))
    .sort((a, b) => ((IDX.yg.get(b) || {}).total || 0) - ((IDX.yg.get(a) || {}).total || 0));
  modal(`<div class="row"><div><h2 style="margin:0">🕍 ${esc(s.name)}</h2><span class="sub">${mapA(s.addr, '')}</span></div><div class="spacer"></div><button class="btn ghost sm" onclick="closeM()">✕</button></div>
   <div class="row"><p class="sub" style="margin:0">${L.length} נדבנים געטראפן אין דער שול</p><div class="spacer"></div><button class="btn ghost sm" onclick="xlsShul('${id}')">⬇ Excel</button></div>
   <div class="scroll" style="max-height:60vh"><table><thead><tr><th>נאמען</th><th>טעלעפאן</th><th>סך הכל</th><th>לעצטע</th></tr></thead><tbody>
   ${L.map(c => { const a = IDX.by.get(c), g = IDX.yg.get(c) || {}; return `<tr><td><a class="name" onclick="closeM();openAcct(${c})">${esc(a.h || a.n)}</a><div class="heb">${esc(a.h ? a.n : '')}</div>${whoLine(c)}</td><td class="num" style="font-size:13px">${a.ph[0] ? callBtn(a.ph[0][1], c) + ' ' + esc(a.ph[0][1]) : ''}</td><td class="num">${money(g.total)}</td><td class="num">${fmtD(g.last)}</td></tr>`; }).join('') || '<tr><td colspan="4" class="empty">נאך קיינער. עפנט א נדבן און קלייבט אויס די שול.</td></tr>'}
   </tbody></table></div>`);
}
function shulXls() {
  const rows = [['#', 'שול', 'English', 'Short name', 'נוסח', 'Address', 'City', 'Zip', 'רב', 'Phone', 'Donors', 'Paused']];
  const st = {}; Object.values(S.acct).forEach(a => { if (a.shul) st[a.shul] = (st[a.shul] || 0) + 1; });
  shulList().forEach((s, i) => rows.push([i + 1, s.name || '', s.eng || '', s.short || '', s.nusach || '', s.addr || '', shulCity(s), shulZip(s), s.rabbi || '', s.phone || '', st[s.id] || 0, s.paused ? 'yes' : '']));
  xlsx([{ name: 'Shuls', rows }], 'shuls.xlsx');
}
function shulSel(id, cur) {
  return `<select id="${id}"><option value="">—</option>${shulList().map(s => `<option value="${s.id}" ${s.id === cur ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`;
}

// ---------- 📞 click to call (per computer) ----------
// The way to dial is saved on this computer only (localStorage, never in the site's code):
//  'tel:{num}'                      opens the office phone program (softphone / Phone Link ...)
//  'http://IP/servlet?key=number=…' Yealink desk phone
//  '<url>POSTJLSPOST<body>'         the "CALL URL" line from JLS (e.g. TekLink click-to-call): HTTP POST of <body>
//  any other http(s) URL            opened as a GET
// Placeholders: {num} = +18455551234, {digits} / %PhoneNum% = 8455551234
const callTpl = () => { try { return localStorage.getItem('yg_call') || 'tel:{num}'; } catch (e) { return 'tel:{num}'; } };
const callNum = n => { const d = String(n || '').replace(/\D/g, ''); return d.length === 10 ? '1' + d : d; };
const callFill = (t, d) => t.split('{num1}').join(d.length === 10 ? '1' + d : d.slice(-11)).split('{num}').join('+' + d).split('{digits}').join(d.slice(-10)).split('%PhoneNum%').join(d.slice(-10));
const callIsPost = t => t.includes('POSTJLSPOST');
function callBtn(num, code) {
  const d = callNum(num); if (d.length < 7) return '';
  const t = callTpl(), href = callIsPost(t) || t.startsWith('tlqc:') ? 'tel:+' + d : callFill(t, d);
  return `<a class="callb" title="קאל ${esc(num)}" href="${esc(href)}" data-n="${d}" onclick="return dial(this,${+code || 0})">📞</a>`;
}
// TekLink quickcall (Kazoo), as TekLink explained it (v1.42): the Supabase function "call" holds the API key and logs in;
// the admin maps every team member to a TekLink user (setting tlMap {name: userId}, tlUsers = the list for display);
// each member (or the admin) picks which of that user's devices rings (setting tlDev {name: {id, name}}); this
// computer uses "my" mapping (localStorage yg_call = "tlqc:@me"). Old "tlqc:<ext>" + tlCfg lines still work.
function tlCfg() {
  const o = { account: '', ext: {} };
  String(SET().tlCfg || '').split(/[\n,;]+/).forEach(l => { const m = l.trim().match(/^([\w ]+?)\s*[=:]\s*([0-9a-f]{32})$/i); if (!m) return; if (/^account/i.test(m[1])) o.account = m[2].toLowerCase(); else o.ext[m[1].trim()] = m[2].toLowerCase(); });
  return o;
}
async function tlCall(body) {
  const { data, error } = await sb.functions.invoke('call', { body });
  let m = error ? (error.message || String(error)) : data && data.error;
  if (error) try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (e) { }
  if (m) throw new Error(m);
  return data;
}
const tlMine = (n = me) => ({ user: (SET().tlMap || {})[n] || '', dev: (SET().tlDev || {})[n] || null });
async function tlDial(ext, d) {
  const num = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
  let body;
  if (ext === '@me') {
    const m = tlMine();
    if (!m.user && !(m.dev && m.dev.id)) { toast('⚠️ TekLink: you are not mapped yet – 📞 Phone'); return; }
    body = { action: 'dial', user: m.user, device: m.dev ? m.dev.id : '', number: num, auto: !!(SET().tlAuto || {})[me] };
    toast('📞 קאלט... ' + (m.dev ? esc(m.dev.name) : 'אייער טעלעפאן') + ' וועט קלינגען, הייבט אויף');
  } else {
    const c = tlCfg(), user = c.ext[ext];
    if (!user) { toast('⚠️ TekLink is not set up – 📞 Phone'); return; }
    body = { action: 'dial', user, number: num };
    toast('📞 קאלט... אייער טעלעפאן (' + ext + ') וועט קלינגען, הייבט אויף');
  }
  try { await tlCall(body); } catch (e) { toast('⚠️ קאלן: ' + (e.message || e)); }
}
// ---- the TekLink part of 📞 Phone setup: status, user mapping (admin), device per user ----
function tlBox() {
  const rows = isAdmin() ? USERS() : [me];
  return `<div id="tlstat" class="sub" style="margin:0 0 8px">⏳ Checking TekLink…</div>
   ${isAdmin() ? `<div class="row" style="margin-bottom:6px"><b>👥 Map users</b><div class="spacer"></div><button class="btn ghost sm" onclick="tlLoadUsers()">⟳ Load TekLink users</button></div>` : '<b>📱 My phone</b>'}
   <table class="tbl" style="font-size:13px;width:100%"><tr><th>Team member</th><th>TekLink user</th><th>Device that rings</th><th title="The phone picks up by itself – no need to answer it first (if the phone supports it)">Auto answer</th></tr>
   ${rows.map((n, i) => `<tr data-n="${esc(n)}"><td>${userChip(n)}</td><td>${isAdmin() ? `<select class="mini tlu" data-i="${i}" onchange="tlLoadDevs(this.closest('tr'))">${tlUserOpts(tlMine(n).user)}</select>` : esc(((SET().tlUsers || []).find(u => u.id === tlMine(n).user) || {}).name || (tlMine(n).user ? tlMine(n).user.slice(0, 8) + '…' : '– the admin maps you –'))}</td>
     <td><select class="mini tld">${tlMine(n).dev ? `<option value="${esc(tlMine(n).dev.id)}" selected>${esc(tlMine(n).dev.name)}</option>` : ''}<option value="">All my devices</option></select></td>
     <td style="text-align:center"><input type="checkbox" class="tla" ${(SET().tlAuto || {})[n] ? 'checked' : ''}></td></tr>`).join('')}</table>`;
}
const tlUserOpts = cur => '<option value="">—</option>' + (SET().tlUsers || []).map(u => `<option value="${u.id}" ${u.id === cur ? 'selected' : ''}>${esc(u.name)}${u.ext ? ' (' + esc(u.ext) + ')' : ''}</option>`).join('') + (cur && !(SET().tlUsers || []).some(u => u.id === cur) ? `<option value="${cur}" selected>${cur.slice(0, 8)}…</option>` : '');
let _tlUsers = null;
async function tlLoadUsers() {
  try {
    const d = await tlCall({ action: 'users' }); _tlUsers = d.users || [];
    S.settings.s.tlUsers = _tlUsers;   // shown now; saved with Save
    document.querySelectorAll('#c_tl .tlu').forEach(s => { s.innerHTML = tlUserOpts(s.value); });
    toast('✓ ' + _tlUsers.length + ' TekLink users');
  } catch (e) { toast('⚠️ ' + (e.message || e)); }
}
async function tlLoadDevs(tr) {
  const n = tr.dataset.n, u = isAdmin() ? tr.querySelector('.tlu').value : tlMine(n).user, sel = tr.querySelector('.tld'), cur = sel.value;
  if (!u) { sel.innerHTML = '<option value="">All my devices</option>'; return; }
  try {
    const d = await tlCall({ action: 'devices', user: u });
    sel.innerHTML = (d.devices || []).map(x => `<option value="${x.id}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}${x.type ? ' · ' + esc(x.type) : ''}${x.enabled ? '' : ' (off)'}</option>`).join('') + `<option value="" ${cur ? '' : 'selected'}>All my devices</option>`;
    if (!cur && (d.devices || []).length === 1) sel.value = d.devices[0].id;
  } catch (e) { toast('⚠️ ' + (e.message || e)); }
}
async function tlInit() {
  const st = $('#tlstat'); if (!st) return;
  try { const d = await tlCall({ action: 'info' }); st.innerHTML = '✅ TekLink connected (account …' + esc(String(d.account || '').slice(-6)) + ')'; }
  catch (e) { st.innerHTML = '⚠️ ' + esc(e.message || String(e)) + (/TEKLINK_API_KEY/.test(e.message || '') ? '<br>The admin adds the API key in Supabase > Edge Functions > Secrets (TEKLINK_API_KEY).' : ''); return; }
  document.querySelectorAll('#c_tl tr[data-n]').forEach(tr => tlLoadDevs(tr));
}
async function tlSaveMap() {
  const map = Object.assign({}, SET().tlMap || {}), dev = Object.assign({}, SET().tlDev || {}), auto = Object.assign({}, SET().tlAuto || {});
  document.querySelectorAll('#c_tl tr[data-n]').forEach(tr => {
    const n = tr.dataset.n, sel = tr.querySelector('.tld'), o = sel.options[sel.selectedIndex];
    if (isAdmin()) { const u = tr.querySelector('.tlu').value; if (u) map[n] = u; else delete map[n]; }
    if (sel.value) dev[n] = { id: sel.value, name: o ? o.textContent.replace(/ · .*$/, '') : '' }; else delete dev[n];
    if (tr.querySelector('.tla').checked) auto[n] = true; else delete auto[n];
  });
  const p = { tlDev: dev, tlAuto: auto };
  if (isAdmin()) { p.tlMap = map; if (_tlUsers) p.tlUsers = _tlUsers.map(u => ({ id: u.id, name: u.name, ext: u.ext })); }
  await emit('settings', 's', p);
}
function dial(el, code, tplOverride, keepOpen) {
  const t = tplOverride || callTpl(), d = el.dataset.n || '';
  // ✅ "היינט געקאנטאקט" (v2.18): a call from the app counts as contact today
  if (+code > 0) emit('dial', uid(), { code: +code, area: AREA === 'tu' ? 'tu' : 'fund', who: me, at: new Date().toISOString() });
  if (t.startsWith('tlqc:')) { tlDial(t.slice(5), d); return false; }
  if (callIsPost(t)) {   // JLS-style CALL URL: POST the form fields in a small window that closes itself
    const [url, body] = t.split('POSTJLSPOST');
    const w = window.open('', 'ygdial', 'width=380,height=200');
    const f = document.createElement('form'); f.method = 'POST'; f.action = url.trim(); f.target = 'ygdial'; f.style.display = 'none';
    new URLSearchParams(callFill(body, d)).forEach((v, k) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i); });
    document.body.appendChild(f); f.submit(); f.remove();
    if (w && !keepOpen) setTimeout(() => { try { w.close(); } catch (e) { } }, 6000);
    toast('📞 קאלט... אייער טעלעפאן וועט קלינגען, הייבט אויף');
    return false;
  }
  const url = tplOverride ? callFill(t, d) : el.getAttribute('href');
  if (/^https?:/i.test(url)) {   // desk phone: send the dial request in a small window that closes itself
    const w = window.open(url, 'ygdial', 'width=380,height=200');
    if (w && !keepOpen) setTimeout(() => { try { w.close(); } catch (e) { } }, 5000);
    toast('📞 קאלט...');
    return false;
  }
  toast('📞 קאלט...');
  return true;
}
function callSetup() {
  const t = callTpl(), yl = t.match(/^(https?:\/\/[^/]+)\/servlet\?key=number=\{digits\}$/);
  const ls = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const mode = t.startsWith('tlqc:') ? 'tl' : callIsPost(t) || (ls('yg_call_src') && /%PhoneNum%|\{num1\}/.test(t)) ? 'jls' : t === 'tel:{num}' ? 'tel' : yl ? 'yealink' : 'custom';
  modal(`<div dir="ltr" style="text-align:left"><h2>📞 Calling from this computer</h2>
   <p class="sub">When you click 📞 next to a donor, it calls him through your office phone. This setting is for <b>this</b> computer only and is not uploaded.</p>
   <label class="f">Which phone<select id="cs" onchange="callMode(this.value)">
    <option value="tl" ${mode === 'tl' ? 'selected' : ''}>TekLink office phone (quickcall)</option>
    <option value="jls" ${mode === 'jls' ? 'selected' : ''}>CALL URL from JLS (old way)</option>
    <option value="yealink" ${mode === 'yealink' ? 'selected' : ''}>Yealink desk phone (IP)</option>
    <option value="tel" ${mode === 'tel' ? 'selected' : ''}>Phone program on this computer (tel:)</option>
    <option value="custom" ${mode === 'custom' ? 'selected' : ''}>Other (link)</option></select></label>
   <div id="c_tl" style="margin-top:10px">${tlBox()}
    <div class="grid2" style="margin-top:8px"><label class="f">🧪 Test – a number to call<input id="ctt" type="tel" style="direction:ltr" placeholder="845-555-1234"></label><div style="align-self:end"><button class="btn ghost sm" onclick="tlTest()">🧪 Test</button></div></div>
    <p class="sub" style="margin-top:6px">The chosen device rings first; when you pick it up, it dials the number. The API key is kept only in Supabase (secret TEKLINK_API_KEY).</p></div>
   <div id="c_jl" style="margin-top:10px"><label class="f">CALL URL – paste the whole line exactly as in JLS<textarea id="cjl" rows="3" style="direction:ltr;font-size:12px">${esc(mode === 'jls' ? (ls('yg_call_src') || t) : '')}</textarea></label>
    <div class="grid2" style="margin-top:8px"><label class="f">Send as<select id="cjm">${[['post', 'POST (like JLS)'], ['get', 'GET (in the link)'], ['post1', 'POST, with a leading 1'], ['get1', 'GET, with a leading 1']].map(([k, l]) => `<option value="${k}" ${(ls('yg_call_m') || 'post') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="f">🧪 Test – your own number<input id="cjt" type="tel" style="direction:ltr" placeholder="845-555-1234"></label></div>
    <div class="row" style="margin-top:8px"><button class="btn ghost sm" onclick="callTest()">🧪 Test (the small window stays open)</button><span class="sub" style="margin:0">Tell Claude what the small window shows</span></div></div>
   <div id="c_yl" style="margin-top:10px"><label class="f">IP of the Yealink phone (e.g. 192.168.1.50, or https://192.168.1.50)<input id="cip" style="direction:ltr" value="${esc(yl ? yl[1] : '')}" placeholder="192.168.1.50"></label>
    <p class="sub" style="margin-top:6px">💡 To find it: press <b>OK</b> on the phone (or Menu > Status) and look at IPv4.</p></div>
   <div id="c_cu" style="margin-top:10px"><label class="f">Link ({num} = +18455551234, {digits} = 8455551234)<input id="cu" style="direction:ltr" value="${esc(mode === 'custom' ? t : '')}"></label></div>
   <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="callSave()">Save</button></div></div>`, 'narrow');
  window._tlDone = false; callMode(mode);
}
// Build the template from the pasted JLS line and the chosen way of sending
function callJlsTpl() {
  const src = $('#cjl').value.replace(/\s+/g, '').replace(/^CALL ?URL:?/i, ''), m = $('#cjm').value;
  if (!/^https?:\/\//.test(src)) { toast('⚠️ Paste the CALL URL line from JLS'); return null; }
  if (!/%PhoneNum%|\{digits\}|\{num\}/.test(src)) { toast('⚠️ The line has no %PhoneNum%'); return null; }
  let [url, body] = src.includes('POSTJLSPOST') ? src.split('POSTJLSPOST') : src.split('?');
  body = body || '';
  if (m.endsWith('1')) body = body.split('%PhoneNum%').join('{num1}');
  const tpl = m.startsWith('get') ? url + (body ? '?' + body : '') : url + 'POSTJLSPOST' + body;
  return { tpl, src, m };
}
function callTest() {
  const r = callJlsTpl(); if (!r) return;
  const d = callNum($('#cjt').value); if (d.length < 10) { toast('⚠️ Enter your number'); return; }
  const el = document.createElement('a'); el.dataset.n = d;
  dial(el, 0, r.tpl, true);
}
function callMode(m) { if (m === 'tl' && !window._tlDone) { window._tlDone = true; tlInit(); } $('#c_tl').style.display = m === 'tl' ? '' : 'none'; $('#c_jl').style.display = m === 'jls' ? '' : 'none'; $('#c_yl').style.display = m === 'yealink' ? '' : 'none'; $('#c_cu').style.display = m === 'custom' ? '' : 'none'; }
async function tlTest() {
  const d = callNum($('#ctt').value);
  if (d.length < 10) { toast('⚠️ Enter a number'); return; }
  await tlSaveMap();
  tlDial('@me', d);
}
async function callSave() {
  const m = $('#cs').value; let v = 'tel:{num}';
  if (m === 'tl') {
    await tlSaveMap();
    if (!tlMine().user && !tlMine().dev) { toast('⚠️ Saved – but you are not mapped to a TekLink user yet'); }
    try { localStorage.setItem('yg_call', 'tlqc:@me'); } catch (e) { }
    closeM(); render(); toast('✓ 📞 TekLink'); return;
  }
  if (m === 'jls') {
    const r = callJlsTpl(); if (!r) return;
    v = r.tpl;
    try { localStorage.setItem('yg_call_src', r.src); localStorage.setItem('yg_call_m', r.m); } catch (e) { }
  } else if (m === 'yealink') {
    const raw = $('#cip').value.trim(), https = /^https:/i.test(raw), ip = raw.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    if (!/^[\w.-]+(:\d+)?$/.test(ip)) { toast('⚠️ Enter the IP of the phone'); return; }
    v = (https ? 'https://' : 'http://') + ip + '/servlet?key=number={digits}';
  } else if (m === 'custom') {
    v = $('#cu').value.trim();
    if (!/%PhoneNum%|\{digits\}|\{num\}/.test(v)) { toast('⚠️ The link must contain {num} or {digits}'); return; }
  }
  try { localStorage.setItem('yg_call', v); } catch (e) { }
  closeM(); render(); toast('✓ Saved – try a 📞');
}

// ---------- ✉️ e-mail to the office: checks for the fundraisers' percentage, per 2-week period ----------
const FR_SUBJ_DEF = 'טשעקס פאר די פאנדרעיזערס – {from} ביז {to}: {amount}';
const FR_BODY_DEF = 'שלום,\n\nביטע מאכט טשעקס פאר די פאנדרעיזערס פאר די 2 וואכן {from} ביז {to}:\n\nאריינגעקומען: {income} ({count} באצאלונגען){late}\nאן פראצענט: {exempt}\nדינער עקספענסעס: {expenses}\n{pct}% פאר די פאנדרעיזערס: {amount}\n\nשוין באצאלט פאר די 2 וואכן: {paid}\nסך הכל נאך שולדיג ביז היינט: {balance}\n\nבייגעלייגט איז אן Excel מיט די נדבנים און זייערע נדבות פון די 2 וואכן.\n\nא דאנק,\nYG Fund';
const frMailWho = () => SET().frMailWho || ((TEAM.find(t => t.is_admin) || TEAM[0] || {}).name) || me;
const frDay = s => HEB.fmtHeb(s) + ' (' + engD(s) + ')';
function frFill(t, F, p) {
  const v = { from: frDay(p.from), to: frDay(p.to), count: p.count, income: money(p.income), exempt: money(p.ex), expenses: money(p.exp || 0), pct: F.pct, amount: money(p.owed), paid: money(p.paid), balance: money(F.balance), late: p.late ? '\nדערינען ' + money(p.late) + ' (' + p.lateN + ' באצאלונגען) מיט א דאטום פון פריער, וואס זענען ערשט שפעטער אריין אין JLS' : '' };
  return t.replace(/\{(\w+)\}/g, (m, k) => v[k] != null ? v[k] : m);
}
// The Excel that goes with the office e-mail (also opened from the form to look it over first)
function frMailSheets(F, p) {
  const L = F.income.filter(i => i.pk === p.k).sort((a, b) => a.d.localeCompare(b.d));
  return [
    { name: 'סך הכל', rows: [['', 'סכום'], ['פון', p.from], ['ביז', p.to], ['באצאלונגען', p.count], ['אריינגעקומען', r2(p.income)], ['אן פראצענט', r2(p.ex)], ['דינער עקספענסעס (אראפגערעכנט)', r2(p.exp || 0)], [F.pct + '% פאר די פאנדרעיזערס', r2(p.owed)], ['שוין באצאלט פאר די 2 וואכן', r2(p.paid)], ['נאך שולדיג ביז היינט', r2(F.balance)]], widths: [32, 18] },
    { name: 'נדבנים', rows: donorRows(F, L) },
    { name: 'באצאלונגען', rows: incomeRows(F, L) }];
}
const frMailFile = p => 'Fundraisers-' + p.from + '-' + p.to + '.xlsx';
// The sheets being sent (editable before sending) and an optional own file that replaces them
let _fmSh = null, _fmFile = null, _fmK = null, _fmI = 0, _fmRe = null;
const frMF = () => fundCalc(_fmRe);   // the numbers the open office e-mail form works with
function frMailSh(k) { if (_fmK !== k || !_fmSh) { const F = frMF(), p = F.periods[k]; _fmSh = p ? frMailSheets(F, p) : []; _fmK = k; _fmI = 0; } return _fmSh; }
function frMailXls(k) { const p = frMF().periods[k]; if (!p) return; if (_fmFile && _fmK === k) { const a = document.createElement('a'); a.href = URL.createObjectURL(_fmFile); a.download = _fmFile.name; a.click(); return; } xlsx(frMailSh(k), frMailFile(p)); }
// 👁️ Show the attached Excel inside the e-mail form: one tab per sheet; every cell can be changed,
// rows deleted (✕) or added – the office gets the file as it looks here
function frMailPeek(k, i) {
  const box = $('#fmpv'); if (!box) return;
  if (i == null && box.innerHTML) { box.innerHTML = ''; return; }
  const sh = frMailSh(k); if (!sh.length) return;
  if (i != null) _fmI = i; i = _fmI;
  const rows = sh[i].rows, w = rows[0].length;
  const show = v => typeof v === 'number' ? String(v) : (/^\d{4}-\d\d-\d\d$/.test(v) ? engD(v) : String(v == null ? '' : v));
  const td = (v, r, c) => `<td contenteditable="true" class="${typeof v === 'number' ? 'num' : ''}" style="min-width:40px;background:#fffbe6;outline:1px dashed #d8c27a;outline-offset:-3px;cursor:text" title="קליקט צו טוישן" oninput="frMailCell(${r},${c},this)">${esc(show(v))}</td>`;
  box.innerHTML = `${_fmFile ? `<div class="box" style="margin-top:8px">📎 עס גייט מיט אייער אייגענע פייל: <b>${esc(_fmFile.name)}</b> (נישט די טאבעלע אונטן)</div>` : ''}
   <div class="row" style="gap:6px;margin:8px 0">${sh.map((x, j) => `<button class="btn ${j === i ? '' : 'ghost'} sm" onclick="frMailPeek(${k}, ${j})">${esc(x.name)}${j ? ' (' + (x.rows.length - 1) + ')' : ''}</button>`).join('')}<button class="btn sm" onclick="frMailAdd(${k})">+ Add row</button><button class="btn ghost sm" onclick="_fmSh = null; _fmK = null; frMailPeek(${k}, ${i})" title="צוריק ווי עס איז געווען פון JLS">↺ Reset</button><button class="btn ghost sm" onclick="frMailPeek(${k})">Close</button></div>
   <p class="sub" style="margin:0 0 6px">✏️ קליקט אויף א פלאץ צו טוישן · ✕ מעקט אויס א שורה · אזוי ווי עס זעט אויס דא, אזוי באקומט עס די אפיס</p>
   <div class="scroll" style="max-height:340px;overflow:auto;border:1px solid #ddd;border-radius:8px"><table><thead><tr><th></th>${rows[0].map((h, c) => `<th contenteditable="true" oninput="frMailCell(0,${c},this)">${esc(String(h))}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map((r, n) => `<tr><td><button class="btn ghost sm" title="Delete row" onclick="frMailDel(${k},${n + 1})">✕</button></td>${Array.from({ length: w }, (_, c) => td(r[c], n + 1, c)).join('')}</tr>`).join('') || `<tr><td colspan="${w + 1}" class="empty">גארנישט</td></tr>`}</tbody></table></div>`;
}
function frMailCell(r, c, el) {
  const t = el.textContent.trim(), row = _fmSh[_fmI].rows[r], old = row[c];
  const d = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  row[c] = d ? (d[3].length === 2 ? '20' + d[3] : d[3]) + '-' + d[1].padStart(2, '0') + '-' + d[2].padStart(2, '0')
    : (r > 0 && t !== '' && (typeof old === 'number' || old === '' || old == null) && /^-?\$?[\d,]*\.?\d+$/.test(t)) ? +t.replace(/[$,]/g, '') : t;
}
function frMailDel(k, r) { _fmSh[_fmI].rows.splice(r, 1); frMailPeek(k, _fmI); }
function frMailAdd(k) { const R = _fmSh[_fmI].rows; R.push(R[0].map(() => '')); frMailPeek(k, _fmI); const b = $('#fmpv .scroll'); if (b) b.scrollTop = b.scrollHeight; }
// 📎 Attach my own file instead (e.g. after changing the Excel in Excel itself)
function frMailOwn(k, inp) {
  const f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
  _fmFile = f; _fmK = k; const n = $('#fmown'); if (n) n.innerHTML = frMailOwnTag(k);
  if ($('#fmpv').innerHTML) frMailPeek(k, _fmI);
}
const frMailOwnTag = k => _fmFile ? `📎 ${esc(_fmFile.name)} <button class="btn ghost sm" onclick="_fmFile = null; $('#fmown').innerHTML = ''; if ($('#fmpv').innerHTML) frMailPeek(${k}, _fmI)">✕</button>` : '';
// asSent (v2.40): for a period already sent, the form shows TODAY's numbers (JLS / expenses as they are now, so it can be
// sent again updated) unless asSent = true, which shows the numbers as they were sent
function frMailForm(k, asSent) {
  let F = fundCalc();
  if (k == null) k = Math.max(0, F.periods.length - 2);   // the last finished 2 weeks
  _fmSh = null; _fmFile = null; _fmK = null; _fmRe = null;
  let p = F.periods[k]; if (!p) { toast('נאך נישט קיין 2 וואכן'); return; }
  const s = SET(), sent = S.frmail[p.from];
  if (sent && sent.sent && !asSent) { _fmRe = p.from; F = fundCalc(_fmRe); p = F.periods[k]; }
  const reBox = sent && sent.sent ? (_fmRe
    ? `<div class="box" style="background:#eef6ff;border-color:#7aa7d8">🔄 די נומערן זענען <b>פון היינט</b> (מיט אלע ענדערונגען אין JLS און די חשבונות). געשיקט ${fmtD(sent.sent)}: <b>${money(sent.amount || 0)}</b> → היינט: <b>${money(p.owed)}</b>. 🍽️ דינער עקספענסעס אראפגערעכנט: ${money(sent.exp || 0)} → <b>${money(p.exp || 0)}</b>. ווען איר שיקט, ווערט די 2 וואכן דערהיינטיגט. <button class="btn ghost sm" onclick="frMailForm(${k}, true)">Show as sent</button></div>`
    : `<div class="box">📋 די נומערן ווי זיי זענען געשיקט געווארן ${fmtD(sent.sent)}. <button class="btn sm" onclick="frMailForm(${k})">🔄 Update to today's numbers</button></div>`) : '';
  modal(`<h2>✉️ אימעיל צום אפיס – טשעקס פאר די פאנדרעיזערס</h2>
   <p class="sub">${fmtD(p.from)} – ${fmtD(p.to)} · אריינגעקומען ${money(p.income)} · ${F.pct}% = <b>${money(p.owed)}</b>${sent && sent.sent ? ` · <span class="tag ok">✉️ שוין געשיקט ${fmtD(sent.sent)}</span>` : ''}</p>
   ${reBox}
   ${jlsFresh(p) ? '' : `<div class="box" style="background:#fdecea;border-color:#e57373">⚠️ JLS איז נאך נישט דערהיינטיגט נאך די 2 וואכן (לעצטע דערהיינטיגונג: ${JD && JD.importedAt ? engDT(JD.importedAt) : '—'}). דערהיינטיגט ערשט פון JLS, כדי אלע באצאלונגען זאלן זיין דערין.</div>`}
   <div class="grid2"><label class="f" style="grid-column:1/-1">צו (אפיס) – עטליכע מיט קאמעס<input id="fmt" style="direction:ltr" value="${esc(s.frOffice || '')}" placeholder="office@example.com"></label>
   <label class="f" style="grid-column:1/-1">CC – נאך אימעילס (אפציאנאל), עטליכע מיט קאמעס<input id="fmc" style="direction:ltr" value="${esc(s.frCc || '')}" placeholder="name@example.com, other@example.com"></label>
   <label class="f" style="grid-column:1/-1">סאבדזשעקט<input id="fms" value="${esc(frFill(s.frMailSubject || FR_SUBJ_DEF, F, p))}"></label>
   <label class="f" style="grid-column:1/-1">דער בריוו<textarea id="fmb" rows="12">${esc(frFill(s.frMailBody || FR_BODY_DEF, F, p))}</textarea></label></div>
   <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-top:8px"><input type="checkbox" id="fmx" checked> לייג צו אן Excel: די נדבנים מיט זייערע נדבות פון די 2 וואכן, און אלע באצאלונגען</label>
   <div class="row" style="gap:6px;margin-top:6px"><button class="btn sm" onclick="frMailPeek(${k})">👁️ Look at / ✏️ Edit the attachment</button><button class="btn ghost sm" onclick="frMailXls(${k})">⬇ Open in Excel</button><label class="btn ghost sm" title="למשל נאכן טוישן אין Excel – די פייל גייט מיט אנשטאט">📎 Attach my own file<input type="file" accept=".xlsx,.xls,.csv,.pdf" style="display:none" onchange="frMailOwn(${k}, this)"></label><span id="fmown"></span></div>
   <div id="fmpv"></div>
   <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" onclick="closeM()">Back</button><button class="btn" id="fmgo" onclick="frMailGo(${k})">✉️ Send</button></div>`, 'narrow');
}
async function frMailGo(k) {
  const F = frMF(), p = F.periods[k], to = $('#fmt').value.trim(), cc = $('#fmc').value.trim();
  const okList = v => v.split(/[,;\s]+/).filter(Boolean).every(x => /^\S+@\S+\.\S+$/.test(x));
  if (!to || !okList(to)) { toast('⚠️ שרייבט דעם אימעיל פון אפיס'); return; }
  if (cc && !okList(cc)) { toast('⚠️ א CC אימעיל איז נישט ריכטיג'); return; }
  if (!jlsFresh(p) && !confirm('JLS איז נאך נישט דערהיינטיגט נאך די 2 וואכן. פונדעסטוועגן שיקן?')) return;
  $('#fmgo').disabled = true;
  try {
    busy('שיקט...');
    const own = _fmFile && _fmK === k ? _fmFile : null;
    const blob = own || ($('#fmx').checked ? XLSX.make(frMailSh(k)) : null);
    await mailSend(to, $('#fms').value.trim(), mailHtml($('#fmb').value), blob, own ? own.name : frMailFile(p), 'fund-' + p.from, cc);
    await emit('frmail', p.from, { sent: todayS(), to, cc, amount: r2(p.owed), by: me, nums: frNums(F, k), xids: frXids(F, k), late: r2(p.late), exp: r2(p.exp) });
    if (to !== (SET().frOffice || '') || cc !== (SET().frCc || '')) await emit('settings', 's', { frOffice: to, frCc: cc });
    for (const [id, x] of Object.entries(S.task)) if (x.fm && x.fm.from === p.from && !x.done) await emitTask(id, { done: true, doneAt: todayS() });
    busy(false); closeM(); render(); toast('✓ Sent to the office');
  } catch (e) { busy(false); $('#fmgo').disabled = false; rcMailErr(e); toast('⚠️ ' + (e.message || e)); }
}
// Every 2 weeks a to-do to send the office the e-mail for the 2 weeks that just ended (fixed id per period)
async function ensureFundMailTask() {
  if (!JD) return;
  await frSnapFix();
  const F = fundCalc(), n = F.periods.length; if (n < 2) return;
  const prev = F.periods[n - 2], id = 'frmail-' + prev.from;
  if (S.task[id] || (S.frmail[prev.from] || {}).sent || SET().frAuto) return;   // with automatic sending no reminder is needed
  await emitTask(id, { title: '✉️ שיק אימעיל צום אפיס – טשעקס פאר די פאנדרעיזערס (' + fmtD(prev.from) + ' ביז ' + fmtD(prev.to) + ')', due: F.cur.from, who: frMailWho(), who2: '', code: '', pri: 'norm', note: '', repeat: '', done: false, priv: false, fm: { from: prev.from, to: prev.to } });
}
function frMailTask(id) { const x = S.task[id]; if (!x || !x.fm) return; const k = fundCalc().periods.findIndex(p => p.from === x.fm.from); go('fund'); frMailForm(k < 0 ? null : k); }

// ---------- 🍽️ dinner expenses (event kind frexp): date, vendor, desc, amt, file {path, name, type, size} ----------
// The invoice is kept in Storage (bucket jls, invoices/...), uploaded as a plain binary file with retries.
const expRows = L => [['יאר', 'טאג', 'טאג (אידיש)', 'פון וועמען', 'וואס', 'סכום', 'אינוואיס', 'ארייןגעלייגט דורך']].concat(L.map(x => [HEB.gem(x.hy || expYearOf(x.date)), x.date, hebD(x.date), x.vendor || '', x.desc || '', r2(x.amt), x.file ? x.file.name : '', x.by || '']));
const expYearOf = d => (HEB.parts(d) || {}).y || 0;
function expYearSel(F) { const ys = [...new Set([expYearOf(todayS())].concat(F.expenses.map(x => x.hy)))].filter(y => y <= curHY()).sort((a, b) => b - a); const y = ys.includes(+ui.expY) ? +ui.expY : ys[0]; return { ys, y }; }
function expFiltered(F) {
  const q = (ui.expQ || '').trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean), { y } = expYearSel(F);
  return F.expenses.filter(x => x.hy === y).filter(x => !words.length || qHit(qVars(q), (x.vendor || '') + ' ' + (x.desc || '') + ' ' + x.date + ' ' + fmtD(x.date) + ' ' + x.amt + ' ' + (x.file ? x.file.name : '')));
}
function expSection(F) {
  const L = expFiltered(F), tot = L.reduce((s, x) => s + x.amt, 0), { ys, y } = expYearSel(F), yAll = F.expenses.filter(x => x.hy === y), all = yAll.reduce((s, x) => s + x.amt, 0);
  const Y = F.expYears[y] || { total: all, covered: 0, left: all };
  return `<div class="box" id="expbox" style="margin-top:18px"><div class="row" style="margin:0 0 10px"><h3 style="margin:0">🍽️ דינער עקספענסעס</h3>
    <div class="chips">${ys.map(v => `<button class="chip ${v === y ? 'on' : ''}" onclick="ui.expY=${v};vFund()">${HEB.gem(v)}</button>`).join('')}</div><div class="spacer"></div>
    <button class="btn ghost sm" onclick="xlsx([{name:'דינער עקספענסעס',rows:expRows(expFiltered(fundCalc()))}],'dinner-expenses-'+todayS()+'.xlsx')">⬇ Excel</button><button class="btn gold sm" onclick="expForm()">+ New expense</button></div>
   <p class="sub">דאס געלט וואס קומט אריין אין ${HEB.gem(y)} דעקט ערשט די עקספענסעס פון ${HEB.gem(y)}; ערשט דערנאך באקומען די פאנדרעיזערס ${F.pct}%.</p>
   <div class="stats" style="margin-bottom:10px"><div class="stat"><b>${money(Y.total)}</b><span>עקספענסעס ${HEB.gem(y)}</span></div><div class="stat"><b class="zero">${money(Y.covered)}</b><span>שוין געדעקט פון אריינגעקומענעם געלט</span></div><div class="stat"><b class="${Y.left > 0.009 ? 'bal' : 'zero'}">${money(Y.left)}</b><span>נאך צו דעקן (קיין % ביז דאן)</span></div></div>
   <div class="row"><input id="expq" placeholder="🔍 Search: vendor, what, amount, date..." value="${esc(ui.expQ || '')}" style="flex:1;min-width:240px;font-size:15px">
    <b>${L.length} · ${money(tot)}</b>${L.length !== yAll.length ? `<span class="sub" style="margin:0">(פון ${yAll.length} · ${money(all)})</span>` : ''}</div>
   <table><thead><tr><th>טאג</th><th>פון וועמען</th><th>וואס</th><th>סכום</th><th>אינוואיס</th><th></th></tr></thead><tbody>
   ${L.map(x => `<tr><td class="num" style="font-size:13px">${fmtD(x.date)}</td><td><b>${esc(x.vendor || '')}</b></td><td style="font-size:13px">${esc(x.desc || '')}<br><small class="dim">${esc(x.by || '')}</small></td><td class="num"><b>${money(x.amt)}</b>${expDedTag(x)}</td>
    <td>${x.file ? `<button class="btn ghost sm" title="${esc(x.file.name)}" onclick="expOpen('${x.id}')">📎 ${esc(x.file.name.length > 22 ? x.file.name.slice(0, 20) + '…' : x.file.name)}</button>` : '<span class="dim">—</span>'}</td>
    <td><button class="btn ghost sm" onclick="expForm('${x.id}')">Edit</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">נאך קיין עקספענסעס</td></tr>'}
   </tbody>${L.length ? `<tfoot><tr><td colspan="3" style="text-align:left"><b>סך הכל</b></td><td class="num"><b>${money(tot)}</b></td><td colspan="2"></td></tr></tfoot>` : ''}</table></div>`;
}
// ---------- 🍽️ dinner expenses page (owner, v1.54): like QuickBooks – vendors listed on the left, click one for every
// year and charge with its invoice; yearly report to print or download; ⚠️ when a vendor charged more than the year before.
function expCard(F) {
  const y = expYearOf(todayS()), Y = F.expYears[y] || { total: 0, covered: 0, left: 0 }, n = F.expenses.filter(x => x.hy === y).length, up = expVendors(F).filter(v => v.up[y]).length;
  return `<div class="box" style="margin-top:18px;cursor:pointer" onclick="go('exp')"><div class="row" style="margin:0"><h3 style="margin:0">🍽️ דינער עקספענסעס</h3><div class="spacer"></div><button class="btn gold sm">Open ›</button></div>
   <div class="stats" style="margin:10px 0 0"><div class="stat"><b>${money(Y.total)}</b><span>${HEB.gem(y)} · ${n} עקספענסעס</span></div><div class="stat"><b class="zero">${money(Y.covered)}</b><span>שוין געדעקט</span></div><div class="stat"><b class="${Y.left > 0.009 ? 'bal' : 'zero'}">${money(Y.left)}</b><span>נאך צו דעקן</span></div>${up ? `<div class="stat"><b class="bal">⚠️ ${up}</b><span>פירמעס בעטן מער ווי פאראיאר</span></div>` : ''}</div></div>`;
}
// every vendor: totals per Jewish year, and the years it charged more than the year before
function expVendors(F) {
  const M = new Map();
  F.expenses.forEach(x => { const k = (x.vendor || '—').trim(), v = M.get(k.toLowerCase()) || { name: k, years: {}, list: [], total: 0 }; v.years[x.hy] = (v.years[x.hy] || 0) + x.amt; v.total += x.amt; v.list.push(x); M.set(k.toLowerCase(), v); });
  return [...M.values()].map(v => { v.up = {}; Object.keys(v.years).forEach(y => { const a = v.years[y], b = v.years[+y - 1]; if (b > 0.009 && a > b + 0.009) v.up[y] = (a - b) / b; }); return v; }).sort((a, b) => a.name.localeCompare(b.name, 'he'));
}
const expPct = p => '+' + Math.round(p * 100) + '%';
// 🗂️ expense categories (owner, v1.56): setting expCats [{id, name, parent}] (one level of sub-categories), each vendor in
// one category: setting expVendCat {vendor lower case: category id}. The owner's starting list:
const EXP_CATS_DEF = [['c1', 'גרעפיקס'], ['c2', 'שרייבן ארבעט'], ['c3', 'פרינטינג'], ['c31', 'סיינס', 'c3'], ['c32', 'בראשור', 'c3'], ['c4', 'מעלינג'],
  ['c5', 'דינער נאכט'], ['c51', 'קאך', 'c5'], ['c52', 'בעקעריי', 'c5'], ['c53', 'בעלי דרשנים', 'c5'], ['c54', 'באסעס', 'c5'], ['c55', 'קרעדיט קארדס', 'c5'], ['c56', 'מתנות', 'c5'],
  ['c6', 'קלעבן צעטליך'], ['c61', 'קרית יואל', 'c6'], ['c62', 'גלילות', 'c6'], ['c63', 'ויואל משה שולן', 'c6']].map(([id, name, parent]) => ({ id, name, parent: parent || '' }));
const expCats = () => SET().expCats || EXP_CATS_DEF;
const expCatOf = name => ((SET().expVendCat || {})[(name || '').trim().toLowerCase()]) || '';
const expCatName = id => { const c = expCats().find(x => x.id === id); if (!c) return ''; const p = c.parent && expCats().find(x => x.id === c.parent); return p ? p.name + ' › ' + c.name : c.name; };
const expCatTree = () => expCats().filter(c => !c.parent).map(t => ({ t, subs: expCats().filter(c => c.parent === t.id) }));
const expCatIds = id => [id].concat(expCats().filter(c => c.parent === id).map(c => c.id));   // a category with its sub-categories
const expCatOpts = cur => '<option value="">— בלי קאטעגאריע —</option>' + expCatTree().map(({ t, subs }) => `<option value="${t.id}" ${cur === t.id ? 'selected' : ''}>${esc(t.name)}</option>` + subs.map(s => `<option value="${s.id}" ${cur === s.id ? 'selected' : ''}>&nbsp;&nbsp;&nbsp;↳ ${esc(s.name)}</option>`).join('')).join('');
async function expSetCat(name, id) { const m = Object.assign({}, SET().expVendCat || {}); const k = (name || '').trim().toLowerCase(); if (id) m[k] = id; else delete m[k]; await emit('settings', 's', { expVendCat: m }); toast('✓ Saved'); render(); }
function expCatsForm() {
  const C = expCats();
  modal(`<h2>🗂️ קאטעגאריעס</h2><p class="sub">טוישט א נאמען, לייגט צו, אדער מעקט אויס. "אונטער" = א סאב־קאטעגאריע.</p>
   <table id="ecat"><thead><tr><th>נאמען</th><th>אונטער</th><th></th></tr></thead><tbody>${C.map(c => expCatRow(c, C)).join('')}</tbody></table>
   <div class="row" style="margin-top:8px"><button class="btn ghost sm" onclick="expCatAdd()">+ Add</button><div class="spacer"></div><button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="expCatsSave()">Save</button></div>`);
}
const expCatRow = (c, C) => `<tr data-id="${c.id}"><td><input class="ecn" value="${esc(c.name)}"></td><td><select class="ecp"><option value="">— (הויפט קאטעגאריע)</option>${C.filter(t => !t.parent && t.id !== c.id).map(t => `<option value="${t.id}" ${c.parent === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></td><td><button class="btn ghost sm" onclick="this.closest('tr').remove()">Delete</button></td></tr>`;
function expCatAdd() { const C = expCats(); $('#ecat tbody').insertAdjacentHTML('beforeend', expCatRow({ id: 'c' + Date.now().toString(36), name: '', parent: '' }, C)); const i = $('#ecat tbody tr:last-child .ecn'); if (i) i.focus(); }
async function expCatsSave() {
  const L = [...document.querySelectorAll('#ecat tbody tr')].map(tr => ({ id: tr.dataset.id, name: tr.querySelector('.ecn').value.trim(), parent: tr.querySelector('.ecp').value })).filter(c => c.name);
  const ids = new Set(L.map(c => c.id)); L.forEach(c => { if (c.parent && (!ids.has(c.parent) || L.find(x => x.id === c.parent).parent)) c.parent = ''; });   // only one level of sub-categories
  await emit('settings', 's', { expCats: L }); closeM(); render(); toast('✓ Saved');
}
function vExp() {
  const F = fundCalc(), V = expVendors(F), years = [...new Set(F.expenses.map(x => x.hy))].filter(y => y <= curHY()).sort((a, b) => b - a);
  const y = ui.expY === 'all' ? 'all' : (years.includes(+ui.expY) ? +ui.expY : (years[0] || expYearOf(todayS())));
  const q = (ui.expQ || '').trim(), QV = qVars(q), inY = x => y === 'all' || x.hy === y;
  const vt = v => y === 'all' ? v.total : (v.years[y] || 0);
  const list = V.filter(v => (y === 'all' || v.years[y]) && (!q || qHit(QV, v.name + ' ' + v.list.map(x => (x.desc || '') + ' ' + x.amt).join(' '))));
  const sel = V.find(v => v.name.toLowerCase() === (ui.expV || '').toLowerCase());
  const grand = F.expenses.filter(inY).reduce((s, x) => s + x.amt, 0);
  // the left side: every category (with its sub-categories) and its vendors under it, like QuickBooks
  const vrow = (v, ind) => `<div class="expvi sm ${sel === v ? 'on' : ''}" style="padding-right:${12 + ind * 14}px" onclick="ui.expV=${esc(JSON.stringify(v.name))};vExp()"><b>${esc(v.name)}</b>${y !== 'all' && v.up[y] ? `<span class="tag late" title="מער ווי פאראיאר">⚠️ ${expPct(v.up[y])}</span>` : ''}<i>${money(vt(v))}</i></div>`;
  const inCat = (v, ids) => ids.includes(expCatOf(v.name)), sum = L => L.reduce((s, v) => s + vt(v), 0);
  const crow = (id, name, L, ind, top) => `<div class="expci${top ? ' top' : ''} ${ui.expC === id && !sel ? 'on' : ''}" style="padding-right:${10 + ind * 14}px" onclick="ui.expC='${id}';ui.expV='';vExp()"><b>${top ? '📁' : '📂'} ${esc(name)}</b><i>${money(sum(L))}</i></div>`;
  const tree = expCatTree().map(({ t, subs }) => {
    const own = list.filter(v => expCatOf(v.name) === t.id), all = list.filter(v => inCat(v, expCatIds(t.id)));
    if (q && !all.length) return '';
    return crow(t.id, t.name, all, 0, true) + own.map(v => vrow(v, 1)).join('') + subs.map(s => { const sv = list.filter(v => expCatOf(v.name) === s.id); return (q && !sv.length) ? '' : crow(s.id, s.name, sv, 1) + sv.map(v => vrow(v, 2)).join(''); }).join('');
  }).join('');
  const none = list.filter(v => !expCats().some(c => c.id === expCatOf(v.name)));
  const side = `<div class="expside"><div class="expvi exphead" onclick="ui.expV='';ui.expC='';vExp()"><b>📋 אלע פירמעס</b><i>${money(grand)}</i></div>
   ${tree}${none.length ? crow('__none', 'בלי קאטעגאריע', none, 0, true) + none.map(v => vrow(v, 1)).join('') : ''}
   <div class="expvi" onclick="expCatsForm()" style="color:var(--muted)"><b>⚙️ קאטעגאריעס…</b></div></div>`;
  const scope = ui.expC === '__none' ? none : ui.expC ? list.filter(v => inCat(v, expCatIds(ui.expC))) : list;
  const scopeName = ui.expC === '__none' ? 'בלי קאטעגאריע' : ui.expC ? expCatName(ui.expC) : 'אלע פירמעס';
  let main;
  const D = ui.expD || {}, dOn = !!(D.f || D.t), listOn = dOn || ui.expList;
  if (listOn) {   // 📅 v2.40 (owner): every charge in one list – by day / date range, select and change many at once
    const lo = D.f || '0000', hi = D.t || D.f || '9999';
    const inD = x => dOn ? ((x.date || '') >= lo && (x.date || '') <= hi) : inY(x);
    const vOk = x => sel ? (x.vendor || '—').trim().toLowerCase() === sel.name.toLowerCase() : (ui.expC ? scope.some(v => v.name.toLowerCase() === (x.vendor || '—').trim().toLowerCase()) : true);
    const L = F.expenses.filter(x => inD(x) && vOk(x) && (!q || qHit(QV, (x.vendor || '') + ' ' + (x.desc || '') + ' ' + x.amt + ' ' + x.date + ' ' + fmtD(x.date)))).sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.vendor || '').localeCompare(b.vendor || '', 'he'));
    main = expListHTML(L, (sel ? esc(sel.name) : esc(scopeName)) + ' · ' + (dOn ? (D.f && D.t && D.f !== D.t ? fmtD(D.f) + ' – ' + fmtD(D.t) : D.f ? (D.t ? fmtD(D.f) : 'פון ' + fmtD(D.f)) : 'ביז ' + fmtD(D.t)) : (y === 'all' ? 'אלע יארן' : HEB.gem(y))));
  } else if (sel) {   // one vendor: every year, every charge with its invoice
    const ys = Object.keys(sel.years).map(Number).sort((a, b) => b - a).filter(v => y === 'all' || v === y);
    main = `<div class="row" style="margin:0 0 8px"><h2 style="margin:0">${esc(sel.name)}</h2><label style="font-size:13px;display:flex;gap:6px;align-items:center">🗂️ <select class="mini" onchange="expSetCat(${esc(JSON.stringify(sel.name))},this.value)">${expCatOpts(expCatOf(sel.name))}</select></label><div class="spacer"></div><button class="btn gold sm" onclick="expForm(null,${esc(JSON.stringify(sel.name))})">+ New expense</button></div>
     <div class="stats" style="margin-bottom:12px">${Object.keys(sel.years).map(Number).sort((a, b) => b - a).slice(0, 4).map(v => `<div class="stat"><b>${money(sel.years[v])}</b><span>${HEB.gem(v)}${sel.up[v] ? ` <span class="tag late">⚠️ ${expPct(sel.up[v])}</span>` : ''}</span></div>`).join('')}<div class="stat"><b>${money(sel.total)}</b><span>סך הכל אלע יארן</span></div></div>
     ${ys.map(v => { const L = sel.list.filter(x => x.hy === v).sort((a, b) => (a.date || '').localeCompare(b.date || '')); return `<div class="expyr"><div class="row" style="margin:0 0 6px"><h3 style="margin:0">${HEB.gem(v)}</h3>${sel.up[v] ? `<span class="tag late">⚠️ ${expPct(sel.up[v])} מער ווי ${HEB.gem(v - 1)} (${money(sel.years[v - 1])})</span>` : (sel.years[v - 1] ? `<span class="dim" style="font-size:13px">${HEB.gem(v - 1)}: ${money(sel.years[v - 1])}</span>` : '')}<div class="spacer"></div><b>${money(sel.years[v])}</b></div>
       <table><thead><tr><th>טאג</th><th>וואס</th><th>סכום</th><th>אינוואיס</th><th></th></tr></thead><tbody>${L.map(x => `<tr><td class="num" style="font-size:13px">${fmtD(x.date)}</td><td style="font-size:13px">${esc(x.desc || '')}<br><small class="dim">${esc(x.by || '')}</small></td><td class="num"><b>${money(x.amt)}</b>${expDedTag(x)}</td>
        <td>${x.file ? `<button class="btn ghost sm" title="${esc(x.file.name)}" onclick="expOpen('${x.id}')">📎 ${esc(x.file.name.length > 22 ? x.file.name.slice(0, 20) + '…' : x.file.name)}</button>` : '<span class="dim">—</span>'}</td><td><button class="btn ghost sm" onclick="expForm('${x.id}')">Edit</button></td></tr>`).join('')}</tbody></table></div>`; }).join('') || '<div class="empty">—</div>'}`;
  } else {   // all vendors: a table of every vendor × year
    const cols = (y === 'all' ? years : [y, y - 1].filter(v => years.includes(v) || v === y)).slice(0, 6);
    main = `<h2 style="margin:0 0 8px">${ui.expC ? '📁' : '📋'} ${esc(scopeName)} ${y === 'all' ? '' : HEB.gem(y)}</h2>
     <table><thead><tr><th>פירמע</th>${ui.expC ? '' : '<th>קאטעגאריע</th>'}${cols.map(v => `<th>${HEB.gem(v)}</th>`).join('')}<th></th></tr></thead><tbody>
     ${scope.map(v => `<tr style="cursor:pointer" onclick="ui.expV=${esc(JSON.stringify(v.name))};vExp()"><td><b>${esc(v.name)}</b></td>${ui.expC ? '' : `<td style="font-size:12px">${esc(expCatName(expCatOf(v.name))) || '<span class="dim">—</span>'}</td>`}${cols.map(c => `<td class="num">${v.years[c] ? money(v.years[c]) : '<span class="dim">—</span>'}${v.up[c] ? ` <span class="tag late">⚠️ ${expPct(v.up[c])}</span>` : ''}</td>`).join('')}<td class="dim" style="font-size:12px">${v.list.filter(inY).length} ›</td></tr>`).join('') || `<tr><td colspan="${cols.length + 3}" class="empty">נאך קיין עקספענסעס</td></tr>`}</tbody>
     <tfoot><tr><td><b>סך הכל</b></td>${ui.expC ? '' : '<td></td>'}${cols.map(c => `<td class="num"><b>${money(scope.reduce((s, v) => s + (v.years[c] || 0), 0))}</b></td>`).join('')}<td></td></tr></tfoot></table>`;
  }
  $('#main').innerHTML = `<div class="row"><button class="btn ghost sm" onclick="go('fund')">‹ פאנדרעיזינג חשבונות</button><h2 style="margin:0">🍽️ דינער עקספענסעס</h2><div class="spacer"></div>
    <button class="btn ghost sm" onclick="expReport()">🖨️ Report</button><button class="btn ghost sm" onclick="expReportXls()">⬇ Excel</button><button class="btn gold" onclick="expForm()">+ New expense</button></div>
   <div class="row" style="margin:8px 0"><div class="chips">${years.map(v => `<button class="chip ${v === y ? 'on' : ''}" onclick="ui.expY=${v};vExp()">${HEB.gem(v)}</button>`).join('')}<button class="chip ${y === 'all' ? 'on' : ''}" onclick="ui.expY='all';vExp()">אלע יארן</button></div>
    <input id="expq" placeholder="🔍 Search: vendor, what, amount..." value="${esc(q)}" style="flex:1;min-width:200px;max-width:320px"></div>
   <div class="row expdrow" style="margin:0 0 10px"><span style="font-size:13px">📅 טאג:</span>${dateField('expdf', D.f, { clear: 1 })}<span style="font-size:13px">ביז</span>${dateField('expdt', D.t, { clear: 1 })}
    <button class="chip ${listOn ? 'on' : ''}" onclick="ui.expList=!(${listOn});if(!ui.expList)ui.expD={};ui.expSel=new Set();vExp()" title="אלע עקספענסעס אין איין ליסטע – אויסקלייבן און טוישן אויף איינמאל">🧾 All charges list</button>${dOn ? `<button class="btn ghost sm" onclick="ui.expD={};vExp()">✕ Clear dates</button>` : ''}</div>
   <div class="expgrid"><div class="expmain">${main}</div>${side}</div>`;
  const qi = $('#expq'); if (ui._expFocus) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); ui._expFocus = false; }
  let tm; qi.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { ui.expQ = qi.value; ui._expFocus = true; vExp(); }, 300); };
  initDateFields($('#main'));
  const dset = (k, v) => { const N = Object.assign({}, ui.expD || {}); N[k] = v; if (k === 'f' && v && !N.t) N.t = v; if (N.f && N.t && N.t < N.f) N[k === 'f' ? 't' : 'f'] = v; ui.expD = N; vExp(); };
  $('#expdf').addEventListener('change', e => dset('f', e.target.value)); $('#expdt').addEventListener('change', e => dset('t', e.target.value));
}
// 📅 v2.40 (owner): the flat list of charges with checkboxes; selected ones (ui.expSel, ids) can get a new date / year /
// vendor / description, or be deleted, all at once (expBulkForm → one batch of frexp events through bulkEmit)
const expSelS = () => ui.expSel || (ui.expSel = new Set());
function expListHTML(L, title) {
  const S0 = expSelS(), ids = L.map(x => x.id); window._expIds = ids;
  [...S0].forEach(id => { if (!S.frexp[id] || S.frexp[id].del) S0.delete(id); });
  const n = ids.filter(id => S0.has(id)).length, selAmt = L.filter(x => S0.has(x.id)).reduce((s, x) => s + x.amt, 0), hid = S0.size - n;
  const all = ids.length && n === ids.length, tot = L.reduce((s, x) => s + x.amt, 0);
  const bar = S0.size ? `<div class="bulkbar"><b>✓ ${S0.size} אויסגעקליבן · ${money(selAmt + (hid ? [...S0].filter(id => !ids.includes(id)).reduce((s, id) => s + (+S.frexp[id].amt || 0), 0) : 0))}</b>${hid ? `<small>(${hid} נישט אין דער ליסטע)</small>` : ''}
     <button class="btn ghost sm" onclick="expBulkForm()">📅 Change date / year / vendor…</button><button class="btn ghost sm" onclick="expBulkDel()">🗑️ Delete</button><button class="btn ghost sm" onclick="ui.expSel=new Set();vExp()">✕ Clear</button></div>`
    : `<div class="bulkbar off"><span class="dim" style="font-size:13px">☑ קלייבט אויס (אדער אלע אויבן) כדי צו טוישן דעם טאג אויף איינמאל</span></div>`;
  return `<h2 style="margin:0 0 6px">🧾 ${title}</h2><div class="row" style="margin:0 0 4px"><b>${L.length} · ${money(tot)}</b></div>${bar}
   <table><thead><tr><th style="width:28px"><input type="checkbox" class="selcb" ${all ? 'checked' : ''} onclick="expSelAll(this.checked)" title="אלע"></th><th>טאג</th><th>פון וועמען</th><th>וואס</th><th>יאר</th><th>סכום</th><th>אינוואיס</th><th></th></tr></thead><tbody>
   ${L.map(x => `<tr${S0.has(x.id) ? ' style="background:#eaf2ff"' : ''}><td><input type="checkbox" class="selcb" ${S0.has(x.id) ? 'checked' : ''} onclick="expSelT('${x.id}',this.checked)"></td><td class="num" style="font-size:13px">${fmtD(x.date)}</td><td><b>${esc(x.vendor || '')}</b></td><td style="font-size:13px">${esc(x.desc || '')}<br><small class="dim">${esc(x.by || '')}</small></td><td style="font-size:12px">${HEB.gem(x.hy)}</td><td class="num"><b>${money(x.amt)}</b>${expDedTag(x)}</td>
    <td>${x.file ? `<button class="btn ghost sm" title="${esc(x.file.name)}" onclick="expOpen('${x.id}')">📎 ${esc(x.file.name.length > 22 ? x.file.name.slice(0, 20) + '…' : x.file.name)}</button>` : '<span class="dim">—</span>'}</td><td><button class="btn ghost sm" onclick="expForm('${x.id}')">Edit</button></td></tr>`).join('') || '<tr><td colspan="8" class="empty">קיין עקספענסעס אויף די טעג</td></tr>'}
   </tbody>${L.length ? `<tfoot><tr><td></td><td colspan="4"><b>סך הכל</b></td><td class="num"><b>${money(tot)}</b></td><td colspan="2"></td></tr></tfoot>` : ''}</table>`;
}
function expSelT(id, on) { const s = expSelS(); if (on) s.add(id); else s.delete(id); vExp(); }
function expSelAll(on) { const s = expSelS(); (window._expIds || []).forEach(id => on ? s.add(id) : s.delete(id)); vExp(); }
function expBulkForm() {
  const ids = [...expSelS()].filter(id => S.frexp[id] && !S.frexp[id].del); if (!ids.length) return;
  const L = ids.map(id => S.frexp[id]), dates = [...new Set(L.map(x => x.date))], yrs = [...new Set(L.map(x => +x.hy))];
  const vendors = [...new Set(Object.values(S.frexp).filter(v => !v.del).map(v => v.vendor).filter(Boolean))];
  const yopts = [...new Set([0, -1, 1, -2].map(o => expYearOf(todayS()) + o).concat(yrs))].sort((a, b) => b - a);
  modal(`<h2>📅 טוישן ${ids.length} עקספענסעס (${money(L.reduce((s, x) => s + (+x.amt || 0), 0))})</h2>
   <p class="sub">יעצט: ${dates.length === 1 ? fmtD(dates[0]) : dates.length + ' פארשידענע טעג'} · ${yrs.map(v => HEB.gem(v)).join(', ')}. וואס איר לאזט ליידיג בלייבט ווי עס איז.</p><div class="grid2">
   <label class="f">נייער טאג${dateField('xbd', '', { clear: 1 })}</label>
   <label class="f">פאר וועלכן יאר (דינער)<select id="xby"><option value="">— לאזן ווי עס איז —</option><option value="auto">לויט דעם נייעם טאג</option>${yopts.map(v => `<option value="${v}">${HEB.gem(v)}</option>`).join('')}</select></label>
   <label class="f">פון וועמען (פירמע)<input id="xbv" list="xbvl" placeholder="— לאזן ווי עס איז —"><datalist id="xbvl">${vendors.map(v => `<option value="${esc(v)}">`).join('')}</datalist></label>
   <label class="f">וואס (באשרייבונג)<input id="xbs" placeholder="— לאזן ווי עס איז —"></label></div>
   <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="expBulkSave()">Save all ${ids.length}</button></div>`, 'narrow');
}
async function expBulkSave() {
  const ids = [...expSelS()].filter(id => S.frexp[id] && !S.frexp[id].del), d = $('#xbd').value, yv = $('#xby').value, v = $('#xbv').value.trim(), ds = $('#xbs').value.trim();
  if (!d && !yv && !v && !ds) { toast('⚠️ קלייבט אויס וואס צו טוישן'); return; }
  if (yv === 'auto' && !d) { toast('⚠️ קלייבט א נייעם טאג'); return; }
  const rows = ids.map(id => { const p = {}; if (d) p.date = d; if (yv) p.hy = yv === 'auto' ? expYearOf(d) : +yv; if (v) p.vendor = v; if (ds) p.desc = ds; return { k: 'frexp', eid: id, p }; });
  if (await bulkEmit(rows, 'Changed ' + ids.length)) { if (d && ui.expD && (ui.expD.f || ui.expD.t)) ui.expD = { f: d, t: d }; ui.expSel = new Set(); if (yv) ui.expY = 'all'; vExp(); }
}
async function expBulkDel() {
  const ids = [...expSelS()].filter(id => S.frexp[id] && !S.frexp[id].del); if (!ids.length) return;
  if (!confirm('אויסמעקן ' + ids.length + ' עקספענסעס (' + money(ids.reduce((s, id) => s + (+S.frexp[id].amt || 0), 0)) + ')?')) return;
  if (await bulkEmit(ids.map(id => ({ k: 'frexp', eid: id, p: { del: true } })), 'Deleted ' + ids.length)) { ui.expSel = new Set(); vExp(); }
}
// the year chosen on the page (or the current one); 'all' → every year, one section each
function expRepYears(F) { const ys = [...new Set(F.expenses.map(x => x.hy))].filter(y => y <= curHY()).sort((a, b) => b - a); return ui.expY === 'all' ? ys : [ys.includes(+ui.expY) ? +ui.expY : (ys[0] || expYearOf(todayS()))]; }
// the report's groups: each category, its sub-categories, then the vendors without a category (owner, v1.56)
function expRepGroups(vs, y) {
  const G = [], cat = v => expCatOf(v.name), known = new Set(expCats().map(c => c.id));
  expCatTree().forEach(({ t, subs }) => {
    const all = vs.filter(v => expCatIds(t.id).includes(cat(v))); if (!all.length) return;
    G.push({ name: t.name, level: 0, vendors: vs.filter(v => cat(v) === t.id), total: all.reduce((s, v) => s + v.years[y], 0) });
    subs.forEach(su => { const L = vs.filter(v => cat(v) === su.id); if (L.length) G.push({ name: su.name, level: 1, vendors: L, total: L.reduce((s, v) => s + v.years[y], 0) }); });
  });
  const none = vs.filter(v => !known.has(cat(v))); if (none.length) G.push({ name: 'בלי קאטעגאריע', level: 0, vendors: none, total: none.reduce((s, v) => s + v.years[y], 0) });
  return G;
}
function expReport() {
  const F = fundCalc(), V = expVendors(F), ys = expRepYears(F);
  const page = y => { const vs = V.filter(v => v.years[y]), tot = vs.reduce((s, v) => s + v.years[y], 0);
    return `<section class="pg"><div class="hd"><img src="${SITE}logo.png" alt=""><div><h1>דינער עקספענסעס · ${HEB.gem(y)}</h1><p>Yeshiva Mesivta Torah V'Yirah Maharit D'Satmar · ${engD(todayS())}</p></div></div>
     <table><thead><tr><th>פירמע</th><th>טאג</th><th>וואס</th><th class="n">סכום</th><th class="n">${HEB.gem(y - 1)}</th></tr></thead><tbody>
     ${expRepGroups(vs, y).map(g => `<tr class="cat${g.level ? ' l2' : ''}"><td colspan="3">${g.level ? '↳ ' : '📁 '}${esc(g.name)}</td><td class="n">${money(g.total)}</td><td></td></tr>` + g.vendors.map(v => v.list.filter(x => x.hy === y).sort((a, b) => (a.date || '').localeCompare(b.date || '')).map((x, i, A) => `<tr><td>${i ? '' : `<b>${esc(v.name)}</b>`}</td><td>${fmtD(x.date)}</td><td>${esc(x.desc || '')}${x.file ? ' 📎' : ''}</td><td class="n">${money(x.amt)}</td><td></td></tr>`).join('') + `<tr class="sub"><td colspan="3">סך הכל ${esc(v.name)}${v.up[y] ? ` <span class="up">⚠️ ${expPct(v.up[y])}</span>` : ''}</td><td class="n">${money(v.years[y])}</td><td class="n">${v.years[y - 1] ? money(v.years[y - 1]) : '—'}</td></tr>`).join('')).join('')}
     </tbody><tfoot><tr><td colspan="3">סך הכל ${HEB.gem(y)}</td><td class="n">${money(tot)}</td><td class="n">${money(F.expenses.filter(x => x.hy === y - 1).reduce((s, x) => s + x.amt, 0))}</td></tr></tfoot></table></section>`; };
  const w = window.open('', '_blank'); if (!w) { toast('⚠️ דער בלעטערער האט נישט געלאזט עפענען א פענצטער'); return; }
  w.document.write(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>Dinner expenses</title><style>
   body{font-family:Arial,sans-serif;color:#222;margin:0}.pg{padding:.5in;page-break-after:always}.hd{display:flex;gap:16px;align-items:center;border-bottom:3px solid #b8892b;padding-bottom:10px;margin-bottom:14px}
   .hd img{width:70px}.hd h1{margin:0;color:#1d3557;font-size:22px}.hd p{margin:2px 0 0;color:#666;font-size:12px}table{width:100%;border-collapse:collapse;font-size:12.5px}th{background:#1d3557;color:#fff;padding:6px;text-align:right}
   td{padding:5px 6px;border-bottom:1px solid #eee}.n{text-align:left;white-space:nowrap}tr.sub td{background:#faf7f0;font-weight:bold;border-bottom:2px solid #e6dfcf}tr.cat td{background:#e9e2cf;color:#1d3557;font-weight:bold;font-size:14px;padding-top:9px}tr.cat.l2 td{background:#f3efe2;font-size:13px}tfoot td{font-weight:bold;font-size:14px;border-top:3px solid #1d3557}.up{color:#b3261e}
   .bar{padding:10px;background:#eee;text-align:center}@media print{.bar{display:none}}</style></head><body><div class="bar"><button onclick="print()">🖨️ Print</button></div>${ys.map(page).join('')}</body></html>`);
  w.document.close();
}
function expReportXls() {
  const F = fundCalc(), V = expVendors(F), ys = expRepYears(F), sheets = [];
  ys.forEach(y => {
    const rows = [['קאטעגאריע', 'פירמע', 'טאג', 'טאג (אידיש)', 'וואס', 'סכום', 'אינוואיס']];
    expRepGroups(V.filter(v => v.years[y]), y).forEach(g => { rows.push([(g.level ? '↳ ' : '') + g.name, '', '', '', '', r2(g.total), '']); g.vendors.forEach(v => { v.list.filter(x => x.hy === y).sort((a, b) => (a.date || '').localeCompare(b.date || '')).forEach(x => rows.push([g.name, v.name, x.date, hebD(x.date), x.desc || '', r2(x.amt), x.file ? x.file.name : ''])); rows.push(['', 'סך הכל ' + v.name + (v.up[y] ? ' (' + expPct(v.up[y]) + ' מער ווי פאראיאר)' : ''), '', '', '', r2(v.years[y]), '']); }); });
    rows.push(['סך הכל ' + HEB.gem(y), '', '', '', '', r2(F.expenses.filter(x => x.hy === y).reduce((s, x) => s + x.amt, 0)), '']);
    sheets.push({ name: 'עקספענסעס ' + HEB.gem(y), rows });
  });
  const yrs = [...new Set(F.expenses.map(x => x.hy))].sort((a, b) => b - a);
  sheets.push({ name: 'פירמעס לויט יאר', rows: [['פירמע', 'קאטעגאריע'].concat(yrs.map(y => HEB.gem(y)))].concat(V.map(v => [v.name, expCatName(expCatOf(v.name))].concat(yrs.map(y => v.years[y] ? r2(v.years[y]) : '')))) });
  xlsx(sheets, 'dinner-expenses-' + todayS() + '.xlsx');
}
// v1.74 (owner): an expense can be deducted only in part – `ded` = the amount taken off the income (empty = all of it)
const expDed = x => { const a = +x.amt || 0; return x.ded == null || x.ded === '' ? a : Math.max(0, Math.min(+x.ded || 0, a)); };
const expDedTag = x => x.ded < x.amt - 0.004 ? `<br><small class="dim" title="נאר דאס ווערט אראפגערעכנט פון די הכנסה פאר די פאנדרעיזערס">↓ אראפגערעכנט ${money(x.ded)}</small>` : '';
function expForm(id, vendor) {
  const x = id ? S.frexp[id] : { date: todayS(), vendor: vendor || '', desc: '', amt: '', hy: +ui.expY || 0 };
  const vendors = [...new Set(Object.values(S.frexp).filter(v => !v.del).map(v => v.vendor).filter(Boolean))];
  modal(`<h2>🍽️ ${id ? 'ענדער דינער עקספענס' : 'נייע דינער עקספענס'}</h2><div class="grid2">
   <label class="f">טאג${dateField('xd', x.date)}</label>
   <label class="f">סכום $<input id="xa" type="number" step="0.01" value="${esc(x.amt)}"></label>
   <label class="f" title="ווען נאר א טייל פון דער עקספענס זאל ווערן אראפגערעכנט פון די הכנסה פאר די פאנדרעיזערס">אראפרעכענען פון די הכנסה $<input id="xded" type="number" step="0.01" min="0" value="${esc(x.ded == null ? '' : x.ded)}" placeholder="די גאנצע סכום"></label>
   <label class="f">פאר וועלכן יאר (דינער)<select id="xy">${[0, -1, 1].map(o => expYearOf(todayS()) + o).sort((a, b) => b - a).map(v => `<option value="${v}" ${v === (+x.hy || expYearOf(x.date || todayS())) ? 'selected' : ''}>${HEB.gem(v)}</option>`).join('')}</select></label>
   <label class="f">פון וועמען (פירמע)<input id="xv" list="xvl" value="${esc(x.vendor || '')}"><datalist id="xvl">${vendors.map(v => `<option value="${esc(v)}">`).join('')}</datalist></label>
 <label class="f">🗂️ קאטעגאריע (פאר דער פירמע)<select id="xc">${expCatOpts(expCatOf(x.vendor || ''))}</select></label>
   <label class="f">וואס (באשרייבונג)<input id="xs" value="${esc(x.desc || '')}" placeholder="קעיטערינג, האל, בלומען..."></label>
   <label class="f" style="grid-column:1/-1">📎 אינוואיס (PDF אדער בילד)<input id="xf" type="file" accept=".pdf,image/*,.doc,.docx,.xls,.xlsx"></label>
   ${x.file ? `<div style="grid-column:1/-1" class="sub">איצטיגע: <a class="name" onclick="expOpen('${id}')">📎 ${esc(x.file.name)}</a> · <label><input type="checkbox" id="xfr"> אראפנעמען</label></div>` : ''}</div>
   <div class="row" style="justify-content:flex-end;margin-top:14px">${id ? `<button class="btn red" onclick="expDel('${id}')">Delete</button><div class="spacer"></div>` : ''}<button class="btn ghost" onclick="closeM()">Back</button><button class="btn" id="xgo" onclick="expSave('${id || ''}')">Save</button></div>`, 'narrow');
  setTimeout(() => $('#xa').focus(), 50);
}
async function expSave(id) {
  const amt = +$('#xa').value; if (!amt) { $('#xa').focus(); toast('⚠️ שרייבט דעם סכום'); return; }
  const vendor = $('#xv').value.trim(); if (!vendor) { $('#xv').focus(); toast('⚠️ שרייבט פון וועמען'); return; }
  const dv = ($('#xded') ? $('#xded').value : '').trim();
  if (dv !== '' && (+dv < 0 || +dv > amt)) { $('#xded').focus(); toast('⚠️ אראפרעכענען מוז זיין צווישן 0 און ' + money(amt)); return; }
  const nid = id || uid(), p = { date: $('#xd').value || todayS(), hy: +$('#xy').value, vendor, desc: $('#xs').value.trim(), amt, ded: dv === '' ? null : +dv, by: me, del: false };
  const f = $('#xf').files[0];
  $('#xgo').disabled = true;
  try {
    if (f) {
      if (f.size > 20 * 1024 * 1024) throw new Error('דער פייל איז צו גרויס (מער ווי 20MB)');
      busy('לייגט ארויף די אינוואיס...');
      const path = 'invoices/' + nid + '-' + Date.now() + '.bin';
      let up;
      for (let k = 1; k <= 3; k++) {
        up = await sb.storage.from('jls').upload(path, f, { contentType: 'application/octet-stream', upsert: true });
        if (!up.error) break;
        if (k < 3) await new Promise(r => setTimeout(r, 1500 * k));
      }
      busy(false);
      if (up.error) throw new Error('ארויפלייגן די אינוואיס (3 מאל פרובירט): ' + up.error.message);
      p.file = { path, name: f.name, type: f.type || 'application/octet-stream', size: f.size };
    } else if ($('#xfr') && $('#xfr').checked) p.file = null;
    await emit('frexp', nid, p);
    if ($('#xc') && $('#xc').value !== expCatOf(vendor)) { const m = Object.assign({}, SET().expVendCat || {}); if ($('#xc').value) m[vendor.toLowerCase()] = $('#xc').value; else delete m[vendor.toLowerCase()]; await emit('settings', 's', { expVendCat: m }); }
    closeM(); render(); toast('✓ Saved');
  } catch (e) { busy(false); $('#xgo').disabled = false; toast('⚠️ ' + (e.message || e)); }
}
async function expDel(id) { if (!confirm('אויסמעקן די עקספענס?')) return; await emit('frexp', id, { del: true }); closeM(); render(); }
// Open the saved invoice (the window is opened first, so the browser does not block it)
async function expOpen(id) {
  const x = S.frexp[id]; if (!x || !x.file) return;
  const w = window.open('', '_blank');
  try {
    const { data, error } = await sb.storage.from('jls').download(x.file.path);
    if (error) throw error;
    const url = URL.createObjectURL(new Blob([data], { type: x.file.type || 'application/octet-stream' }));
    if (w) w.location = url; else { const a = document.createElement('a'); a.href = url; a.download = x.file.name; document.body.appendChild(a); a.click(); a.remove(); }
  } catch (e) { if (w) w.close(); toast('⚠️ ' + (e.message || e)); }
}

// ---------- 🔔 new office work for me: a popup (with a ding) until I open the list ----------
const seenKey = () => 'yg_seen_' + myKey();
const seenAt = () => { try { return localStorage.getItem(seenKey()) || ''; } catch (e) { return ''; } };
function markSeen() { try { localStorage.setItem(seenKey(), new Date().toISOString()); } catch (e) { } _lastNew = 0; notifyCheck(); }
// ⏰ 24-hour e-mail reminder (v1.34): opening the office-work list also tells the server (event kind `seen`,
// id = <email>|<area>, p {at}); the Edge Function `remind` e-mails anyone who did not open a task from someone else
// within 24 hours. Written only when there is a task of mine that the server does not know I saw yet.
function seenServer() {
  if (!me || !myKey()) return;
  const id = myKey() + '|' + (AREA || 'fund'), at = (S.seen[id] || {}).at || '';
  if (Object.values(S.task).some(x => taskVisible(x) && !x.done && taskMine(x) && x.created && taskDue(x) && taskArr(x) > at))
    emit('seen', id, { at: new Date().toISOString() });
}
// v2.57 (owner): also my own reminders – a task I made for myself pops up (and is e-mailed after 24 h) once its day
// comes, when that day is after the day I made it; one I made for today I just saw, so it does not pop up.
const taskPop = x => (x.from && x.from !== me) || ((!x.from || x.from === me) && x.due && taskArr(x) > x.created);
const newForMe = () => { const s = seenAt(); return Object.entries(S.task).filter(([, x]) => taskVisible(x) && !x.done && taskMine(x) && x.created && taskPop(x) && taskDue(x) && taskArr(x) > s); };
let _lastNew = -1;
function ding() {
  try {
    const A = new (window.AudioContext || window.webkitAudioContext)(), t = A.currentTime;
    [[880, 0], [1320, 0.16]].forEach(([f, d]) => { const o = A.createOscillator(), g = A.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.35, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.45); o.connect(g); g.connect(A.destination); o.start(t + d); o.stop(t + d + 0.5); });
  } catch (e) { }
}
function notifyCheck() {
  if (!me || !S.task) return;
  if (!seenAt()) { try { localStorage.setItem(seenKey(), new Date().toISOString()); } catch (e) { } }
  let box = document.getElementById('bell');
  if (!box) { box = document.createElement('div'); box.id = 'bell'; document.body.appendChild(box); }
  const L = view === 'todo' ? [] : newForMe();
  if (_lastNew >= 0 && L.length > _lastNew) ding();
  _lastNew = L.length;
  if (!L.length) { box.className = ''; box.innerHTML = ''; return; }
  box.className = 'on';
  box.innerHTML = `<div class="bh">🔔 <b>${L.length}</b> ${L.length === 1 ? 'נייע זאך' : 'נייע זאכן'} פאר אייך</div>
   ${L.slice(0, 3).map(([, x]) => `<div class="bi" style="border-left:5px solid ${userColor(x.from)}">${esc(x.title)} <small>פון ${userChip(x.from)}</small></div>`).join('')}${L.length > 3 ? '<div class="bi">…</div>' : ''}
   <div class="row" style="margin-top:8px"><button class="btn gold sm" onclick="go('todo')">Open</button><div class="spacer"></div><button class="btn ghost sm" onclick="markSeen()">Later</button></div>`;
}

// ---------- 🏠 home page (v1.27): no second dashboard – the sidebar is the dashboard. A moving picture instead:
// coins falling into a tzedakah box with the yeshiva logo, the flowing words "פרוטה לפרוטה מצטרפות לחשבון גדול",
// the total that came in this Jewish year (counting up) and, small, a table of every year. ----------
function homeHero(years, sub, hyNow) {
  const hy = hyNow || (HEB.parts(todayS()) || {}).y, cur = (years.find(y => y.y === hy) || { t: 0 }).t;
  // the new blue $100 bill: the US government's SPECIMEN picture (public domain, sent by the owner with the face
  // already covered), kept small (280 px, bill100.jpg). Every third one falls as a bundle with a "$10,000" band.
  const bill = band => `<img src="bill100.jpg" alt="" draggable="false">${band ? '<span class="band">$10,000</span>' : ''}`;
  const coins = Array.from({ length: 8 }, (_, i) => `<i class="coin bill${i % 3 === 1 ? ' bundle' : ''}" style="--d:${(i * 0.6).toFixed(2)}s;--x:${[-34, 22, -8, 38, -40, 6, 28, -20][i]}px;--r:${[-24, 18, -10, 30, -32, 12, 22, -16][i]}deg">${bill(i % 3 === 1)}</i>`).join('');
  $('#main').innerHTML = `<div class="hero">
   <h1 class="hero-t">פרוטה לפרוטה מצטרפות לחשבון גדול</h1>
   <div class="hero-box">
    <div class="coins">${coins}</div>
    <div class="pushke"><div class="slot"></div><div class="face"><img src="logo.png" alt=""><span>ישיבת מהרי"ט ד'סאטמאר</span></div><div class="shine2"></div></div>
    <div class="glow"></div>
   </div>
   <div class="hero-sum"><small>${esc(sub)} ${HEB.gem(hy)}</small><b id="heroN" data-n="${cur}">$0</b><span>${fmtDual(todayS())}</span><span class="dim" style="font-size:11px">JLS דאטא פון ${JD && JD.importedAt ? engDT(JD.importedAt) : '—'}</span></div>
   ${years.length ? `<table class="hero-yrs"><thead><tr>${years.slice(0, 10).map(y => `<th>${HEB.gem(y.y)}</th>`).join('')}</tr></thead><tbody><tr>${years.slice(0, 10).map(y => `<td>${money(y.t)}</td>`).join('')}</tr></tbody></table>` : ''}
  </div>`;
  const el = $('#heroN'), end = +el.dataset.n, t0 = performance.now(), dur = 1800;
  const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = money(Math.round(end * e)); if (k < 1 && document.body.contains(el)) requestAnimationFrame(step); else el.textContent = money(end); };
  requestAnimationFrame(step);
}
