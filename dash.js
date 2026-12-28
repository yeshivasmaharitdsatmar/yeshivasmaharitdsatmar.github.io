// YG Fund – 🏠 the dashboard (both areas) and the search box in the header (v2.71, owner: classic, tidy look, in English).
// Loaded after sections.js, before app.js; functions only.
//   left:  money that came in this year (with the small tzedakah box), Today's numbers, credit cards
//   right: my open office tasks that are due
// Every number is a button that opens its list; no names here except the tasks.

// English date, e.g. "Monday, December 28, 2026"
const dashDate = () => new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

// years = [{y, t}] newest first; label = what the big number is; hyNow = the current year when it does not start in Tishrei
function homeHero(years, label, hyNow) {
  const hy = hyNow || (HEB.parts(todayS()) || {}).y, cur = (years.find(y => y.y === hy) || { t: 0 }).t;
  // the $100 bill is the US government's SPECIMEN picture (public domain, sent by the owner with the face already covered)
  const bill = band => `<img src="bill100.jpg" alt="" draggable="false">${band ? '<span class="band">$10,000</span>' : ''}`;
  const bills = Array.from({ length: 8 }, (_, i) => `<i class="coin bill${i % 3 === 1 ? ' bundle' : ''}" style="--d:${(i * 0.6).toFixed(2)}s;--x:${[-34, 22, -8, 38, -40, 6, 28, -20][i]}px;--r:${[-24, 18, -10, 30, -32, 12, 22, -16][i]}deg">${bill(i % 3 === 1)}</i>`).join('');
  $('#main').innerHTML = `<div class="dash" dir="ltr">
   <div class="dhead"><h1>${dashDate()}</h1><span dir="rtl">${HEB.fmtHeb(todayS())}</span></div>
   <div class="dgrid"><div class="dcol">
    <section class="dcard draised"><div class="dr1"><h2><bdi dir="rtl">${esc(label)} ${HEB.gem(hy)}</bdi></h2><b id="heroN" data-n="${cur}">$0</b>
      <p class="dmotto" dir="rtl">פרוטה לפרוטה מצטרפות לחשבון גדול</p>
      <div class="dyrs">${years.filter(y => y.y !== hy).slice(0, 5).map(y => `<div><span><bdi>${HEB.gem(y.y)}</bdi></span><b>${money(y.t)}</b></div>`).join('')}</div></div>
     <div class="dbox"><div class="hero-box"><div class="coins">${bills}</div><div class="pushke"><div class="slot"></div><div class="face"><img src="logo.png" alt=""><span>ישיבת מהרי"ט ד'סאטמאר</span></div><div class="shine2"></div></div></div></div></section>
    ${dashToday()}
    <section class="dcard"><h2>Credit Cards</h2><div class="dnums" id="cprob"></div></section>
   </div>${dashTasks()}</div></div>`;
  const el = $('#heroN'), end = +el.dataset.n, t0 = performance.now(), dur = 1200;
  const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = money(Math.round(end * e)); if (k < 1 && document.body.contains(el)) requestAnimationFrame(step); else el.textContent = money(end); };
  requestAnimationFrame(step);
}
function dashCol(tab) { ui.colTab = tab; ui.colWhy = ''; go('col'); }
function dashToday() {
  const N = [];
  if (canView('col')) {
    const L = colLists();
    N.push([L.today.filter(r => !r.done).length, 'To call', "dashCol('today')"]);
    if (AREA === 'tu') N.push([L.cb.filter(r => !r.done).length, 'Call back', "dashCol('cb')"]);
    else N.push([L.pl.length, 'Open pledges', "dashCol('pl')"]);
    N.push([L.hold.length, 'On hold', "dashCol('hold')"], [conToday(me).length, 'Contacted', "dashCol('con')"]);
  }
  if (!N.length) return '';
  return `<section class="dcard"><h2>Today</h2><div class="dnums">${N.map(([n, l, js]) => `<button onclick="${js}"><b>${n.toLocaleString()}</b><span>${l}</span></button>`).join('')}</div></section>`;
}
function dashTasks() {
  if (!canView('todo')) return '';
  const t = todayS(), all = Object.entries(S.task).filter(([, x]) => taskVisible(x) && !x.done && taskMine(x) && taskDue(x))
    .sort((a, b) => (b[1].pri === 'hi') - (a[1].pri === 'hi') || (a[1].due || '9999').localeCompare(b[1].due || '9999'));
  const when = x => { if (!x.due) return 'No date'; const n = daysBetween(x.due, t); return n > 0 ? `Late: ${n} day${n > 1 ? 's' : ''}` : 'Due today'; };
  return `<section class="dcard dtasks"><div class="dth"><h2>My Tasks</h2><button class="btn ghost sm" onclick="taskForm()">+ New</button></div>
   ${all.slice(0, 6).map(([id, x]) => `<button class="dtask${x.due && x.due < t ? ' late' : ''}" onclick="taskView('${id}')"><b dir="auto">${esc(taskSubj(x))}</b><span>${when(x)}${x.from && x.from !== me ? ` · from <bdi>${esc(x.from)}</bdi>` : ''}</span></button>`).join('') || '<p class="dim">Nothing due today</p>'}
   ${all.length > 6 ? `<button class="btn ghost sm" onclick="go('todo')">All ${all.length} tasks</button>` : ''}</section>`;
}

// ---------- the search box in the header: name / phone / address / #code → opens the account (tuition: the family) ----------
const gsOk = () => !!JD && !!AREA && (AREA === 'tu' ? canView('tuition') : canFund());
function gsShow() { const e = $('#gs'); if (e) e.style.display = gsOk() ? '' : 'none'; }
function gsFind(raw) {
  const q = raw.trim().toLowerCase(), V = qVars(q); if (!V.length || !gsOk()) return [];
  const num = /^#?\d+$/.test(q) ? +q.replace('#', '') : 0, kids = new Map();
  let pool = JD.accounts.filter(a => !a.x);
  if (AREA === 'tu') {
    if (!TU || TU.missing) return [];
    tuCalc().L.forEach(f => kids.set(f.code, f.kids.map(k => k.slice(2, 6).join(' ')).join(' ')));
    pool = [...kids.keys()].map(c => IDX.by.get(c)).filter(Boolean);
  }
  return pool.filter(a => (num && a.c === num) || qHit(V, (a._s || '') + ' ' + (kids.get(a.c) || '')))
    .sort((x, y) => (y.c === num) - (x.c === num) || IDX.yg.has(y.c) - IDX.yg.has(x.c) || (x._k || '').localeCompare(y._k || '', 'he')).slice(0, 12);
}
function gsOpen(c) { const i = $('#gsq'); i.value = ''; i.blur(); $('#gsres').classList.remove('on'); AREA === 'tu' ? tuOpen(c) : openAcct(c); }
function gsInit() {
  const i = $('#gsq'), box = $('#gsres'); if (!i) return;
  let tm;
  const show = () => {
    const v = i.value.trim(), L = v ? gsFind(v) : [];
    box.innerHTML = !v ? '' : L.map(a => `<div class="gsi" onclick="gsOpen(${a.c})"><b dir="auto">${esc(a.h || a.n)}</b> <small>${esc(a.h ? a.n : '')} · #${a.c}${a.ph[0] ? ` · <span class="phn">${esc(a.ph[0][1])}</span>` : ''}</small>${a.a ? `<div class="cmqa">${esc(a.a)}</div>` : ''}</div>`).join('') || '<div class="gsi dim">Nothing found</div>';
    box.classList.toggle('on', !!v);
  };
  i.oninput = () => { clearTimeout(tm); tm = setTimeout(show, 200); };
  i.onfocus = () => { if (AREA === 'tu' && JD) loadTU(); show(); };
  i.onkeydown = e => { if (e.key === 'Enter') { const L = gsFind(i.value); if (L.length) gsOpen(L[0].c); } else if (e.key === 'Escape') { i.value = ''; show(); } };
  document.addEventListener('mousedown', e => { if (!e.target.closest('#gs')) box.classList.remove('on'); });
}
