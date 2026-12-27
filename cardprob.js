// ⚠️ Card problems on the dashboard (owner, v2.66): Declined, Approval, Expired.
// Owner (v2.70): everything comes from the JLS import only (nothing from the Sola gateway), and each area shows its own:
// fundraising = the YG Fund company (JD), tuition = the tuition company (TU).
//   ccplans [code, freq, start, end, amt, campaign, 1 = waiting for approval, card's last month yyyy-mm]
//   ccdecl  [code, amt, date, JLS status] (not the ones JLS marks as taken care of)   – a file imported before these fields existed shows "–"
// "✓ Handled" writes event kind cprob (id = problem key), so the row leaves everybody's dashboard.
const CP_DAYS = 95;   // how far back a declined charge is shown

function cpSrc() {
  if (AREA === 'tu') return TU ? { D: TU, pays: TU.payments, ref: 7, pre: 't' } : null;
  return JD ? { D: JD, pays: JD.payments, ref: 9, pre: 'f' } : null;
}
// card payments that went through: code → [[date, amount]]
function cpPaid(S0) {
  if (cpPaid.k === S0.pays) return cpPaid.x;
  const M = new Map();
  S0.pays.forEach(p => { if (p[S0.ref] || !(p[3] > 0) || !/card|credit|visa|master|amex|discover|ojc|matbia/i.test(p[4] || '')) return; const c = +p[1]; M.has(c) ? M.get(c).push([p[2], p[3]]) : M.set(c, [[p[2], p[3]]]); });
  cpPaid.k = S0.pays; return cpPaid.x = M;
}
function cpList() {
  const S0 = cpSrc(); if (!S0) return [];
  const t = todayS(), now = t.slice(0, 7), out = [], paid = cpPaid(S0);
  const went = (code, amt, from) => (paid.get(code) || []).some(p => p[0] >= from && p[0] <= t && Math.abs(p[1] - amt) < 0.01);
  // declined: one row per account and amount, until a card payment of that amount comes in on that day or later
  const G = new Map(), since = addDays(t, -CP_DAYS);
  (S0.D.ccdecl || []).forEach(d => { if (!d[2] || d[2] < since || d[2] > t || !IDX.by.has(+d[0])) return; const k = d[0] + '|' + (+d[1]).toFixed(2); G.has(k) ? G.get(k).push(d) : G.set(k, [d]); });
  G.forEach((L, k) => {
    L.sort((a, b) => b[2].localeCompare(a[2])); const d = L[0]; if (went(+d[0], d[1], d[2])) return;
    out.push({ id: `${S0.pre}-jd-${k.replace('|', '-')}-${d[2]}`, kind: 'bad', code: +d[0], amt: d[1], at: d[2], err: /^declined$/i.test(d[3]) ? '' : d[3], n: L.length });
  });
  (S0.D.ccplans || []).forEach(p => {
    const code = +p[0], amt = p[4]; if (!IDX.by.has(code) || (p[3] && p[3] < t)) return;
    const id = `${code}-${amt}-${p[5]}-${p[2]}`;
    // waiting for approval, and not charged for that amount in the last 45 days
    if (p[6] && !went(code, amt, addDays(t, -45))) out.push({ id: (S0.pre === 'f' ? 'jw-' : 'tw-') + id, kind: 'wait', code, amt, at: p[2] || '', camp: p[5], n: 0 });
    // expired: only a plan that is really running (it has an end date ahead, or was charged in the last 100 days)
    if (p[7] && p[7] <= now && (p[3] || went(code, amt, addDays(t, -100)))) out.push({ id: `${S0.pre}-je-${id}-${p[7]}`, kind: p[7] < now ? 'exp' : 'soon', code, amt, at: '', camp: p[5], exp: p[7], n: 0 });
  });
  const seen = new Set();
  return out.filter(o => !seen.has(o.id) && seen.add(o.id) && !(S.cprob[o.id] || {}).ok).sort((a, b) => b.at.localeCompare(a.at) || b.amt - a.amt);
}

function cpRow(o) {
  const a = IDX.by.get(o.code), ph = a.ph[0], camp = AREA === 'tu' ? '' : JD.campaigns[o.camp] || '';
  return `<div class="cpr">
   <div><a class="name" onclick="${AREA === 'tu' ? 'tuOpen' : 'openAcct'}(${o.code})">${esc(a.h || a.n)}</a> <small class="dim acode">#${o.code}</small>
    <div class="cpinf">${[o.at ? fmtD(o.at) : '', o.exp ? `<span dir="ltr">Exp ${esc(o.exp.slice(5) + '/' + o.exp.slice(2, 4))}</span>` : '', esc(camp), o.n > 1 ? o.n + ' מאל' : '', o.err ? `<span dir="ltr">${esc(o.err)}</span>` : '', ph ? `${callBtn(ph[1], o.code)} <span class="phn">${esc(ph[1])}</span>` : ''].filter(Boolean).join(' · ')}</div></div>
   <span class="cpa">${o.amt ? money(o.amt) : ''}</span>
   <button class="btn ghost sm" onclick="cpDone('${esc(o.id)}')" title="אויסגעארבעט – נעם אראפ פון די דעשבארט">✓ Handled</button></div>`;
}
// Owner (v2.68): the dashboard shows only three boxes with a number; the names open in a window on click.
const CP_BOX = { bad: ['Declined', '❌', ['bad']], wait: ['Approval', '⏳', ['wait']], exp: ['Expired', '📅', ['exp', 'soon']] };
let _cpOpen = '';
// does the imported JLS file have what this box needs?
function cpHas(k) {
  const D = (cpSrc() || {}).D; if (!D) return false;
  return k === 'bad' ? !!D.ccdecl : !!D.ccplans && (!D.ccplans.length || D.ccplans.some(p => p.length > (k === 'wait' ? 6 : 7)));
}
function cpDraw() {
  const el = $('#cprob'); if (!el) return;
  const L = cpList();
  el.innerHTML = Object.entries(CP_BOX).map(([k, [lab]]) => {
    const n = L.filter(o => o.kind === k).length, has = cpHas(k);
    return `<button class="cpt ${k}${!n ? ' zero' : ''}" onclick="cpShow('${k}')"><b>${has ? n : '–'}</b><span>${lab}</span></button>`;
  }).join('');
  if (_cpOpen && $('#cplist') && $('#ov').classList.contains('on')) cpShow(_cpOpen);
}
function cpShow(k) {
  if (!cpHas(k)) return toast('לייגט אריין א פרישע JLS פייל ("דערהיינטיג פון JLS")');
  _cpOpen = k;
  const [lab, ic, kinds] = CP_BOX[k], L = cpList().filter(o => kinds.includes(o.kind)), main = L.filter(o => o.kind === k), soon = L.filter(o => o.kind !== k);
  modal(`<h2>${ic} ${lab} (${main.length})</h2><div id="cplist" class="cplist">${main.map(cpRow).join('') || '<div class="empty">✅ גארנישט</div>'}
    ${soon.length ? `<h3 style="margin:16px 0 4px">📅 עקספייערט דעם חודש (${soon.length})</h3>${soon.map(cpRow).join('')}` : ''}</div>
   <div class="row" style="justify-content:flex-end;margin-top:12px"><small class="dim">JLS: ${engDT(JD.importedAt)}</small> <button class="btn" onclick="closeM()">Close</button></div>`);
}
async function cpDone(id) { await emit('cprob', id, { ok: true, by: me, at: new Date().toISOString() }); cpDraw(); toast('✓ Done'); }
// called by vHome / vTuHome after the hero is drawn
function cpHome() {
  if (!(AREA === 'tu' ? canView('tuition') : canFund()) || !$('#main')) return;
  $('#main').insertAdjacentHTML('afterbegin', '<div id="cprob" class="cptiles"></div>');
  cpDraw();
}
