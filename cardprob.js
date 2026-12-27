// ⚠️ Card problems on the fundraising dashboard (owner, v2.66): declined, waiting for approval, expired.
// Source: Edge Function "sola" {action:'problems'} = the gateway's report of the last 95 days. JLS charges its cards
// through the same gateway, so its charges are in it too; only the last 4 digits ever reach the browser.
// JLS's own "wait for approval" mark comes with the JLS import (jls.js, ccplans[6]).
// "✓ Handled" writes event kind cprob (id = problem key), so the row leaves everybody's dashboard.
const CP_EVERY = 10 * 60e3;
let _cp = { at: 0, rows: null, err: '', busy: false };

const cpWords = s => (String(s || '').toLowerCase().match(/[a-z]{2,}|[\u05d0-\u05ea]{2,}/g) || []).filter(w => !/^(mr|mrs|rabbi|dr|jr)$/.test(w));
// Which account a charge belongs to: our own charges carry the account number; for the others an account / payment /
// pledge number counts only when the name on the card fits too; else the name alone when only one account has it.
function cpIndex() {
  if (cpIndex.jd === JD) return cpIndex.x;
  const names = new Map(), nums = new Map();
  JD.accounts.forEach(a => { const k = cpWords(a.n).sort().join(' '); if (k) names.has(k) ? names.get(k).push(a) : names.set(k, [a]); });
  JD.payments.forEach(p => nums.set(String(p[0]), +p[1]));
  JD.pledges.forEach(p => { if (!nums.has(String(p[0]))) nums.set(String(p[0]), +p[1]); });
  cpIndex.jd = JD; return cpIndex.x = { names, nums };
}
function cpCode(x) {
  if (/^\d+$/.test(x.code || '') && IDX.by.has(+x.code)) return +x.code;
  const { names, nums } = cpIndex(), W = cpWords(x.name);
  const fits = c => { const a = IDX.by.get(c); if (!a) return false; const A = cpWords(a.n + ' ' + (a.h || '')); return W.filter(w => A.includes(w)).length >= Math.min(2, W.length) && W.length > 0; };
  for (const v of [x.po, x.inv]) if (/^\d+$/.test(v || '')) { if (fits(+v)) return +v; const c = nums.get(v); if (c && fits(c)) return c; }
  let L = W.length > 1 ? names.get(W.slice().sort().join(' ')) || [] : [];
  if (L.length > 1 && x.zip) {   // same name: the one at the card's address
    const n = (x.street || '').match(/^\d+/), z = L.filter(a => (a.a || '').includes(x.zip) && (!n || (a.a || '').startsWith(n[0] + ' ')));
    if (z.length) L = z;
  }
  return L.length === 1 ? L[0].c : 0;
}
const cpMonth = e => /^(0[1-9]|1[0-2])\d\d$/.test(e || '') ? '20' + e.slice(2) + '-' + e.slice(0, 2) : '';   // MMYY → yyyy-mm

function cpList() {
  const rows = (_cp.rows || []).slice().sort((a, b) => b.at.localeCompare(a.at)), out = [], now = todayS().slice(0, 7);
  const who = new Map();   // person → charges, newest first
  rows.forEach(r => { const code = cpCode(r), k = code ? '#' + code : cpWords(r.name).sort().join(' ') || '••' + r.last4; if (!who.has(k)) who.set(k, { code, L: [] }); who.get(k).L.push(r); });
  const has = new Set();
  who.forEach(({ code, L }, k) => {
    // declined / waiting: one row per amount, until a charge of that amount goes through later
    const amts = new Map();
    L.forEach(r => { const a = r.amt.toFixed(2); amts.has(a) ? amts.get(a).push(r) : amts.set(a, [r]); });
    amts.forEach(A => {
      const r = A[0]; if (r.st === 'ok') return;
      const i = A.findIndex(x => x.st !== r.st), n = i < 0 ? A.length : i;
      out.push({ id: r.ref, kind: r.st, code, r, n }); has.add(k + r.last4);
    });
    // expired: the card used last, when it is charged regularly (2+ charges, a running schedule, or a declined charge)
    const r = L[0], m = cpMonth(r.exp); if (!m || m > now) return;
    if (has.has(k + r.last4)) { out.forEach(o => { if (o.r === r) o.exp = m < now; }); return; }
    if (L.filter(x => x.last4 === r.last4).length > 1 || (code && plCovered().has(code))) out.push({ id: `exp-${code || k}-${r.last4}-${r.exp}`, kind: m < now ? 'exp' : 'soon', code, r, n: 0 });
  });
  // cards saved in the app
  Object.entries(S.card || {}).forEach(([c, x]) => {
    const m = cpMonth(x.exp); if (!x.token || x.del || !m || m > now) return;
    if (out.some(o => o.code === +c && o.r.last4 === x.last4)) return;
    out.push({ id: `exp-${c}-${x.last4}-${x.exp}`, kind: m < now ? 'exp' : 'soon', code: +c, r: { at: x.at || '', amt: 0, name: '', last4: x.last4, type: x.type, exp: x.exp }, n: 0 });
  });
  // JLS plans marked "wait for approval" (JD.ccplans[6]), not ended and not charged for that amount in the last 45 days
  const t = todayS(), since = addDays(t, -45);
  (JD.ccplans || []).forEach(p => {
    const code = +p[0]; if (!p[6] || (p[3] && p[3] < t) || !IDX.by.has(code)) return;
    if (((IDX.yg.get(code) || {}).list || []).some(x => !x[9] && x[2] >= since && x[2] <= t && /credit/i.test(x[4] || '') && Math.abs(x[3] - p[4]) < 0.01)) return;
    const id = `jw-${code}-${p[4]}-${p[5]}-${p[2]}`; if (out.some(o => o.id === id)) return;
    out.push({ id, kind: 'wait', code, r: { at: p[2] || '', amt: p[4], name: '', last4: '', type: 'JLS', exp: '' }, n: 0 });
  });
  const ord = { bad: 0, wait: 1, exp: 2, soon: 3 };
  return out.filter(o => !(S.cprob[o.id] || {}).ok).sort((a, b) => ord[a.kind] - ord[b.kind] || b.r.at.localeCompare(a.r.at));
}

function cpRow(o) {
  const { r, code } = o, a = code ? IDX.by.get(code) : null, ph = a && a.ph[0];
  const err = r.err && !/^declined$/i.test(r.err) ? r.err : '';
  return `<div class="cpr">
   <div>${a ? `<a class="name" onclick="openAcct(${code})">${esc(a.h || a.n)}</a> <small class="dim acode">#${code}</small>` : `<b>${esc(r.name || '—')}</b> <small class="dim">(נישט געטראפן אין JLS)</small>`}
    <div class="cpinf">${esc(r.type || '')}${r.last4 ? ' ••' + esc(r.last4) : ''}${r.exp ? ` · Exp ${esc(r.exp.slice(0, 2) + '/' + r.exp.slice(2))}` : ''}${o.exp ? ' <span class="tag late">עקספייערט</span>' : ''}${r.at ? ' · ' + fmtD(r.at.slice(0, 10)) : ''}${o.n > 1 ? ` · ${o.n} מאל` : ''}${err ? ` · <span dir="ltr">${esc(err)}</span>` : ''}${ph ? ` · ${callBtn(ph[1], code)} <span class="phn">${esc(ph[1])}</span>` : ''}</div></div>
   <span class="cpa">${r.amt ? money(r.amt) : ''}</span>
   <button class="btn ghost sm" onclick="cpDone('${esc(o.id)}')" title="אויסגעארבעט – נעם אראפ פון די דעשבארט">✓ Handled</button></div>`;
}
// Owner (v2.68): the dashboard shows only three boxes with a number; the names open in a window on click.
const CP_BOX = { bad: ['Declined', '❌', ['bad']], wait: ['Approval', '⏳', ['wait']], exp: ['Expired', '📅', ['exp', 'soon']] };
let _cpOpen = '';
function cpDraw() {
  const el = $('#cprob'); if (!el) return;
  const L = _cp.rows ? cpList() : null;
  el.innerHTML = Object.entries(CP_BOX).map(([k, [lab, ic]]) => {
    const n = L ? L.filter(o => o.kind === k).length : 0;
    return `<button class="cpt ${k}${L && !n ? ' zero' : ''}" onclick="cpShow('${k}')"${!L && _cp.err ? ` title="${esc(_cp.err)}"` : ''}><b>${L ? n : _cp.err ? '⚠️' : '…'}</b><span>${ic} ${lab}</span></button>`;
  }).join('');
  if (_cpOpen && $('#cplist') && $('#ov').classList.contains('on')) cpShow(_cpOpen);
}
function cpShow(k) {
  if (!_cp.rows) { if (_cp.err) { toast('⚠️ ' + _cp.err); cpLoad(true); } return; }
  _cpOpen = k;
  const [lab, ic, kinds] = CP_BOX[k], L = cpList().filter(o => kinds.includes(o.kind)), n = L.filter(o => o.kind === k).length;
  const main = L.filter(o => o.kind === k), soon = L.filter(o => o.kind !== k);
  modal(`<h2>${ic} ${lab} (${n})</h2><div id="cplist" class="cplist">${main.map(cpRow).join('') || '<div class="empty">✅ גארנישט</div>'}
    ${soon.length ? `<h3 style="margin:16px 0 4px">📅 עקספייערט דעם חודש (${soon.length})</h3>${soon.map(cpRow).join('')}` : ''}</div>
   <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" onclick="cpLoad(true)">⟳ Refresh</button> <button class="btn" onclick="closeM()">Close</button></div>`);
}
async function cpLoad(force) {
  if (_cp.busy || (!force && Date.now() - _cp.at < CP_EVERY)) return;
  _cp.busy = true;
  try {
    const { data, error } = await sb.functions.invoke('sola', { body: { action: 'problems' } });
    if (error || !data || !data.rows) throw new Error((data && data.error) || (error && error.message) || 'no answer');
    _cp.rows = data.rows; _cp.err = '';
  } catch (e) { _cp.err = e.message; if (force) toast('⚠️ ' + e.message); }
  _cp.at = Date.now(); _cp.busy = false; cpDraw();
}
async function cpDone(id) { await emit('cprob', id, { ok: true, by: me, at: new Date().toISOString() }); cpDraw(); toast('✓ Done'); }
// called by vHome after the hero is drawn
function cpHome() {
  if (!canFund() || !$('#main')) return;
  $('#main').insertAdjacentHTML('afterbegin', '<div id="cprob" class="cptiles"></div>');
  cpDraw(); cpLoad();
}
