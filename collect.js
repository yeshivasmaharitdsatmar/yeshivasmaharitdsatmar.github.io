// YG Fund – 📞 Collection ("קאלעקשען") for both areas + Calling mode. Loaded before app.js; functions only.
//   💵 fundraising: "פאנדרעיזינג קאלעקשען" – open pledges with no payment in a month, "every month" donors, donors due to be asked
//   🎓 tuition:     "שכר לימוד קאלעקשען"   – families that owe now
// Sub-lists (the sidebar turns into them): today = calls for today, cb = call back today, hold = on hold, all.
// Per-account state: event kind `col`, id `<area>|<code>`: {hold, holdNote, cb (date), cbNote, out (last outcome),
// outAt, outBy, pin (note everybody sees)}; every outcome also writes a `hist` note.
const COL_OUT_ALL = [['noans', '📵 קיין ענטפער'], ['msg', '💬 מעסעדזש געלאזט'], ['talk', '🗣️ גערעדט'], ['prom', '🤝 צוגעזאגט'], ['paid', '✅ באצאלט'], ['check', '🗓️ שעק דעיטעד'],
  ['plan', '📋 וויל א פלאן'], ['ref', '⛔ אפגעזאגט'], ['wrong', '☎️ פאלשער נאמבער'], ['ok', '✔️ מסודר'], ['note', '📝 נאר א נאטיץ']];
// owner (v1.62): "שעק דעיטעד" and "וויל א פלאן" are no longer offered; old marks still show their label
// owner (v2.14): "✔️ מסודר" = the call-back is settled – it clears the call-back date, so the account leaves "היינט צוריק קאלן"
const COL_OUT = COL_OUT_ALL.filter(x => x[0] !== 'check' && x[0] !== 'plan' && x[0] !== 'wrong');   // v2.57 (owner): no "פאלשער נאמבער"
const COL_TABS = [['today', '📞 קאלן היינט'], ['ask', '📋 היינט צו בעטן'], ['pl', '💳 פלעדזשעס'], ['cb', '🔁 היינט צוריק קאלן'], ['hold', '⏸ ON HOLD'], ['all', '📚 אלע אקאונטס'], ['every', '👥 אלע אקאונטס'], ['ign', '🚫 Ignored'], ['con', '✅ היינט געקאנטאקט']];
// v1.30: "every" (fund) = every JLS account, so a 🔎 filter can find people who never gave to YG (the other fund lists hold
// only YG donors and pledges); "ign" = accounts put on 🚫 Ignore (col.ign): never in a call list or Calling mode, but still
// in the "all" lists.
// fundraising only: "היינט צו בעטן" and "פלעדזשעס" (the old separate pages moved in here, owner 2026-11-16) and "all" is
// called "ישיבה נדבנים"; in tuition "call back" is called "אפגעשטופט" (owner)
// v2.56 (owner): in fundraising "היינט צו בעטן" and "היינט צוריק קאלן" are no longer lists of their own – they are part
// of "קאלן היינט" (each row says why: 💳 / 📋 / 🔁, chips on top show one kind: ui.colWhy)
const colTabs = () => COL_TABS.filter(([k]) => colArea() === 'fund' ? k !== 'ask' && k !== 'cb' : (k !== 'ask' && k !== 'pl' && k !== 'every'))
  .map(([k, l]) => [k, k === 'cb' && colArea() === 'tu' ? '🔁 אפגעשטופט' : k === 'all' && colArea() === 'fund' ? '📚 ישיבה נדבנים' : l]);
const COL_GAP = 7;   // a family/donor reached in the last 7 days does not come back on "today" (unless a call-back is set)
const colArea = () => AREA === 'tu' ? 'tu' : 'fund';
const colKey = c => colArea() + '|' + c;
const colSt = c => (S.col || {})[colKey(c)] || {};
const colTitle = () => colArea() === 'tu' ? 'Tuition Collections' : 'Collections';

// All rows of this area: {code, amt (what to ask now), bal, sub (small text), f (tuition family)}
function colAll() {
  const out = [];
  if (colArea() === 'tu') {
    if (!TU || TU.missing) return out;
    tuCalc().L.forEach(f => { if ((f.cur || f.bal > 0.5) && tuInScope(f)) out.push({ code: f.code, amt: f.due, bal: f.bal, f, last: f.last }); });   // this year's parents by default (ui.tuScope)
  } else {
    const seen = new Set();
    IDX.pl.forEach((g, c) => { if (g.open > 0.009 && IDX.by.has(c)) { seen.add(c); out.push({ code: c, amt: g.dueNow, bal: g.open, last: (IDX.yg.get(c) || {}).last || '' }); } });
    IDX.yg.forEach((g, c) => { if (!seen.has(c) && IDX.by.has(c)) { seen.add(c); out.push({ code: c, amt: 0, bal: 0, last: g.last }); } });
    // set to "ask again: every month" but never gave to YG – they belong on the lists too (v1.38)
    Object.entries(S.acct).forEach(([c, a]) => { c = +c; if (a && a.freq === 'm1' && !seen.has(c) && IDX.by.has(c)) out.push({ code: c, amt: 0, bal: 0, last: '' }); });
  }
  return out;
}
// every JLS account (fund), as collection rows – only built when that list is opened
function colEvery() {
  if (window._colEv && window._colEv.jd === JD) return window._colEv.rows;
  const rows = JD.accounts.filter(a => !a.x).map(a => { const g = IDX.yg.get(a.c) || {}, p = IDX.pl.get(a.c) || {}; return { code: a.c, amt: p.dueNow || 0, bal: p.open || 0, last: g.last || '' }; });
  rows.sort((a, b) => ((IDX.yg.get(b.code) || {}).total || 0) - ((IDX.yg.get(a.code) || {}).total || 0) || ((IDX.by.get(a.code) || {})._k || '').localeCompare((IDX.by.get(b.code) || {})._k || '', 'he'));
  window._colEv = { jd: JD, rows }; return rows;
}
const colTabRows = (tab, L) => tab === 'con' ? conRows() : tab === 'every' ? colEvery().map(r => Object.assign(r, { s: colSt(r.code), done: (colSt(r.code).outAt || '').slice(0, 10) === todayS() }))
  : tab === 'today' && colArea() === 'fund' && ui.colWhy ? ((L || colLists()).today || []).filter(r => (r.why || []).includes(ui.colWhy)) : (L || colLists())[tab] || [];
// v2.56: why a fund account is on "קאלן היינט" – pl = open pledge / every month, ask = ask again, cb = call back today
const COL_WHY = [['pl', '💳 Pledge'], ['ask', '📋 Ask'], ['cb', '🔁 Call back']];
const colOldTab = tab => colArea() === 'fund' && (tab === 'ask' || tab === 'cb') ? (ui.colWhy = tab, 'today') : tab;
function colWhyChips(after) {
  const T = colLists().today, n = k => T.filter(r => (r.why || []).includes(k) && !r.done).length;
  return `<span class="chips">${[['', 'All']].concat(COL_WHY).map(([k, l]) => `<button class="chip ${(ui.colWhy || '') === k ? 'on' : ''}" onclick="ui.colWhy='${k}';${after}">${l}${k ? ' (' + n(k) + ')' : ''}</button>`).join('')}</span>`;
}
const colWhyTags = r => colArea() === 'fund' && r.why ? r.why.map(k => ` <span class="tag ${k === 'cb' ? 'orange' : k === 'ask' ? 'ask' : 'custom'}">${(COL_WHY.find(x => x[0] === k) || [])[1]}</span>`).join('') : '';
function colLists() {
  const t = todayS(), all = colAll(), gap = addDays(t, -COL_GAP), monthAgo = addMonths(t, -1);
  const askToday = colArea() === 'fund' ? new Set(todayItems('all').filter(x => x.kind === 'ask').map(x => x.code)) : new Set();
  const L = { all, today: [], cb: [], hold: [], ask: [], pl: [], ign: [] };
  all.forEach(r => {
    const s = colSt(r.code), outD = (s.outAt || '').slice(0, 10);
    r.done = outD === t; r.s = s;
    if (s.ign) { L.ign.push(r); return; }   // 🚫 ignored: only in "all" and "ignored"
    if (s.hold) { L.hold.push(r); return; }
    if (askToday.has(r.code)) L.ask.push(r);
    if (colArea() === 'fund' && r.bal > 0.009 && !plHidden(r.code)) L.pl.push(Object.assign({}, r, { amt: r.bal, due: r.amt }));   // all open pledges, every year
    if (s.cb && s.cb <= t) L.cb.push(r);
    // fund (owner, v1.38): everybody with an open pledge (not already paid by credit card / held check) who never paid,
    // or whose last YG payment is more than a month ago; also everybody set to "every month" with no payment in a month;
    // and, as before, donors due to be asked again
    // v2.57 (owner): "✅ באצאלט" in Calling mode counts like a payment that day (col.paidAt), so the account is not
    // called again until it is due again (fund: a month later / next ask; tuition: until a JLS import after the mark)
    const paidD = (s.paidAt || '').slice(0, 10), lastE = paidD > (r.last || '') ? paidD : r.last;
    const stale = !lastE || lastE < monthAgo;
    if (colArea() === 'tu' && s.paidAt && !(JD && JD.importedAt > s.paidAt) && paidD >= monthAgo && !(s.cb && s.cb <= t)) return;
    const plNeed = colArea() === 'fund' && r.bal > 0.009 && !plHidden(r.code) && stale;
    const cbDue = colArea() === 'fund' && s.cb && s.cb <= t;   // v2.56: fund call-backs are part of "קאלן היינט"
    r.why = colArea() === 'fund' ? [plNeed || (stale && ask(r.code).freq === 'm1') ? 'pl' : '', askToday.has(r.code) ? 'ask' : '', cbDue ? 'cb' : ''].filter(Boolean) : null;
    const need = colArea() === 'tu' ? r.amt > 0.5 : r.why.length > 0;
    if (!need || (s.cb && s.cb > t)) return;
    if (outD && outD >= gap && !r.done && !cbDue) return;
    L.today.push(plNeed && !(r.amt > 0.009) ? Object.assign({}, r, { amt: r.bal }) : r);
  });
  const srt = (a, b) => (a.done - b.done) || b.amt - a.amt;
  L.today.sort(srt); L.cb.sort((a, b) => (a.done - b.done) || (a.s.cb || '').localeCompare(b.s.cb || ''));
  L.hold.sort((a, b) => b.bal - a.bal);
  L.ask.sort((a, b) => (a.done - b.done) || ((IDX.yg.get(b.code) || {}).total || 0) - ((IDX.yg.get(a.code) || {}).total || 0));
  const ps = ui.plSort || 'amt', nextDue = c => { const g = IDX.pl.get(c); return g ? g.list.filter(x => !x[9] && x[5] > 0.009).map(x => x[2] || '9').sort()[0] || '9' : '9'; };
  L.pl.sort(ps === 'due' ? (a, b) => nextDue(a.code).localeCompare(nextDue(b.code)) : ps === 'abc' ? (a, b) => ((IDX.by.get(a.code) || {})._k || '').localeCompare((IDX.by.get(b.code) || {})._k || '', 'he') : (a, b) => b.amt - a.amt);
  all.sort((a, b) => ((IDX.by.get(a.code) || {})._k || '').localeCompare((IDX.by.get(b.code) || {})._k || '', 'he'));
  return L;
}
function colReady() {
  if (colArea() === 'tu') return tuReady(view);
  return true;
}

// ---------- sidebar while in the collection ----------
// the sidebar is in English (v2.71, owner); the lists themselves keep their Yiddish names
const COL_EN = (k, l) => ({ today: 'Call Today', pl: 'Pledges', cb: 'Postponed', hold: 'On Hold', all: colArea() === 'fund' ? 'Yeshiva Donors' : 'All Parents', every: 'All Accounts', ign: 'Ignored', con: 'Contacted Today' })[k] || l;
function colNav() {
  const nav = $('#nav'); let box = $('#colnav');
  if (!box) { box = document.createElement('div'); box.id = 'colnav'; nav.appendChild(box); }
  const inCol = view === 'col' || view === 'calling';
  const inFund = AREA === 'fund' && (view === 'fund' || view === 'exp');   // fundraising accounts: own sub-menu too (owner, v1.91)
  nav.classList.toggle('incol', inCol || inFund);
  if (inFund) {
    box.innerHTML = `<button data-v="home" class="colback">← Main menu</button>
     <div class="navsec">Fundraising Accounts</div>
     <button data-v="fund" class="${view === 'fund' ? 'on' : ''}">Fundraiser Pay</button>
     <button data-v="exp" class="${view === 'exp' ? 'on' : ''}">Dinner Expenses</button>`;
    return;
  }
  if (!inCol) { box.innerHTML = ''; return; }
  let n = {}; try { const L = colLists(); colTabs().forEach(([k]) => { n[k] = k === 'con' ? conToday().length : k === 'every' ? JD.accounts.filter(a => !a.x).length.toLocaleString() : k === 'today' || k === 'cb' || k === 'ask' ? L[k].filter(r => !r.done).length : L[k].length; }); } catch (e) { }
  const tab = ui.colTab || 'today';
  box.innerHTML = `<button data-v="${colArea() === 'tu' ? 'thome' : 'home'}" class="colback">← Main menu</button>
   <div class="navsec">${colArea() === 'tu' ? 'Tuition Collections' : 'Collections'}</div>
   ${colTabs().map(([k, l]) => `<button data-v="col" data-t="${k}" class="${view === 'col' && tab === k ? 'on' : ''}">${COL_EN(k, l)} <span class="cnt ${k === 'cb' ? 'orange' : k === 'hold' ? 'purple' : k === 'con' ? 'green' : 'blue'}">${n[k] != null ? n[k] : ''}</span></button>`).join('')}
   <button data-v="calling" class="${view === 'calling' ? 'on' : ''}" style="margin-top:10px">Calling Mode</button>`;
}

// Accounts whose pledge is already being paid off (owner, v1.25): an active credit-card plan (JD.ccplans: no end date
// or ending today or later) or a held check (a YG payment whose check date is still ahead, payment [10]).
// They do not show in the pledge lists unless "💳 Also with credit card / held checks" is on (ui.plCovered).
function plCovered() {
  if (window._plCov && window._plCov.jd === JD && window._plCov.d === todayS()) return window._plCov.s;
  const t = todayS(), s = new Set(), dd = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
  // YG credit-card payments per account, newest first
  const cc = new Map();
  JD.payments.forEach(p => { if (!p[9] && p[2] && p[3] > 0 && /credit/i.test(p[4] || '')) { const k = +p[1]; if (!cc.has(k)) cc.set(k, []); cc.get(k).push(p); } });
  cc.forEach(L => L.sort((a, b) => b[2].localeCompare(a[2])));
  // v2.30 (owner, audit of all open pledges): a JLS plan counts only when it is really charging –
  //  · a plan with no start and no end date (JLS leaves many such rows: #14501) counts only when a YG card payment of
  //    exactly its amount came in within the last 45 days (new plans entered without dates, e.g. dinner 2026);
  //  · a dated plan that has not ended counts when it started within the last 45 days (or starts later), or when a YG
  //    card payment came in within the last 60 days (#11784: plan "until 2027" but nothing charged since 2025).
  (JD.ccplans || []).forEach(p => {
    const k = +p[0], L = cc.get(k) || [];
    if (p[3] && p[3] < t) return;
    if (!p[2] && !p[3]) { if (L.some(x => dd(x[2], t) <= 45 && Math.abs(x[3] - p[4]) < 0.01)) s.add(k); return; }
    if ((p[2] && dd(p[2], t) <= 45) || (L[0] && dd(L[0][2], t) <= 60)) s.add(k);
  });
  JD.payments.forEach(p => { if (p[10] && p[10] > t) s.add(+p[1]); });
  // v2.27 (owner, #8430: $300 a month charged automatically, but no YG MCCInfo plan in the extract): the newest YG card
  // payment within 45 days and an earlier one of the same amount 25–70 days before it (v2.30: a missed month is fine) = a running schedule
  cc.forEach((L, k) => { const x = L[0]; if (!x || dd(x[2], t) > 45) return;
    if (L.slice(1, 6).some(y => Math.abs(x[3] - y[3]) < 0.01 && dd(y[2], x[2]) >= 25 && dd(y[2], x[2]) <= 70)) s.add(k); });
  window._plCov = { jd: JD, d: t, s }; return s;
}
const plHidden = c => !ui.plCovered && plCovered().has(+c);
// ---------- 💳 pledges tab: this month / a campaign / sort ----------
function colPlChips() {
  const f = fltOf('col-pl'), YC = typeof ygCamps === 'function' ? ygCamps() : new Set(), used = new Map();
  IDX.pl.forEach(g => g.list.forEach(c => { if (!c[9] && c[5] > 0.009 && c[6]) used.set(+c[6], (used.get(+c[6]) || 0) + 1); }));
  const camps = [...used.keys()].filter(n => !YC.size || YC.has(n)).sort((a, b) => b - a);
  const setF = js => `ui.flt=ui.flt||{};ui.flt['col-pl']=Object.assign({},ui.flt['col-pl']||{});${js};fltPersist('col-pl',ui.flt['col-pl']);vCol()`;
  return `<span class="scope"><button class="chip ${!f.plMonth ? 'on' : ''}" onclick="${setF("delete ui.flt['col-pl'].plMonth")}">All years</button><button class="chip ${f.plMonth ? 'on' : ''}" onclick="${setF("ui.flt['col-pl'].plMonth=true")}">📅 This month</button></span>
   <select class="mini" onchange="${setF("if(this.value)ui.flt['col-pl'].plCamp=this.value;else delete ui.flt['col-pl'].plCamp")}"><option value="">💳 All campaigns</option>${camps.map(n => `<option value="${n}" ${+f.plCamp === n ? 'selected' : ''}>#${n} ${esc((JD.campaigns || {})[n] || '')} (${used.get(n)})</option>`).join('')}</select>
   <label style="font-size:13px;display:flex;gap:5px;align-items:center"><input type="checkbox" ${ui.plCovered ? 'checked' : ''} onchange="ui.plCovered=this.checked;vCol()"> 💳 Also with credit card / held checks (${plCovered().size})</label>
   <select class="mini" onchange="ui.plSort=this.value;vCol()"><option value="amt">Sort: amount</option><option value="due" ${ui.plSort === 'due' ? 'selected' : ''}>Sort: due date</option><option value="abc" ${ui.plSort === 'abc' ? 'selected' : ''}>Sort: א-ב</option></select>`;
}
function colPlLine(code) {
  const g = IDX.pl.get(+code); if (!g) return '';
  const L = g.list.filter(c => !c[9] && c[5] > 0.009).sort((a, b) => (a[2] || '').localeCompare(b[2] || ''));
  if (!L.length) return '';
  return `<div class="cr2">💳 ${L.slice(0, 3).map(c => `${esc((JD.campaigns || {})[c[6]] || c[7] || 'פלעדזש')} <b>${money(c[5])}</b>${c[2] ? ' · ' + fmtD(c[2]) : ''}`).join(' &nbsp;|&nbsp; ')}${L.length > 3 ? ' …' : ''}</div>`;
}

// ---------- the list ----------
function colLastNote(code) { let h = null; Object.values(S.hist).forEach(x => { if (+x.code === +code && histOk(x) && (!h || (x.at || '') > (h.at || ''))) h = x; }); return h; }
function vCol() {
  if (!colReady()) return;
  const tab = ui.colTab = colOldTab(ui.colTab || 'today'), L = colLists(), t = todayS();
  const qs = (ui.colQ || '').trim().toLowerCase(), QV = qVars(qs);
  const needFlt = false;   // v1.48 (owner): "אלע אקאונטס" lists every account right away (150 at a time); only Calling mode on it still needs a 🔎 filter
  let R = needFlt ? [] : fltRows('col-' + tab, colTabRows(tab, L), r => r.code);
  const qHitR = r => { const a = IDX.by.get(r.code) || {}; return qHit(QV, (a._s || '') + ' ' + (r.f ? r.f.kids.map(k => k.slice(2, 6).join(' ')).join(' ') : '')) || ('#' + r.code) === qs; };
  if (qs) R = R.filter(qHitR);
  window._colR = R;
  // the tiles on top count with this list's 🔎 filter and search too (owner, v1.41)
  const fk = 'col-' + tab, fOn = fltActive(fk), narrowed = fOn || !!qs;
  const keep = r => (!fOn || fltMatch(fltOf(fk), r.code)) && (!qs || qHitR(r));
  const T = narrowed ? { all: L.all.filter(keep), today: L.today.filter(keep), cb: L.cb.filter(keep), hold: L.hold.filter(keep) } : L;
  const out = T.all.reduce((s, r) => s + (r.amt > 0 ? r.amt : 0), 0), done = T.today.filter(r => r.done).length;
  ui.colN = ui.colN || 150;
  $('#main').innerHTML = `<div class="row"><div><h2>${esc(colTitle())}</h2><p class="sub">${esc(COL_EN(tab, ''))} · ${R.length.toLocaleString()} accounts</p></div><div class="spacer"></div>
     ${tab !== 'all' && tab !== 'con' ? `<button class="btn gold" onclick="colStart('${tab}')">▶ Calling mode</button>` : ''}${colArea() === 'fund' ? `<select class="mini" onchange="if(this.value)colStart(this.value)"><option value="">▶ Calling mode from a report…</option>${colSources().filter(([k]) => k.startsWith('jr:')).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select>` : ''}</div>
   <div class="tiles">
    ${colArea() === 'tu' ? `<div class="tile t7"><i>💰</i><h3>Owes now</h3><b class="bal">${money(out)}</b><span>${T.all.filter(r => r.amt > 0.5).length} accounts${narrowed ? ' · 🔎' : ''}</span></div>` : ''}
    <div class="tile t1" onclick="ui.colTab='today';go('col')"><i>📞</i><h3>Call today</h3><b>${T.today.length - done}</b><span>${done} of ${T.today.length} done${narrowed ? ' · 🔎' : ''}</span></div>
    <div class="tile t5" onclick="${colArea() === 'fund' ? "ui.colTab='today';ui.colWhy='cb'" : "ui.colTab='cb'"};go('col')"><i>🔁</i><h3>${colArea() === 'tu' ? 'Postponed' : 'Call back today'}</h3><b>${T.cb.filter(r => !r.done).length}</b><span>${narrowed ? '🔎' : '&nbsp;'}</span></div>
    <div class="tile t4" onclick="ui.colTab='hold';go('col')"><i>⏸</i><h3>On hold</h3><b>${T.hold.length}</b><span>${narrowed ? '🔎' : '&nbsp;'}</span></div>
    <div class="tile t2" onclick="ui.colTab='con';go('col')"><i>✅</i><h3>Contacted today</h3><b>${conToday(conWho()).length}</b><span>${esc(conWho())}</span></div>
   </div>
   <div class="row" style="margin:8px 0;flex-wrap:wrap;gap:8px">${tab === 'con' ? conWhoSel() + conRangeBar() : ''}${colArea() === 'tu' ? tuScopeChips('ui.cm=null;render()') : ''}${fltBar('col-' + tab, 'vCol()')}${tab === 'pl' ? colPlChips() : ''}${tab === 'today' && colArea() === 'fund' ? colWhyChips('vCol()') : ''}<input id="colq" placeholder="🔍 Search: name, phone, address, #code" value="${esc(ui.colQ || '')}" style="max-width:280px" oninput="ui.colQ=this.value;clearTimeout(window._colT);window._colT=setTimeout(()=>{vCol();const e=$('#colq');e.focus();e.setSelectionRange(e.value.length,e.value.length)},300)"></div>
   ${(bulkList('col-' + tab, R.map(r => r.code)), bulkBar('col-' + tab))}
   <div class="collist">${R.slice(0, ui.colN).map((r, i) => colRow(r, i, tab)).join('') || (needFlt ? `<div class="empty">👥 דא זענען אלע ${JD.accounts.length.toLocaleString()} אקאונטס פון JLS (אויך די וואס האבן קיינמאל נישט געגעבן צו YG).<br>דריקט <b>🔎 פילטער</b> אויבן, למשל UDF4 = 1,2,3 און נאך נישט געגעבן צו דעם דינער.</div>` : (tab === 'con' ? `<div class="empty">${conRange()[1] === todayS() && conRange()[0] === todayS() ? 'היינט נאך קיינעם נישט געקאנטאקט' : 'קיינעם נישט געקאנטאקט אין די טעג'}</div>` : '<div class="empty">🎉 גארנישט דא</div>'))}</div>
   ${R.length > ui.colN ? `<div class="more"><button class="btn ghost" onclick="ui.colN+=300;vCol()">Show more (${(R.length - ui.colN).toLocaleString()})</button></div>` : ''}`;
  if (tab === 'con') {   // v2.19: the from / to date boxes
    initDateFields($('#main'));
    const fi = $('#conf'), ti = $('#cont');
    if (fi) fi.onchange = () => { const v = fi.value || todayS(); conSet(v, ui.conT && ui.conT >= v ? ui.conT : v); };
    if (ti) ti.onchange = () => { const v = ti.value || todayS(); conSet(ui.conF && ui.conF <= v ? ui.conF : v, v); };
  }
}
const colWho = c => { const st = S.acct[c] || {}, w = colArea() === 'tu' ? [st.tuWho].filter(Boolean) : acctWhos(st); return w.length ? ' ' + w.map(userChip).join(' ') : ''; };
function colRow(r, i, tab) {
  const s = r.s || colSt(r.code), h = colLastNote(r.code), o = COL_OUT_ALL.find(x => x[0] === s.out);
  const col = r.f && r.f.st ? ({ ok: '#2e9d5b', fix: '#e0a400', ign: '#d2452f' })[r.f.st.k] || '#c9c2b2' : (r.amt > 0.5 ? '#d2452f' : '#c9c2b2');
  // v2.72: three columns in every row – who (name, English name + number, address) · what (pledges, last note) · how much + buttons
  const tags = `${tab === 'today' ? colWhyTags(r) : ''}${r.f ? tuStChip(r.f) : ''}${s.hold ? ' <span class="tag purple">On hold</span>' : ''}${s.ign ? ' <span class="tag gray">Ignored</span>' : ''}${s.cb ? ` <span class="tag orange">Call back ${fmtD(s.cb)}</span>` : ''}${colWho(r.code)}${r.done ? ' <span class="tag ok">✓ Today</span>' : ''}`;
  const a = IDX.by.get(+r.code) || {};
  return `<div class="colrow${r.done ? ' done' : ''}" style="--rc:${col}">
   ${selBox('col-' + tab, r.code)}
   <div class="crw"><a class="name" onclick="${r.f || AREA === 'tu' ? `tuOpen(${r.code})` : `openAcct(${r.code})`}"><b>${esc(a.h || a.n || '#' + r.code)}</b></a> <span class="cren">${esc(a.h && a.n ? a.n : '')} <small class="acode">#${r.code}</small></span>
    ${whoLine(r.code)}</div>
   <div class="crm">${tags.trim() ? `<div class="crt">${tags}</div>` : ''}
    ${tab === 'con' && r.con ? conLine(r.con) : ''}${tab === 'pl' || tab === 'today' ? colPlLine(r.code) : ''}${h ? `<div class="cr2">💬 "${esc(h.text.length > 80 ? h.text.slice(0, 80) + '…' : h.text)}" · ${fmtD((h.at || '').slice(0, 10))} · ${userChip(h.by || '')}${o ? ` · <b>${o[1]}</b>` : ''}</div>` : o ? `<div class="cr2"><b>${o[1]}</b></div>` : ''}</div>
   <div class="cr3"><b class="${r.amt > 0.5 ? 'bal' : ''}">${r.amt < -0.005 ? `<span class="credit">Credit ${money(-r.amt)}</span>` : money(r.amt)}</b>${r.bal > r.amt + 0.5 ? `<small class="dim">${money(r.bal)} balance</small>` : ''}</div>
   <div class="cra">${(tab === 'cb' || tab === 'today') && s.cb && s.cb <= todayS() && !r.done ? `<button class="btn ghost sm" title="Settled – takes it off the call-back list" onclick="colSettle(${r.code})">✔️ מסודר</button>` : ''}<button class="nbtn" title="Note" onclick="noteForm(${r.code})">📝</button>${tab !== 'all' && tab !== 'con' ? `<button class="nbtn" title="Call: Calling mode, starting with this account" onclick="colStartAt('${tab}',${r.code})">📞</button>` : ''}</div></div>`;
}

// ---------- ✅ "היינט געקאנטאקט" (owner, v2.18) ----------
// Per team member: every account they were in touch with today (local day) in this area – any app note they wrote
// (call outcome, note, e-mail, SMS, statement, receipt…) and every 📞 click-to-call from the app (event kind `dial`,
// {code, area, who, at}). Reminders / postpones are not contact. Admins can look at any member (ui.conWho).
const CON_SKIP = /^(⏰ רימיינדער|אפגעשטופט אויף|🚫 אנגעצייכנט|📄|✉️ רעסיט)/;   // v2.32 (owner): statements and receipts are not contact
const conDay = at => at ? iso(new Date(at)) : '';
const conWho = () => (isAdmin() && ui.conWho) || me;
// v2.19 (owner): look back too – ui.conF … ui.conT (yyyy-mm-dd, local days); default = today
const conRange = () => { const t = todayS(); let f = ui.conF || t, e = ui.conT || f; if (e < f) [f, e] = [e, f]; if (e > t) e = t; return [f, e]; };
function conToday(who, from, to) {
  who = who || me;
  const t = todayS(), f0 = from || t, t0 = to || f0, area = colArea(), M = new Map();
  const inR = at => { const d = conDay(at); return d && d >= f0 && d <= t0; };
  const add = (code, at, what) => { code = +code; if (!code) return; let r = M.get(code); if (!r) M.set(code, r = { code, at: at || '', list: [] }); if ((at || '') > r.at) r.at = at; r.list.push({ at: at || '', what }); };
  Object.values(S.hist).forEach(h => { if (!h || !h.code || h.del || h.by !== who || !inR(h.at) || CON_SKIP.test(String(h.text || '')) || (histArea(h) || 'fund') !== area) return; add(h.code, h.at, h.text || ''); });
  Object.values(S.dial || {}).forEach(d => { if (d && d.who === who && inR(d.at) && (d.area || 'fund') === area) add(d.code, d.at, '📞 געקאלט פון דער אפ'); });
  return [...M.values()].sort((a, b) => b.at.localeCompare(a.at));
}
function conSet(f, t) { ui.conF = f; ui.conT = t || f; vCol(); }
function conRangeBar() {
  const t = todayS(), [f, e] = conRange(), one = f === e;
  const chip = (lab, a, b) => `<button class="chip ${f === a && e === b ? 'on' : ''}" onclick="conSet('${a}','${b}')">${lab}</button>`;
  return `<span class="scope">${chip('Today', t, t)}${chip('Yesterday', addDays(t, -1), addDays(t, -1))}${chip('Last week', addDays(t, -6), t)}${chip('Last month', addDays(t, -29), t)}</span>
   ${one ? `<button class="btn ghost sm" title="א טאג צוריק" onclick="conSet('${addDays(f, -1)}')">◀</button>` : ''}
   <span style="font-size:13px">From</span> ${dateField('conf', f)} <span style="font-size:13px">Until</span> ${dateField('cont', e)}
   ${one && f < t ? `<button class="btn ghost sm" title="א טאג פאראויס" onclick="conSet('${addDays(f, 1)}')">▶</button>` : ''}`;
}
function conRows() {
  const [f, e] = conRange();
  return conToday(conWho(), f, e).map(c => {
    const p = colArea() === 'fund' ? IDX.pl.get(c.code) || {} : {}, f = colArea() === 'tu' && TU && !TU.missing ? (tuCalc().L.find(x => x.code === c.code) || null) : null;
    return { code: c.code, amt: f ? f.due : p.dueNow || 0, bal: f ? f.bal : p.open || 0, f, s: colSt(c.code), done: false, con: c };
  });
}
const conTime = at => { try { return new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
function conLine(c) {
  const L = c.list.slice().sort((a, b) => a.at.localeCompare(b.at)), [f, e] = conRange(), many = f !== e;
  return `<div class="cr2">✅ ${L.map(x => `<span class="dim">${many ? fmtD(conDay(x.at)) + ' ' : ''}${conTime(x.at)}</span> ${esc(x.what.length > 60 ? x.what.slice(0, 60) + '…' : x.what)}`).join(' &nbsp;|&nbsp; ')}</div>`;
}
function conWhoSel() {
  const [f, e] = conRange();
  if (!isAdmin()) return `<span class="sub">✅ ${esc(me)} – ${conToday(me, f, e).length}</span>`;
  const names = [...new Set([me, ...TEAM.map(t => t.name).filter(Boolean)])];
  return `<select class="mini" onchange="ui.conWho=this.value;vCol();colNav()">${names.map(n => `<option value="${esc(n)}" ${n === conWho() ? 'selected' : ''}>✅ ${esc(n)} (${conToday(n, f, e).length})</option>`).join('')}</select>`;
}

// ---------- ▶ Calling mode ----------
// Which list to call (v1.23): the collection lists, and in fundraising also every report ("רופארטס", e.g.
// "דינער מהרי"ט 2026 נאך נישט געגעבן"): src 'jr:<report id>'.
function colSources() {
  const L = colTabs().filter(([k]) => k !== 'all' && k !== 'con').map(([k, l]) => [k, COL_EN(k, l)]);
  if (colArea() === 'fund' && JD && JD.udf && JD.camphits && typeof jrDefs === 'function') jrDefs().forEach(d => L.push(['jr:' + d.id, d.name]));
  return L;
}
const colSrcName = k => k === 'sel' ? '☑ Selected' : ((colSources().find(x => x[0] === k) || colTabs().map(([k, l]) => [k, COL_EN(k, l)]).find(x => x[0] === k) || [])[1] || '');
function colSrcSel(cur) {
  return `<select class="mini srcsel" onchange="colStart(this.value)" title="וועמען קאלן">${cur === 'sel' ? '<option value="sel" selected>☑ Selected</option>' : ''}${colSources().map(([k, l]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
}
// The people of one list for Calling mode, always with that list's (kept) 🔎 filter (v1.28.2)
// Calling mode has its OWN 🔎 filter per list ('cm-<list>'), separate from the list pages ('col-<tab>', 'jr') –
// owner (v1.31): a filter made (and kept) in Calling mode must not change "קאלן היינט" itself, and the other way round.
const cmFltKey = tab => 'cm-' + tab;
// Calling mode list in A-B order by last name, then first name (owner, v2.07). Titles (words with ' or ", like
// ר' / הרה"ח / הרב) are skipped so the first name decides; English-only names come after the Hebrew ones.
function cmKey(c) {
  const a = IDX.by.get(+c); if (!a) return '2';
  const lh = a.lh || (a.h ? a.h.trim().split(/\s+/).pop() : '');
  if (!lh) return '1' + (a.ln || a.n || '').toLowerCase() + ' ' + (a.n || '').toLowerCase();
  const w = String(a.h || '').trim().split(/\s+/).filter(x => x && !/['"׳״]/.test(x) && !/^(הרב|הרה|הר|ר|מו|מוה)$/.test(x));
  const i = w.lastIndexOf(lh); if (i >= 0) w.splice(i, 1);
  return '0' + lh + '\u0001' + w.join(' ');
}
const cmSort = C => { const K = new Map(C.map(c => [c, cmKey(c)])); return C.slice().sort((x, y) => K.get(x).localeCompare(K.get(y), 'he') || x - y); };
function colCm(tab) {
  tab = colOldTab(tab);
  const t = todayS();
  if (String(tab).startsWith('jr:')) {   // a report: everybody on it, those reached today at the end
    const d = jrDefs().find(x => 'jr:' + x.id === tab); if (!d) return null;
    const C = cmSort(fltCodes(cmFltKey(tab), jrRun(d).map(a => a.c)).filter(c => !colSt(c).ign)), done = c => (colSt(c).outAt || '').slice(0, 10) === t;
    return { tab, codes: C.filter(c => !done(c)).concat(C.filter(done)), i: 0 };
  }
  if (tab === 'every' && !fltActive(cmFltKey(tab))) { toast('🔎 שטעלט ערשט א פילטער – עס זענען ' + JD.accounts.length.toLocaleString() + ' אקאונטס'); return { tab, codes: [], i: 0 }; }
  const L = fltRows(cmFltKey(tab), colTabRows(tab), r => r.code).filter(r => tab === 'ign' || !(r.s || colSt(r.code)).ign);
  const codes = cmSort(L.map(r => r.code)), dn = new Set(L.filter(r => r.done).map(r => r.code));
  return { tab, codes, i: Math.max(0, codes.findIndex(c => !dn.has(c))) };
}
// v2.10 (owner): a UDF / campaign filter on a call list (not "אלע אקאונטס" or a report) only narrows that list –
// people with the JLS flag who are not on it were missing. Warn and offer the same filter on every account.
function cmWideHint(tab) {
  if (colArea() !== 'fund' || tab === 'every' || tab === 'sel' || String(tab).startsWith('jr:')) return '';
  const f = fltOf(cmFltKey(tab)); if (!(f.udf || f.notCamp || f.gaveCamp)) return '';
  return `<span class="cmwide">⚠️ נאר פון "${esc(colSrcName(tab))}" <button class="btn gold sm" onclick="cmToEvery('${tab}')">🌐 Search all accounts</button></span>`;
}
function cmToEvery(tab) {
  const f = Object.assign({}, fltOf(cmFltKey(tab)));
  ui.flt['cm-every'] = f; fltPersist('cm-every', f); colStart('every');
}
const cmTabKey = () => 'yg_cmtab_' + colArea();
function colStart(tab, i) {
  const cm = colCm(tab);
  if (!cm) return;
  if (!cm.codes.length && view !== 'calling') { toast('גארנישט צו קאלן'); return; }
  if (i != null) cm.i = i;
  try { localStorage.setItem(cmTabKey(), tab); } catch (e) { }   // Calling mode comes back on the same list
  ui.cm = cm; go('calling');
}
// ▶ on a list row (v1.44): Calling mode of that list, starting at this account (owner: clicking the NAME opens the
// account itself, not Calling mode). Found by code, so Calling mode's own filter cannot shift it to someone else.
function colStartAt(tab, code) {
  const cm = colCm(tab) || { tab, codes: [], i: 0 };
  let j = cm.codes.indexOf(+code);
  if (j < 0) { cm.codes.unshift(+code); j = 0; }
  cm.i = j;
  try { localStorage.setItem(cmTabKey(), tab); } catch (e) { }
  ui.cm = cm; go('calling');
}
function vCalling() {
  if (!colReady()) return;
  if (!ui.cm) {   // opened from the side menu or after a reload: the last list used, with its kept filter
    let tab = 'today'; try { tab = localStorage.getItem(cmTabKey()) || 'today'; } catch (e) { }
    ui.cm = colCm(tab) || colCm('today');
  }
  const cm = ui.cm, codes = cm.codes;
  if (!codes.length) {   // nobody (maybe because of the filter): keep the bar, so the list or the filter can be changed
    $('#main').innerHTML = `<div class="cmbar"><b>📞 Calling mode</b>${cm.tab === 'today' && colArea() === 'fund' ? colWhyChips(`colStart('today')`) : ''}${colSrcSel(cm.tab)}${cm.tab !== 'sel' ? fltBar(cmFltKey(cm.tab), `colStart('${cm.tab}')`) : ''}${cmWideHint(cm.tab)}${cmSearchBox()}</div><div class="empty">🎉 גארנישט צו קאלן${cm.tab !== 'sel' && fltActive(cmFltKey(cm.tab)) ? ' – דער 🔎 פילטער לאזט נישט קיינעם' : ''}</div>`;
    cmSearchInit();
    return;
  }
  cm.i = Math.min(Math.max(0, cm.i), codes.length - 1);
  const map = new Map(colAll().map(r => [r.code, r])), code = codes[cm.i], r = map.get(code) || cmExtraRow(code);
  const a = IDX.by.get(code) || { ph: [], n: '#' + code, h: '' }, s = colSt(code), t = todayS();
  const doneN = codes.filter(c => (colSt(c).outAt || '').slice(0, 10) === t).length;
  const hist = Object.entries(S.hist).map(([id, h]) => Object.assign({ _id: id }, h)).filter(x => +x.code === code && histOk(x)).sort((x, y) => (y.at || '').localeCompare(x.at || '')).slice(0, 6);
  // what to show under the name
  let info = '';
  if (r.f) {
    const f = r.f, st = f.st || {};
    info = `<div class="cminfo"><div><small>Last 6 months</small><b>Billed ${money(st.b6 || 0)} · Paid ${money(st.p6 || 0)}</b>${(st.b6 || 0) > (st.p6 || 0) + 1 ? `<div class="bal">Paid ${money(st.b6 - st.p6)} less than billed</div>` : ''}</div>
      <div><small>Students</small><b>${f.kids.filter(k => !k[8]).map(k => esc(k[4] || k[2]) + (k[6] ? ' <small class="dim">' + esc(k[6]) + '</small>' : '')).join(' · ') || '—'}</b></div></div>`;
  } else {
    const g = IDX.yg.get(code), pl = IDX.pl.get(code);
    info = `<div class="cminfo"><div><small>Last gift</small><b>${g && g.last ? money(g.lastAmt) + ' · ' + fmtD(g.last) : '—'}</b><small class="dim">${g ? g.count + ' gifts, total ' + money(g.total) : ''}</small></div>
      <div><small>Open pledges</small><b>${pl ? pl.list.filter(c => !c[9] && c[5] > 0.009).slice(0, 4).map(c => money(c[5]) + ' ' + esc(JD.campaigns[c[6]] || c[7] || '')).join(' · ') || '—' : '—'}</b></div></div>`;
  }
  const last = r.last || (r.f ? r.f.last : '');
  const isJr = String(cm.tab).startsWith('jr:');
  $('#main').innerHTML = `<div class="cmbar"><b>📞 Calling mode</b>${colArea() === 'tu' && cm.tab !== 'sel' ? tuScopeChips(`colStart('${cm.tab}')`) : ''}${cm.tab === 'today' && colArea() === 'fund' ? colWhyChips(`colStart('today')`) : ''} ${colSrcSel(cm.tab)}${cm.tab !== 'sel' ? fltBar(cmFltKey(cm.tab), `colStart('${cm.tab}')`) : ''}${cmWideHint(cm.tab)}${cmSearchBox()}<span><b>${doneN}</b> of ${codes.length} done</span>
     <div class="cmprog"><i style="width:${doneN / codes.length * 100}%"></i></div>
     <button class="btn ghost sm" onclick="ui.cm.i--;vCalling()" ${cm.i ? '' : 'disabled'}>› Previous</button><span>${cm.i + 1} of ${codes.length}</span><button class="btn ghost sm" onclick="ui.cm.i++;vCalling()" ${cm.i < codes.length - 1 ? '' : 'disabled'}>Next ‹</button></div>
   <div class="cmgrid">
    <div class="cmmain">
     <div class="cmcard">
      <div class="cmtags">${r.f ? tuStChip(r.f, false) : ''}<span class="tag gray acode">JLS #${code}</span>${s.hold ? '<span class="tag purple">⏸ On hold</span>' : ''}${s.cb ? `<span class="tag orange">🔁 ${fmtD(s.cb)}</span>` : ''}</div>
      <div class="cmtop"><div><div class="cmname cmlink" title="Open account" onclick="${r.f || AREA === 'tu' ? `tuOpen(${code})` : `openAcct(${code})`}">${esc(a.h || a.n)}</div><div class="cmeng">${esc(a.h ? a.n : '')}</div><div class="cmaddr">📍 ${mapA(a.a)}</div>${whoLine(code, 1).replace('cmqa', 'cmqa cmkin')}
        <div class="cmaddr">Last payment: ${last ? fmtD(last) : '—'}${r.f && r.f.st && r.f.st.mo != null ? ` (${r.f.st.mo} months ago)` : ''}</div></div>
       <div class="cmbal">${isJr && !(r.amt > 0.009) ? `<small>Last gift</small><b style="color:#9fe0b4">${money((IDX.yg.get(code) || {}).lastAmt || 0)}</b><small>YG total ${money((IDX.yg.get(code) || {}).total || 0)}</small>` : `<small>${r.f ? 'Owes now' : 'Due'}</small><b>${money(r.amt)}</b>`}${r.bal > r.amt + 0.5 ? `<small>${money(r.bal)} balance</small>` : ''}</div></div>
      <div class="cmphones">${a.ph.slice(0, 4).map(p => { const d = callNum(p[1]); return `<a class="cmcall" href="tel:+${d}" data-n="${d}" onclick="return dial(this,${code})">📞 ${esc(p[0] || 'Phone')}<br><b dir="ltr" class="phn">${esc(p[1])}</b></a>`; }).join('') || '<span class="dim">No phone</span>'}</div>
     </div>
     ${info}
     <div class="cmout">${COL_OUT.map(([k, l]) => `<button class="chip big ${ui.cmOut === k ? 'on' : ''}" onclick="ui.cmOut='${k}';document.querySelectorAll('.cmout .chip').forEach(b=>b.classList.toggle('on',b===this))">${l}</button>`).join('')}</div>
     <div class="grid2" style="margin-top:8px"><label class="f" style="grid-column:1/-1">Note<textarea id="cmnote" rows="2" placeholder="What did he say?"></textarea></label><div style="grid-column:1/-1">${micBar('cmnote', code)}</div>
      <label class="f">🔁 Call back on${dateField('cmcb', '', { clear: true })}</label>
      <label class="f" style="grid-column:1/-1">🗂️ Send to Office Tasks (empty = none)<input id="cmtask" placeholder="e.g. send a receipt"></label>
      <div class="f"><span>For whom (can be several)</span>${whoPick('cmtwho', [me])}</div>
      <label class="f">📅${dateField('cmtdue', todayS())}</label></div>
     <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" onclick="ui.cm.i++;vCalling()">Skip</button><button class="btn gold" onclick="colSave(${code})">✓ Save & next</button></div>
     <h3 style="margin-top:16px">📝 Notes</h3>${hist.map(h => `<div class="cmh">💬 ${esc(h.text)}${voiceTag(h)} <small class="dim">– ${userChip(h.by || '')} · ${fmtD((h.at || '').slice(0, 10))}${h.edAt ? ' (טוישט)' : ''}</small>${histBtns(h._id, 'closeM();render()')}</div>`).join('') || '<p class="dim">—</p>'}
    </div>
    <div class="cmside"><div class="cmsh">UP NEXT <span class="cnt blue">${codes.length}</span></div>
     ${codes.map((c, j) => { const rr = map.get(c) || { amt: 0 }, aa = IDX.by.get(c) || {}, dn = (colSt(c).outAt || '').slice(0, 10) === t; return `<div class="cmli${j === cm.i ? ' on' : ''}${dn ? ' done' : ''}" onclick="ui.cm.i=${j};vCalling()"><span>${j + 1}</span><b>${esc(aa.h || aa.n || '#' + c)}</b><i>${money(isJr && !(rr.amt > 0.009) ? (IDX.yg.get(c) || {}).total || 0 : rr.amt)}</i></div>`; }).join('')}
    </div></div>`;
  ui.cmOut = '';
  cmSearchInit(); wpInit($('#main'));
  initDateFields($('#main'));   // vCalling is also redrawn without render() (prev/next, save)
  setTimeout(() => { const e = $('.cmli.on'); if (e) e.scrollIntoView({ block: 'nearest' }); }, 30);
}
// 🔍 Search inside Calling mode (v1.35, owner): find anyone by name / phone / #code. Someone on the list → jump to
// them; anyone else → put in the list right here (fund: every JLS account; tuition: every family) and shown.
function cmSearchBox() { return `<span class="cmsearch"><input id="cmq" placeholder="🔍 Search: name, phone, address, #code" autocomplete="off"><div id="cmqres"></div></span>`; }
function cmSearchList(q) {
  q = q.trim().toLowerCase(); if (!q) return [];
  const V = qVars(q), num = /^#?\d+$/.test(q) ? +q.replace('#', '') : 0;
  const inList = new Set(ui.cm ? ui.cm.codes : []);
  // owner (v2.08): only the people of the list / 🔎 filter now open in Calling mode, not every account
  const pool = [...inList].map(c => IDX.by.get(c)).filter(Boolean);
  const L = pool.filter(a => (num && a.c === num) || qHit(V, a._s));
  L.sort((x, y) => (y.c === num) - (x.c === num) || (x._k || '').localeCompare(y._k || '', 'he'));
  return L.slice(0, 12).map(a => ({ c: a.c, a, on: inList.has(a.c) }));
}
function cmSearchInit() {
  const qi = $('#cmq'), box = $('#cmqres'); if (!qi) return;
  let tm;
  const show = () => {
    const L = cmSearchList(qi.value);
    box.innerHTML = !qi.value.trim() ? '' : L.length ? L.map(x => `<div class="cmqi" onmousedown="cmPick(${x.c})"><b>${esc(x.a.h || x.a.n)}</b> <small>${esc(x.a.h ? x.a.n : '')} · <span class="acode">#${x.c}</span>${x.a.ph && x.a.ph[0] ? ' · <span dir="ltr" class="phn">' + esc(x.a.ph[0][1]) + '</span>' : ''}</small>${whoLine(x.c)}</div>`).join('') : '<div class="cmqi dim">גארנישט געטראפן אין דער ליסטע</div>';
    box.classList.toggle('on', !!qi.value.trim());
  };
  qi.oninput = () => { clearTimeout(tm); tm = setTimeout(show, 200); };
  qi.onkeydown = e => { if (e.key === 'Enter') { const L = cmSearchList(qi.value); if (L.length) cmPick(L[0].c); } else if (e.key === 'Escape') { qi.value = ''; show(); } };
  qi.onblur = () => setTimeout(() => box.classList.remove('on'), 150);
  qi.onfocus = () => { if (qi.value.trim()) show(); };
}
function cmPick(code) {
  const cm = ui.cm || (ui.cm = { tab: 'sel', codes: [], i: 0 });
  let j = cm.codes.indexOf(code);
  if (j < 0) { j = cm.codes.length ? cm.i : 0; cm.codes.splice(j, 0, code); }
  cm.i = j; vCalling();
}
// The Calling-mode row for someone who is not on the collection lists (found with 🔍)
function cmExtraRow(code) {
  if (colArea() === 'tu' && TU && !TU.missing) { const f = tuCalc().L.find(x => x.code === code); if (f) return { code, amt: f.due, bal: f.bal, f, last: f.last }; }
  const pl = IDX.pl.get(code), g = IDX.yg.get(code);
  return { code, amt: pl ? pl.open || 0 : 0, bal: pl ? pl.open || 0 : 0, last: g ? g.last : '' };
}
async function colSave(code) {
  const k = ui.cmOut, note = $('#cmnote').value.trim(), cb = k === 'ok' || k === 'paid' ? '' : $('#cmcb').value, s = colSt(code), hold = $('#cmhold') ? $('#cmhold').checked : !!s.hold;
  const tTitle = ($('#cmtask') ? $('#cmtask').value : '').trim();
  if (tTitle) {   // 🗂️ owner (v1.51): a note from the call goes to someone's office work, linked to this account
    const tp = { title: tTitle, due: $('#cmtdue').value || todayS(), whos: cmtWhoList().length ? cmtWhoList() : [me], code, pri: 'norm', note: '', repeat: '', done: false, priv: false, cat: 'call' };
    if (AREA === 'tu') tp.area = 'tu';
    await emitTask(uid(), tp);
    if (!k && !note && !cb && hold === !!s.hold) { toast('✓ 🗂️ ' + tp.whos.join(' + ')); $('#cmtask').value = ''; return; }
  }
  if (!k && !note && !cb && hold === !!s.hold) { toast('קלייבט וואס איז געווען, אדער שרייבט א נאטיץ'); return; }
  const o = COL_OUT_ALL.find(x => x[0] === k), now = new Date().toISOString();
  const text = '📞 ' + (o ? o[1] : '') + (note ? (o ? ': ' : '') + note : '') + (cb ? ' · 🔁 ' + fmtD(cb) : '') + (hold && !s.hold ? ' · ⏸ On hold' : '') + (!hold && s.hold ? ' · ▶ נישט מער On hold' : '');
  await emit('hist', uid(), { code, text, area: colArea() });
  await emit('col', colKey(code), Object.assign({ out: k || 'note', outAt: now, outBy: me, cb: cb || '', hold }, k === 'paid' ? { paidAt: now } : {}));
  if (colArea() === 'fund') {   // was due to be asked again: move "ask again" on, like the old "היינט צו בעטן" page did
    const t = todayS(), A = ask(code);
    if (A.next && A.next <= t && k) await emit('acct', code, { lastAsk: t, nextAsk: cb || (k === 'noans' || k === 'msg' ? addDays(t, 3) : (addFreq(t, A.freq) || '')) });
  }
  toast('✓ Saved');
  ui.cm.i++; vCalling(); colNav();
}
// ✔️ מסודר (owner, v2.14): the call-back is settled – clear it (leaves "היינט צוריק קאלן") and note it
async function colSettle(code) {
  await emit('hist', uid(), { code, text: '📞 ✔️ מסודר', area: colArea() });
  await emit('col', colKey(code), { out: 'ok', outAt: new Date().toISOString(), outBy: me, cb: '' });
  toast('✓ ✔️ מסודר'); render();
}
function bulkSettle(k) {
  const C = selCodes(k), at = new Date().toISOString();
  return bulkEmit(C.flatMap(c => [{ k: 'hist', eid: uid(), p: { code: c, text: '📞 ✔️ מסודר', area: colArea() } }, { k: 'col', eid: colKey(c), p: { out: 'ok', outAt: at, outBy: me, cb: '' } }]), C.length + ' – ✔️ מסודר');
}
async function colPin(code) {
  const s = colSt(code), v = prompt('📌 א נאטיץ וואס אלע זען ביי דעם אקאונט:', s.pin || '');
  if (v === null) return;
  await emit('col', colKey(code), { pin: v.trim() }); vCalling();
}

// ---------- ☑ bulk select on every list (v1.20) ----------
// Every list keeps its own selection (ui.sel[key] = Set of account codes) and shows a bar with actions for all of them
// at once: call back tomorrow / on a date (col.cb), on hold, who calls, a note, and Calling mode with only them.
const selSet = k => { ui.sel = ui.sel || {}; return (ui.sel[k] = ui.sel[k] || new Set()); };
function bulkList(k, codes) { window._bulk = window._bulk || {}; window._bulk[k] = codes; }
function selBox(k, code) { return `<input type="checkbox" class="selcb" ${selSet(k).has(+code) ? 'checked' : ''} onclick="event.stopPropagation();selToggle('${k}',${+code},this.checked)" title="אויסקלייבן">`; }
function selAllBox(k) { const L = (window._bulk || {})[k] || [], s = selSet(k), all = L.length && L.every(c => s.has(c)); return `<input type="checkbox" class="selcb" ${all ? 'checked' : ''} onclick="selAll('${k}',this.checked)" title="אלע">`; }
function selToggle(k, code, on) { const s = selSet(k); if (on) s.add(code); else s.delete(code); bulkRefresh(k); }
function selAll(k, on) { const s = selSet(k); ((window._bulk || {})[k] || []).forEach(c => on ? s.add(c) : s.delete(c)); render(); }
function bulkRefresh(k) { const e = document.getElementById('bulk-' + k); if (e) e.outerHTML = bulkBar(k); }
const cbWord = () => colArea() === 'tu' ? 'Postpone' : 'Call back';
function bulkBar(k) {
  const n = selSet(k).size, tot = ((window._bulk || {})[k] || []).length;
  if (!n) return `<div id="bulk-${k}" class="bulkbar off"><span class="dim">☑ Select accounts to do something for all of them</span>${tot ? `<button class="btn ghost sm" onclick="selAll('${k}',true)">☑ All ${tot.toLocaleString()}</button>` : ''}</div>`;
  return `<div id="bulk-${k}" class="bulkbar"><b>☑ ${n.toLocaleString()} selected</b>
   <button class="btn ghost sm" onclick="selAll('${k}',true)">All ${tot.toLocaleString()}</button><button class="btn ghost sm" onclick="ui.sel['${k}']=new Set();render()">✕ Clear</button><span class="bsep"></span>
   ${k === 'col-cb' || (k === 'col-today' && ui.colWhy === 'cb') ? `<button class="btn sm" onclick="bulkSettle('${k}')">✔️ מסודר</button>` : ''}<button class="btn sm" onclick="bulkCb('${k}',1)">🔁 Tomorrow</button><button class="btn ghost sm" onclick="bulkCbForm('${k}')">🔁 On a date…</button>
   <button class="btn ghost sm" onclick="bulkIgn('${k}',true)" title="מער נישט ארויפקומען צו קאלן">🚫 Ignore</button><button class="btn ghost sm" onclick="bulkIgn('${k}',false)">↩ Un-ignore</button>
   <button class="btn ghost sm" onclick="bulkHold('${k}',true)">⏸ On hold</button><button class="btn ghost sm" onclick="bulkHold('${k}',false)">▶ Off hold</button>
   <select class="mini" onchange="if(this.value!=='-')bulkWho('${k}',this.value)"><option value="-">👤 Who calls…</option><option value="">Unassigned</option>${USERS().map(u => `<option>${esc(u)}</option>`).join('')}</select>
   <select class="mini" onchange="if(this.value){bulkTag('${k}',this.value.slice(1),this.value[0]==='+');this.value=''}"><option value="">🏷️ Flag…</option><optgroup label="+ Add flag">${allTags().map(t => `<option value="+${esc(t)}">🏷️ ${esc(t)}</option>`).join('')}</optgroup><optgroup label="− Remove flag">${allTags().map(t => `<option value="-${esc(t)}">✕ ${esc(t)}</option>`).join('')}</optgroup></select>
   <button class="btn ghost sm" onclick="bulkNoteForm('${k}')">📝 Note for all</button>${isAdmin() ? `<button class="btn ghost sm" onclick="bulkSms('${k}')">📱 SMS</button>` : ''}<button class="btn gold sm" onclick="bulkCall('${k}')">▶ Calling mode</button></div>`;
}
async function bulkEmit(rows, msg) {   // [{k, eid, p}] in batches of 500
  try {
    const R = rows.map(r => ({ k: r.k, eid: r.eid, p: r.p, by: me }));
    for (let i = 0; i < R.length; i += 500) await q(sb.from('events').insert(R.slice(i, i + 500)));
    R.forEach(r => applyEvent({ k: r.k, id: r.eid, p: r.p, by: me, at: new Date().toISOString() }));
  } catch (e) { toast('⚠️ ' + (e.message || e)); return false; }
  closeM(); render(); toast('✓ ' + msg); return true;
}
const selCodes = k => [...selSet(k)];
// 🏷️ flag / unflag every selected account with one of the program's flags (owner, v1.54)
function bulkTag(k, t, on) {
  const C = selCodes(k).filter(c => tagsOf(c).includes(t) !== on);
  if (!C.length) { toast('✓ ' + (on ? 'already flagged' : 'none have this flag')); return; }
  return bulkEmit(C.map(c => ({ k: 'acct', eid: String(c), p: { tags: on ? tagsOf(c).concat(t) : tagsOf(c).filter(x => x !== t) } })), C.length + ' – 🏷️ ' + (on ? '' : '✕ ') + t);
}
function bulkCb(k, days, date) {
  const d = date || addDays(todayS(), days), C = selCodes(k);
  return bulkEmit(C.map(c => ({ k: 'col', eid: colKey(c), p: { cb: d } })), C.length + ' – ' + cbWord() + ' ' + fmtD(d));
}
function bulkCbForm(k) {
  modal(`<h2>${cbWord()} – ${selSet(k).size} accounts</h2><label class="f">On which day${dateField('bkd', addDays(todayS(), 1))}</label>
   <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="bulkCb('${k}',0,$('#bkd').value)">OK</button></div>`, 'narrow');
}
function bulkIgn(k, on) { const C = selCodes(k); return bulkEmit(C.map(c => ({ k: 'col', eid: colKey(c), p: { ign: on } })), C.length + (on ? ' – 🚫 Ignored (מער נישט צו קאלן)' : ' – ↩ צוריק צו קאלן')); }
function bulkHold(k, on) { const C = selCodes(k); return bulkEmit(C.map(c => ({ k: 'col', eid: colKey(c), p: { hold: on } })), C.length + (on ? ' – On hold' : ' – נישט מער On hold')); }
function bulkWho(k, who) {
  const C = selCodes(k), f = colArea() === 'tu' ? 'tuWho' : 'assigned';
  return bulkEmit(C.map(c => ({ k: 'acct', eid: String(c), p: f === 'assigned' ? asgP(who ? [who] : []) : { [f]: who } })), C.length + ' – ' + (who || 'נישט צוגעטיילט'));
}
function bulkNoteForm(k) {
  modal(`<h2>Note for ${selSet(k).size} accounts</h2><label class="f">Note<textarea id="bkn" rows="3"></textarea></label>${micBar('bkn')}
   <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" onclick="closeM()">Back</button><button class="btn" onclick="bulkNote('${k}')">Save</button></div>`, 'narrow');
  setTimeout(() => $('#bkn').focus(), 50);
}
function bulkNote(k) {
  const t = $('#bkn').value.trim(); if (!t) { $('#bkn').focus(); return; }
  const C = selCodes(k), at = new Date().toISOString();
  return bulkEmit(C.map(c => ({ k: 'hist', eid: uid(), p: { code: c, text: t, area: colArea() } })), C.length + ' נאטיצן');
}
function bulkCall(k) {
  const C = selCodes(k).filter(c => IDX.by.has(c)); if (!C.length) return;
  ui.cm = { tab: 'sel', codes: cmSort(C), i: 0 }; view = 'calling'; render();
}

// ---------- ✅ "נגמר מלאכתו" (v1.24): everything finished in the last 2 days, in this area ----------
// Finished office work (tasks done: doneAt/doneBy/doneTs) and finished account reminders (call outcomes from the
// collection, "ask again" results, statements and e-mails sent – their `hist` notes). Nothing is deleted; the page
// just shows today and yesterday.
function doneItems() {
  const from = addDays(todayS(), -1), out = [];
  Object.entries(S.task).forEach(([id, x]) => {
    if (!taskVisible(x) || !x.done || !x.doneAt || x.doneAt < from) return;
    out.push({ ts: x.doneTs || x.doneAt + 'T12:00', kind: 'task', icon: taskCat(x) === 'call' ? '📞' : '📋', text: x.title, who: x.doneBy || x.who || '', code: x.code ? +x.code : 0, id });
  });
  Object.values(S.hist).forEach(h => {
    if (!h.at || h.at.slice(0, 10) < from || (h.area || 'fund') !== colArea()) return;
    const t = String(h.text || '');
    if (t.startsWith('✓ ')) return;   // a finished task's note – the task itself is listed
    if (!(t.startsWith('📞') || h.res || t.startsWith('📄') || t.startsWith('✉️'))) return;
    out.push({ ts: h.at, kind: 'acct', icon: t.startsWith('📄') ? '📄' : t.startsWith('✉️') ? '✉️' : '☑️', text: t.replace(/^📞\s*/, ''), who: h.by || '', code: +h.code || 0 });
  });
  return out.sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
}
function vDone() {
  const L = doneItems(), t = todayS(), nT = L.filter(x => x.kind === 'task').length, nA = L.length - nT;
  const name = c => { const a = IDX.by.get(+c); return a ? `<a class="name" onclick="${AREA === 'tu' ? `tuOpen(${c})` : `openAcct(${c})`}">${esc(a.h || a.n)}</a>` : ''; };
  const day = d => d === t ? 'היינט' : 'נעכטן';
  let cur = '';
  $('#main').innerHTML = `<div class="row"><div><h2>Finished Work</h2><p class="sub">וואס מ'האט פארטיג געמאכט היינט און נעכטן: אפיס ארבעט און אקאונטס (רופן, בעטן, סטעיטמענטס, אימעילס).</p></div></div>
   <div class="tiles"><div class="tile t2"><i>🗂️</i><h3>Office tasks finished</h3><b>${nT}</b><span>Today and yesterday</span></div><div class="tile t1"><i>☑️</i><h3>Accounts finished</h3><b>${nA}</b><span>Calls, asks, statements</span></div></div>
   <div class="collist">${L.map(x => { const d = String(x.ts).slice(0, 10), hd = d !== cur ? (cur = d, `<h3 style="margin:14px 0 4px">${day(d)} · ${fmtDual(d)}</h3>`) : '';
     return hd + `<div class="colrow done0" style="border-right:6px solid ${userColor(x.who)}"><span class="dbtn">${x.icon}</span><div class="cr1"><b>${esc(x.text)}</b> ${x.code ? '· ' + name(x.code) : ''}
       <div class="cr2">${String(x.ts).length > 10 ? new Date(x.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ' : ''}${userChip(x.who)}</div></div>${x.kind === 'task' ? `<button class="btn ghost sm" onclick="taskUndo('${x.id}')">↩ Undo</button>` : ''}</div>`; }).join('') || '<div class="empty">נאך גארנישט פארטיג היינט אדער נעכטן</div>'}</div>`;
}

// 🗂️ office work from Calling mode for one or two team members (owner, v1.62)
function cmtWhoList() { return whoPickVals('cmtwho'); }
