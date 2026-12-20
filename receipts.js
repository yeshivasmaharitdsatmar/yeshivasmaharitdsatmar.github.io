/* YG Fund – receipts (רעסיטס). Loaded before app.js; functions only.
   Layout copied from the Word mail-merge template (Letter page, positions in inches):
   background image 8.198 x 10.609 at (0.151, 0.195); text boxes at 1in margin + Word offsets. */
'use strict';
const RC_BOX = {
  name:   { l: 1.8118, t: 2.3021, w: 3.8438, h: 0.6667 },   // donor's Hebrew name under "מעלת כבוד..."
  amt:    { l: 2.3826, t: 4.1218, w: 2.7217, h: 0.5245 },   // big "$3,000" under "בסך"
  date:   { l: 4.6000, t: 7.7826, w: 1.4783, h: 0.3125 },   // Date:
  amtOf:  { l: 2.0000, t: 8.3646, w: 1.0417, h: 0.3750 },   // Amunt of: $
  addr:   { l: 1.0000, t: 9.2610, w: 3.3652, h: 1.1997 },   // name + address block
  by:     { l: 4.4522, t: 9.9218, w: 1.5104, h: 0.3559 }    // Received by:
};
const rcKey = p => String(p[0] != null ? p[0] : p[1] + '|' + p[2] + '|' + p[3]);
const rcPrinted = p => (S.rcpt[rcKey(p)] || {}).printed;
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const rcDate = s => { const [y, m, d] = s.split('-'); return MON3[+m - 1] + './' + d + '/' + y; };
const rcMoney = n => { const v = Math.round((+n || 0) * 100) / 100; return v.toLocaleString('en-US', { minimumFractionDigits: Math.round(Math.abs(v) * 100) % 100 ? 2 : 0, maximumFractionDigits: 2 }); };
function rcAddr(a) {   // "12 Sears Rd, Monroe, NY 10950" -> ["12 Sears Rd", "Monroe NY 10950"]
  const parts = (a.a || '').split(', ').filter(Boolean);
  if (parts.length < 3) return [parts.join(', '), ''];
  return [parts.slice(0, -2).join(', '), parts.slice(-2).join(' ')];
}
// Campaigns whose receipt is for the whole pledge (even before it is fully paid)
const rcPlCamps = () => new Set((SET().rcptPlCamps || []).map(Number));
// Receipt items, shaped like payments: [key, code, date, amount, type, check, campaign, solicitor, notes, refunded, pledge?]
// Payments of the full-pledge campaigns are left out; their pledges (MCharges) become the receipts instead.
function rcItems() {
  const pc = rcPlCamps();
  // owner (v1.53): whoever already got a receipt for a pledge (printed or e-mailed, key pl<ChargeNum>) gets no second
  // receipt for the payments on it – payments of that account + campaign are skipped up to the receipted pledge total
  // (JLS gives us no payment→pledge link, so account + campaign is the match; money beyond the pledge still gets one).
  const cover = new Map();
  JD.pledges.forEach(c => { const k = 'pl' + c[0], r = S.rcpt[k] || {}; if (c[6] && c[3] > 0 && (r.printed || r.emailed)) { const kk = c[1] + '|' + c[6]; cover.set(kk, (cover.get(kk) || 0) + c[3]); } });
  const used = new Map(), covered = p => { const kk = p[1] + '|' + p[6], t = cover.get(kk); if (!t) return false; const u = (used.get(kk) || 0) + p[3]; if (u > t + 0.005) return false; used.set(kk, u); return true; };
  const L = JD.payments.filter(p => validD(p[2]) && !p[9] && p[3] > 0 && IDX.by.has(p[1]) && !pc.has(+p[6])).sort((a, b) => a[2].localeCompare(b[2])).filter(p => (S.rcpt[rcKey(p)] || {}).printed || (S.rcpt[rcKey(p)] || {}).emailed || !covered(p));   // receipts already given stay listed
  if (pc.size) JD.pledges.forEach(c => { const d = c[11] || c[2]; if (pc.has(+c[6]) && validD(d) && c[3] > 0 && IDX.by.has(c[1])) L.push(rcPlItem(c)); });
  return L;
}
// a pledge as a receipt item: the whole pledge amount, dated the pledge's entry date (key pl<ChargeNum>)
const rcPlItem = c => ['pl' + c[0], c[1], c[11] || c[2], c[3], 'פלעדזש', '', c[6], c[8], '', 0, c];
// 🎯 receipts for one campaign (owner, v1.53): ui.rc.camp = campaign; with ui.rc.byPl every pledge of that campaign
// becomes a receipt for the full pledge amount – also when nothing or only part was paid – in all years.
function rcCampItems(camp, byPl) {
  if (byPl) return JD.pledges.filter(c => +c[6] === camp && c[3] > 0 && validD(c[11] || c[2]) && IDX.by.has(c[1])).map(rcPlItem);
  return rcItems().filter(p => +p[6] === camp);
}
function rcCampOpts() {
  const n = new Map();
  JD.payments.forEach(p => { if (p[6]) n.set(+p[6], (n.get(+p[6]) || 0) + 1); });
  JD.pledges.forEach(c => { if (c[6]) n.set(+c[6], (n.get(+c[6]) || 0) + 1); });
  return [...n.keys()].sort((a, b) => b - a);   // JD.payments / JD.pledges hold only YG payments and pledges
}
function rcData(p) {
  const a = IDX.by.get(p[1]) || { n: '', h: '', a: '' }, s = SET(), suf = a.sf || (s.rcptSuffix != null ? s.rcptSuffix : 'הי"ו');
  const heb = a.h ? a.h + (suf ? ' ' + suf : '') : '';
  const d = { key: rcKey(p), code: p[1], date: p[2], amt: p[3], heb, top: heb || a.n, eng: a.n, addr: rcAddr(a), by: s.rcptBy || p[7] || '' };
  const ed = (S.rcpt[d.key] || {}).ed;   // text changed by hand for this one receipt
  if (ed) { ['top', 'heb', 'eng', 'by', 'date'].forEach(k => { if (ed[k] != null) d[k] = ed[k]; }); if (ed.amt != null && ed.amt !== '') d.amt = +ed.amt; if (ed.a1 != null) d.addr = [ed.a1, d.addr[1]]; if (ed.a2 != null) d.addr = [d.addr[0], ed.a2]; d.edited = true; }
  return d;
}
// ---------- range / list ----------
function rcPeriods() { const F = fundCalc(); return { F, prev: F.periods[F.periods.length - 2], cur: F.cur }; }
function rcRangeDefault() {
  const { F, prev, cur } = rcPeriods();
  return prev ? { from: prev.from, to: prev.to } : { from: F.start, to: todayS() };
}
function rcList() {
  if (!ui.rc) ui.rc = Object.assign({ hide: true, bg: true, sel: {} }, rcRangeDefault());
  const r = ui.rc;
  // Searching looks in all years and also shows printed receipts (to print an old one again)
  const q = (r.q || '').trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean), qn = q.replace(/[$,\s]/g, '');
  const V = qVars(q), hit = p => { if (!words.length) return true; const a = IDX.by.get(p[1]); if (a && qHit(V, a._s)) return true;
    return /^\d+(\.\d+)?$/.test(qn) && (Math.abs(p[3] - +qn) < 0.005 || String(p[1]) === qn); };
  const camp = +r.camp || 0, src = camp ? rcCampItems(camp, !!r.byPl) : rcItems(), inRange = p => (camp && r.byPl) || (p[2] >= r.from && p[2] <= r.to);
  if (words.length) return src.filter(p => (r.all !== false || inRange(p)) && hit(p))
    .sort((a, b) => b[2].localeCompare(a[2]));
  return src.filter(p => inRange(p) && (!r.hide || !rcPrinted(p)))
    .sort((a, b) => a[2].localeCompare(b[2]) || acctName(a[1]).localeCompare(acctName(b[1]), 'he'));
}
const rcIsSel = p => { const v = ui.rc.sel[rcKey(p)]; return v === undefined ? !rcPrinted(p) : v; };
function rcTabs() {
  return `<div class="row"><h2 style="margin:0">🧾 רעסיטס/סטעיטמענטס</h2></div><div class="tabs2" style="margin-top:6px">${[['rc', '🧾 רעסיטס'], ['st', '📄 סטעיטמענטס (אפענע פלעדזשעס)']].map(([k, l]) => `<button class="${(ui.rcTab || 'rc') === k ? 'on' : ''}" onclick="ui.rcTab='${k}';render()">${l}</button>`).join('')}</div>`;
}
function vRcpt() {
  if (ui.rcTab === 'st') return vStmt();
  const L = rcList(), r = ui.rc, { F, prev, cur } = rcPeriods(), s = SET();
  const sel = L.filter(rcIsSel), total = sel.reduce((t, p) => t + rcData(p).amt, 0);
  const unprintedAll = rcItems().filter(p => p[2] >= F.start && !rcPrinted(p)).length;
  window._rcL = L;
  $('#main').innerHTML = rcTabs() + rcMailErrBox() + `<div class="row"><div><p class="sub">קלייבט פון ווען ביז ווען, קוקט איבער די ליסטע, און דריקט "פרינט". יעדע רעסיט איז א בלאט (Letter). נאכן דרוקן מערקט מען זיי אן אלס געדרוקט, כדי זיי זאלן נישט ארויסקומען נאכאמאל.</p></div><div class="spacer"></div>
   <button class="btn ghost" onclick="rcSettings()">⚙️ Settings</button><button class="btn ghost" onclick="rcExcel()">⬇ Excel</button></div>
  <div class="box" style="margin-bottom:14px"><div class="row" style="margin:0;align-items:flex-end">
   <label class="f">פון${dateField('rcf', r.from)}</label><label class="f">ביז${dateField('rct', r.to)}</label>
   <button class="btn" onclick="ui.rc.from=$('#rcf').value||ui.rc.from;ui.rc.to=$('#rct').value||ui.rc.to;ui.rc.sel={};vRcpt()">Show</button>
   <div class="chips">${prev ? `<button class="chip" onclick="rcRange('${prev.from}','${prev.to}')">די לעצטע 2 וואכן</button>` : ''}${cur ? `<button class="chip" onclick="rcRange('${cur.from}','${todayS()}')">די יעצטיגע 2 וואכן</button>` : ''}<button class="chip" onclick="rcRange('${addMonths(todayS(), -12)}','${todayS()}');ui.rc.hide=false;vRcpt()">די לעצטע יאר</button><button class="chip" onclick="rcRange('1990-01-01','${todayS()}');ui.rc.hide=false;vRcpt()">אלע יארן</button><button class="chip" onclick="rcRange('${F.start}','${todayS()}')">אלע וואס זענען נאך נישט געדרוקט (${unprintedAll})</button></div></div>
   <div class="row" style="margin:10px 0 0;align-items:center"><select class="mini" onchange="ui.rc.camp=this.value;ui.rc.sel={};vRcpt()"><option value="">🎯 אלע קאמפעינס</option>${rcCampOpts().map(n => `<option value="${n}" ${+r.camp === n ? 'selected' : ''}>#${n} ${esc((JD.campaigns || {})[n] || '')}</option>`).join('')}</select>
    ${r.camp ? `<label style="font-size:13px;display:flex;gap:6px;align-items:center"><input type="checkbox" ${r.byPl ? 'checked' : ''} onchange="ui.rc.byPl=this.checked;ui.rc.sel={};vRcpt()"> 💳 א רעסיט פאר יעדן וואס האט א פלעדזש – לויט דעם פלעדזש סכום (אויך ווען ער האט נאך נישט באצאלט; אלע יארן)</label>` : ''}</div>
   <div class="row" style="margin:10px 0 0"><input id="rcq" placeholder="🔍 Search receipts: name, phone, #code or amount..." value="${esc(r.q || '')}" style="flex:1;min-width:260px;font-size:15px">
    <label style="font-size:13px;display:flex;gap:6px;align-items:center"><input type="checkbox" ${r.all !== false ? 'checked' : ''} onchange="ui.rc.all=this.checked;vRcpt()"> Search all years</label></div>
   <div class="row" style="margin:10px 0 0"><label style="font-size:13px;display:flex;gap:6px;align-items:center"><input type="checkbox" ${r.hide ? 'checked' : ''} onchange="ui.rc.hide=this.checked;vRcpt()"> באהאלט וואס איז שוין געדרוקט</label>
   <span class="chips" style="font-size:13px">${[[1, '🖼️ מיט בעגראונד'], [0, '📄 אן בעגראונד (דיזיינט פאפיר)']].map(([v, l]) => `<label class="chip ${!!r.bg === !!v ? 'on' : ''}" style="cursor:pointer"><input type="radio" name="rcbg" style="display:none" ${!!r.bg === !!v ? 'checked' : ''} onchange="ui.rc.bg=${v ? 'true' : 'false'};this.closest('.chips').querySelectorAll('.chip').forEach(c=>c.classList.toggle('on',c===this.parentNode))">${l}</label>`).join('')}</span></div></div>
  <div class="row"><b>${sel.length} רעסיטס אויסגעקליבן · ${money(total)}</b><div class="spacer"></div>
   <button class="btn ghost sm" onclick="rcAll(true)">Select all</button><button class="btn ghost sm" onclick="rcAll(false)">None</button>
   <button class="btn" ${sel.some(p => emailOf(p[1])) ? '' : 'disabled'} onclick="rcMailSel()">✉️ Send email (${sel.filter(p => emailOf(p[1])).length})</button>
   <button class="btn gold" ${sel.length ? '' : 'disabled'} onclick="rcPrint()">🖨️ Print ${sel.length} receipts</button></div>
  <table><thead><tr><th></th><th>טאג</th><th>נאמען</th><th>סכום</th><th>אדרעס</th><th>Received by</th><th></th></tr></thead><tbody>
  ${L.map((p, i) => { const d = rcData(p), a = IDX.by.get(p[1]); return `<tr style="${rcIsSel(p) ? '' : 'opacity:.5'}"><td><input type="checkbox" ${rcIsSel(p) ? 'checked' : ''} onchange="ui.rc.sel['${d.key}']=this.checked;vRcpt()"></td>
   <td class="num" style="font-size:13px">${fmtD(p[2])}</td><td><a class="name" onclick="openAcct(${p[1]})">${esc(a.h || a.n)}</a><div class="heb">${esc(a.h ? a.n : '')}</div>${whoLine(p[1], 1)}</td>
   <td class="num"><b>${money(d.amt)}</b>${Array.isArray(p[10]) ? `<br><span class="tag custom">פלעדזש</span> <small class="dim">באצאלט ${money(p[10][4])}</small>` : ''}</td><td style="font-size:13px">${a.a ? `${mapA(a.a)}` : '<span class="tag late">⚠️ קיין אדרעס</span>'}</td><td style="font-size:12px">${esc(d.by)}${emailOf(p[1]) ? `<br><span class="ltr dim">✉️ ${esc(emailOf(p[1]))}</span>` : ''}</td>
   <td>${rcPrinted(p) ? `<span class="tag ok">✓ געדרוקט ${fmtD(rcPrinted(p))}</span>` : ''} ${d.edited ? '<span class="tag ask">✏️ געטוישט</span> ' : ''}${rcEmailed(p) ? `<span class="tag ok">✉️ ${fmtD(rcEmailed(p))}</span> ` : ''}<button class="btn ghost sm" title="שיק אין אימעיל" onclick="rcMailOne(${i})">✉️</button><button class="btn ghost sm" title="פרינט נאר די רעסיט (אויך אן אלטע)" onclick="rcPrintOne(${i})">🖨️</button><button class="btn ghost sm" title="טויש דעם טעקסט" onclick="rcEdit(${i})">✏️</button><button class="btn ghost sm" title="קוק אן" onclick="rcPreview(${i})">👁</button></td></tr>`; }).join('') || '<tr><td colspan="7" class="empty">קיין נדבות אין די טעג</td></tr>'}
  </tbody></table>
  <p class="sub" style="margin-top:10px">💡 נאר וואס איז אין JLS (ביז ${engD(calIso(new Date(JD.importedAt)))}). ביים דרוקן: Margins = None, Scale = 100%.</p>`;
  initDateFields($('#main'));
  const qi = $('#rcq');
  if (ui.rc._focus) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); ui.rc._focus = false; }
  let tm; qi.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { ui.rc.q = qi.value; ui.rc.sel = {}; ui.rc._focus = true; vRcpt(); }, 300); };
}
function rcRange(f, t) { ui.rc.from = f; ui.rc.to = t; ui.rc.sel = {}; vRcpt(); }
function rcAll(v) { rcList().forEach(p => { ui.rc.sel[rcKey(p)] = v; }); vRcpt(); }
// ---------- print ----------
function rcPage(d, bg) {
  const box = (b, cls, html) => `<div class="b ${cls}" style="left:${b.l}in;top:${b.t}in;width:${b.w}in;height:${b.h}in">${html}</div>`;
  return `<div class="pg">${bg ? '<img class="bg" src="' + SITE + 'receipt-bg.jpg">' : ''}
   ${box(RC_BOX.name, 'hb c', esc(d.top))}
   ${box(RC_BOX.amt, 'en c', '$' + rcMoney(d.amt))}
   ${box(RC_BOX.date, 'en dt', rcDate(d.date))}
   ${box(RC_BOX.amtOf, 'en c ao', rcMoney(d.amt))}
   ${box(RC_BOX.addr, 'c ad', (d.heb ? `<div class="hl">${esc(d.heb)}</div>` : '') + `<div class="el">${esc(d.eng)}</div><div class="al">${esc(d.addr[0])}</div><div class="al">${esc(d.addr[1])}</div>`)}
   ${box(RC_BOX.by, 'c by', esc(d.by))}</div>`;
}
function rcDoc(list, bg, autoPrint) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>רעסיטס</title>
<link href="https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@400;900&display=swap" rel="stylesheet">
<style>
@page{size:letter;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#888}
.pg{position:relative;width:8.5in;height:11in;overflow:hidden;background:#fff;margin:0 auto;page-break-after:always;break-after:page;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pg:last-child{page-break-after:auto;break-after:auto}
.bg{position:absolute;left:.151in;top:.195in;width:8.198in;height:10.609in}
.b{position:absolute;padding:.05in .1in;color:#660033;line-height:1.15;overflow:visible;white-space:nowrap}
.c{text-align:center}
.hb{font-family:'EFT_Pnina Black','Frank Ruhl Libre',serif;font-weight:900;font-size:22pt;direction:rtl}
.ao{direction:ltr}
.en{font-family:'Times New Roman',Times,serif}
.b.en.c{font-size:28pt;font-weight:bold}
.b.en.c.ao{font-size:16pt;padding-top:.06in}
.dt{font-size:14pt;text-align:left}
.ad{font-family:'Times New Roman',Times,serif}
.hl{font-family:'EFT_Pnina Light','Frank Ruhl Libre',serif;font-size:14pt;direction:rtl}
.el{font-size:14pt;font-weight:bold}
.al{font-size:16pt}
.by{font-family:'Times New Roman',Times,serif;font-size:7pt;white-space:normal}
@media screen{.pg{margin:16px auto;box-shadow:0 4px 20px rgba(0,0,0,.4)}}
@media print{html,body{background:#fff}}
</style></head><body>${list.map(d => rcPage(d, bg)).join('')}
${autoPrint ? `<script>window.onload=function(){(document.fonts?document.fonts.ready:Promise.resolve()).then(function(){setTimeout(function(){window.print()},300)})}<\/script>` : ''}</body></html>`;
}
function rcOpen(list, autoPrint) {
  const w = window.open('', '_blank');
  if (!w) { toast('⚠️ דער בראוזער האט בלאקירט דאס נייע פענצטער – ערלויבט Pop-ups פאר דעם וועבסייט'); return false; }
  w.document.open(); w.document.write(rcDoc(list, (ui.rc || { bg: true }).bg !== false, autoPrint)); w.document.close();
  return true;
}
// Print one receipt right away (also an old one); it is marked printed again with today's date
async function rcPrintOne(i, p) {
  p = p || window._rcL[i]; if (!p) return;
  if (!rcOpen([rcData(p)], true)) return;
  await emit('rcpt', rcKey(p), { printed: todayS(), by: me });
  if (view === 'rcpt') render();
}
function rcPrintPay(num) { const p = JD.payments.find(x => String(x[0]) === String(num)); if (p) rcPrintOne(null, p); }
function rcPreview(i) { const p = window._rcL[i]; if (p) rcOpen([rcData(p)], false); }
function rcPrint() {
  const sel = rcList().filter(rcIsSel); if (!sel.length) return;
  if (!rcOpen(sel.map(rcData), true)) return;
  window._rcToMark = sel;
  modal(`<h2>🖨️ ${sel.length} רעסיטס</h2><p>די רעסיטס האבן זיך געעפנט אין א נייעם פענצטער. ווען עס האט גוט געדרוקט, דריקט דא אונטן כדי זיי זאלן אנגעמערקט ווערן אלס געדרוקט.</p>
   <p class="sub">💡 אין פרינט פענצטער: Margins = <b>None</b>, Scale = <b>100%</b>, "Background graphics" = אן.</p>
   <div class="row" style="justify-content:flex-end"><button class="btn ghost" onclick="closeM()">Not yet</button><button class="btn" onclick="rcMark()">✓ Printed – mark</button></div>`, 'narrow');
}
async function rcMark() {
  const L = window._rcToMark || [], t = todayS();
  const rows = L.map(p => ({ k: 'rcpt', eid: rcKey(p), p: { printed: t, by: me }, by: me }));
  try {
    for (let i = 0; i < rows.length; i += 500) await q(sb.from('events').insert(rows.slice(i, i + 500)));
    rows.forEach(r => applyEvent({ k: r.k, id: r.eid, p: r.p, by: me }));
  } catch (e) { toast('⚠️ ' + (e.message || e)); return; }
  // close the 2-week receipt to-dos that are now fully printed
  for (const [id, x] of Object.entries(S.task)) {
    if (!x.rc || x.done || x.del) continue;
    const left = rcItems().some(p => p[2] >= x.rc.from && p[2] <= x.rc.to && !rcPrinted(p));
    if (!left) await emitTask(id, { done: true, doneAt: t });
  }
  ui.rc.sel = {}; closeM(); render(); toast('✓ ' + L.length + ' רעסיטס אנגעמערקט אלס געדרוקט');
}
function rcExcel() {
  const L = rcList().filter(rcIsSel);
  xlsx([{ name: 'רעסיטס', rows: [['טאג', 'טאג (אידיש)', '#', 'נאמען', 'English', 'סכום', 'אדרעס', 'שטאט', 'Received by', 'געדרוקט']].concat(L.map(p => { const d = rcData(p); return [d.date, hebD(d.date), p[1], d.heb, d.eng, r2(d.amt), d.addr[0], d.addr[1], d.by, rcPrinted(p) || '']; })) }], 'receipts-' + ui.rc.from + '-' + ui.rc.to + '.xlsx');
}
function rcEdit(i) {
  const p = window._rcL[i]; if (!p) return;
  const d = rcData(p);
  const f = (id, label, v, ltr, full) => `<label class="f"${full ? ' style="grid-column:1/-1"' : ''}>${label}<input id="${id}" value="${esc(v == null ? '' : v)}"${ltr ? ' style="direction:ltr"' : ''}></label>`;
  modal(`<h2>✏️ טויש דעם טעקסט אויף דער רעסיט</h2><p class="sub">נאר פאר <b>די</b> רעסיט. JLS ווערט נישט געטוישט.</p><div class="grid2">
   ${f('ret', 'נאמען אויבן (אונטער "מעלת כבוד")', d.top, false, true)}
   ${f('rea', 'סכום $', d.amt, true)}${f('red', 'טאג (YYYY-MM-DD)', d.date, true)}
   ${f('reh', 'נאמען אויף לשון קודש (אדרעס)', d.heb, false, true)}${f('ree', 'נאמען אויף ענגליש', d.eng, true, true)}
   ${f('re1', 'גאס', d.addr[0], true)}${f('re2', 'שטאט, סטעיט, זיפ', d.addr[1], true)}
   ${f('reb', 'Received by', d.by, false, true)}</div>
   <div class="row" style="justify-content:flex-end;margin-top:14px">${d.edited ? `<button class="btn red" onclick="rcEditSave('${esc(d.key)}',true)">Reset to JLS</button><div class="spacer"></div>` : ''}<button class="btn ghost" onclick="closeM()">Back</button><button class="btn ghost" onclick="rcEditSave('${esc(d.key)}',false,${i})">👁 Save &amp; preview</button><button class="btn" onclick="rcEditSave('${esc(d.key)}')">Save</button></div>`, 'narrow');
}
async function rcEditSave(key, reset, preview) {
  if (reset) { await emit('rcpt', key, { ed: null }); closeM(); render(); toast('✓ Reset to JLS'); return; }
  const amt = $('#rea').value.trim(), date = $('#red').value.trim();
  if (amt && !(+amt > 0)) { toast('⚠️ סכום איז נישט ריכטיג'); return; }
  if (date && !validD(date)) { toast('⚠️ טאג: למשל 2026-11-12'); return; }
  await emit('rcpt', key, { ed: { top: $('#ret').value, amt, date: date || null, heb: $('#reh').value, eng: $('#ree').value, a1: $('#re1').value, a2: $('#re2').value, by: $('#reb').value } });
  closeM(); render(); toast('✓ Saved');
  if (preview != null) rcPreview(preview);
}
function rcSettings() {
  const s = SET();
  modal(`<div dir="ltr" style="text-align:left"><h2>⚙️ Receipt settings</h2><div class="grid2">
   <label class="f">"Received by" (empty = the solicitor from JLS)<input id="rsb" dir="auto" value="${esc(s.rcptBy || '')}"></label>
   <label class="f">After the name, when JLS has none (e.g. הי"ו)<input id="rss" dir="rtl" value="${esc(s.rcptSuffix != null ? s.rcptSuffix : 'הי"ו')}"></label>
   <label class="f">Who gets the to-do every 2 weeks<select id="rsw">${USERS().map(u => `<option ${u === rcWho() ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></label></div>
   ${mailSettingsHTML()}
   <h3>Campaigns with a receipt for the whole pledge</h3>
   <p class="sub">For these campaigns the donor gets a receipt for the <b>whole pledge</b>, even before it is fully paid. (His payments to that campaign then do not make a separate receipt.)</p>
   <div class="scroll" style="max-height:220px;border:1px solid var(--line);border-radius:8px;padding:6px 10px">${rcCampList().map(([n, name, cnt]) => `<label style="display:flex;gap:8px;align-items:center;font-size:14px;padding:3px 0"><input type="checkbox" class="rpc" value="${n}" ${rcPlCamps().has(n) ? 'checked' : ''}> ${esc(name)} <small class="dim">#${n} · ${cnt} pledges</small></label>`).join('') || '<div class="sub">No campaigns with pledges</div>'}</div>
   <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="rcSaveSet()">Save</button></div></div>`, 'narrow');
}
async function rcSaveSet() {
  await emit('settings', 's', { rcptBy: $('#rsb').value.trim(), rcptSuffix: $('#rss').value.trim(), rcptWho: $('#rsw').value, rcptPlCamps: [...document.querySelectorAll('.rpc:checked')].map(x => +x.value), mailSubject: $('#msj').value.trim(), mailBody: $('#mbd').value.trim() });
  closeM(); render(); toast('✓ Saved');
}
// Campaigns that have YG pledges, newest first: [num, name, count]
function rcCampList() {
  const m = new Map(); JD.pledges.forEach(c => { if (!c[6]) return; const o = m.get(c[6]) || { n: 0, last: '' }; o.n++; const d = c[11] || c[2] || ''; if (d > o.last) o.last = d; m.set(c[6], o); });
  return [...m.entries()].sort((a, b) => b[1].last.localeCompare(a[1].last)).map(([n, o]) => [+n, JD.campaigns[n] || ('#' + n), o.n]);
}
const rcWho = () => SET().rcptWho || ((TEAM.find(t => t.is_admin) || TEAM[0] || {}).name) || me;
// Every 2 weeks (same periods as the fundraiser accounts), a to-do to print the last period's receipts.
// The id is fixed per period, so two computers creating it at once just write the same task.
async function ensureRcptTask() {
  if (!JD) return;
  const { prev, cur } = rcPeriods(); if (!prev || !cur) return;
  const id = 'rcpt-' + prev.from; if (S.task[id]) return;
  await emitTask(id, { title: '🧾 רעסיטס פרינטן – ' + fmtD(prev.from) + ' ביז ' + fmtD(prev.to), due: cur.from, who: rcWho(), who2: '', code: '', pri: 'norm', note: '', repeat: '', done: false, priv: false, rc: { from: prev.from, to: prev.to } });
}
function rcOpenTask(id) { const x = S.task[id]; if (!x || !x.rc) return; ui.rc = Object.assign({ hide: true, bg: true, sel: {} }, x.rc); go('rcpt'); }

// ---------- statements (סטעיטמענטס) for open pledges ----------
const STMT_TEXT_DEF = 'מיר ווילן אייך הארציג דאנקען פאר אייער צוזאג לטובת ישיבתינו הק\'. אונטן געפינט איר א חשבון פון וואס שטייט נאך אפען. מיר וועלן זיין זייער דאנקבאר ווען איר וועט עס באצאלן בהקדם. אויב איר האט שוין באצאלט, ביטע איגנארירט דעם בריוו.';
const stSent = c => (S.stmt[c] || {}).sent;
// v2.28 (owner): "printed" counts only for the Hebrew month it was printed in – next month, if still not paid up, they come back
const hebMKey = d => { const p = HEB.parts(d); return p ? p.y + '-' + p.m : ''; };
const stSentNow = c => { const s = stSent(c); return !!s && hebMKey(s) === hebMKey(todayS()); };
// v2.28 (owner): every Erev Rosh Chodesh (Hebrew day 29; Friday when it is Shabbos) a to-do + an SMS (crm without code) to send statements
const stWho = () => SET().stmtWho || rcWho();
function stNextErc(from) {
  const add = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return iso(x); };
  for (let i = 0, d = from; i < 70; i++, d = add(d, 1)) {
    const p = HEB.parts(d); if (p.d !== 29) continue;
    const day = new Date(d + 'T12:00:00').getDay() === 6 ? add(d, -1) : d;
    const nx = HEB.parts(add(d, 2)) || {};
    return { key: hebMKey(d), day, month: (HEB.MONTHS || {})[nx.m] || nx.m || '' };
  }
  return null;
}
async function ensureStmtTask() {
  if (!JD || typeof HEB === 'undefined') return;
  const b = new Date(); b.setDate(b.getDate() - 3);
  const E = stNextErc(iso(b)); if (!E) return;
  const id = 'stmt-' + E.key, who = stWho(), title = '📄 סטעיטמענטס שיקן – ערב ראש חודש ' + E.month;
  if (!S.task[id]) await emitTask(id, { title, due: E.day, who, who2: '', code: '', pri: 'norm', note: '', repeat: '', done: false, priv: false, cat: 'proj', stm: E.key });
  const at = new Date(E.day + 'T10:00:00');
  if (!(S.crm || {})[id] && at.getTime() > Date.now() - 36e5) await emit('crm', id, { at: at.toISOString(), who, text: '📄 ערב ראש חודש ' + E.month + ': צייט צו שיקן די סטעיטמענטס (רעסיטס/סטעיטמענטס › סטעיטמענטס).' });
}
function stOpenTask() { ui.rcTab = 'st'; if (ui.st) { ui.st.hide = true; ui.st.sel = {}; } go('rcpt'); }
function stLines(code) {   // open pledge lines of one donor, by the current filter
  const p = IDX.pl.get(code), st = ui.st, eom = iso(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0));
  if (!p) return [];
  return p.list.filter(c => !c[9] && c[5] > 0.009 && (!st.camp || +c[6] === +st.camp) && (st.due !== 'now' || !c[2] || c[2] <= eom))
    .sort((a, b) => (a[2] || '').localeCompare(b[2] || ''));
}
// v2.05 (owner): "only who has an open pledge of campaign X" (ui.st.need, e.g. the dinner) – a filter on WHO gets a
// statement; the statement itself still shows every open pledge (ui.st.camp), so older years' balances stay on it.
function stNeedOk(c) {
  const st = ui.st; if (!st.need) return true;
  const eom = iso(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0));
  return ((IDX.pl.get(c) || {}).list || []).some(x => !x[9] && x[5] > 0.009 && +x[6] === +st.need && (st.due !== 'now' || !x[2] || x[2] <= eom));
}
function stRows() {
  if (!ui.st) ui.st = { camp: '', need: '', due: 'now', min: 0, hide: true, sel: {} };
  const out = [], V = qVars(ui.st.q || '');
  IDX.pl.forEach((g, c) => {
    if (!IDX.by.has(c) || !stNeedOk(c) || (!ui.st.cov && stPayM(c))) return;
    if (V.length && !qHit(V, IDX.by.get(c)._s || '')) return; // v2.44 (owner): search box
    const L = stLines(c), bal = L.reduce((s, x) => s + x[5], 0);
    if (bal > 0.009 && bal >= (+ui.st.min || 0) && (!ui.st.hide || !stSentNow(c))) out.push({ c, a: IDX.by.get(c), L, bal });
  });
  return out.sort((x, y) => x.a._k.localeCompare(y.a._k, 'he'));
}
// v2.20 (owner): statements only for people with no payment method – not for an active credit-card plan or a
// post-dated (held) check in JLS (plCovered). Checkbox ui.st.cov shows them.
// v2.27 (owner): only a card that is really charging (JLS plan, or monthly card payments seen) or held checks – a card merely on file still gets a statement
const stPayM = c => plCovered().has(+c);
const stIsSel = r => { const v = ui.st.sel[r.c]; return v === undefined ? !!r.a.a : v; };
function vStmt() {
  const R = stRows(), st = ui.st, sel = R.filter(stIsSel), tot = sel.reduce((s, r) => s + r.bal, 0);
  const camps = rcCampList();
  window._stR = R;
  $('#main').innerHTML = rcTabs() + `<div class="row"><div><p class="sub">נדבנים מיט אן אפענער פלעדזש וואס איז נאך נישט באצאלט. קלייבט אויס, דרוקט, און מערקט אן אלס געשיקט. יעדער סטעיטמענט איז א בלאט מיט אלע זיינע אפענע פלעדזשעס.</p></div><div class="spacer"></div>
   <button class="btn ghost" onclick="stSettings()">⚙️ Settings</button><button class="btn ghost" onclick="stExcel()">⬇ Excel</button></div>
  <div class="box" style="margin-bottom:14px"><div class="row" style="margin:0;align-items:flex-end">
   <label class="f">🎯 נאר ווער עס האט אן אפענע פלעדזש פון<select onchange="ui.st.need=this.value;ui.st.sel={};vStmt()" style="${st.need ? 'border:2px solid var(--gold,#b47448)' : ''}"><option value="">(יעדער מיט א באלאנס)</option>${camps.map(([n, name]) => `<option value="${n}" ${+st.need === n ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></label>
   <label class="f">וואס צו ווייזן אויפן סטעיטמענט<select onchange="ui.st.camp=this.value;ui.st.sel={};vStmt()"><option value="">אלע קאמפעינס (אויך פון יארן פריער)</option>${camps.map(([n, name]) => `<option value="${n}" ${+st.camp === n ? 'selected' : ''}>נאר ${esc(name)}</option>`).join('')}</select></label>
   <label class="f">וועלכע<select onchange="ui.st.due=this.value;ui.st.sel={};vStmt()"><option value="now" ${st.due === 'now' ? 'selected' : ''}>וואס איז שוין פעליג (ביז סוף חודש)</option><option value="all" ${st.due === 'all' ? 'selected' : ''}>אלע אפענע, אויך שפעטערדיגע</option></select></label>
   <label class="f">מינימום באלאנס $<input type="number" value="${esc(st.min || '')}" style="width:110px" onchange="ui.st.min=+this.value||0;ui.st.sel={};vStmt()"></label>
   <label style="font-size:13px;display:flex;gap:6px;align-items:center"><input type="checkbox" ${st.hide ? 'checked' : ''} onchange="ui.st.hide=this.checked;vStmt()"> באהאלט וואס איז שוין געשיקט דעם חודש</label>
   <label style="font-size:13px;display:flex;gap:6px;align-items:center"><input type="checkbox" ${st.cov ? 'checked' : ''} onchange="ui.st.cov=this.checked;ui.st.sel={};vStmt()"> 💳 אויך מיט Credit card / Held checks</label></div>
   <div class="row" style="margin:10px 0 0"><input id="stq" type="search" placeholder="🔍 Search… (name / phone / address / #account)" value="${esc(st.q || '')}" style="flex:1;max-width:420px">${st.q ? `<button class="btn ghost sm" onclick="ui.st.q='';ui.st.sel={};vStmt()">✕ Clear</button>` : ''}</div></div>
  <div class="row"><b>${sel.length} סטעיטמענטס אויסגעקליבן · ${money(tot)}</b><div class="spacer"></div>
   <button class="btn ghost sm" onclick="stAll(true)">Select all</button><button class="btn ghost sm" onclick="stAll(false)">None</button>
   <button class="btn gold" ${sel.length ? '' : 'disabled'} onclick="stPrint()">🖨️ Print ${sel.length} statements</button></div>
  <table><thead><tr><th></th><th>נאמען</th><th>אדרעס</th><th>פלעדזשעס</th><th>באלאנס</th><th>לעצטע מאל געשיקט</th><th></th></tr></thead><tbody>
  ${R.map((r, i) => `<tr style="${stIsSel(r) ? '' : 'opacity:.5'}"><td><input type="checkbox" ${stIsSel(r) ? 'checked' : ''} onchange="ui.st.sel[${r.c}]=this.checked;vStmt()"></td>
   <td><a class="name" onclick="openAcct(${r.c})">${esc(r.a.h || r.a.n)}</a><div class="heb">${esc(r.a.h ? r.a.n : '')}</div>${whoLine(r.c, 1)}</td>
   <td style="font-size:13px">${r.a.a ? `<span class="ltr">${esc(r.a.a)}</span>` : '<span class="tag late">⚠️ קיין אדרעס</span>'}</td>
   <td style="font-size:12.5px">${r.L.slice(0, 3).map(x => `${esc(JD.campaigns[x[6]] || x[7] || '')}: <b class="num">${money(x[5])}</b>`).join('<br>')}${r.L.length > 3 ? '<br>…' : ''}</td>
   <td class="num bal">${money(r.bal)}</td><td style="font-size:13px">${stSent(r.c) ? `<span class="tag ${stSentNow(r.c) ? 'ok' : ''}" title="${stSentNow(r.c) ? 'דעם חודש' : 'א פריערדיגער חודש'}">✓ ${fmtD(stSent(r.c))}</span>` : ''}</td>
   <td><button class="btn ghost sm" title="קוק אן" onclick="stPreview(${i})">👁</button></td></tr>`).join('') || `<tr><td colspan="7" class="empty">${st.q ? 'קיינער געפונען' + (st.hide ? ' (אפשר שוין געשיקט דעם חודש – נעמט אראפ "באהאלט וואס איז שוין געשיקט")' : '') : 'קיינער מיט אן אפענעם באלאנס'}</td></tr>`}
  </tbody></table>`;
  const qi = $('#stq');
  if (st._focus) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); st._focus = false; }
  let tm; qi.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { st.q = qi.value; st.sel = {}; st._focus = true; vStmt(); }, 300); };
}
function stAll(v) { stRows().forEach(r => { ui.st.sel[r.c] = v; }); vStmt(); }
// Letterhead (the owner's Word template "BW", letterhead.jpg) behind every statement page – fundraising and tuition.
// Placed like in the .dotx: 8.773in x 11.418in, 0.157in left / 0.154in above the page edge. Setting stmtLH (default on).
const stLH = () => SET().stmtLH !== false;
function stHead() {
  return stLH() ? `<img class="lhbg" src="${SITE}letterhead.jpg" alt="">`
    : `<div class="hd"><img src="${SITE}logo.png"><div><div class="yn">ישיבה גדולה ומתיבתא תו"י מהרי"ט דסאטמאר</div><div class="ya">Yeshivas Maharit Satmar · P.O. Box 1367 · Monroe NY 10949 · Tel 845.782.1380</div></div></div>`;
}
// v2.04 (owner, ideas from a JLS "Statements" report): a ledger like JLS – old balance, the pledges, the payments,
// a running balance –, open balance per campaign, a note, and a tear-off payment slip at the bottom.
// Payments shown = the donor's YG payments to the campaigns of these pledges, oldest first, only up to JLS's Paid on
// those pledges (JLS has no payment→pledge link; extra donations to the campaign are not part of a pledge statement).
const STMT_SLIP_DEF = 'ביטע אויסשניידן און צוריקשיקן מיט אייער באצאלונג';
const STMT_PAY_DEF = 'פראגעס? רופט די אפיס: 845-782-0020 Ext. 6';
const STMT_MAXROWS = 6;
const STMT_TOP_DEF = 'לכבוד ידידינו החשוב', STMT_PRE_DEF = 'מוה"ר';
// the Hebrew name without the title words JLS keeps in front of it (הרה"ח ר', מוה"ר, הרב …)
function stBareName(h) { const w = String(h || '').trim().split(/\s+/).filter(Boolean), T = /['"׳״]|^(הרב|רבי|הגאון|הרה"ח|מוהר"ר|מוה"ר|מו"ה|הר"ר|הבה"ח|האברך|ר)$/; while (w.length > 2 && T.test(w[0])) w.shift(); return w.join(' '); }
// the call box under the totals; the real names/phones live only in setting stmtBox (the repo is public)
const STMT_BOX_DEF = 'צו אפנעמען אייער נדבה אדער פאר סיי וועלכע פראגע רופט די אפיס 845-782-0020 Ext. 6';
function stFrom() { return (ui.st && ui.st.from) || HEB.toGreg(curHY(), 'Tishri', 1) || todayS().slice(0, 4) + '-01-01'; }
function stLedger(r) {
  const st = ui.st || {}, eom = iso(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0)), from = stFrom();
  const all = ((IDX.pl.get(r.c) || {}).list || []).filter(c => !c[9] && (!st.camp || +c[6] === +st.camp));
  const P0 = all.filter(c => st.due !== 'now' || !c[2] || c[2] <= eom), open = {};
  P0.forEach(c => { open[c[6]] = (open[c[6]] || 0) + (c[5] || 0); });
  const P = P0.filter(c => open[c[6]] > 0.009);   // v2.23 (owner): a campaign that is all paid up does not show on the statement at all
  const E = [], camps = {};
  P.forEach(c => { E.push({ d: c[2] || c[11] || '', ref: '', desc: JD.campaigns[c[6]] || c[7] || 'פלעדזש', ch: c[3], pay: 0 }); camps[c[6]] = (camps[c[6]] || 0) + (c[4] || 0); });
  const pays = ((IDX.yg.get(r.c) || {}).list || []).filter(p => !p[9] && camps[p[6]] !== undefined).slice().sort((x, y) => (x[2] || '').localeCompare(y[2] || ''));
  const left = Object.assign({}, camps);
  pays.forEach(p => { const v = Math.min(p[3], left[p[6]]); if (v < 0.005) return; left[p[6]] -= v;
    E.push({ d: p[2], ref: /check/i.test(p[4]) && p[5] ? 'Check #' + p[5] : (p[4] || ''), desc: JD.campaigns[p[6]] || '', ch: 0, pay: v }); });
  const rest = Object.values(left).reduce((s, v) => s + v, 0);
  if (rest > 0.005) E.push({ d: todayS(), ref: '', desc: 'אנדערע באצאלונגען', ch: 0, pay: rest });
  E.sort((x, y) => (x.d || '').localeCompare(y.d || '') || (y.ch - x.ch));
  let old = 0, rows = E.filter(e => { if (e.d && e.d < from) { old += e.ch - e.pay; return false; } return true; });
  while (rows.length > STMT_MAXROWS) { const e = rows.shift(); old += e.ch - e.pay; }   // too many lines: the oldest go into the old balance
  let run = old; rows.forEach(e => { run += e.ch - e.pay; e.bal = run; });
  const firstD = rows.length ? rows[0].d : from;
  const byCamp = {}, pledged = {}; P.forEach(c => { if (c[5] > 0.009) byCamp[c[6]] = (byCamp[c[6]] || 0) + c[5]; });
  P.forEach(c => { if (byCamp[c[6]] !== undefined) pledged[c[6]] = (pledged[c[6]] || 0) + (c[3] || 0); });
  const campD = {}; P.forEach(c => { const d = c[11] || c[2] || ''; if (d && (!campD[c[6]] || d < campD[c[6]])) campD[c[6]] = d; });   // first pledge date per campaign   // v2.22: total pledged per campaign box
  const later = all.reduce((s, c) => s + (c[5] > 0.009 ? c[5] : 0), 0);
  return { old, oldD: addDays(firstD < from ? firstD : from, -1), rows, now: run, later, byCamp, pledged, campD };
}
function stPage(r) {
  const a = r.a, s = SET(), suf = a.sf || (s.rcptSuffix != null ? s.rcptSuffix : 'הי"ו'), ad = rcAddr(a), t = todayS(), L = stLedger(r);
  const m$ = v => (v < -0.005 ? '-' : '') + '$' + rcMoney(Math.abs(v)), hp = HEB.parts(t) || {};
  // v2.21 (owner): two lines – "לכבוד ידידינו החשוב", then "מוה"ר <name> הי"ו" (the JLS title in front of the name is dropped)
  const hn1 = s.stmtTitle && s.stmtTitle !== 'לכבוד' ? s.stmtTitle : STMT_TOP_DEF, pre = s.stmtPre != null ? s.stmtPre : STMT_PRE_DEF;
  const hn = a.h ? (pre ? pre + ' ' : '') + stBareName(a.h) + (suf ? ' ' + suf : '') : a.n;
  const phs = a.ph || [], cellP = phs.find(p => /cell|cel|mob/i.test(p[0])), homeP = phs.find(p => /home|house/i.test(p[0]) && p !== cellP) || phs.find(p => p !== cellP && !/fax/i.test(p[0]));
  const cell = (cellP || [])[1] || '', home = (homeP || [])[1] || '';
  const camps = Object.entries(L.byCamp).sort((x, y) => (L.campD[x[0]] || '').localeCompare(L.campD[y[0]] || '') || x[0] - y[0]).slice(-5);   // v2.24 (owner): by year, oldest first
  return `<div class="pg fs${stLH() ? ' lh' : ''}">
   ${stHead()}
   <div class="row2"><div class="to"><div class="en"><b>${esc(a.n)}</b></div><div class="en">${esc(ad[0])}</div><div class="en">${esc(ad[1])}</div></div>
    <div class="dt"><div class="bsd">בס"ד</div><div class="hn1">${esc(hn1)}</div><div class="hn">${esc(hn)}</div><div class="acc">Account #: ${r.c}</div>${cell || home ? `<div class="phs">${cell ? `<span>Cell ${esc(cell)}</span>` : ''}${home ? `<span>Home ${esc(home)}</span>` : ''}</div>` : ''}<div class="fsdate">${rcDate(t)} · ${HEB.fmtHeb(t)}</div></div></div>
   <div class="fsttl">סטעיטמענט</div><div class="fsmon"><i></i><span>חודש ${esc(HEB.MONTHS[hp.m] || '')} ${hp.y ? HEB.gem(hp.y) : ''}</span><i></i></div>
   <table class="fsl"><thead><tr><th>יום</th><th>Date</th><th>Ref</th><th>באשרייבונג · Note</th><th>Debit · חוב</th><th>Credit · באצאלט</th><th>Balance</th></tr></thead><tbody>
    ${Math.abs(L.old) > 0.005 ? `<tr class="old"><td class="r">${HEB.fmtHeb(L.oldD)}</td><td>${engD(L.oldD)}</td><td></td><td class="r"><b>חוב ישן - Previous Balance</b></td><td>${m$(L.old)}</td><td></td><td>${m$(L.old)}</td></tr>` : ''}
    ${L.rows.map(e => `<tr${e.pay ? ' class="py"' : ''}><td class="r">${e.d ? HEB.fmtHeb(e.d) : ''}</td><td>${e.d ? engD(e.d) : ''}</td><td>${esc(e.ref)}</td><td class="r">${esc(e.desc)}</td><td>${e.ch ? m$(e.ch) : ''}</td><td>${e.pay ? m$(e.pay) : ''}</td><td>${m$(e.bal)}</td></tr>`).join('')}
   </tbody><tfoot><tr><td colspan="6" class="r">ביז יעצט · Balance due now</td><td><b>${m$(L.now)}</b></td></tr></tfoot></table>
   <div class="fsbox">${camps.map(([c, v]) => `<div class="cb"><div class="r">${esc(JD.campaigns[c] || '#' + c)}</div><div class="cpl"><span>פלעדזש</span> ${m$(L.pledged[c] || v)}</div><div class="cbl"><span>באלאנס</span> <b>${m$(v)}</b></div></div>`).join('')}
    <div class="cb tot"><div>Total Balance · סך הכל חוב</div><b>${m$(L.now)}</b></div></div>
   ${(s.stmtBox != null ? s.stmtBox : STMT_BOX_DEF) ? `<div class="fscall"><span class="ic">☎</span>${esc(s.stmtBox != null ? s.stmtBox : STMT_BOX_DEF).replace(/\n/g, '<br>').replace(/(\d{3}-\d{3}-\d{4})/g, '<bdi dir="ltr" class="ph">$1</bdi>').replace(/\*\*(.+?)\*\*/g, '<b class="nm">$1</b>').replace(/\s*\|\|\s*/g, '<i class="sep"></i>')}</div>` : ''}
   ${s.stmtSlip === false ? `<div class="ft">Please make checks payable to <b>Yeshivas Maharit Satmar</b> · P.O. Box 1367 · Monroe NY 10949 · ID #45-4099550</div>` : `<div class="slip">
    <div class="cut"><span>✂</span> ${esc(s.stmtSlipTop || STMT_SLIP_DEF)} <span>✂</span></div>
    <div class="sg"><div class="sr"><div class="hn">${esc(a.h || a.n)}</div><div class="en">${esc(a.h ? a.n : '')}</div><div class="acc">Account #: ${r.c}</div>
      <div class="due"><span>באלאנס · Balance</span><b>${m$(L.now)}</b></div><div class="enc"><span>סכום בייגעלייגט · Amount enclosed</span><b>$</b></div></div>
     <div class="sl">${s.stmtCard === false ? '' : `<div class="h">צו באצאלן מיט א קרעדיט קארד · Credit card</div>
      <div>Card #: ______ / ______ / ______ / ______</div><div>Exp: ___ / ___ &nbsp; CVV: _____ &nbsp; Zip: ________</div><div>Signature: ______________________________</div>`}
      <div class="mail">Checks payable to <b>Yeshivas Maharit Satmar</b> · P.O. Box 1367 · Monroe NY 10949</div>
      <div class="r pay">${esc(s.stmtPay != null ? s.stmtPay : STMT_PAY_DEF).replace(/\n/g, '<br>').replace(/(\d{3}-\d{3}-\d{4}(?: Ext\.? ?\d+)?)/gi, '<bdi dir="ltr">$1</bdi>')}</div></div></div></div>`}</div>`;
}
const fsCss = () => `<style>@font-face{font-family:'BA Franknatan';src:url(${SITE}fonts/BAFranknatanClassic.ttf) format('truetype')}
.pg.fs{padding:.5in .7in}.fstop{display:flex;justify-content:space-between;font-size:9.5pt;direction:rtl}
.pg.fs .dt .hn1{font-family:'BA Franknatan','Frank Ruhl Libre',serif;font-size:13pt;direction:rtl;text-align:right;line-height:1.2}.pg.fs .bsd{font-size:9pt;direction:rtl;text-align:right;line-height:1}.pg.fs .fsdate{font-size:9pt;color:#555;direction:rtl;text-align:right;margin-top:2px}.pg.fs .row2{margin-top:.08in;align-items:flex-start;padding-bottom:.08in;border-bottom:1px solid #d9c3b0}.pg.fs .to{font-size:11pt;line-height:1.3}.pg.fs .to .sm{font-size:8.5pt;color:#555}
.pg.fs .dt .hn{font-family:'BA Franknatan','Frank Ruhl Libre',serif;font-size:16pt;direction:rtl;text-align:right}.pg.fs .acc{font-size:9pt;font-weight:700;direction:ltr;text-align:right}
.fsttl{text-align:center;font-family:'BA Franknatan','Frank Ruhl Libre',serif;font-size:26pt;color:#4a3a42;letter-spacing:.5px;margin-top:.04in;line-height:1.1}.fsmon{display:flex;align-items:center;justify-content:center;gap:12px;font-family:'BA Franknatan','Frank Ruhl Libre',serif;font-size:15pt;color:#b47448}.pg.fs .phs{direction:ltr;text-align:right;font-size:9pt;color:#555;margin-top:2px}.pg.fs .phs span{margin-left:12px}.fsmon i{display:block;width:1.1in;height:1.5px;background:linear-gradient(90deg,transparent,#b47448)}.fsmon i:last-child{background:linear-gradient(90deg,#b47448,transparent)}.fsmon i:before{content:'';display:block;width:7px;height:7px;background:#b47448;transform:rotate(45deg);margin:-3px 0 0 auto}.fsmon i:last-child:before{margin:-3px auto 0 0}
.pg.fs table.fsl{margin-top:.08in;font-size:9pt;direction:rtl}.pg.fs .fsl th{text-align:right;padding:4px 6px;font-size:8.5pt}.pg.fs .fsl td{padding:2px 6px;border-bottom:1px solid #ece4e0;border-left:1px solid #efe8e4}
.pg.fs .fsl tbody tr:nth-child(even) td{background:#fcf9f6}.pg.fs .fsl tr.old td{background:#f6eee7}.pg.fs .fsl tr.py td{color:#9a6236}.pg.fs .fsl tfoot td{font-size:11pt;padding:5px 6px;border-left:none}.pg.fs .fsl tfoot tr.lt td{border-top:none;font-size:9.5pt;color:#555;padding-top:1px}
.fsbox{display:flex;flex-wrap:wrap;gap:6px;margin-top:.1in;direction:rtl;font-size:8.5pt}.fsbox .cb{flex:1 1 0;min-width:1.05in;border:1px solid #d9c3b0;border-radius:5px;padding:3px 6px;text-align:center}
.fsbox .cb .r{font-family:'Frank Ruhl Libre',serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.fsbox .cb b{font-size:10.5pt}.fsbox .cb .cpl{font-size:8.5pt;color:#6b5a62}.fsbox .cb .cpl span,.fsbox .cb .cbl span{font-family:'Frank Ruhl Libre',serif;font-size:8pt}.fsbox .cb .cbl{border-top:1px solid #ece4e0;margin-top:1px}.fsbox .cb.tot{background:#4a3a42;color:#fff;border-color:#4a3a42}.fsbox .cb.tot b{font-size:12pt}
.fsnote{margin-top:.1in;font-family:'Frank Ruhl Libre',serif;font-size:10pt;line-height:1.45;direction:rtl;text-align:right}
.fscall,.pg.fs.lh>.fscall{position:absolute;z-index:1;left:50%;transform:translateX(-50%);bottom:2.98in;width:5.6in;margin:0;border:3px double #b47448;border-radius:12px;background:linear-gradient(180deg,#fdfaf6,#f5ece3);padding:10px 14px 3px;text-align:center;font-family:'Frank Ruhl Libre',serif;font-size:10pt;line-height:1.7;direction:rtl;color:#4a3a42;box-shadow:0 0 0 1px #4a3a42 inset}.fscall .ic{position:absolute;top:-12px;left:50%;transform:translateX(-50%);width:22px;height:22px;line-height:20px;border-radius:50%;background:#4a3a42;color:#e7c08f;border:2px solid #b47448;font-size:11pt}.fscall .ph{color:#9a5f33;font-weight:700;font-size:10.5pt;margin:0 3px;letter-spacing:.3px;white-space:nowrap}
.fscall .sep{display:inline-block;width:1.5px;height:22px;background:linear-gradient(180deg,transparent,#b47448 25%,#b47448 75%,transparent);margin:0 12px;vertical-align:middle;position:relative}.fscall .sep:before{content:'';position:absolute;left:-2.5px;top:8px;width:5px;height:5px;background:#b47448;transform:rotate(45deg)}
.fscall b.nm{font-family:'BA Franknatan','Frank Ruhl Libre',serif;font-weight:normal;font-size:11.5pt;color:#2e2228}
.slip{position:absolute;left:.7in;right:.7in;bottom:.45in;height:2.25in;z-index:1}.slip .cut{border-top:2px dashed #b47448;text-align:center;font-size:9pt;color:#555;padding-top:2px;direction:rtl;font-family:'Frank Ruhl Libre',serif}.slip .cut span{font-size:12pt}
.slip .sg{display:grid;grid-template-columns:1fr 1.25fr;gap:14px;direction:rtl;margin-top:6px;border:1.5px solid #4a3a42;border-radius:8px;padding:8px 12px;font-size:9pt}
.slip .sr{direction:rtl;text-align:right;line-height:1.45}.slip .sr .hn{font-family:'BA Franknatan','Frank Ruhl Libre',serif;font-size:14pt}.slip .sr .en{direction:ltr;text-align:right}.slip .sr .acc{direction:ltr;text-align:right;font-weight:700}
.slip .due,.slip .enc{display:flex;justify-content:space-between;align-items:center;border:1.5px solid #b47448;border-radius:6px;padding:3px 8px;margin-top:6px;font-size:9pt}.slip .due b{font-size:13pt}.slip .enc{border-style:dashed;height:.36in}.slip .due span,.slip .enc span{white-space:nowrap}.slip .enc b{direction:ltr;min-width:1.1in;text-align:left;font-size:12pt;color:#b47448}.slip .sl{line-height:1.75;direction:ltr;text-align:left;border-right:1px dashed #d9c3b0;padding-right:4px}.slip .sl .h{font-weight:700;color:#b47448;font-family:'Frank Ruhl Libre',serif;direction:rtl}
.slip .mail{font-size:8.5pt;line-height:1.3;margin-top:3px}.slip .pay{font-family:'Frank Ruhl Libre',serif;font-size:9pt;line-height:1.35;direction:rtl;text-align:right;margin-top:3px}
.pg.fs.lh{padding:2.62in .85in .75in}.pg.fs.lh .row2{margin-top:0}.pg.fs.lh>.slip{position:absolute;left:.85in;right:.85in;bottom:.62in;height:2.15in}.pg.fs.lh .slip .sg{padding:6px 10px}
.pg.fs{color:#4a3a42}.pg.fs .fsl th{background:#4a3a42;border-bottom:3px solid #b47448}.pg.fs .fsl tfoot td{border-top:2px solid #b47448}.pg.fs .fsbox .cb.tot{border-bottom:3px solid #b47448}.pg.fs .fsbox .cb:not(.tot){border-top:3px solid #b47448;background:#fcf9f6}.pg.fs .fsl tfoot td{background:#f6eee7}.pg.fs .fsl tfoot td b{font-size:13pt}.pg.fs .fsl th{font-family:'Frank Ruhl Libre',serif;font-weight:700;letter-spacing:.2px}</style>`;
function stDoc(R, autoPrint, pageFn) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>סטעיטמענטס</title>
<link href="https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@400;700;900&display=swap" rel="stylesheet">
<style>
@page{size:letter;margin:0}*{box-sizing:border-box}html,body{margin:0;background:#888}
.pg{position:relative;width:8.5in;height:11in;overflow:hidden;background:#fff;margin:0 auto;padding:.55in .7in;page-break-after:always;break-after:page;color:#2a1a22;font-family:'Times New Roman',serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pg:last-child{page-break-after:auto;break-after:auto}
.hd{display:flex;align-items:center;gap:16px;border-bottom:3px solid #660033;padding-bottom:10px;direction:rtl}
.hd img{height:.95in}.yn{font-family:'Frank Ruhl Libre',serif;font-weight:900;font-size:21pt;color:#660033}.ya{font-size:10pt;color:#6b4a58;direction:ltr;text-align:right}
.row2{display:flex;justify-content:space-between;margin-top:.45in}
.to{width:3.4in;font-size:13pt;line-height:1.3}.hn{font-family:'Frank Ruhl Libre',serif;font-size:14pt;direction:rtl;text-align:left}
.dt{text-align:right;font-size:11pt;line-height:1.5;color:#4a3340}.dt b{color:#660033;font-size:12pt}
.ttl{margin-top:.45in;font-family:'Frank Ruhl Libre',serif;font-weight:700;font-size:15pt;direction:rtl;text-align:right;color:#660033}
.txt{margin-top:10px;font-family:'Frank Ruhl Libre',serif;font-size:12.5pt;line-height:1.55;direction:rtl;text-align:right}
table{width:100%;border-collapse:collapse;margin-top:.3in;font-size:11.5pt}
th{background:#660033;color:#fff;padding:6px 8px;font-weight:600;font-size:10pt;text-align:left}
td{padding:6px 8px;border-bottom:1px solid #e6d9df}td.r,th:nth-child(2){font-family:'Frank Ruhl Libre',serif}
tfoot td{border:none;border-top:2px solid #660033;font-size:13pt;padding-top:9px}tfoot td.r{text-align:right}
.ft{position:absolute;left:.7in;right:.7in;bottom:.5in;text-align:center;font-size:10pt;color:#6b4a58;border-top:1px solid #e6d9df;padding-top:8px}
.pg.lh{padding:2.75in .85in .8in}.pg.lh>*{position:relative;z-index:1}.pg.lh>.lhbg{position:absolute;z-index:0;left:-.157in;top:-.154in;width:8.773in;height:11.418in;max-width:none}
.pg.lh .row2{margin-top:0}.pg.lh .ttl{margin-top:.3in}.pg.lh .ft{position:absolute;bottom:.62in;left:.85in;right:.85in;border-top:none;font-size:9pt}
@media screen{.pg{margin:16px auto;box-shadow:0 4px 20px rgba(0,0,0,.4)}}@media print{html,body{background:#fff}}
</style></head><body>${R.map(pageFn || stPage).join('')}
${autoPrint ? `<script>window.onload=function(){(document.fonts?document.fonts.ready:Promise.resolve()).then(function(){setTimeout(function(){window.print()},300)})}<\/script>` : ''}</body></html>`;
}
function stOpen(R, autoPrint) {
  const w = window.open('', '_blank');
  if (!w) { toast('⚠️ דער בראוזער האט בלאקירט דאס נייע פענצטער – ערלויבט Pop-ups פאר דעם וועבסייט'); return false; }
  w.document.open(); w.document.write(stDoc(R, autoPrint).replace('</head>', fsCss() + '</head>')); w.document.close(); return true;
}
function stPreview(i) { const r = window._stR[i]; if (r) stOpen([r], false); }
function stPrint() {
  const sel = stRows().filter(stIsSel); if (!sel.length || !stOpen(sel, true)) return;
  window._stToMark = sel;
  modal(`<h2>🖨️ ${sel.length} סטעיטמענטס</h2><p>זיי האבן זיך געעפנט אין א נייעם פענצטער. ווען עס האט גוט געדרוקט, דריקט דא כדי זיי זאלן אנגעמערקט ווערן אלס געשיקט.</p>
   <p class="sub">💡 Margins = <b>None</b>, Scale = <b>100%</b>.</p>
   <div class="row" style="justify-content:flex-end"><button class="btn ghost" onclick="closeM()">Not yet</button><button class="btn" onclick="stMark()">✓ Printed – mark</button></div>`, 'narrow');
}
async function stMark() {
  const L = window._stToMark || [], t = todayS();
  const rows = L.map(r => ({ k: 'stmt', eid: String(r.c), p: { sent: t, bal: r2(r.bal), by: me }, by: me }));
  try {
    for (let i = 0; i < rows.length; i += 500) await q(sb.from('events').insert(rows.slice(i, i + 500)));
    rows.forEach(r => applyEvent({ k: r.k, id: r.eid, p: r.p, by: me }));
    for (const r of L) await emit('hist', uid(), { code: r.c, text: '📄 סטעיטמענט געשיקט – ' + money(r.bal) });
  } catch (e) { toast('⚠️ ' + (e.message || e)); return; }
  ui.st.sel = {}; closeM(); render(); toast('✓ ' + L.length + ' סטעיטמענטס אנגעמערקט');
}
function stExcel() {
  const R = stRows().filter(stIsSel);
  xlsx([{ name: 'סטעיטמענטס', rows: [['#', 'נאמען', 'English', 'טעלעפאן', 'אדרעס', 'שטאט', 'באלאנס', 'פלעדזשעס', 'לעצטע מאל געשיקט']].concat(R.map(r => { const ad = rcAddr(r.a); return [r.c, r.a.h || r.a.n, r.a.n, (r.a.ph[0] || [])[1] || '', ad[0], ad[1], r2(r.bal), r.L.length, stSent(r.c) || '']; })) },
    { name: 'אלע אפענע פלעדזשעס', rows: [['#', 'נאמען', 'פעליג', 'קאמפעין', 'באשרייבונג', 'סכום', 'באצאלט', 'באלאנס']].concat(R.flatMap(r => r.L.map(x => [r.c, r.a.h || r.a.n, x[2], JD.campaigns[x[6]] || '', x[7], r2(x[3]), r2(x[4]), r2(x[5])]))) }], 'statements-' + todayS() + '.xlsx');
}
function stSettings() {
  const s = SET();
  modal(`<div dir="ltr" style="text-align:left"><h2>⚙️ Statement text</h2>
   <label class="f">Top line (before the name)<input id="stt" dir="rtl" value="${esc(s.stmtTitle && s.stmtTitle !== 'לכבוד' ? s.stmtTitle : STMT_TOP_DEF)}"></label>
   <label class="f" style="margin-top:10px">Before the name (second line)<input id="stpre" dir="rtl" value="${esc(s.stmtPre != null ? s.stmtPre : STMT_PRE_DEF)}"></label>
   <label class="f" style="margin-top:10px">The letter<textarea id="stx" dir="rtl" rows="6">${esc(s.stmtText || STMT_TEXT_DEF)}</textarea></label>
   <label class="f" style="margin-top:10px">Call box on the statement (empty = none; **name** = dark; || = a small line between names)<textarea id="stbx" dir="rtl" rows="3">${esc(s.stmtBox != null ? s.stmtBox : STMT_BOX_DEF)}</textarea></label>
   <label style="display:flex;gap:8px;align-items:center;font-size:14px;margin-top:10px"><input type="checkbox" id="stlh" ${stLH() ? 'checked' : ''}> Print on the letterhead (also tuition statements)</label>
   <label class="f" style="margin-top:10px">⏰ Erev Rosh Chodesh reminder (to-do + SMS) for<select id="stwho">${TEAM.map(t => `<option ${t.name === stWho() ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
   <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="stSaveSet()">Save</button></div></div>`, 'narrow');
}
async function stSaveSet() { await emit('settings', 's', { stmtTitle: $('#stt').value.trim(), stmtPre: $('#stpre').value.trim(), stmtText: $('#stx').value.trim(), stmtLH: $('#stlh').checked, stmtBox: $('#stbx').value.trim(), stmtWho: ($('#stwho') || {}).value || '' }); closeM(); render(); toast('✓ Saved'); }

// ---------- ✉️ e-mail receipts (PDF attachment, sent by the Supabase function "email") ----------
const MAIL_SUBJ_DEF = 'קבלה – Yeshivas Maharit Satmar – {amount}';
const MAIL_BODY_DEF = 'לכבוד {name},\n\nא הארציגן יישר כח פאר אייער נדבה פון {amount} ({date}) לטובת ישיבתינו הק\'.\nבייגעלייגט איז די קבלה (receipt).\n\nבכבוד רב ובברכת התורה,\nהנהלת הישיבה\nYeshivas Maharit Satmar · P.O. Box 1367 · Monroe NY 10949 · 845.782.1380';
const emailOf = c => { const st = S.acct[c] || {}; if (st.email != null && st.email !== '') return st.email; const a = IDX.by.get(+c); return a && a.em && a.em[0] || ''; };
const rcEmailed = p => (S.rcpt[rcKey(p)] || {}).emailed;
let _libs = null;
function loadLibs() {   // html2canvas + jsPDF, only when the first e-mail is sent
  if (_libs) return _libs;
  const add = src => new Promise((ok, bad) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => bad(new Error('לאדן ' + src)); document.head.appendChild(s); });
  return (_libs = Promise.all([add('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'), add('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js')]).catch(e => { _libs = null; throw e; }));
}
// Render the same page that is printed into a one-page Letter PDF (Blob)
async function rcPdf(d) { return docPdf(rcDoc([d], (ui.rc || { bg: true }).bg !== false, false)); }
async function docPdf(html) {
  await loadLibs();
  const fr = document.createElement('iframe');
  fr.style.cssText = 'position:fixed;left:-10000px;top:0;width:8.5in;height:11in;border:0';
  document.body.appendChild(fr);
  try {
    fr.contentDocument.open(); fr.contentDocument.write(html.replace('background:#888', 'background:#fff')); fr.contentDocument.close();
    await new Promise(r => { const w = fr.contentWindow; if (w.document.readyState === 'complete') r(); else w.addEventListener('load', r); });
    if (fr.contentDocument.fonts) await fr.contentDocument.fonts.ready;
    await Promise.all([...fr.contentDocument.images].map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; })));
    const pg = fr.contentDocument.querySelector('.pg'); pg.style.margin = '0'; pg.style.boxShadow = 'none';
    const canvas = await window.html2canvas(pg, { scale: 1.7, useCORS: true, backgroundColor: '#ffffff', logging: false });
    const pdf = new window.jspdf.jsPDF({ unit: 'in', format: 'letter' });
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.75), 'JPEG', 0, 0, 8.5, 11);
    return pdf.output('blob');
  } finally { fr.parentNode.removeChild(fr); }
}
function mailFill(t, d) {
  return t.split('{name}').join(d.top || d.eng).split('{amount}').join('$' + rcMoney(d.amt)).split('{date}').join(rcDate(d.date) + ' · ' + HEB.fmtHeb(d.date));
}
// Send one e-mail through the Supabase function, with an optional attachment (Blob).
// The attachment is first uploaded to Storage (jls/receipts/*.bin, up to 3 tries) and the function gets only its path,
// because a large request body to the function does not get through from the owner's network.
async function mailSend(to, subject, html, blob, filename, tag, cc) {
  let pdfPath = '';
  if (blob) {
    pdfPath = 'receipts/' + String(tag || 'file').replace(/[^\w.-]/g, '_') + '-' + Date.now() + '.bin';
    let up;
    for (let k = 1; k <= 3; k++) {
      up = await sb.storage.from('jls').upload(pdfPath, blob, { contentType: 'application/octet-stream', upsert: true });
      if (!up.error) break;
      if (k < 3) await new Promise(r => setTimeout(r, 1500 * k));
    }
    if (up.error) throw new Error('ארויפלייגן דעם צוגעלייגטן פייל (3 מאל פרובירט): ' + up.error.message);
  }
  const payload = { to, cc: cc || '', subject, html, pdfPath, filename, asMe: !!SET().mailFromUser };
  // The function may have been created as "email" or "EMAIL" (names are case-sensitive): try the last one that worked first
  let fn = '', res;
  for (const name of [...new Set([localStorage.getItem('yg_mailfn') || 'EMAIL', 'EMAIL', 'email'])]) {
    res = await sb.functions.invoke(name, { body: payload });
    const st = res.error && res.error.context && res.error.context.status;
    if (!res.error || (st && st !== 404)) { fn = name; break; }
  }
  if (fn) try { localStorage.setItem('yg_mailfn', fn); } catch (e) { }
  const { data, error } = res;
  if (error) {
    let m = error.message || String(error), st = error.context && error.context.status;
    try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (e) { }
    if (st === 404 || /not found|FunctionsFetchError|Failed to send/i.test(m)) m = 'די פונקציע האט נישט געענטפערט: אדער זי איז נישט אויפגעשטעלט, אדער זי איז אראפגעפאלן (קוקט אין Supabase > Edge Functions > EMAIL > Logs) – ' + m;
    throw new Error((st ? '[' + st + '] ' : '') + m);
  }
  if (data && data.error) throw new Error(data.error);
}
const mailHtml = body => `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#222">${esc(body).replace(/\n/g, '<br>')}</div>`;
async function rcSendMail(p, to) {
  const d = rcData(p), s = SET();
  to = (to || emailOf(p[1])).trim();
  if (!to) throw new Error('קיין אימעיל ביי ' + (d.top || d.eng));
  const pdf = await rcPdf(d);
  await mailSend(to, mailFill(s.mailSubject || MAIL_SUBJ_DEF, d), mailHtml(mailFill(s.mailBody || MAIL_BODY_DEF, d)), pdf, 'Receipt-' + d.code + '-' + d.date + '.pdf', d.key);
  await emit('rcpt', rcKey(p), { emailed: todayS(), emailTo: to, by: me });
  await emit('hist', uid(), { code: p[1], text: '✉️ רעסיט געשיקט צו ' + to + ' – ' + money(d.amt) });
}
function rcMailOne(i) {
  const p = window._rcL[i]; if (!p) return;
  const d = rcData(p), to = emailOf(p[1]);
  modal(`<h2>✉️ שיק די רעסיט אין אימעיל</h2><p class="sub">${esc(d.top || d.eng)} · <b>$${rcMoney(d.amt)}</b> · ${fmtD(d.date)}</p>
   <label class="f">צו וועלכן אימעיל<input id="mto" type="email" style="direction:ltr" value="${esc(to)}" placeholder="name@example.com"></label>
   <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-top:8px"><input type="checkbox" id="msave" ${to ? '' : 'checked'}> Save this e-mail on the donor</label>
   <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost" onclick="closeM()">Back</button><button class="btn" id="msend" onclick="rcMailGo(${i})">✉️ Send</button></div>`, 'narrow');
}
async function rcMailGo(i) {
  const p = window._rcL[i], to = $('#mto').value.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(to)) { toast('⚠️ דער אימעיל איז נישט ריכטיג'); return; }
  $('#msend').disabled = true;
  try {
    if ($('#msave').checked && to !== emailOf(p[1])) await emit('acct', p[1], { email: to });
    busy('שיקט...'); await rcSendMail(p, to); busy(false); closeM(); render(); toast('✓ געשיקט צו ' + to);
  } catch (e) {
    busy(false);
    rcMailErr(e);
    modal(`<h2>⚠️ דער אימעיל איז נישט אוועקגעגאנגען</h2><p>דאס האט דער סערווער געענטפערט:</p>
     <pre id="merr" style="direction:ltr;text-align:left;background:#faf7f0;border:1px solid var(--line);border-radius:8px;padding:10px;white-space:pre-wrap;font-size:13px">${esc(e.message || String(e))}</pre>
     <div class="row" style="justify-content:flex-end"><button class="btn ghost sm" onclick="navigator.clipboard.writeText(document.getElementById('merr').textContent).then(()=>toast('✓ Copied'))">📋 Copy</button><button class="btn" onclick="closeM()">OK</button></div>`, 'narrow');
  }
}
async function rcMailSel() {
  const L = rcList().filter(rcIsSel).filter(p => emailOf(p[1])); if (!L.length) { toast('קיינער פון די אויסגעקליבענע האט נישט קיין אימעיל'); return; }
  if (!confirm('שיקן ' + L.length + ' רעסיטס אין אימעיל?')) return;
  let ok = 0; const bad = [];
  for (let k = 0; k < L.length; k++) {
    busy('שיקט ' + (k + 1) + ' פון ' + L.length + '...');
    try { await rcSendMail(L[k]); ok++; } catch (e) { rcMailErr(e); bad.push(acctName(L[k][1]) + ': ' + (e.message || e)); if (/provider|not set|not allowed|logged|function|fetch/i.test(e.message || '')) break; }
  }
  busy(false); render();
  if (bad.length) modal(`<h2>✉️ ${ok} געשיקט, ${bad.length} נישט</h2><div class="scroll" style="max-height:50vh;font-size:13px">${bad.map(esc).join('<br>')}</div><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" onclick="closeM()">OK</button></div>`, 'narrow');
  else toast('✓ ' + ok + ' רעסיטס געשיקט');
}
// Keep the last e-mail error on the page (and on this computer) until it is closed
function rcMailErr(e) { const t = new Date().toLocaleString() + '\n' + (e && e.message || String(e)); try { localStorage.setItem('yg_mailerr', t); } catch (x) { } }
function rcMailErrBox() {
  let t = ''; try { t = localStorage.getItem('yg_mailerr') || ''; } catch (x) { }
  return t ? `<div class="box" style="border-color:#e9c4c0;background:var(--redbg);margin-bottom:12px"><div class="row" style="margin:0"><b style="color:var(--red)">⚠️ דער לעצטער אימעיל טעות:</b><div class="spacer"></div>
    <button class="btn ghost sm" onclick="navigator.clipboard.writeText(document.getElementById('merrb').textContent).then(()=>toast('✓ Copied'))">📋 Copy</button><button class="btn ghost sm" onclick="try{localStorage.removeItem('yg_mailerr')}catch(e){};render()">✕</button></div>
    <pre id="merrb" style="direction:ltr;text-align:left;white-space:pre-wrap;font-size:13px;margin:6px 0 0">${esc(t)}</pre></div>` : '';
}
function mailSettingsHTML() {
  const s = SET();
  return `<h3>✉️ E-mail</h3><div class="grid2"><label class="f" style="grid-column:1/-1">Subject ({name}, {amount}, {date})<input id="msj" dir="auto" value="${esc(s.mailSubject || MAIL_SUBJ_DEF)}"></label>
   <label class="f" style="grid-column:1/-1">The e-mail text<textarea id="mbd" dir="auto" rows="6">${esc(s.mailBody || MAIL_BODY_DEF)}</textarea></label></div>`;
}

// ---------- ✉️ a plain e-mail to one donor (own subject and text, optional CC) ----------
function acctMail(code) {
  const a = IDX.by.get(+code); if (!a) return;
  const to = emailOf(code), d = window._am && window._am.code === +code ? window._am : {};
  modal(`<h2>✉️ אימעיל צו ${esc(a.h || a.n)}</h2>
   <div class="grid2"><label class="f" style="grid-column:1/-1">צו<input id="amt" type="email" style="direction:ltr" value="${esc(to)}" placeholder="name@example.com"></label>
   <label class="f" style="grid-column:1/-1">CC – נאך אימעילס (אפציאנאל), עטליכע מיט קאמעס<input id="amc" style="direction:ltr" value="${esc(d.cc || '')}"></label>
   <label class="f" style="grid-column:1/-1">סאבדזשעקט<input id="ams" dir="auto" value="${esc(d.subject || '')}"></label>
   <label class="f" style="grid-column:1/-1">דער בריוו<textarea id="amb" dir="auto" rows="9">${esc(d.body || ('לכבוד ' + (a.h || a.n) + ',\n\n'))}</textarea></label></div>
   <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-top:8px"><input type="checkbox" id="amsave" ${to ? '' : 'checked'}> Save this e-mail on the donor</label>
   <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" onclick="openAcct(${+code})">Back</button><button class="btn" id="amgo" onclick="acctMailGo(${+code})">✉️ Send</button></div>`, 'narrow');
  setTimeout(() => $(to ? '#ams' : '#amt').focus(), 50);
}
async function acctMailGo(code) {
  const to = $('#amt').value.trim().toLowerCase(), cc = $('#amc').value.trim(), subject = $('#ams').value.trim(), body = $('#amb').value;
  const okList = v => v.split(/[,;\s]+/).filter(Boolean).every(x => /^\S+@\S+\.\S+$/.test(x));
  if (!to || !okList(to)) { toast('⚠️ דער אימעיל איז נישט ריכטיג'); return; }
  if (cc && !okList(cc)) { toast('⚠️ א CC אימעיל איז נישט ריכטיג'); return; }
  if (!subject) { $('#ams').focus(); toast('⚠️ שרייבט א סאבדזשעקט'); return; }
  window._am = { code, cc, subject, body };   // kept if sending fails, so nothing is lost
  $('#amgo').disabled = true;
  try {
    if ($('#amsave').checked && to !== emailOf(code)) await emit('acct', code, { email: to });
    busy('שיקט...');
    await mailSend(to, subject, mailHtml(body), null, '', 'acct-' + code, cc);
    await emit('hist', uid(), { code, text: '✉️ אימעיל געשיקט צו ' + to + (cc ? ' (CC ' + cc + ')' : '') + ': ' + subject });
    window._am = null; busy(false); toast('✓ געשיקט צו ' + to); openAcct(code);
  } catch (e) { busy(false); $('#amgo').disabled = false; rcMailErr(e); toast('⚠️ ' + (e.message || e)); }
}
