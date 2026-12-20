// YG Fund – SMS bot (Supabase Edge Function "sms").
// The owner texts from a basic (kosher) phone; this answers with donor info and adds to-dos.
// Works with Textillion (JSON webhook with an HMAC signature, reply through the Textillion REST API), Telnyx (JSON
// webhook, reply through the Telnyx API) or Twilio (form webhook, TwiML reply).
// Only team members whose phone is saved in table `team` get an answer – except a donor who texts a card (v2.52, Twilio
// only; see "a DONOR texts a card").
//
// Secrets (Supabase > Edge Functions > Secrets), never in the repo:
//   Textillion: TEXTILLION_API_KEY (tx_live_…, scope messages:send), TEXTILLION_WEBHOOK_SECRET (the webhook's signing secret)
//   Telnyx: TELNYX_API_KEY, TELNYX_PUBLIC_KEY      Twilio: TWILIO_AUTH_TOKEN
// Deploy with "Verify JWT" OFF (the phone company cannot send a Supabase login).

const ENV = (k: string) => (globalThis as any).Deno?.env.get(k) || (globalThis as any).process?.env?.[k] || '';
const SB_URL = () => ENV('SUPABASE_URL');
const SB_KEY = () => ENV('SUPABASE_SERVICE_ROLE_KEY') || ENV('SB_SECRET_KEY');
const TZ = 'America/New_York';
const MAX_REPLY = 480;   // ~7 Hebrew SMS parts

// ---------- small helpers ----------
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayS = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const addMonths = (s: string, n: number) => { const d = parse(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return iso(d); };
const validD = (s: string) => !!s && s >= '1990-01-01' && s <= '2100-01-01';
const money = (n: number) => { const v = Math.round(Number(n || 0) * 100) / 100, c = Math.round(Math.abs(v) * 100) % 100 !== 0; return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: c ? 2 : 0, maximumFractionDigits: 2 }); };   // cents shown when there are any
const shortD = (s: string) => { if (!s) return '—'; const [y, m, d] = s.split('-'); return +m + '/' + +d + '/' + y.slice(2); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const digits10 = (p: string) => String(p || '').replace(/\D/g, '').slice(-10);
const FREQM: Record<string, number> = { m1: 1, m3: 3, m6: 6, m12: 12 };
const hebFmt = new Intl.DateTimeFormat('en-u-ca-hebrew', { month: 'long', day: 'numeric' });
const YT = [['Elul', 1], ['Kislev', 10], ['Adar', 1], ['Adar II', 1], ['Nisan', 1]];
function nextYomTov(from: string) {
  const d = parse(addDays(from, 14));
  for (let i = 0; i < 400; i++) {
    const p = hebFmt.formatToParts(d), mo = (p.find(x => x.type === 'month') || {} as any).value, dy = +(p.find(x => x.type === 'day') || {} as any).value;
    if (YT.some(t => t[0] === mo && t[1] === dy)) return iso(d);
    d.setDate(d.getDate() + 1);
  }
  return addMonths(from, 3);
}
const addFreq = (s: string, f: string) => f === 'yt' ? nextYomTov(s) : (FREQM[f] ? addMonths(s, FREQM[f]) : null);

// ---------- Supabase REST (service key; this runs on the server only) ----------
function sbHeaders(extra: Record<string, string> = {}) {
  const k = SB_KEY(), h: Record<string, string> = { apikey: k, ...extra };
  if (!k.startsWith('sb_')) h.Authorization = 'Bearer ' + k;   // legacy JWT key
  return h;
}
async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(SB_URL() + path, { ...init, headers: sbHeaders((init.headers || {}) as Record<string, string>) });
  if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r;
}

// ---------- data cache (kept while the function stays warm) ----------
const C: any = { jlsVer: -1, JD: null, IDX: null, lastId: 0, S: { acct: {}, task: {}, call: {}, hist: {}, shul: {}, smsmore: {}, card: {}, smschg: {}, smsdon: {}, crm: {}, settings: { s: { defFreq: 'm12', maxYears: 5 } } } };
async function load() {
  const meta = await (await rest('/rest/v1/jls_meta?id=eq.1&select=version')).json();
  const ver = meta[0] ? meta[0].version : 0;
  if (ver && ver !== C.jlsVer) {
    const blob = await (await rest('/storage/v1/object/jls/jls.json.gz')).blob();
    const txt = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    C.JD = JSON.parse(txt); C.jlsVer = ver; buildIndex();
  }
  for (let g = 0; g < 200; g++) {
    const rows = await (await rest('/rest/v1/events?select=id,k,eid,p,by,at&id=gt.' + C.lastId + '&order=id.asc&limit=1000')).json();
    for (const r of rows) {
      if (!C.S[r.k]) continue;
      const cur = C.S[r.k][r.eid] || (C.S[r.k][r.eid] = {});
      Object.assign(cur, r.p);
      if (r.k === 'hist') { if (!cur.at) { cur.by = r.by; cur.at = r.at; } if (r.p && r.p.del) delete C.S.hist[r.eid]; }
    }
    if (rows.length) C.lastId = rows[rows.length - 1].id;
    if (rows.length < 1000) break;
  }
}
function buildIndex() {
  const by = new Map(), yg = new Map(), pl = new Map(), today = todayS();
  const prank = (d: string) => { d = (d || '').toLowerCase(); if (/cel|mobile|סעל/.test(d)) return /mother|wife|מאמע/.test(d) ? 1 : 0; if (/home|היים/.test(d)) return 2; return 3; };
  for (const a of C.JD.accounts) {
    a.ph.sort((x: any, y: any) => prank(x[0]) - prank(y[0]));
    a._s = (a.n + ' ' + a.h + ' ' + a.w + ' ' + a.wh + ' ' + a.a + ' #' + a.c + ' ' + a.ph.map((p: any) => p[1] + ' ' + p[1].replace(/\D/g, '')).join(' ')).toLowerCase();
    by.set(a.c, a);
  }
  for (const p of C.JD.payments) {
    const [, code, date, amt] = p;
    let g = yg.get(code); if (!g) yg.set(code, g = { total: 0, count: 0, last: '', lastAmt: 0, list: [] });
    g.total += amt; g.count++; g.list.push(p);
    if (validD(date) && date <= today && date > g.last) { g.last = date; g.lastAmt = amt; }
  }
  const eom = (() => { const d = parse(today); return iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); })();
  for (const c of C.JD.pledges) {
    const [, code, due, amt, , bal, , , , hold] = c;
    let g = pl.get(code); if (!g) pl.set(code, g = { open: 0, dueNow: 0, total: 0 });
    g.total += amt;
    if (!hold && bal > 0.009) { g.open += bal; if (!due || due <= eom) g.dueNow += bal; }
  }
  C.IDX = { by, yg, pl };
}
const SET = () => C.S.settings.s || {};
function ask(code: number) {
  const st = C.S.acct[code] || {}, g = C.IDX.yg.get(code), set = SET();
  const freq = st.freq || (!g ? 'none' : (set.skipOnce && g.count === 1 ? 'once' : set.defFreq || 'm12'));
  let next = st.nextAsk || null;
  if (!next && freq !== 'none' && freq !== 'once' && g && g.last) {
    if (g.last >= addMonths(todayS(), -12 * (+set.maxYears || 5))) next = addFreq(g.last, freq);
  }
  return { freq, next, st };
}
const nm = (a: any) => a.h || a.n;
async function addEvents(rows: any[], by: string) {
  await rest('/rest/v1/events', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(rows.map(r => ({ ...r, by }))) });
}

// ---------- find a donor by name / phone / #number ----------
const skelW = (x: string) => String(x || '').toLowerCase().replace(/[\u0591-\u05C7]/g, '').replace(/ײ/g, 'יי').replace(/װ/g, 'וו').replace(/[עאaeiouy'"״׳]/g, '').replace(/(.)\1+/g, '$1');
const FINAL: Record<string, string> = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const fz = (x: string) => String(x || '').toLowerCase().replace(/[\u0591-\u05C7'"״׳]/g, '').replace(/[ךםןףץ]/g, c => FINAL[c]).replace(/ײ/g, 'יי').replace(/װ/g, 'וו').replace(/ױ/g, 'וי').replace(/ה$/, 'א');   // final ה / א are spelled both ways
const fzK = (x: string) => fz(x).replace(/[עאיוaeiouy]/g, '').replace(/(.)\1+/g, '$1');
const tolOf = (w: string) => w.length <= 3 ? 0 : w.length <= 6 ? 1 : 2;
function lev(a: string, b: string) { const m = a.length, n = b.length; if (!m) return n; if (!n) return m; let p = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[n]; }
// how far a typed word is from a name word: 0 = the name word starts with it; else typos against the same-length start
function wordDist(q: { w: string, k: string }, t: { w: string, k: string }) {
  if (t.w.startsWith(q.w) || (q.k && t.k.startsWith(q.k))) return 0;
  const dk = q.k ? lev(q.k, t.k.slice(0, q.k.length)) : 9;   // typos in the skeleton count only for longer words
  return Math.min(lev(q.w, t.w.slice(0, q.w.length)), lev(q.w, t.w.slice(0, q.w.length + 1)), dk <= (q.k.length >= 5 ? 1 : 0) ? dk : 9);
}
function find(q: string, only?: Map<number, any>) {
  q = q.trim().toLowerCase();
  const num = q.replace(/^#/, '');
  if (/^\d{1,7}$/.test(num) && C.IDX.by.has(+num) && (!only || only.has(+num))) return [C.IDX.by.get(+num)];
  const words = q.split(/\s+/).filter(Boolean), qd = q.replace(/\D/g, '');
  let L = C.JD.accounts.filter((a: any) => (!only || only.has(a.c)) && ((words.length && words.every(w => a._s.includes(w))) || (qd.length >= 7 && a._s.includes(qd))));
  // v1.82: nothing found → compare without vowel letters / doubled letters (Yiddish spellings vary: טענענבוים / טעננבוים)
  if (!L.length && words.length && !qd) { const K = words.map(skelW).filter(Boolean); if (K.length) L = C.JD.accounts.filter((a: any) => (!only || only.has(a.c)) && K.every(k => (a._k || (a._k = skelW(a._s))).includes(k))); }
  // v1.82 (owner: "פייוו ברעכער" should find פייוויל ברעכער, also when not spelled well): every word must match the
  // start of a name word, loosely – without vowel letters (ע א י ו), final letters as normal ones, and 1–2 typos allowed
  if (!L.length && words.length && !qd) {
    const Q = words.map(w => ({ w: fz(w), k: fzK(w) })).filter(x => x.w);
    const sc = (a: any) => { const T = a._t || (a._t = String(a.h + ' ' + a.n + ' ' + a.w + ' ' + a.wh).toLowerCase().split(/[\s,.\-]+/).filter((t: string) => t && !/['"״׳]/.test(t)).map((t: string) => ({ w: fz(t), k: fzK(t) })));
      let tot = 0; for (const q of Q) { let best = 9; for (const t of T) { best = Math.min(best, wordDist(q, t)); if (!best) break; } if (best > tolOf(q.w)) return -1; tot += best; } return tot; };
    const R: [any, number][] = []; for (const a of C.JD.accounts) { if (only && !only.has(a.c)) continue; const d = sc(a); if (d >= 0) R.push([a, d]); }
    const m = Math.min(...R.map(r => r[1])); L = R.filter(r => r[1] === m).map(r => r[0]);   // only the closest ones
    (L as any).fz = true;
  }
  L.sort((x: any, y: any) => ((C.IDX.yg.get(y.c) || {}).total || 0) - ((C.IDX.yg.get(x.c) || {}).total || 0));
  return L;
}
function pickOne(q: string, only?: Map<number, any>): { a?: any, msg?: string } {
  if (!q.trim()) return { msg: 'שרייבט א נאמען נאכן ווארט.' };
  const L = find(q, only), fzy = !!(L as any).fz;
  if (!L.length) return { msg: 'נישט געפונען: ' + q };
  if (L.length === 1) return { a: L[0], fz: fzy } as any;
  // exact Hebrew/English full-name match wins
  const ex = L.filter((a: any) => [a.h, a.n].some(v => (v || '').toLowerCase().endsWith(q.trim().toLowerCase())));
  if (ex.length === 1) return { a: ex[0] };
  return { msg: L.length + ' געפונען, שיקט נאכאמאל מיט דעם #נומער:\n' + L.slice(0, 6).map((a: any) => '#' + a.c + ' ' + nm(a) + (a.a ? ', ' + a.a.split(',')[0] : '')).join('\n') };
}

// ---------- commands ----------
// v1.82 (owner: "easier, not a whole speech"): one Hebrew letter is enough (ט א ב ג ה פ ק נ ש ת), plurals and
// other spellings work, and the command word may also come last or on its own line ("טענענבוים ב").
const CMDS: [string[], string][] = [
  [['טעלעפאן', 'טעלעפאנען', 'טעל', 'נומער', 'נומערן', 'phone', 'tel', 'p', 'ט'], 'phone'],
  [['אדרעס', 'אדרעסן', 'אדרעסע', 'address', 'addr', 'a', 'א'], 'address'],
  [['באלאנס', 'בעלענס', 'חוב', 'balance', 'bal', 'b', 'ב'], 'balance'],
  [['אינפא', 'info', 'i'], 'info'],
  [['געגעבן', 'נדבות', 'נדבה', 'באצאלט', 'באצאלונגען', 'באצאלונגן', 'באצאלונג', 'פעימענטס', 'given', 'gave', 'paid', 'payments', 'g', 'ג', 'גג', 'gg'], 'given'],
  [['היינט', 'today', 't', 'ה'], 'today'],
  [['פלעדזשעס', 'פלעדזשעס', 'פלעדזש', 'pledges', 'pl', 'פ'], 'pledges'],
  [['געקאלט', 'called', 'c', 'ק'], 'called'],
  [['טאדו', 'טודו', 'todo', 'td', '+'], 'todo'],
  [['נאטיץ', 'נאטיצן', 'note', 'n', 'נ'], 'note'],
  [['שול', 'שולן', 'shul', 's', 'ש'], 'shul'],
  [['תלמידים', 'תלמיד', 'קינדער', 'students', 'kids', 'ת'], 'students'],
  [['טשארדזש', 'טשארזש', 'טארזש', 'טארדזש', 'charge', 'chg', '$'], 'charge'],
  [['הילף', 'help', '?', 'h', '؟'], 'help']
];
const FILLER = /^(נאמען|name|פון|ביי|אלע|אלעס|כל|all|לעצטע|יאר|דעם|די|-|–|:|→)$/;
// v1.85 (owner): "ג אלע name" (or "גג name") = EVERY payment of that account, not only the last 12 months
const ALLW = /^(אלע|אלעס|כל|all|גג|gg)$/i;
// every payment, newest first, with a subtotal line per English year; a long list is sent in parts ("מער", v1.86)
function allPays(head: string, L: any[], di: number, ai: number, ri: number) {
  const P = L.filter((x: any) => !x[ri] && validD(x[di])).sort((x: any, y: any) => y[di].localeCompare(x[di]) || (y[0] || 0) - (x[0] || 0));
  if (!P.length) return head + '\nקיין באצאלונגען';
  const sum = (A: any[]) => A.reduce((s: number, x: any) => s + (+x[ai] || 0), 0);
  const out = [head, 'אלע באצאלונגען: ' + money(sum(P)) + ' (' + P.length + ')'];
  let yr = '';
  for (const x of P) {
    if (x[di].slice(0, 4) !== yr) { yr = x[di].slice(0, 4); const Y = P.filter((z: any) => z[di].startsWith(yr)); out.push('— ' + yr + ': ' + money(sum(Y)) + ' (' + Y.length + ')'); }
    out.push(shortD(x[di]) + ' ' + money(x[ai]));
  }
  return out.join('\n');
}
const HELP = 'נאמען = אלעס\n' +   // owner (2026-12): short, ~3 SMS parts instead of 5 – same commands
  'ט טעל · א אדרעס · ב באלאנס\n' +
  'ג געגעבן · גג אלע · ק געקאלט\n' +
  'ש שול · ה היינט · פ פלעדזשעס\n' +
  '+ טעקסט = To-Do · 📷 = אפיס\n' +
  'טשארדזש נאמען 180 = 💳 געשפארטע קארטל\n' +
  'טשארדזש נאמען קארטל 12/28 180 = 💳 נייע\n' +
  'נ נאמען: טעקסט = נאטיץ\n' +
  'מער = נאך\n' +
  'ביישפיל: ב טענענבוים';

// ---------- 🎓 tuition mode (owner, v1.70) ----------
// A team member whose name is checked in Settings > users "🎓 SMS" (setting smsTu {name: true}), or whose access is
// tuition only (team.perms = ['tuition']), gets tuition (שכר לימוד) answers: families from jls/jls-tuition.json.gz.
// Balance the JLS way: all bills not on hold − all payments not refunded (credit = negative).
const isTuMember = (m: any) => !!(SET().smsTu || {})[m.name] || (Array.isArray(m.perms) && m.perms.length > 0 && m.perms.every((p: string) => p === 'tuition'));
async function loadTU() {
  if (C.TU && C.TUver === C.jlsVer) return;
  let r: Response;
  try { r = await rest('/storage/v1/object/jls/jls-tuition.json.gz'); }
  catch (_) { C.TU = { payments: [], charges: [], students: [] }; C.TUF = new Map(); C.TUver = C.jlsVer; return; }
  const blob = await r.blob();
  C.TU = JSON.parse(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text());
  const F = new Map<number, any>(), G = (c: number) => F.get(c) || (F.set(c, { ch: [], pay: [], kids: [] }), F.get(c));
  (C.TU.charges || []).forEach((c: any) => G(+c[1]).ch.push(c));
  (C.TU.payments || []).forEach((p: any) => G(+p[1]).pay.push(p));
  (C.TU.students || []).forEach((k: any) => G(+k[1]).kids.push(k));
  C.TUF = F; C.TUver = C.jlsVer;
}
function tuFam(code: number) {
  const f = C.TUF.get(code) || { ch: [], pay: [], kids: [] }, today = todayS();
  let bills = 0, billsDue = 0, paid = 0, last: any = null;
  for (const c of f.ch) { if (c[7]) continue; bills += +c[3] || 0; if (c[2] && c[2] <= today) billsDue += +c[3] || 0; }
  for (const p of f.pay) { if (p[7]) continue; paid += +p[3] || 0; if (p[2] && p[2] <= today && (!last || p[2] > last[2])) last = p; }
  const bal = Math.round((bills - paid) * 100) / 100;
  let due = Math.round((billsDue - paid) * 100) / 100; if (due < 0) due = Math.max(due, Math.min(bal, 0));
  return { f, bal, due, last };
}
const tuBalTxt = (n: number) => n < -0.004 ? 'קרעדיט ' + money(-n) : money(n);
const TUHELP = 'נאמען = אלעס\n' +
  'ט טעל · א אדרעס · ב באלאנס\n' +
  'ג באצאלט · גג אלע · ת תלמידים\n' +
  'ה היינט · + טעקסט = To-Do\n' +
  '📷 = אפיס · נ נאמען: טעקסט = נאטיץ\n' +
  'מער = נאך\n' +
  'ביישפיל: ב טענענבוים';
async function tuAnswer(cmd: string, rest: string, member: any, all = false): Promise<string> {
  await loadTU();
  const me = member.name, today = todayS();
  if (cmd === 'help') return TUHELP;
  if (cmd === 'todo') {
    if (!rest) return 'שרייבט: טאדו און וואס צו טון';
    await addEvents([{ k: 'task', eid: uid(), p: { title: rest, due: today, who: me, who2: '', code: '', pri: 'norm', note: '📱 SMS', repeat: '', done: false, priv: false, area: 'tu', cat: 'proj', from: me, created: new Date().toISOString() } }], me);
    return '✓ צוגעלייגט צו To-Do: ' + rest;
  }
  if (cmd === 'note') {
    const i = rest.indexOf(':');
    if (i < 1) return 'שרייבט: נאטיץ נאמען: טעקסט';
    const r = pickOne(rest.slice(0, i), C.TUF); if (!r.a) return r.msg!;
    const note = rest.slice(i + 1).trim(); if (!note) return 'וואס איז די נאטיץ?';
    await addEvents([{ k: 'hist', eid: uid(), p: { code: r.a.c, text: '📱 ' + note, area: 'tu' } }], me);
    return '✓ נאטיץ ביי ' + nm(r.a);
  }
  if (cmd === 'today') {
    const out: string[] = [];
    for (const [, x] of Object.entries(C.S.task) as any) {
      if (!x.title || x.done || x.del || x.area !== 'tu' || (x.due && x.due > today)) continue;
      if (x.priv && (x.owner || '').toLowerCase() !== member.email.toLowerCase()) continue;
      if ((Array.isArray(x.whos) ? x.whos : [x.who, x.who2]).includes(me)) out.push('• ' + x.title);
    }
    const mine: string[] = [];
    for (const [c, st] of Object.entries(C.S.acct) as any) {
      if (st.tuWho !== me || !C.TUF.has(+c) || !C.IDX.by.has(+c)) continue;
      const t = tuFam(+c); if (t.due > 0.5) { const a = C.IDX.by.get(+c); mine.push('• ' + nm(a) + ' ' + money(t.due) + (a.ph[0] ? ' ' + a.ph[0][1] : '')); }
    }
    if (!out.length && !mine.length) return '🎉 גארנישט פאר היינט';
    return 'היינט (' + (out.length + mine.length) + '):\n' + out.slice(0, 8).concat(mine.slice(0, 6)).join('\n');
  }
  if (cmd === 'shul' && rest) return shulInfo(rest);
  if (['pledges', 'called', 'shul'].includes(cmd)) return TUHELP;
  const r = pickOne(rest, C.TUF); if (!r.a) return r.msg!;
  const a = r.a, T = tuFam(a.c);
  const phones = a.ph.slice(0, 3).map((x: any) => (x[0] ? x[0] + ' ' : '') + x[1]).join('\n') || 'קיין טעלעפאן';
  const kidsNow = T.f.kids.filter((k: any) => !k[8] || k[8] >= today);
  const kidTxt = (k: any) => ((k[4] || k[2] || '') + ' ' + (k[5] || k[3] || '')).trim() + (k[6] ? ' (' + k[6] + ')' : '');
  if (cmd === 'phone') return nm(a) + '\n' + phones;
  if (cmd === 'address') return nm(a) + '\n' + (a.a || 'קיין אדרעס');
  if (cmd === 'balance') return nm(a) + '\nבאלאנס: ' + tuBalTxt(T.bal) + (T.due > 0.5 ? '\nפעליג יעצט: ' + money(T.due) : '');
  if (cmd === 'students') return nm(a) + '\n' + (kidsNow.length ? kidsNow.map(kidTxt).join('\n') : 'קיין תלמידים יעצט');
  if (cmd === 'given' && all) return allPays(nm(a) + ' #' + a.c, T.f.pay, 2, 3, 7);
  if (cmd === 'given') {
    const yearAgo = addMonths(today, -12);
    const L = T.f.pay.filter((p: any) => !p[7] && p[2] && p[2] >= yearAgo && p[2] <= today).sort((x: any, y: any) => y[2].localeCompare(x[2]));
    if (!L.length) return nm(a) + '\nלעצטע יאר: גארנישט באצאלט' + (T.last ? '\nלעצטע מאל: ' + money(T.last[3]) + ' ' + shortD(T.last[2]) : '');
    return nm(a) + '\nלעצטע יאר: ' + money(L.reduce((s: number, p: any) => s + (+p[3] || 0), 0)) + ' (' + L.length + ')\n' + L.slice(0, 6).map((p: any) => shortD(p[2]) + ' ' + money(p[3])).join('\n');
  }
  const last = Object.values(C.S.hist).filter((h: any) => h.code === a.c).sort((x: any, y: any) => (y.at || '').localeCompare(x.at || ''))[0] as any;
  return [nm(a) + ' #' + a.c, phones, a.a || '',
    'באלאנס: ' + tuBalTxt(T.bal) + (T.due > 0.5 ? ' · פעליג יעצט: ' + money(T.due) : ''),
    T.last ? 'לעצטע באצאלונג: ' + money(T.last[3]) + ' ' + shortD(T.last[2]) : 'קיין באצאלונגען',
    kidsNow.length ? '🎓 ' + kidsNow.map(kidTxt).join(', ') : '',
    last ? '💬 ' + String(last.text).slice(0, 60) : ''].filter(Boolean).join('\n');
}

// 🕍 "שול name" (v1.71): one shul's details – Yiddish/English/short name, address, rabbi, phone, nusach, donors.
// v1.82 (owner): "ש מאנטריאל" = every shul in that city/area (Yiddish or English name of the place)
const SHUL_CITIES: [string[], RegExp, string][] = [
  [['מאנטריאל', 'מונטריאל', 'montreal', 'אוטרמאנט', 'outremont'], /outremont|montr[eé]al|boisbriand|mile end|\bqc\b/i, 'מאנטריאל'],
  [['קרית יואל', 'קרית', 'kj', 'kiryas joel', 'monroe', 'מאנרא'], /monroe|\bkj\b|10950/i, 'קרית יואל'],
  [['מאנסי', 'monsey'], /monsey|10952/i, 'מאנסי'],
  [['ספרינג וואלי', 'spring valley'], /spring valley|10977/i, 'ספרינג וואלי'],
  [['וויליאמסבורג', 'ווילי', 'williamsburg', 'wburg'], /williamsburg|11211|11249|11206/i, 'וויליאמסבורג'],
  [['בארא פארק', 'בארא', 'boro park', 'borough park', 'bp'], /boro(ugh)? park|11219|11204|11218/i, 'בארא פארק'],
  [['לעיקוואד', 'לייקוואוד', 'lakewood'], /lakewood|08701/i, 'לעיקוואד'],
  [['מידוואוד', 'midwood', 'flatbush', 'פלעטבוש'], /midwood|flatbush|11230|11210/i, 'מידוואוד'],
];
function shulCity(words: string[]) {
  if (!words.length || words.length > 2) return null;
  const Q = words.map(w => ({ w: fz(w), k: fzK(w) }));
  return SHUL_CITIES.find(([keys]) => keys.some(key => { const T = key.split(' ').map(t => ({ w: fz(t), k: fzK(t) })); return T.length === Q.length && Q.every((q, i) => q.w === T[i].w || (q.w.length >= 3 && wordDist(q, T[i]) <= tolOf(q.w) && T[i].w.length - q.w.length <= 2)); })) || null;
}
function shulInfo(q: string, strict = false) {
  const norm = (x: any) => String(x || '').toLowerCase().replace(/[\u0591-\u05C7]/g, '').replace(/["'״׳\-–,.:;()]/g, ' ').replace(/\s+/g, ' ').trim();
  // v1.82 (owner typed "ווערפעלעט" for ווערפלעט, and "שול נאמען - ווערפלעט" from the help text): skip filler words,
  // and if nothing matches, compare a "skeleton" without vowel letters (ע א ַ ָ, doubled letters, ײ/װ) – Yiddish spellings vary
  const words = norm(q).split(' ').filter(w => w && !/^(שול|שולן|נאמען|name|shul|info|אינפא|\+|און)$/.test(w));
  const skel = (x: string) => norm(x).replace(/[ײ]/g, 'יי').replace(/[װ]/g, 'וו').replace(/[עאaeiouy]/g, '').replace(/(.)\1+/g, '$1');
  const all = Object.entries(C.S.shul).filter(([, x]: any) => !x.del).map(([id, x]: any) => ({ id, ...x }));
  const hay = (s: any) => [s.name, s.eng, s.short, s.addr, s.rabbi].join(' ');
  q = words.join(' ') || q;
  const city = shulCity(words);
  if (city) {
    const S = all.filter((sh: any) => city[1].test([sh.city, sh.addr, sh.zip].join(' '))).sort((a: any, b: any) => String(a.name).localeCompare(String(b.name), 'he'));
    if (!S.length) return 'קיין שולן אין ' + city[2];
    return '🕍 ' + S.length + ' שולן אין ' + city[2] + ':' + S.map((sh: any) => '\n• ' + sh.name).join('');   // long lists go in parts ("מער")
  }
  // "ש וויליאמסבורג סקווירא": a place word first or last narrows the search to that place
  if (words.length > 1) for (const [i, rest] of [[0, words.slice(1)], [words.length - 1, words.slice(0, -1)]] as [number, string[]][]) {
    const c = shulCity([words[i]]); if (!c) continue;
    const inC = all.filter((sh: any) => c[1].test([sh.city, sh.addr, sh.zip].join(' ')));
    if (inC.length) { all.splice(0, all.length, ...inC); words.splice(0, words.length, ...rest); }
    break;
  }
  let L = words.length ? all.filter((s: any) => { const h = norm(hay(s)); return words.every(w => h.includes(w)); }) : [];
  if (!L.length && words.length) L = all.filter((s: any) => { const h = skel(hay(s)); return words.every(w => skel(w) && h.includes(skel(w))); });
  if (!L.length && words.length && !strict) {   // v1.82: loose, like donor names (start of a word, 1–2 typos)
    const Q = words.map(w => ({ w: fz(w), k: fzK(w) })).filter(x => x.w);
    const R: [any, number][] = [];
    for (const sh of all) { const T = [sh.name, sh.eng, sh.short].join(' ').toLowerCase().split(/[\s,.\-–]+/).filter(Boolean).map((t: string) => ({ w: fz(t), k: fzK(t) }));
      let tot = 0, ok = true; for (const q of Q) { let b = 9; for (const t of T) b = Math.min(b, wordDist(q, t)); if (b > tolOf(q.w)) { ok = false; break; } tot += b; } if (ok) R.push([sh, tot]); }
    const m = Math.min(...R.map(r => r[1])); L = R.filter(r => r[1] === m).map(r => r[0]);
  }
  q = words.join(' ') || q;
  if (!L.length) return 'קיין שול געפונען: ' + q;
  if (L.length > 1) {
    const ex = L.filter((s: any) => [s.name, s.eng, s.short].some(v => norm(v) === norm(q)));
    if (ex.length !== 1) return L.length + ' שולן:\n' + L.map((s: any) => '• ' + s.name + (s.eng && s.eng !== s.name ? ' / ' + s.eng : '') + (s.zip ? ' ' + s.zip : '')).join('\n') + '\nשיקט מיט מער פונעם נאמען';
    L.splice(0, L.length, ex[0]);
  }
  const s: any = L[0], n = Object.values(C.S.acct).filter((a: any) => a.shul === s.id).length;
  return ['🕍 ' + s.name, s.eng && s.eng !== s.name ? s.eng : '', s.addr || '', s.rabbi ? 'רב: ' + s.rabbi : '', s.phone ? 'טעל: ' + s.phone : '', s.nusach ? 'נוסח: ' + s.nusach : '',
    n ? n + ' נדבנים' : '', s.paused ? '(אפגעשטעלט)' : '', s.notes ? '📝 ' + s.notes : ''].filter(Boolean).join('\n');
}

// ---------- 💳 charge a SAVED card by text (owner, v1.99) ----------
// "טשארדזש name 180" → asks "…? ענטפערט: יא"; "יא" within 10 minutes charges Sola's saved token (event kind card,
// id = code, written by the app's 💳 Charge with "Save card"). Never a card number by SMS (PCI): a new card is
// charged from the app on the computer. The pending question is kept per phone as event kind smschg (id = 10 digits).
// On approval the same events as the "sola" function: chg, hist, task "💳 ענטער אין JLS" (setting chgWho, else every admin).
async function chgAdmins(fallback: string): Promise<string[]> {
  const team = await (await rest('/rest/v1/team?select=name,is_admin')).json().catch(() => []);
  const a = (Array.isArray(team) ? team : []).filter((t: any) => t.is_admin && t.name).map((t: any) => String(t.name));
  return a.length ? a : [fallback];
}
let pendNew: any = null;
const YES_W = /^(יא|יאָ|yes|y|ja|כן|אקעי|ok|okay)$/i;
// v2.53 (owner): a team member may also give a NEW card: "טשארדזש name 4111 1111 1111 1111 12/28 180". The card goes
// straight to Sola (cc:save → token; only last4 kept), the text is deleted from Twilio (see handle), and "יא" charges
// the token; on approval the card is saved on that account (event kind card), like the app's "Save card".
const CHG_HOW = 'שרייבט: טשארדזש נאמען קארטל עקספייערי סכום\nלמשל: טשארדזש פייוויל ברעכער 4111 1111 1111 1111 12/28 180';
async function chargeAskCard(pc: any): Promise<string> {
  try {
    if (pc.err) return String(pc.err).replace(DON_HOW, CHG_HOW);
    const who = String(pc.other || '').trim();
    if (!who) return '⚠️ עס פעלט דער נאמען.\n' + CHG_HOW;
    const r = pickOne(who); if (!r.a) return r.msg!;
    if (!ENV('SOLA_XKEY')) return '⚠️ SOLA_XKEY איז נישט אריינגעלייגט אין Supabase.';
    const d = await solaSave(pc, 'sms team card save #' + r.a.c);
    if (d.xResult !== 'A' || !d.xToken) return '❌ Sola האט נישט אנגענומען די קארטל' + (d.xError ? ': ' + String(d.xError).slice(0, 80) : '') + '\nקוקט איבער דעם נומער און די עקספייערי.';
    const last4 = String(d.xMaskedCardNumber || '').slice(-4), type = String(d.xCardType || '');
    pendNew = { code: r.a.c, amt: pc.amt, at: new Date().toISOString(), token: String(d.xToken), last4, type, exp: pc.exp, newCard: true };
    return '💳 טשארדזשן ' + money(pc.amt) + ' אויף נייע ' + (type || 'קארטל') + ' ••' + last4 + '\nפאר ' + nm(r.a) + ' (#' + r.a.c + ')?\nענטפערט: יא';
  } finally { pc.pan = ''; }
}
async function chargeAsk(rest: string): Promise<string> {
  const pc = parseCardText(rest);
  if (pc) return chargeAskCard(pc);
  const W = rest.split(' '), ai = W.map(w => w.replace(/[$,]/g, '')).findLastIndex(w => /^\d+(\.\d{1,2})?$/.test(w));
  if (ai < 0) return 'שרייבט: טשארדזש נאמען סכום\nלמשל: טשארדזש פייוויל ברעכער 180';
  const amt = Math.round(+W[ai].replace(/[$,]/g, '') * 100) / 100, who = W.filter((_, i) => i !== ai).join(' ');
  if (!(amt > 0) || amt > 25000) return 'דער סכום איז נישט גוט: ' + W[ai];
  const r = pickOne(who); if (!r.a) return r.msg!;
  const card = (C.S.card || {})[r.a.c];
  if (!card || !card.token || card.del) return '💳 ' + nm(r.a) + ' (#' + r.a.c + ') האט נישט קיין געשפארטע קארטל.\nא נייע קארטל טשארדזשט מען פונעם קאמפיוטער (💳 Charge ביים אקאונט).';
  pendNew = { code: r.a.c, amt, at: new Date().toISOString() };
  return '💳 טשארדזשן ' + money(amt) + ' אויף ' + (card.type || 'קארטל') + ' ••' + card.last4 + '\nפאר ' + nm(r.a) + ' (#' + r.a.c + ')?\nענטפערט: יא';
}
async function chargeDo(pd: any, m: any): Promise<string> {
  const a = C.IDX.by.get(pd.code), card = pd.newCard ? { token: pd.token, last4: pd.last4, type: pd.type } : (C.S.card || {})[pd.code];
  if (!a || !card || !card.token || card.del) return '⚠️ די קארטל איז שוין נישט געשפארט.';
  if (!ENV('SOLA_XKEY')) return '⚠️ SOLA_XKEY איז נישט אריינגעלייגט אין Supabase.';
  const invoice = 'YG' + pd.code + '-' + Date.now().toString(36).toUpperCase();
  const r = await fetch('https://x1.cardknox.com/gatewayjson', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    xKey: ENV('SOLA_XKEY'), xVersion: '5.0.0', xSoftwareName: 'YG Fund', xSoftwareVersion: '1.0', xCommand: 'cc:sale',
    xAmount: pd.amt.toFixed(2), xToken: card.token, xInvoice: invoice, xCustom01: String(pd.code), xCustom02: String(m.name).slice(0, 40), xDescription: 'YG Fund (SMS)' }) });
  const d: any = await r.json().catch(() => ({}));
  const ref = String(d.xRefNum || ''), last4 = String(d.xMaskedCardNumber || '').slice(-4) || card.last4 || '', type = d.xCardType || card.type || '';
  console.log('sms charge', JSON.stringify({ code: pd.code, amt: pd.amt, by: m.name, result: d.xResult, status: d.xStatus, error: d.xError, ref }));
  if (d.xResult !== 'A') return '❌ ' + (d.xStatus || 'Declined') + (d.xError ? ': ' + d.xError : '') + '\n' + nm(a) + ' ' + money(pd.amt);
  const now = new Date().toISOString(), who = Array.isArray(SET().chgWho) && SET().chgWho.length ? SET().chgWho : await chgAdmins(m.name);
  const desc = money(pd.amt) + ' · ' + type + ' ••' + last4 + ' · Ref #' + ref + (d.xAuthCode ? ' · Auth ' + d.xAuthCode : '');
  const ev: any[] = [
    { k: 'chg', eid: ref || invoice, p: { code: pd.code, amt: pd.amt, camp: 0, note: '📱 SMS', last4, type, ref, auth: d.xAuthCode || '', invoice, at: now, by: m.name, saved: !pd.newCard } },
    { k: 'hist', eid: uid(), p: { code: pd.code, text: '💳 טשארדזשט (SMS' + (pd.newCard ? ', נייע קארטל' : '') + ') ' + desc } },
    { k: 'task', eid: 'chg-' + (ref || invoice), p: { title: '💳 ענטער אין JLS: ' + nm(a) + ' #' + pd.code + ' – ' + desc + ' – טשארדזשט דורך ' + m.name, code: pd.code, cat: 'proj', pri: 'high', due: now.slice(0, 10), whos: who, who: who[0] || '', who2: who[1] || '', note: '📱 SMS\nInvoice ' + invoice, from: m.name, created: now, chg: ref || invoice, done: false, priv: false } },
  ];
  if (pd.newCard) ev.push({ k: 'card', eid: String(pd.code), p: { token: pd.token, last4, type, exp: pd.exp || '', at: now, by: m.name, del: false } });   // v2.53: saved for next time
  await addEvents(ev, m.name);
  return '✅ Approved ' + money(pd.amt) + '\n' + nm(a) + ' · ' + type + ' ••' + last4 + '\nRef #' + ref + (pd.newCard ? '\n💾 קארטל געשפארט' : '') + '\n🗂️ צוגעלייגט: ענטער אין JLS';
}

// ---------- 💳 a DONOR texts a card (owner, v2.52) ----------
// A number that is not on the team texts: card number, expiry, amount, e.g. "4111 1111 1111 1111 12/28 $500". No CVV
// (Sola agreed, per the owner); a CVV sent anyway is dropped and never used. The card number goes straight to Sola
// (cc:save → reusable xToken) and is never written anywhere – not in events, not in the logs; only last4 is kept.
// Afterwards the text itself is deleted from Twilio (DELETE Messages/<sid>). A donor whose phone is on an account
// with a saved card may text just the amount ("$500"). Each request is event kind `smsdon` (id = uid, p {ph, code,
// amt, token, last4, type, exp, at, n, st open|busy|done|decl|no}); every admin with a phone gets "… ענטפערט 1";
// "1" (or "1 n" when more are open) charges it, "0" / "0 n" cancels. Open for 24 hours. At most 3 per phone a day
// (against card testing). Campaign: setting smsDonCamp (number), else none.
const DON_TTL = 24 * 3600e3, DON_MAX_DAY = 3, DON_MAX_AMT = 25000, BY_DONOR = '📱 נדבן (SMS)';
const DON_HOW = 'צו געבן א נדבה, שיקט: קארטל נומער, עקספייערי, סכום\nלמשל: 4111 1111 1111 1111 12/28 $180';
const fmtPh = (d: string) => d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : d;
function luhn(s: string) {
  let sum = 0, alt = false;
  for (let i = s.length - 1; i >= 0; i--) { let d = s.charCodeAt(i) - 48; if (alt) { d *= 2; if (d > 9) d -= 9; } sum += d; alt = !alt; }
  return sum % 10 === 0;
}
// null = not a card text; {err} = a card text with a problem (the answer); else {pan, exp MMYY, amt}
function parseCardText(body: string): any {
  const t = String(body || '').replace(/[‎‏‪-‮]/g, ' ').replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
    .replace(/\$\s+/g, '$').replace(/\s*\/\s*/g, '/');
  const W = t.split(/\s+/).map(w => w.replace(/^[,;:]+|[,;:.]+$/g, '')).filter(Boolean);
  const isD = (w: string) => /^\d+(-\d+)*$/.test(w), pri = [16, 15, 14, 13, 19, 17, 18];
  const EXP = /^(?:exp\W*)?(0?[1-9]|1[0-2])[\/.\-](\d{2}|20\d{2})$/i;
  let best: any = null;
  for (let i = 0; i < W.length; i++) {
    let s = '';
    for (let j = i; j < W.length && isD(W[j]); j++) {
      s += W[j].replace(/-/g, ''); if (s.length > 19) break;
      if (s.length >= 13 && luhn(s)) { const r = pri.indexOf(s.length); if (!best || r < best.r) best = { i, j, s, r }; }
    }
  }
  if (!best) return /\d{13,}/.test(t.replace(/[ -]/g, '')) && W.some(w => EXP.test(w)) ? { err: '⚠️ דער קארטל נומער איז נישט ריכטיג.\n' + DON_HOW } : null;
  const rest = W.filter((_, k) => k < best.i || k > best.j);
  const expK = rest.findIndex(w => EXP.test(w));
  if (expK < 0) return { err: '⚠️ עס פעלט די עקספייערי (חודש/יאר).\n' + DON_HOW };
  const e = rest[expK].match(EXP)!, exp = e[1].padStart(2, '0') + e[2].slice(-2), now = new Date();
  if ((2000 + +exp.slice(2)) * 12 + +exp.slice(0, 2) < now.getFullYear() * 12 + now.getMonth() + 1) return { err: '⚠️ די קארטל איז שוין עקספייערט (' + exp.slice(0, 2) + '/' + exp.slice(2) + ').' };
  const R: string[] = [];
  for (let k = 0; k < rest.length; k++) {
    if (k === expK) continue;
    if (/^(cvv|cvc|cvv2|cid|csc|code)\W*\d*$/i.test(rest[k])) { if (!/\d/.test(rest[k])) k++; continue; }   // a CVV: dropped
    R.push(rest[k]);
  }
  // the amount; "#123" is an account number (team "טשארדזש #123 …"), never an amount
  const N = R.map((w, k) => ({ k, d: /\$/.test(w), v: w.replace(/[^\d.]/g, '').replace(/\.$/, '') })).filter(x => !/^#\d+$/.test(R[x.k]) && /^\d+(\.\d{1,2})?$/.test(x.v));
  const D = N.filter(x => x.d), pick = D.length === 1 ? D[0] : (!D.length && N.length === 1 ? N[0] : null);
  if (!pick) return { err: N.length ? '⚠️ שרייבט דעם סכום מיט א $, למשל $180.' : '⚠️ עס פעלט דער סכום, למשל $180.\n' + DON_HOW };
  const amt = Math.round(+pick.v * 100) / 100;
  if (!(amt >= 1) || amt > DON_MAX_AMT) return { err: '⚠️ דער סכום איז נישט גוט: $' + pick.v };
  return { pan: best.s, exp, amt, other: R.filter((_, k) => k !== pick.k).join(' ') };   // other = the rest of the words (a name)
}
// the card number → Sola's reusable token (cc:save); the number itself is never kept or logged
async function solaSave(pc: any, tag: string) {
  const r = await fetch('https://x1.cardknox.com/gatewayjson', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    xKey: ENV('SOLA_XKEY'), xVersion: '5.0.0', xSoftwareName: 'YG Fund', xSoftwareVersion: '1.0', xCommand: 'cc:save', xCardNum: pc.pan, xExp: pc.exp }) });
  pc.pan = '';
  const d: any = await r.json().catch(() => ({}));
  console.log(tag, JSON.stringify({ result: d.xResult, status: d.xStatus, error: d.xError }));
  return d;
}
function acctByPhone(ph: string) {
  if (!C.IDX) return null;
  let hit: any = null;
  for (const a of C.IDX.by.values()) if (a.ph.some((p: any) => digits10(p[1]) === ph)) {
    const card = (C.S.card || {})[a.c]; if (card && card.token && !card.del) return a;   // prefer the account with a saved card
    hit = hit || a;
  }
  return hit;
}
const openDons = () => (Object.entries(C.S.smsdon || {}) as [string, any][]).filter(([, x]) => x.st === 'open' && Date.now() - Date.parse(x.at) < DON_TTL).sort((a, b) => a[1].at < b[1].at ? -1 : 1);
async function donApprovers() {
  const team = await (await rest('/rest/v1/team?select=name,phone,is_admin')).json().catch(() => []);
  return (Array.isArray(team) ? team : []).filter((t: any) => t.is_admin && t.phone)
    .map((t: any) => ({ name: String(t.name), ph: String(t.phone).split(/[,;\/]+/).map(digits10).find((d: string) => d.length === 10) || '' })).filter((x: any) => x.ph);
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
// delete the donor's text (it has the card number) from Twilio; runs after the answer is sent when the runtime allows
function twDeleteLater(msid: string, acct: string) {
  const sid = acct || ENV('TWILIO_ACCOUNT_SID') || SET().twSid || '', tok = ENV('TWILIO_AUTH_TOKEN');
  if (!sid || !tok || !/^(SM|MM)[0-9a-f]{32}$/i.test(msid)) { console.error('sms donor: cannot delete text, no SID/token'); return Promise.resolve(); }
  const job = (async () => {
    for (let i = 0; i < 5; i++) {
      await sleep(i ? 4000 : 2500);
      const r = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages/' + msid + '.json', { method: 'DELETE', headers: { Authorization: 'Basic ' + btoa(sid + ':' + tok) } }).catch(() => null);
      if (r && (r.ok || r.status === 404)) return;
    }
    console.error('sms donor: Twilio delete failed', msid);
  })();
  const ER = (globalThis as any).EdgeRuntime;
  if (ER && ER.waitUntil) { ER.waitUntil(job); return Promise.resolve(); }
  return job;
}
async function donorText(params: URLSearchParams): Promise<string> {
  const ph = digits10(params.get('From') || ''), body = (params.get('Body') || '').trim();
  if (ph.length !== 10) return '';
  const pc = parseCardText(body);
  const amtOnly = !pc && /^\$?\d[\d,]*(\.\d{1,2})?\$?$/.test(body.replace(/\s+/g, ''));
  if (!pc && !amtOnly) return '';                                      // anything else from outside the team: no answer
  let del: Promise<void> | null = null;
  if (pc) del = twDeleteLater(params.get('MessageSid') || '', params.get('AccountSid') || '');
  try {
    await load();
    const recent = Object.values(C.S.smsdon || {}).filter((x: any) => x.ph === ph && Date.now() - Date.parse(x.at) < 86400e3).length;
    if (recent >= DON_MAX_DAY) return '';
    if (pc && pc.err) return pc.err;
    const a = acctByPhone(ph);
    let amt: number, token: string, last4: string, type: string, exp: string, saved = false;
    if (pc) {
      amt = pc.amt;
      if (!ENV('SOLA_XKEY')) { console.error('sms donor: SOLA_XKEY missing'); return '⚠️ מיר קענען יעצט נישט נעמען א קארטל. פרובירט שפעטער.'; }
      const d = await solaSave(pc, 'sms donor save ' + ph.slice(-4));
      if (d.xResult !== 'A' || !d.xToken) return '⚠️ די קארטל איז נישט אנגענומען געווארן. קוקט איבער דעם נומער און די עקספייערי.';
      token = String(d.xToken); last4 = String(d.xMaskedCardNumber || '').slice(-4); type = String(d.xCardType || ''); exp = pc.exp;
    } else {
      const card = a && (C.S.card || {})[a.c];
      if (!card || !card.token || card.del) return DON_HOW;
      amt = Math.round(+body.replace(/[^\d.]/g, '') * 100) / 100;
      if (!(amt >= 1) || amt > DON_MAX_AMT) return '⚠️ דער סכום איז נישט גוט.';
      token = card.token; last4 = card.last4 || ''; type = card.type || ''; exp = card.exp || ''; saved = true;
    }
    const used = new Set(openDons().map(([, x]) => x.n));
    let n = ''; do n = String(100 + Math.floor(Math.random() * 900)); while (used.has(n));
    const id = uid(), p = { ph, code: a ? a.c : 0, amt, token, last4, type, exp, saved, at: new Date().toISOString(), n, st: 'open' };
    await addEvents([{ k: 'smsdon', eid: id, p }], BY_DONOR); C.S.smsdon[id] = p;
    const msg = '💳 נדבה דורך SMS: ' + money(amt) + '\n' + (type ? type + ' ' : '') + '••' + last4 + (saved ? ' (געשפארט)' : '') +
      '\nפון ' + fmtPh(ph) + (a ? '\n' + nm(a) + ' #' + a.c : '\nנישט באקאנט') + '\nענטפערט 1 צו טשארדזשן, 0 צו אפזאגן\n(#' + n + ')';
    const ap = await donApprovers();
    for (const x of ap) { try { await twSend(x.ph, msg); } catch (e) { console.error('sms donor notify', x.name, String((e as any)?.message || e)); } }
    if (!ap.length) { try { await mailAdmins('💳 נדבה דורך SMS ' + money(amt), '<div dir="rtl" style="font-family:Arial">' + msg.replace(/[<>&]/g, '').replace(/\n/g, '<br>') + '<br>(קיין אדמין האט נישט קיין טעלעפאן אין team)</div>'); } catch (e) { console.error('sms donor mail', String((e as any)?.message || e)); } }
    return 'א דאנק! מיר האבן באקומען ' + money(amt) + ' אויף קארטל ••' + last4 + '.\nאיר וועט באקומען א מעסעדזש ווען עס איז דורכגעפירט.';
  } finally { if (del) await del; }
}
// an admin answers "1" / "0" (optionally with the #n); '' = nothing open, so the text is a normal question
async function donDecide(yes: boolean, n: string, m: any): Promise<string> {
  const open = openDons(); if (!open.length) return '';
  const pick = n ? open.filter(([, x]) => x.n === n) : open;
  if (!pick.length) return 'נישטא קיין אפענע נדבה #' + n;
  if (pick.length > 1) return 'עס זענען דא ' + pick.length + ' אפענע:\n' + pick.map(([, x]) => '#' + x.n + ' ' + money(x.amt) + ' ••' + x.last4 + ' ' + fmtPh(x.ph)).join('\n') + '\nענטפערט: ' + (yes ? '1' : '0') + ' נומער, למשל ' + (yes ? '1 ' : '0 ') + pick[0][1].n;
  const [id, x] = pick[0], now = new Date().toISOString();
  x.st = yes ? 'busy' : 'no';
  await addEvents([{ k: 'smsdon', eid: id, p: { st: x.st, dBy: m.name, dAt: now } }], m.name);
  if (!yes) return '❌ אפגעזאגט: ' + money(x.amt) + ' ••' + x.last4 + ' ' + fmtPh(x.ph);
  if (!ENV('SOLA_XKEY')) return '⚠️ SOLA_XKEY איז נישט אריינגעלייגט אין Supabase.';
  const a = x.code ? C.IDX.by.get(x.code) : null, camp = Math.trunc(+SET().smsDonCamp || 0);
  const invoice = 'YG' + (x.code || 'S') + '-' + Date.now().toString(36).toUpperCase();
  const r = await fetch('https://x1.cardknox.com/gatewayjson', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    xKey: ENV('SOLA_XKEY'), xVersion: '5.0.0', xSoftwareName: 'YG Fund', xSoftwareVersion: '1.0', xCommand: 'cc:sale',
    xAmount: (+x.amt).toFixed(2), xToken: x.token, xInvoice: invoice, xCustom01: String(x.code || ''), xCustom02: String(m.name).slice(0, 40),
    xCustom03: camp ? String(camp) : '', xBillPhone: x.ph, xDescription: 'YG Fund (SMS donor)' }) });
  const d: any = await r.json().catch(() => ({}));
  const ref = String(d.xRefNum || ''), last4 = String(d.xMaskedCardNumber || '').slice(-4) || x.last4 || '', type = d.xCardType || x.type || '';
  console.log('sms donor charge', JSON.stringify({ id, code: x.code, amt: x.amt, by: m.name, result: d.xResult, status: d.xStatus, error: d.xError, ref }));
  if (d.xResult !== 'A') {
    await addEvents([{ k: 'smsdon', eid: id, p: { st: 'decl', err: String(d.xError || d.xStatus || '').slice(0, 120) } }], m.name); x.st = 'decl';
    try { await twSend(x.ph, 'די קארטל ••' + last4 + ' איז נישט דורכגעגאנגען. ביטע שיקט אן אנדערע קארטל.'); } catch (e) { console.error('sms donor decl text', String((e as any)?.message || e)); }
    return '❌ ' + (d.xStatus || 'Declined') + (d.xError ? ': ' + d.xError : '') + '\n' + money(x.amt) + ' ••' + last4 + ' ' + fmtPh(x.ph);
  }
  const who = Array.isArray(SET().chgWho) && SET().chgWho.length ? SET().chgWho : await chgAdmins(m.name);
  const desc = money(x.amt) + ' · ' + type + ' ••' + last4 + ' · Ref #' + ref + (d.xAuthCode ? ' · Auth ' + d.xAuthCode : '');
  const whoTxt = a ? nm(a) + ' #' + x.code : 'נישט באקאנט ' + fmtPh(x.ph) + ' (צוטיילן צו אן אקאונט)';
  const ev: any[] = [
    { k: 'smsdon', eid: id, p: { st: 'done', ref } },
    { k: 'chg', eid: ref || invoice, p: { code: x.code || 0, amt: x.amt, camp, note: '📱 SMS נדבן ' + fmtPh(x.ph), last4, type, ref, auth: d.xAuthCode || '', invoice, at: now, by: m.name, saved: !!x.saved } },
    { k: 'task', eid: 'chg-' + (ref || invoice), p: { title: '💳 ענטער אין JLS: ' + whoTxt + ' – ' + desc + ' – SMS נדבן, באשטעטיגט דורך ' + m.name, code: x.code || '', cat: 'proj', pri: 'high', due: now.slice(0, 10), whos: who, who: who[0] || '', who2: who[1] || '', note: '📱 SMS ' + fmtPh(x.ph) + '\nקאמפעין: ' + (camp || '—') + '\nInvoice ' + invoice, from: m.name, created: now, chg: ref || invoice, done: false, priv: false } },
  ];
  if (x.code) {
    ev.push({ k: 'hist', eid: uid(), p: { code: x.code, text: '💳 טשארדזשט (SMS נדבן) ' + desc } });
    const old = (C.S.card || {})[x.code];
    if (!x.saved && (!old || !old.token || old.del)) ev.push({ k: 'card', eid: String(x.code), p: { token: x.token, last4, type, exp: x.exp, at: now, by: BY_DONOR, del: false } });
  }
  await addEvents(ev, m.name); x.st = 'done';
  try { await twSend(x.ph, 'א הארציגן יישר כח! ' + money(x.amt) + ' איז טשארדזשט אויף קארטל ••' + last4 + '.\nישיבת מהרי"ט ד\'סאטמאר'); } catch (e) { console.error('sms donor thanks', String((e as any)?.message || e)); }
  return '✅ Approved ' + money(x.amt) + '\n' + whoTxt + ' · ' + type + ' ••' + last4 + '\nRef #' + ref + '\n🗂️ צוגעלייגט: ענטער אין JLS';
}

async function answer(text: string, member: any): Promise<string> {
  const t = text.trim().replace(/\s+/g, ' ');
  if (!t) return isTuMember(member) ? TUHELP : HELP;
  let cmd = 'info', rest = t;
  const all = t.split(' ').some(w => ALLW.test(w.replace(/[.,:!?]+$/, '')));
  const cmdOf = (w: string) => { w = w.toLowerCase().replace(/[.,:!?]+$/, '') || w; const h = CMDS.find(([ws]) => ws.includes(w)); return h ? h[1] : ''; };
  if (t.startsWith('+')) { cmd = 'todo'; rest = t.slice(1); }
  else {
    const W = t.split(' '), c1 = cmdOf(W[0]), cN = W.length > 1 ? cmdOf(W[W.length - 1]) : '';
    if (c1) { cmd = c1; rest = W.slice(1).join(' '); }
    else if (cN && !['todo', 'note'].includes(cN)) { cmd = cN; rest = W.slice(0, -1).join(' '); }   // "טענענבוים ב"
  }
  if (cmd !== 'todo' && cmd !== 'note') rest = rest.split(' ').filter(w => !FILLER.test(w) && !(cmdOf(w) && w.length > 1)).join(' ');
  rest = rest.trim();
  // v2.53: a card number outside "טשארדזש" is never searched or echoed back (an answer like "נישט געפונען: …" would repeat it)
  if ((cmd !== 'charge' || isTuMember(member)) && parseCardText(t)) return isTuMember(member) ? '💳 א קארטל טשארדזשט מען פונעם קאמפיוטער.' : '💳 ' + CHG_HOW;
  if (isTuMember(member)) return tuAnswer(cmd, rest, member, all);
  const me = member.name, today = todayS();
  if (cmd === 'help') return HELP;

  if (cmd === 'charge') return chargeAsk(rest);
  if (cmd === 'todo') {
    if (!rest) return 'שרייבט: טאדו און וואס צו טון';
    await addEvents([{ k: 'task', eid: uid(), p: { title: rest, due: today, who: me, who2: '', code: '', pri: 'norm', note: '📱 SMS', repeat: '', done: false, priv: false } }], me);
    return '✓ צוגעלייגט צו To-Do: ' + rest;
  }
  if (cmd === 'note') {
    const i = rest.indexOf(':');
    if (i < 1) return 'שרייבט: נאטיץ נאמען: טעקסט';
    const r = pickOne(rest.slice(0, i)); if (!r.a) return r.msg!;
    const note = rest.slice(i + 1).trim(); if (!note) return 'וואס איז די נאטיץ?';
    await addEvents([{ k: 'hist', eid: uid(), p: { code: r.a.c, text: '📱 ' + note } }], me);
    return '✓ נאטיץ ביי ' + nm(r.a);
  }
  if (cmd === 'today') {
    const out: string[] = [];
    for (const [, x] of Object.entries(C.S.task) as any) {
      if (!x.title || x.done || x.del || !x.due || x.due > today) continue;
      if (x.priv && (x.owner || '').toLowerCase() !== member.email.toLowerCase()) continue;
      if ((Array.isArray(x.whos) ? x.whos : [x.who, x.who2]).includes(me)) out.push('• ' + x.title);
    }
    const codes = new Set([...C.IDX.yg.keys(), ...Object.keys(C.S.acct).map(Number)]);
    let asks = 0; const askL: string[] = [];
    for (const code of codes) {
      if (!C.IDX.by.has(code)) continue;
      const k = ask(code);
      if (k.next && k.next <= today && (Array.isArray(k.st.asg) ? k.st.asg : [k.st.assigned]).includes(me)) { asks++; if (askL.length < 5) { const a = C.IDX.by.get(code); askL.push('• בעטן ' + nm(a) + (a.ph[0] ? ' ' + a.ph[0][1] : '')); } }
    }
    if (!out.length && !asks) return '🎉 גארנישט פאר היינט';
    return 'היינט (' + (out.length + asks) + '):\n' + out.slice(0, 8).concat(askL).join('\n');
  }
  if (cmd === 'pledges') {
    const mk = today.slice(0, 7), L: any[] = [];
    C.IDX.pl.forEach((g: any, c: number) => { if (g.open > 0.009 && C.IDX.by.has(c) && !(C.S.call[c + '|' + mk] || {}).v) L.push([c, g]); });
    L.sort((x, y) => y[1].dueNow - x[1].dueNow);
    if (!L.length) return '✓ אלע פלעדזשעס געקאלט דעם חודש';
    return 'פלעדזשעס (' + L.length + '):\n' + L.slice(0, 8).map(([c, g]) => { const a = C.IDX.by.get(c); return '• ' + nm(a) + ' ' + money(g.dueNow) + (a.ph[0] ? ' ' + a.ph[0][1] : ''); }).join('\n');
  }
  if (cmd === 'shul' && rest) return shulInfo(rest);
  if (cmd === 'shul' && SET().shulRot !== true) return 'די ריי פון מיטוואכן איז אפגעשטעלט.\nשיקט: ש נאמען – פאר אינפא פון א שול';
  if (cmd === 'shul') {
    const L = Object.entries(C.S.shul).filter(([, x]: any) => !x.del && !x.paused).map(([id, x]: any) => ({ id, ...x })).sort((a: any, b: any) => (a.ord || 0) - (b.ord || 0));
    if (!L.length) return 'קיין שולן';
    let st = SET().shulStart; if (!st) { const d = parse(today); st = addDays(today, (3 - d.getDay() + 7) % 7); }
    let k = today > st ? Math.ceil((parse(today).getTime() - parse(st).getTime()) / 864e5 / 14) : 0;
    const lines = [0, 1].map(i => { const s: any = L[(k + i) % L.length]; return shortD(addDays(st, 14 * (k + i))) + ' ' + s.name + (i === 0 && s.addr ? '\n' + s.addr : ''); });
    return '🕍 ' + lines.join('\n');
  }
  // donor commands (v1.71: a name that is no donor but a shul answers with the shul)
  if (cmd === 'info') { const L0 = find(rest); if (!L0.length || (L0 as any).fz) { const si = shulInfo(rest); if (/^🕍/.test(si)) return si; } }
  const r = pickOne(rest); if (!r.a) { if (cmd === 'info' && /^נישט געפונען/.test(r.msg || '')) { const si = shulInfo(rest); if (!/^קיין שול/.test(si)) return si; } return r.msg!; }
  const a = r.a, g = C.IDX.yg.get(a.c), p = C.IDX.pl.get(a.c);
  const phones = a.ph.slice(0, 3).map((x: any) => (x[0] ? x[0] + ' ' : '') + x[1]).join('\n') || 'קיין טעלעפאן';
  const yearAgo = addMonths(today, -12);
  const lastYear = g ? g.list.filter((x: any) => validD(x[2]) && x[2] >= yearAgo && x[2] <= today && !x[9]) : [];
  const lyTotal = lastYear.reduce((s: number, x: any) => s + x[3], 0);
  if (cmd === 'phone') return nm(a) + '\n' + phones;
  if (cmd === 'address') return nm(a) + '\n' + (a.a || 'קיין אדרעס');
  if (cmd === 'balance') return nm(a) + '\nבאלאנס: ' + money(p ? p.open : 0) + (p && p.dueNow > 0.009 ? '\nפעליג יעצט: ' + money(p.dueNow) : '');
  if (cmd === 'given' && all) return allPays(nm(a) + ' #' + a.c, g ? g.list : [], 2, 3, 9);
  if (cmd === 'given') {
    if (!lastYear.length) return nm(a) + '\nלעצטע יאר: גארנישט' + (g && g.last ? '\nלעצטע מאל: ' + money(g.lastAmt) + ' ' + shortD(g.last) : '');
    return nm(a) + '\nלעצטע יאר: ' + money(lyTotal) + ' (' + lastYear.length + ')\n' + lastYear.slice(0, 6).map((x: any) => shortD(x[2]) + ' ' + money(x[3])).join('\n');
  }
  if (cmd === 'called') {
    await addEvents([{ k: 'call', eid: a.c + '|' + today.slice(0, 7), p: { v: true } }, { k: 'hist', eid: uid(), p: { code: a.c, text: 'פלעדזש קאל: 📱 SMS' } }], me);
    return '✓ ' + nm(a) + ' אנגעמערקט געקאלט';
  }
  // info (default)
  const k = ask(a.c), last = Object.values(C.S.hist).filter((h: any) => h.code === a.c).sort((x: any, y: any) => (y.at || '').localeCompare(x.at || ''))[0] as any;
  return [nm(a) + ' #' + a.c, phones, a.a || '',
    'לעצטע יאר: ' + money(lyTotal) + ' · סך הכל: ' + money(g ? g.total : 0),
    g && g.last ? 'לעצטע: ' + money(g.lastAmt) + ' ' + shortD(g.last) : '',
    p && p.open > 0.009 ? 'באלאנס: ' + money(p.open) : '',
    k.next ? 'ווייטער בעטן: ' + shortD(k.next) : '',
    last ? '💬 ' + String(last.text).slice(0, 60) : ''].filter(Boolean).join('\n');
}

// ---------- webhook signature checks ----------
const b64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function twilioOk(req: Request, params: URLSearchParams) {
  const token = ENV('TWILIO_AUTH_TOKEN'), sig = req.headers.get('x-twilio-signature') || '';
  if (!token || !sig) return false;
  const url = ENV('SMS_PUBLIC_URL') || SB_URL() + '/functions/v1/sms';
  const data = url + [...params.keys()].sort().map(k => k + params.get(k)).join('');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(token), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
  return btoa(String.fromCharCode(...mac)) === sig;
}
async function telnyxOk(req: Request, raw: string) {
  const pub = ENV('TELNYX_PUBLIC_KEY'), sig = req.headers.get('telnyx-signature-ed25519') || '', ts = req.headers.get('telnyx-timestamp') || '';
  if (!pub || !sig || !ts) return false;
  if (Math.abs(Date.now() / 1000 - +ts) > 300) return false;
  const key = await crypto.subtle.importKey('raw', b64(pub), { name: 'Ed25519' }, false, ['verify']);
  return crypto.subtle.verify('Ed25519', key, b64(sig), new TextEncoder().encode(ts + '|' + raw));
}
// Textillion: X-Textillion-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with the webhook signing secret>
const TX_API = () => ENV('TEXTILLION_API_URL') || 'https://ppslldtdmpdmsorbqbjl.supabase.co/functions/v1/api-v1';
async function textillionOk(req: Request, raw: string) {
  const sec = ENV('TEXTILLION_WEBHOOK_SECRET'), sig = req.headers.get('x-textillion-signature') || '';
  const t = (sig.match(/t=(\d+)/) || [])[1], v1 = (sig.match(/v1=([a-f0-9]+)/) || [])[1];
  if (!sec || !t || !v1) return false;
  if (Math.abs(Date.now() / 1000 - +t) > 600) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(sec), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(t + '.' + raw)));
  const hex = [...mac].map(b => b.toString(16).padStart(2, '0')).join('');
  if (hex.length !== v1.length) return false;
  let d = 0; for (let i = 0; i < hex.length; i++) d |= hex.charCodeAt(i) ^ v1.charCodeAt(i);
  return d === 0;
}
// 📵 STOP / START (owner, v1.68): Twilio itself handles the opt-out and sends the confirmation; we only e-mail the
// admins (team.is_admin) who did it, so the office knows. Sent through Gmail like the other functions.
const OPT_STOP = /^(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout)$/i, OPT_START = /^(start|unstop|yes)$/i;
async function mailAdmins(subject: string, html: string) {
  const team = await (await rest('/rest/v1/team?select=email,name,is_admin')).json();
  const to = team.filter((t: any) => t.is_admin && t.email).map((t: any) => t.email).join(', '); if (!to) throw new Error('no admin e-mail');
  await mailTo(to, subject, html);
}
async function mailTo(to: string, subject: string, html: string) {
  const gUser = ENV('GMAIL_USER'), gPass = ENV('GMAIL_APP_PASSWORD').replace(/\s+/g, ''); if (!gUser || !gPass) throw new Error('no Gmail secrets');
  const nodemailer = (await import('npm:nodemailer@6.9.16')).default;
  const tr = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: gUser, pass: gPass }, connectionTimeout: 12000, greetingTimeout: 8000, socketTimeout: 15000 });
  await tr.sendMail({ from: ENV('EMAIL_FROM') || 'YG Fund <' + gUser + '>', to, subject, html });
}
// 💰 low Twilio balance (owner, v1.69): GET ?balance=1 (every 3 hours from .github/workflows/twbal.yml) reads the
// balance with the account SID (secret TWILIO_ACCOUNT_SID, else remembered from the last Twilio webhook as setting
// `twSid`) + TWILIO_AUTH_TOKEN, and e-mails the admins once when it is at or below setting `twLowAt` (default $0.50);
// `twLowSent` keeps it to one e-mail until the balance is above the line again. v2.55 (owner): the link carries this
// account's SID (1console.twilio.com/account/<SID>), so a browser logged into another Twilio account shows an error
// page instead of letting the owner add funds there (once paid the bot's top-up into a private account by mistake).
const BY_AUTO = '⏰ אויטאמאטיש';
async function balanceCheck() {
  await load();
  const st = SET(), sid = ENV('TWILIO_ACCOUNT_SID') || st.twSid || '', tok = ENV('TWILIO_AUTH_TOKEN');
  if (!sid || !tok) return { error: 'no account SID yet (text the bot once) or no TWILIO_AUTH_TOKEN' };
  const r = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Balance.json', { headers: { Authorization: 'Basic ' + btoa(sid + ':' + tok) } });
  if (!r.ok) return { error: 'Twilio ' + r.status };
  const b = await r.json(), bal = +b.balance, line = st.twLowAt != null && st.twLowAt !== '' ? +st.twLowAt : 0.5;
  if (bal <= line && !st.twLowSent) {
    const html = `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6"><p><b>💰 דער באלאנס ביי Twilio (דער SMS באט) איז נידעריג: <span dir="ltr">$${bal.toFixed(2)}</span></b></p>
      <p>ווען דער באלאנס ווערט 0, הערט דער SMS באט אויף צו ענטפערן.</p>
      <p>צו צולייגן געלט: <a href="https://1console.twilio.com/account/${sid}">Twilio (ישיבה אקאונט <span dir="ltr">…${sid.slice(-4)}</span>)</a> &gt; <b>Billing</b> &gt; <b>Add funds</b>.</p>
      <p>דער לינק עפנט נאר דעם ישיבה'ס Twilio אקאונט. אויב עס ווייזט "Something went wrong", ביסטו אריינגעלאגט אין אן אנדער אקאונט: לאג אויס און לאג אריין אין דעם ישיבה'ס אקאונט.</p>
      <p style="color:#888;font-size:12px">דאס אימעיל קומט איין מאל. ווען דער באלאנס גייט ווידער העכער $${line.toFixed(2)} און פאלט נאכאמאל, קומט ווידער איינס.</p></div>`;
    await mailAdmins('💰 Twilio באלאנס נידעריג: $' + bal.toFixed(2), html);
    await addEvents([{ k: 'settings', eid: 's', p: { twLowSent: true, twLowMailAt: new Date().toISOString() } }], BY_AUTO);
    C.S.settings.s = Object.assign(C.S.settings.s || {}, { twLowSent: true });
    return { balance: bal, line, mailed: true };
  }
  if (bal > line && st.twLowSent) { await addEvents([{ k: 'settings', eid: 's', p: { twLowSent: false } }], BY_AUTO); C.S.settings.s.twLowSent = false; }
  return { balance: bal, line, mailed: false };
}
// ⏰ call reminders (owner, v2.17): the app's "⏰ Remind me" on an account writes event kind `crm` (id = uid,
// p {code, at = ISO time, who = team name, note, del}). GET ?rmd=1 (every minute from pg_cron, also hourly from
// .github/workflows/remind.yml as a back-up) texts every due one to that member's first phone in `team.phone`,
// from the bot's number (setting `twBot`, remembered from the Twilio webhook's `To`; else secret TWILIO_FROM; else the
// bot number). Each reminder is marked `sent` BEFORE the text goes out, so two runs at once never text it twice;
// a failed send is retried up to 3 times (`tries`). Older than 2 days and never sent = skipped (`skip`).
const BOT_NUM = '+18456060420';
const fmtT = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'numeric', day: 'numeric', year: '2-digit', hour: 'numeric', minute: '2-digit' }).format(d);
async function twSend(to: string, body: string) {
  const st = SET(), sid = ENV('TWILIO_ACCOUNT_SID') || st.twSid || '', tok = ENV('TWILIO_AUTH_TOKEN');
  if (!sid || !tok) throw new Error('no Twilio account SID / auth token');
  const from = st.twBot || ENV('TWILIO_FROM') || BOT_NUM;
  const f = new URLSearchParams({ To: '+1' + digits10(to), Body: body });
  if (/^MG/.test(from)) f.set('MessagingServiceSid', from); else f.set('From', from);
  const r = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json', { method: 'POST', headers: { Authorization: 'Basic ' + btoa(sid + ':' + tok), 'Content-Type': 'application/x-www-form-urlencoded' }, body: f });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Twilio ' + r.status + ' ' + (j.code || '') + ' ' + String(j.message || '').slice(0, 120));
  return j.sid || '';
}
function crmText(x: any) {
  if (!x.code && x.text) return '⏰ ' + String(x.text);
  const a = C.IDX && C.IDX.by.get(+x.code);
  const L = ['⏰ רימיינדער צו קאלן:'];
  if (a) {
    L.push(nm(a) + (a.h && a.n ? '\n' + a.n : ''));
    L.push(...(a.ph.slice(0, 3).map((p: any) => '📞 ' + (p[0] ? p[0] + ' ' : '') + p[1])));
    if (!a.ph.length) L.push('קיין טעלעפאן');
  }
  L.push('אקאונט #' + x.code);
  if (x.note) L.push('📝 ' + String(x.note).slice(0, 200));
  return L.join('\n');
}
// v2.54 (Supabase egress): this runs every minute, mostly on a cold start, and load() pulls the 1.25 MB JLS file and
// the whole event log each time (~1.2 GB a day, over the free plan's 5.5 GB a month). So first read only the `crm`
// events (a few KB) and load the rest only when a reminder is really due.
async function crmAnyDue() {
  if (C.JD) return true;   // warm: the cache is already here, load() only reads new events
  const M: Record<string, any> = {};
  for (const r of await (await rest('/rest/v1/events?select=eid,p&k=eq.crm&order=id.asc')).json()) Object.assign(M[r.eid] || (M[r.eid] = {}), r.p);
  const now = Date.now();
  return Object.values(M).some((x: any) => !x.del && !x.sent && !x.skip && x.at && (x.code || x.text) && Date.parse(x.at) <= now);
}
async function crmRun(dry = false) {
  if (!dry && !(await crmAnyDue())) return { at: fmtT(new Date()), done: [] };
  await load();
  const now = Date.now(), team = await (await rest('/rest/v1/team?select=name,phone,email')).json(), out: any[] = [];
  for (const [id, x] of Object.entries(C.S.crm || {}) as [string, any][]) {
    if (x.del || x.sent || x.skip || !x.at || (!x.code && !x.text)) continue;   // v2.28: a crm with text and no code = a plain reminder (statements on Erev Rosh Chodesh)
    const t = Date.parse(x.at); if (!(t <= now)) continue;
    if (now - t > 2 * 86400e3) { if (!dry) { await addEvents([{ k: 'crm', eid: id, p: { skip: true } }], BY_AUTO); x.skip = true; } continue; }
    const m = team.find((u: any) => u.name === x.who), ph = m && m.phone ? String(m.phone).split(/[,;\/]+/).map(digits10).find((d: string) => d.length === 10) : '';
    const body = crmText(x);
    if (dry) { out.push({ id, who: x.who, to: ph, body }); continue; }
    const tries = (+x.tries || 0) + 1;
    // v2.57 (owner): a reminder can go by e-mail instead of SMS (crm.how = 'email' | 'both'; default 'sms')
    const how = x.how || 'sms', em = m && m.email ? String(m.email).trim() : '';
    if (how !== 'sms') {
      await addEvents([{ k: 'crm', eid: id, p: { sent: true, sentAt: new Date().toISOString(), tries } }], BY_AUTO); x.sent = true; x.tries = tries;
      const html = '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;white-space:pre-line">' + body.replace(/[<>&]/g, (c: string) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' } as any)[c]) + '</div>';
      try { if (!em) throw new Error('no e-mail for ' + x.who); await mailTo(em, body.split('\n').slice(0, 2).join(' – ').slice(0, 120), html); out.push({ id, ok: 'mail' }); }
      catch (e) {
        const err = String((e as any)?.message || e); console.error('crm mail', id, err);
        const p = !em ? { err } : tries < 3 ? { sent: false, err } : { err }; await addEvents([{ k: 'crm', eid: id, p }], BY_AUTO); Object.assign(x, p); out.push({ id, err });
      }
      if (how === 'email') continue;
      if (!ph) continue;
    }
    if (!ph) { await addEvents([{ k: 'crm', eid: id, p: { skip: true, err: 'no phone for ' + x.who } }], BY_AUTO); x.skip = true; out.push({ id, err: 'no phone' }); continue; }
    await addEvents([{ k: 'crm', eid: id, p: { sent: true, sentAt: new Date().toISOString(), tries } }], BY_AUTO); x.sent = true; x.tries = tries;
    try { const sid = await twSend(ph, body); out.push({ id, ok: sid }); }
    catch (e) {
      const err = String((e as any)?.message || e); console.error('crm send', id, err);
      const p = tries < 3 ? { sent: false, err } : { err }; await addEvents([{ k: 'crm', eid: id, p }], BY_AUTO); Object.assign(x, p); out.push({ id, err });
    }
  }
  return { at: fmtT(new Date()), done: out };
}
async function optMail(kind: 'STOP' | 'START', from: string, m: any) {
  try {
    const when = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'numeric', day: 'numeric', year: '2-digit', hour: 'numeric', minute: '2-digit' }).format(new Date());
    const d = digits10(from), ph = d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : from;
    const who = m ? m.name : 'א נומער וואס איז נישט אין די באניצערס';
    const stop = kind === 'STOP';
    const subject = (stop ? '📵 STOP' : '✅ START') + ' אויפן SMS באט – ' + (m ? m.name : ph);
    const html = `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6"><p><b>${stop ? '📵 איינער האט געשיקט STOP צום SMS באט' : '✅ איינער האט געשיקט START צום SMS באט'}</b></p>
      <p>ווער: <b>${who.replace(/[<>&]/g, '')}</b><br>טעלעפאן: <span dir="ltr">${ph}</span><br>ווען: <span dir="ltr">${when}</span></p>
      <p style="color:#666">${stop ? 'פון יעצט באקומט דער נומער נישט מער קיין מעסעדזשעס פונעם באט. צו אנהייבן ווידער, דארף ער שיקן START.' : 'דער נומער באקומט ווידער ענטפערס פונעם באט.'}</p></div>`;
    await mailAdmins(subject, html);
  } catch (e) { console.error('opt-out mail', String((e as any)?.message || e)); }
}
const txSeen = new Set<string>();   // the same event can arrive twice (retries): answer once while warm
async function memberFor(from: string) {
  const team = await (await rest('/rest/v1/team?select=*')).json();
  const d = digits10(from);
  // v1.82 (owner): a member may have several numbers in team.phone, separated by commas
  return d.length === 10 ? team.find((t: any) => t.phone && String(t.phone).split(/[,;\/]+/).some((p: string) => digits10(p) === d)) : null;
}
const clip = (s: string) => s.length > MAX_REPLY ? s.slice(0, MAX_REPLY - 1) + '…' : s;
// v1.86 (owner): a long answer is NOT made longer – it is cut into parts of MAX_REPLY at line ends; each part but the
// last ends with MORE_TXT, and texting "מער" sends the next part. The rest is kept per phone as event kind `smsmore`
// (id = 10 digits, p {rest, at}), so it survives a cold start. Any other question replaces it.
const MORE_W = /^(מער|מעהר|more|m|\.\.\.|…)$/i;
const MORE_TXT = '\n➡️ פאר נאך, שיקט: מער';
function pageSplit(s: string): [string, string] {
  if (s.length <= MAX_REPLY) return [s, ''];
  const room = MAX_REPLY - MORE_TXT.length;
  let cut = s.lastIndexOf('\n', room);
  if (cut < room / 3) cut = room;   // one very long line: cut it anyway
  return [s.slice(0, cut).replace(/\s+$/, '') + MORE_TXT, s.slice(cut).replace(/^\n+/, '')];
}
async function reply(body: string, from: string, m: any): Promise<string> {
  const ph = digits10(from), word = body.trim().replace(/[.,!?]+$/, '');
  const saved = ((C.S.smsmore || {})[ph] || {}).rest || '';
  let text: string;
  const pd = ((C.S.smschg || {})[ph] || {});
  const dm = m.is_admin ? word.match(/^([10])(?:\s*#?\s*(\d{3}))?$/) : null;   // v2.52: approve / cancel a donor's card text
  if (dm) { const r = await donDecide(dm[1] === '1', dm[2] || '', m); if (r) return r; }
  if (pd.code && YES_W.test(word)) {
    await addEvents([{ k: 'smschg', eid: ph, p: { code: 0 } }], m.name); C.S.smschg[ph] = { code: 0 };
    if (Date.now() - Date.parse(pd.at) > 10 * 60e3) return '⏰ צו שפעט – שיקט נאכאמאל טשארדזש נאמען סכום';
    return chargeDo(pd, m);
  }
  if (YES_W.test(word)) return 'נישטא קיין טשארדזש צו באשטעטיגן.\nשיקט: טשארדזש נאמען סכום';
  pendNew = null;
  if (MORE_W.test(word)) {
    if (!saved) return 'נישטא מער. שיקט א נייע פראגע.';
    text = saved;
  } else text = await answer(body, m);
  if (pendNew || pd.code) {   // a new charge question, or any other text cancels the old one
    const np = pendNew || { code: 0 }; pendNew = null;
    await addEvents([{ k: 'smschg', eid: ph, p: np }], m.name); C.S.smschg[ph] = np;
  }
  const [now, rest] = pageSplit(text);
  if (rest || saved) {
    await addEvents([{ k: 'smsmore', eid: ph, p: { rest, at: new Date().toISOString() } }], m.name);
    (C.S.smsmore || (C.S.smsmore = {}))[ph] = { rest };
  }
  return now;
}
// 📷 MMS → office work (owner, v1.94): a picture texted to the bot becomes an office-work task for the sender, with the
// picture(s) attached (task p.pics, like the app's 📷 button). The text with it (if any) is the title; a leading
// "+" / "טאדו" is dropped. Twilio's media URLs are read with the account SID + auth token (Basic auth) and kept in
// Storage jls/taskpics/<task id>-<ms>-<n>.bin (octet-stream), the same place the app uses.
const TODO_W = /^(\+|טאדו|טודו|todo|td)\s*/i;
async function mmsTask(params: URLSearchParams, m: any): Promise<string> {
  const n = Math.min(+(params.get('NumMedia') || 0), 10), sid = params.get('AccountSid') || ENV('TWILIO_ACCOUNT_SID') || SET().twSid || '', tok = ENV('TWILIO_AUTH_TOKEN');
  const id = uid(), pics: any[] = [], now = new Date().toISOString();
  for (let i = 0; i < n; i++) {
    const url = params.get('MediaUrl' + i) || '', type = params.get('MediaContentType' + i) || '';
    if (!/^https:\/\/([a-z0-9-]+\.)*twilio\.com\//i.test(url) || !/^image\//i.test(type)) continue;
    const r = await fetch(url, { headers: sid && tok ? { Authorization: 'Basic ' + btoa(sid + ':' + tok) } : {} });
    if (!r.ok) { console.error('MMS media', r.status); continue; }
    const b = new Uint8Array(await r.arrayBuffer()), path = 'taskpics/' + id + '-' + Date.now() + '-' + i + '.bin';
    await rest('/storage/v1/object/jls/' + path, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' }, body: b });
    const ext = (type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '');
    pics.push({ path, name: 'sms-' + (i + 1) + '.' + ext, type, at: now, by: m.name });
  }
  if (!pics.length) return '⚠️ דער פיקטשער איז נישט אנגעקומען. פרובירט נאכאמאל.';
  const body = (params.get('Body') || '').trim().replace(/\s+/g, ' ').replace(TODO_W, '').trim();
  const title = body || '📷 פיקטשער', me = m.name;
  const p: any = { title, due: todayS(), whos: [me], who: me, who2: '', code: '', pri: 'norm', note: '📱 SMS', repeat: '', done: false, priv: false, cat: 'proj', from: me, created: now, pics };
  if (isTuMember(m)) p.area = 'tu';
  await addEvents([{ k: 'task', eid: id, p }], me);
  return '✓ צוגעלייגט צו אפיס ארבעט' + (pics.length > 1 ? ' מיט ' + pics.length + ' פיקטשערס' : ' מיט דעם פיקטשער') + (body ? ': ' + body : '');
}
const xml = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' } as any)[c]);
const twiml = (msg?: string) => new Response('<?xml version="1.0" encoding="UTF-8"?><Response>' + (msg ? '<Message>' + xml(msg) + '</Message>' : '') + '</Response>', { headers: { 'Content-Type': 'text/xml' } });

async function handle(req: Request): Promise<Response> {
  if (req.method === 'GET' && new URL(req.url).searchParams.get('rmd') === '1') {
    try { return new Response(JSON.stringify(await crmRun()), { headers: { 'Content-Type': 'application/json' } }); }
    catch (e) { console.error('crm', e); return new Response(JSON.stringify({ error: String((e as any)?.message || e) }), { status: 500, headers: { 'Content-Type': 'application/json' } }); }
  }
  if (req.method === 'GET' && new URL(req.url).searchParams.get('balance') === '1') {
    try { return new Response(JSON.stringify(await balanceCheck()), { headers: { 'Content-Type': 'application/json' } }); }
    catch (e) { return new Response(JSON.stringify({ error: String((e as any)?.message || e) }), { status: 500, headers: { 'Content-Type': 'application/json' } }); }
  }
  if (req.method !== 'POST') return new Response(JSON.stringify({ app: 'YG Fund SMS', textillion: { apiKey: ENV('TEXTILLION_API_KEY') ? 'set' : 'missing', webhookSecret: ENV('TEXTILLION_WEBHOOK_SECRET') ? 'set' : 'missing' }, telnyx: ENV('TELNYX_API_KEY') ? 'set' : 'missing', twilio: ENV('TWILIO_AUTH_TOKEN') ? 'set' : 'missing' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const raw = await req.text(), ct = req.headers.get('content-type') || '';
  try {
    if (ct.includes('application/x-www-form-urlencoded')) {          // ---- Twilio
      const params = new URLSearchParams(raw);
      if (!(await twilioOk(req, params))) return new Response('forbidden', { status: 403 });
      const m = await memberFor(params.get('From') || '');
      const word = (params.get('Body') || '').trim(), ot = (params.get('OptOutType') || '').toUpperCase();
      if (ot === 'STOP' || OPT_STOP.test(word)) { await optMail('STOP', params.get('From') || '', m); return twiml(); }   // Twilio answers STOP itself
      if (ot === 'START' || OPT_START.test(word)) { await optMail('START', params.get('From') || '', m); return twiml(); }
      if (!m) { const out = await donorText(params); return twiml(out ? clip(out) : undefined); }   // not on the team: only a donor's card / amount text gets an answer (v2.52)
      await load();
      const asid = params.get('AccountSid') || '';
      if (/^AC[0-9a-f]{32}$/.test(asid) && SET().twSid !== asid) { await addEvents([{ k: 'settings', eid: 's', p: { twSid: asid } }], BY_AUTO); C.S.settings.s = Object.assign(C.S.settings.s || {}, { twSid: asid }); }
      const bot = params.get('To') || '';   // the bot's own number, used to text call reminders (v2.17)
      if (/^\+1\d{10}$/.test(bot) && SET().twBot !== bot) { await addEvents([{ k: 'settings', eid: 's', p: { twBot: bot } }], BY_AUTO); C.S.settings.s = Object.assign(C.S.settings.s || {}, { twBot: bot }); }
      if (+(params.get('NumMedia') || 0) > 0) return twiml(clip(await mmsTask(params, m)));   // 📷 a picture → office work
      // v2.53: a team text with a card number in it is deleted from Twilio too, whatever it was meant for
      const cardDel = parseCardText(params.get('Body') || '') ? twDeleteLater(params.get('MessageSid') || '', asid) : null;
      const out = twiml(clip(await reply(params.get('Body') || '', params.get('From') || '', m)));
      if (cardDel) await cardDel;
      return out;
    }
    if (req.headers.get('x-textillion-signature')) {                  // ---- Textillion
      if (!(await textillionOk(req, raw))) return new Response('forbidden', { status: 403 });
      const ev = JSON.parse(raw), d = ev.data || {};
      if (ev.type !== 'message.inbound' || !d.from) return new Response('ok');
      if (ev.id && txSeen.has(ev.id)) return new Response('ok');
      if (ev.id) txSeen.add(ev.id);
      const m = await memberFor(d.from);
      if (!m) return new Response('ok');
      await load();
      const out = clip(await reply(d.body || '', d.from, m));
      const r = await fetch(TX_API() + '/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ENV('TEXTILLION_API_KEY'), ...(ev.id ? { 'Idempotency-Key': 'yg-' + ev.id } : {}) },
        body: JSON.stringify({ to: d.from, ...(d.to ? { from: d.to } : {}), body: out }) });
      if (!r.ok) console.error('Textillion send', r.status, (await r.text()).slice(0, 300));
      return new Response('ok');
    }
    // ---- Telnyx
    if (!(await telnyxOk(req, raw))) return new Response('forbidden', { status: 403 });
    const ev = JSON.parse(raw).data || {};
    if (ev.event_type !== 'message.received') return new Response('ok');
    const pl = ev.payload || {}, from = (pl.from || {}).phone_number || '', to = ((pl.to || [])[0] || {}).phone_number || '';
    const m = await memberFor(from);
    if (!m) return new Response('ok');
    await load();
    const out = clip(await reply(pl.text || '', from, m));
    await fetch('https://api.telnyx.com/v2/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ENV('TELNYX_API_KEY') }, body: JSON.stringify({ from: to, to: from, text: out }) });
    return new Response('ok');
  } catch (e) {
    console.error(e);
    return ct.includes('urlencoded') ? twiml('⚠️ א טעות, פרובירט שפעטער') : new Response('error', { status: 200 });
  }
}

if ((globalThis as any).Deno) (globalThis as any).Deno.serve(handle);
export { handle, answer, reply, pageSplit, load, C, crmRun, crmText };
