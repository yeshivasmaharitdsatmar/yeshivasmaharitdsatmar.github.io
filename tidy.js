// YG Fund – one quiet style of symbols (v2.72, owner: "all the details in order, with a classic look").
// The pages are written with emojis in the labels ("✉️ Email"). On the screen those are drawn here as thin line symbols in
// one colour (buttons, tabs, stat boxes, phones), or left out where the word says it already (chips, tags, column heads,
// list options, titles). Only the program's own labels are touched – never names, notes or tasks somebody typed.
// A MutationObserver does it for everything that gets drawn, before the browser shows it. Printed pages are not touched.
const TIDY = (() => {
  const p = d => `<path d="${d}"/>`;
  const phone = p('M6.500 3.500h3l1.500 4-2 1.500a11 11 0 0 0 6 6l1.500-2 4 1.500v3a2 2 0 0 1-2.200 2A17 17 0 0 1 4.500 5.700a2 2 0 0 1 2-2.200z'),
    person = '<circle cx="12" cy="8" r="3.700"/>' + p('M4.500 20.500c0-3.900 3.300-6.500 7.500-6.500s7.500 2.600 7.500 6.500'),
    people = '<circle cx="9" cy="8" r="3.200"/>' + p('M3 19.500c0-3.300 2.700-5.500 6-5.500s6 2.200 6 5.500M15.500 5.200a3.200 3.200 0 0 1 0 5.600M17.500 14.500c2.100.7 3.500 2.500 3.500 5'),
    sheet = p('M6 3h8l4.500 4.500V21H6zM14 3v4.500h4.500M9 12h6.500M9 16h6.500'),
    pen = p('M4 20l1-4.500L16.500 4l3.500 3.500L8.500 19zM14 6.500l3.500 3.500'),
    clock = '<circle cx="12" cy="12" r="8.500"/>' + p('M12 7v5.200l3.300 2'),
    cal = '<rect x="4" y="5.500" width="16" height="15" rx="2"/>' + p('M4 10h16M8.500 3v4M15.500 3v4'),
    back = p('M19.500 12a7.500 7.500 0 1 1-2.400-5.500M19.500 3.500v4h-4'),
    check = '<circle cx="12" cy="12" r="8.500"/>' + p('M8 12.300l2.800 2.800L16.200 9.500'),
    money = '<rect x="2.500" y="6" width="19" height="12" rx="1.500"/><circle cx="12" cy="12" r="2.800"/>' + p('M6 9.500v5M18 9.500v5'),
    mic = '<rect x="9" y="3" width="6" height="11" rx="3"/>' + p('M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3'),
    pic = '<rect x="3" y="5" width="18" height="14.500" rx="2"/><circle cx="8.500" cy="10" r="1.700"/>' + p('M3.500 17.500l5-4.500 3.500 3 4-4 4.500 4.500'),
    folder = p('M3 6.500A1.500 1.500 0 0 1 4.500 5H9l2 2.500h8.500A1.500 1.500 0 0 1 21 9v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18z'),
    link = p('M10 14a4 4 0 0 0 5.700 0l3.200-3.200a4 4 0 0 0-5.700-5.700L12 6.300M14 10a4 4 0 0 0-5.700 0l-3.200 3.200a4 4 0 0 0 5.700 5.700L12 17.700'),
    lock = '<rect x="5" y="10.500" width="14" height="10" rx="2"/>' + p('M8 10.500V7.500a4 4 0 0 1 8 0v3'),
    trash = p('M4.500 6.500h15M9 6.500V4h6v2.500M6.500 6.500l1 14h9l1-14M10 10.500v6M14 10.500v6'),
    cap = p('M2.500 9.500L12 5l9.500 4.500L12 14zM6.500 11.500v4.500c1.500 1.500 3.300 2.200 5.500 2.200s4-.7 5.500-2.200v-4.500M21.500 9.500V15');
  const I = {
    '📞': phone, '☎': phone, '📱': '<rect x="7" y="2.500" width="10" height="19" rx="2"/>' + p('M11 18.500h2'), '✉': '<rect x="3" y="5.500" width="18" height="13" rx="1.500"/>' + p('M3.500 6.500L12 13l8.500-6.500'),
    '📅': cal, '🗓': cal, '⏰': clock, '🕒': clock, '🕓': clock, '🕰': clock, '⏳': clock, '🔁': back, '🔄': back, '⟳': back, '↺': back, '↩': p('M9 5L4.500 9.500 9 14M4.500 9.500H15a4.500 4.500 0 0 1 0 9h-3'),
    '📝': pen, '✏': pen, '📄': sheet, '🧾': p('M5.500 3v18l2.200-1.500 2.150 1.500L12 19.500l2.150 1.500 2.150-1.500 2.200 1.500V3l-2.200 1.500L14.150 3 12 4.500 9.850 3 7.700 4.500zM9 9.500h6M9 13.500h6'), '📋': sheet, '🗒': sheet, '📑': sheet, '📜': sheet, '📒': sheet,
    '💳': '<rect x="3" y="5.500" width="18" height="13" rx="2"/>' + p('M3 10h18M6.500 15h4'), '💵': money, '💰': money, '⚖': p('M12 4v16M7.500 20h9M5 7h14M5 7l-2.500 6.500h5zM19 7l-2.500 6.500h5z'),
    '🖨': p('M7 8.500V3h10v5.500M7 17H4.500A1.500 1.500 0 0 1 3 15.500V10a1.500 1.500 0 0 1 1.500-1.500h15A1.500 1.500 0 0 1 21 10v5.500a1.500 1.500 0 0 1-1.500 1.500H17M7 14h10v7H7z'),
    '⬇': p('M12 4v11M7.500 10.500L12 15l4.500-4.500M4.500 19.500h15'), '📥': p('M12 4v11M7.500 10.500L12 15l4.500-4.500M4.500 19.500h15'), '💾': p('M12 4v11M7.500 10.500L12 15l4.500-4.500M4.500 19.500h15'), '⚙': p('M4 7h9M17 7h3M4 12h3M11 12h9M4 17h7M15 17h5') + '<circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="13" cy="17" r="2"/>',
    '🔎': p('M3.500 5h17l-6.500 7.500V19l-4 1.500v-8z'), '🔍': '<circle cx="10.500" cy="10.500" r="6.500"/>' + p('M15.500 15.500l5 5'), '👁': '<circle cx="12" cy="12" r="3"/>' + p('M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z'),
    '🏠': p('M3.500 11L12 4l8.500 7M6 9.500V20h12V9.500M10 20v-5.500h4V20'), '📍': p('M12 21s-6.500-6.200-6.500-11a6.500 6.500 0 0 1 13 0C18.500 14.800 12 21 12 21z') + '<circle cx="12" cy="10" r="2.300"/>', '🕍': p('M4 21V11l8-5 8 5v10zM12 6V3M9.500 21v-5a2.500 2.500 0 0 1 5 0v5M2.500 21h19'), '🏢': p('M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3'),
    '👤': person, '👩': person, '👦': person, '👥': people, '🎓': cap, '🎯': '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4.500"/><circle cx="12" cy="12" r=".8"/>', '🔗': link, '🏷': p('M3.500 12.500V4h8.500l8.500 8.500-8.500 8.500z') + '<circle cx="8" cy="8.500" r="1.300"/>',
    '➕': '<circle cx="12" cy="12" r="8.500"/>' + p('M12 8v8M8 12h8'), '✅': check, '✔': check, '☑': check, '🎤': mic, '🎙': mic, '📷': pic, '🖼': pic, '📎': p('M19 11l-7.500 7.500a4.500 4.500 0 0 1-6.400-6.400L13 4.300a3 3 0 0 1 4.300 4.300l-7.700 7.700a1.500 1.500 0 0 1-2.200-2.100L14.500 7'),
    '📁': folder, '📂': folder, '🗂': folder, '🔒': lock, '📌': p('M9 3.500h6l-.8 6 3.300 3.500h-11l3.300-3.500zM12 13v7.500'), '🚫': '<circle cx="12" cy="12" r="8.500"/>' + p('M6 6l12 12'), '⏸': '<circle cx="12" cy="12" r="8.500"/>' + p('M10 9v6M14 9v6'), '▶': p('M7.500 4.500l11 7.500-11 7.500z'),
    '🗑': trash, '🌐': '<circle cx="12" cy="12" r="8.500"/>' + p('M3.500 12h17M12 3.500c5 5 5 12 0 17M12 3.500c-5 5-5 12 0 17'), '➡': p('M4 12h15M13.500 6.500L19 12l-5.500 5.500'), '💬': p('M4 4.500h16a1.500 1.500 0 0 1 1.500 1.500v9.500A1.500 1.500 0 0 1 20 17h-8l-5 4v-4H4a1.500 1.500 0 0 1-1.500-1.500V6A1.500 1.500 0 0 1 4 4.500z'),
    '🍽': p('M7 3v7a2.500 2.500 0 0 0 5 0V3M9.500 3v18M17 21v-7h-2.500V8c0-3 1-5 2.500-5z'), '📊': p('M4 3.500V20.500H21M8 17v-5M12 17V8M16 17v-7'), '📢': p('M4 10v4h3.500l8 4.500v-13l-8 4.500zM18.500 9.500a4 4 0 0 1 0 5')
  };
  Object.assign(I, { '📵': I['🚫'], '⛔': I['🚫'], '❌': I['🚫'], '🗣': I['💬'], '🤝': check, '💡': '', '🔑': lock, '👴': person, '🤵': person, '👬': people, '⏹': I['⏸'], '➜': I['➡'], '✂': pen });   // '' = left out
  const DOT = { '🟢': 'g', '🟡': 'y', '🔴': 'r' };
  const RX = new RegExp('(' + Object.keys(I).concat(Object.keys(DOT)).join('|') + ')\\ufe0f?\\s?', 'gu');
  // with a symbol / only the word / only a sign at the very start (the rest of the line is somebody's text)
  const SYM = '.btn,.hbtn,.nbtn,.tabs2:not(.acctabs) button,.stat i,.tile i,.dbtn,.cmcall,.callb,.cbtn,.cmqa,.cmaddr,.acquick span,.acquick>span,.wpbtn span,.tgcnt,.task .m>span,.tmeta span,.cdadr,.fltbar button',
    WORD = '.chip,.acctabs button,.stat span,.tag:not(.userc),.k,th,label,label>span,.f>span,h2,h3,option,.cmbar>b,.bulkbar>b,.bulkbar>span,.sub,.navsec,.fltchip,.expvi b,.expci b,.expci span,.expvi span,.scope button,.empty,.tpt', LEAD = '.cr2,.lnote,.tsubj,.box>div,td,.ph>span';
  const svg = (k, solo) => `<svg class="ico${solo ? ' solo' : ''}" viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
  function node(t, mode) {
    const s = t.nodeValue; RX.lastIndex = 0; if (!RX.test(s)) return;
    const alone = !(t.parentNode.textContent || '').replace(RX, '').trim() && !t.parentNode.querySelector('svg,input');
    if (mode === 'lead' && !new RegExp('^\\s*' + RX.source, 'u').test(s)) return;
    const f = document.createElement('template'), e = x => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    let i = 0, h = '', n = 0; RX.lastIndex = 0;
    for (const m of s.matchAll(RX)) {
      if (mode === 'lead' && n) break;
      h += e(s.slice(i, m.index)); i = m.index + m[0].length; n++;
      h += DOT[m[1]] ? `<i class="dot ${DOT[m[1]]}"></i>` : mode === 'word' && !alone || t.parentNode.nodeName === 'OPTION' || !I[m[1]] ? '' : svg(m[1], alone);
    }
    f.innerHTML = h + e(s.slice(i)); if (t.parentNode.nodeName === 'OPTION') { t.nodeValue = f.content.textContent; return; }
    t.replaceWith(f.content);
  }
  function el(x) {
    const mode = x.matches(SYM) ? 'sym' : x.matches(WORD) ? 'word' : x.matches(LEAD) ? 'lead' : ''; if (!mode) return;
    if (x.nodeName === 'OPTION' && !x.hasAttribute('value')) return;   // its text is the value
    [...x.childNodes].forEach(c => { if (c.nodeType === 3) node(c, mode); });
  }
  function run(root) {
    if (root.nodeType === 3) root = root.parentNode;
    if (!root || root.nodeType !== 1 || root.closest('svg,textarea,#printarea')) return;
    el(root); root.querySelectorAll(SYM + ',' + WORD + ',' + LEAD).forEach(el);
    [root, ...root.querySelectorAll('input[placeholder^="🔍"]')].forEach(i => { if (i.placeholder) i.placeholder = i.placeholder.replace(/^🔍\s*/u, ''); });
  }
  new MutationObserver(L => { const S = new Set(); L.forEach(m => m.addedNodes.forEach(n => { if (n.nodeName !== 'svg' && n.isConnected) S.add(n); })); S.forEach(run); }).observe(document.body, { childList: true, subtree: true });
  return { run };
})();
