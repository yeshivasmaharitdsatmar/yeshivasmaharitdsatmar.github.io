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

// ---------- a thin line symbol on every menu button (owner), all in one style; key = data-v, or data-v:data-t in the collection ----------
const NAV_ICO = (() => {
  const phone = '<path d="M6.500 3.500h3l1.500 4-2 1.500a11 11 0 0 0 6 6l1.500-2 4 1.500v3a2 2 0 0 1-2.200 2A17 17 0 0 1 4.500 5.700a2 2 0 0 1 2-2.200z"/>',
    people = '<circle cx="9" cy="8" r="3.200"/><path d="M3 19.500c0-3.300 2.700-5.500 6-5.500s6 2.200 6 5.500M15.500 5.200a3.200 3.200 0 0 1 0 5.600M17.500 14.500c2.100.7 3.500 2.500 3.500 5"/>',
    home = '<path d="M3.500 11L12 4l8.500 7M6 9.500V20h12V9.500M10 20v-5.500h4V20"/>',
    sheet = '<path d="M6 3h8l4.500 4.500V21H6zM14 3v4.500h4.500M9 12h6.500M9 16h6.500"/>',
    check = '<circle cx="12" cy="12" r="8.500"/><path d="M8 12.300l2.800 2.800L16.200 9.500"/>',
    card = '<rect x="3" y="5.500" width="18" height="13" rx="2"/><path d="M3 10h18M6.500 15h4"/>';
  return {
    home, thome: home, col: phone, 'col:today': phone, calling: '<path d="M4.500 14v-2a7.500 7.500 0 0 1 15 0v2"/><rect x="3" y="13.500" width="4" height="6" rx="1.500"/><rect x="17" y="13.500" width="4" height="6" rx="1.500"/><path d="M19 19.500c0 1.500-2 2-5 2"/>',
    rcpt: '<path d="M5.500 3v18l2.200-1.500 2.150 1.500L12 19.500l2.150 1.500 2.150-1.500 2.200 1.500V3l-2.200 1.500L14.150 3 12 4.500 9.850 3 7.700 4.500zM9 9.500h6M9 13.500h6"/>',
    tustmt: sheet, todo: '<rect x="5" y="4.500" width="14" height="16.500" rx="2"/><path d="M9 3h6v3.500H9zM8.500 12l1.300 1.300 2.200-2.500M8.500 17l1.300 1.300 2.200-2.500M14 12.500h2.500M14 17.500h2.500"/>',
    fund: '<circle cx="12" cy="12" r="8.500"/><path d="M12 6.500v11M14.800 9c-.4-1-1.500-1.500-2.800-1.500-1.600 0-2.800.8-2.800 2.100 0 3 5.800 1.700 5.800 4.700 0 1.400-1.300 2.200-3 2.200-1.500 0-2.700-.6-3.100-1.700"/>',
    shuls: '<path d="M4 21V11l8-5 8 5v10zM12 6V3M9.500 21v-5a2.500 2.500 0 0 1 5 0v5M2.500 21h19"/>',
    reports: '<path d="M4 3.500V20.500H21M8 17v-5M12 17V8M16 17v-7M20 17V6"/>', jrep: '<path d="M8.500 6h12M8.500 12h12M8.500 18h12"/><circle cx="4.500" cy="6" r="1"/><circle cx="4.500" cy="12" r="1"/><circle cx="4.500" cy="18" r="1"/>',
    tuition: people, tubill: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 6.500h8v3H8zM8.500 13.500h.01M12 13.500h.01M15.500 13.500h.01M8.500 17.500h.01M12 17.500h.01M15.500 17.500h.01"/>',
    smsc: '<path d="M4 4.500h16a1.500 1.500 0 0 1 1.500 1.500v9.500A1.500 1.500 0 0 1 20 17h-8l-5 4v-4H4a1.500 1.500 0 0 1-1.500-1.500V6A1.500 1.500 0 0 1 4 4.500zM7 9h10M7 12.500h6"/>',
    tzetl: '<path d="M7 8.500V3h10v5.500M7 17H4.500A1.500 1.500 0 0 1 3 15.500V10a1.500 1.500 0 0 1 1.500-1.500h15A1.500 1.500 0 0 1 21 10v5.500a1.500 1.500 0 0 1-1.500 1.500H17M7 14h10v7H7z"/>',
    done: check, 'col:con': check, settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h7M15 17h5"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="13" cy="17" r="2"/>',
    exp: '<path d="M7 3v7a2.500 2.500 0 0 0 5 0V3M9.500 3v18M17 21v-7h-2.500V8c0-3 1-5 2.500-5z"/>',
    'col:pl': card, 'col:cb': '<path d="M19.500 12a7.500 7.500 0 1 1-2.400-5.500M19.500 3.500v4h-4M12 8v4.200l2.800 1.800"/>', 'col:hold': '<circle cx="12" cy="12" r="8.500"/><path d="M10 9v6M14 9v6"/>',
    'col:all': colArea => colArea ? people : '<path d="M12 20S4 15.300 4 9.500A4.300 4.300 0 0 1 12 7.300 4.300 4.300 0 0 1 20 9.500C20 15.300 12 20 12 20z"/>', 'col:every': people, 'col:ign': '<circle cx="12" cy="12" r="8.500"/><path d="M6 6l12 12"/>'
  };
})();
function navIcons() {
  document.querySelectorAll('#nav button[data-v]:not(.colback)').forEach(b => {
    if (b.querySelector('.nico')) return;
    let p = NAV_ICO[b.dataset.t ? b.dataset.v + ':' + b.dataset.t : b.dataset.v]; if (typeof p === 'function') p = p(AREA === 'tu'); if (!p) return;
    b.insertAdjacentHTML('afterbegin', `<svg class="nico" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`);
  });
}
