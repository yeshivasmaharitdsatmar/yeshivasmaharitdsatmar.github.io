// YG Fund – automatic e-mail to the office: checks for the fundraisers' % of the 2 weeks that just ended.
// Supabase Edge Function "fundmail", Verify JWT OFF, called once a day by pg_cron with header x-cron-key = FUNDMAIL_KEY.
// It sends only when: setting frAuto is on, the last 2-week period ended at least frAutoDays days ago, the office
// address (frOffice) is set, and that period was not e-mailed yet (event kind `frmail`). Safe to call many times.
// v2.00 (owner): it also checks that JLS was imported after the period ended; if not, it does not send and e-mails the
// admins (once per period, frmail.jlsAsk) to update JLS – this check runs even when frAuto is off.
// Settled periods (office e-mail sent) never change: a late JLS payment dated inside one counts in the next open period
// (frPlace, same as sections.js). Sent periods without `nums` get them saved once.
// Needs no key any more (like remind): it only does what is due, once. Called daily by .github/workflows/fundmail.yml.
// ?dry=1 (with the key) returns what it would send, without sending.
import nodemailer from 'npm:nodemailer@6.9.16';
import { XLSX } from './xlsx.js';   // copy of the app's xlsx.js writer

const ENV = (k: string) => (globalThis as any).Deno?.env.get(k) || (globalThis as any).process?.env?.[k] || '';
const SB = () => ENV('SUPABASE_URL');
function svc(extra: Record<string, string> = {}) { const k = ENV('SUPABASE_SERVICE_ROLE_KEY'); const h: Record<string, string> = { apikey: k, ...extra }; if (!k.startsWith('sb_')) h.Authorization = 'Bearer ' + k; return h; }
async function rest(path: string, init: any = {}) { const r = await fetch(SB() + path, { ...init, headers: svc(init.headers || {}) }); if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + (await r.text()).slice(0, 200)); return r; }
const json = (o: any, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });

// ---------- dates (New York) ----------
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayS = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 864e5);
const validD = (s: string) => !!s && s >= '1990-01-01' && s <= '2100-01-01';
const money = (n: number) => { const v = Math.round(Number(n || 0) * 100) / 100, c = Math.round(Math.abs(v) * 100) % 100 !== 0; return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: c ? 2 : 0, maximumFractionDigits: 2 }); };   // cents shown when there are any
const r2 = (n: number) => Math.round((+n || 0) * 100) / 100;
const HM: Record<string, string> = { Tishri: 'תשרי', Heshvan: 'חשון', Kislev: 'כסלו', Tevet: 'טבת', Shevat: 'שבט', 'Adar I': "אדר א'", 'Adar II': "אדר ב'", Adar: 'אדר', Nisan: 'ניסן', Iyar: 'אייר', Sivan: 'סיון', Tamuz: 'תמוז', Av: 'אב', Elul: 'אלול' };
const hfmt = new Intl.DateTimeFormat('en-u-ca-hebrew', { year: 'numeric', month: 'long', day: 'numeric' });
function gem(n: number) {
  const L: [number, string][] = [[400, 'ת'], [300, 'ש'], [200, 'ר'], [100, 'ק'], [90, 'צ'], [80, 'פ'], [70, 'ע'], [60, 'ס'], [50, 'נ'], [40, 'מ'], [30, 'ל'], [20, 'כ'], [10, 'י'], [9, 'ט'], [8, 'ח'], [7, 'ז'], [6, 'ו'], [5, 'ה'], [4, 'ד'], [3, 'ג'], [2, 'ב'], [1, 'א']];
  n = n % 1000; let s = '';
  while (n > 0) { if (n === 15) { s += 'טו'; break; } if (n === 16) { s += 'טז'; break; } for (const [v, c] of L) if (n >= v) { s += c; n -= v; break; } }
  return s.length === 1 ? s + "'" : s.slice(0, -1) + '"' + s.slice(-1);
}
const hebD = (s: string) => { if (!validD(s)) return ''; const [y, m, d] = s.split('-').map(Number); const p = hfmt.formatToParts(new Date(y, m - 1, d, 12)); const g = (t: string) => (p.find(x => x.type === t) || {} as any).value; return gem(+g('day')) + ' ' + (HM[g('month')] || g('month')) + ' ' + gem(+g('year')); };
const hebYear = (s: string) => { const [y, m, d] = s.split('-').map(Number); return +((hfmt.formatToParts(new Date(y, m - 1, d, 12)).find(x => x.type === 'year') || {} as any).value || 0); };
const frDay = (s: string) => { const [y, m, d] = s.split('-'); return hebD(s) + ' (' + +m + '/' + +d + '/' + y + ')'; };

// ---------- data ----------
async function loadAll() {
  const blob = await (await rest('/storage/v1/object/jls/jls.json.gz')).blob();
  const JD = JSON.parse(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text());
  const S: any = { task: {}, fr: {}, frin: {}, frex: {}, frexp: {}, frmail: {}, settings: { s: {} } };
  const team = await (await rest('/rest/v1/team?select=email,name,is_admin')).json();
  let last = 0;
  for (let g = 0; g < 500; g++) {
    const rows = await (await rest('/rest/v1/events?select=id,k,eid,p&k=in.(task,fr,frin,frex,frexp,frmail,settings)&id=gt.' + last + '&order=id.asc&limit=1000')).json();
    for (const r of rows) { const cur = S[r.k][r.eid] || (S[r.k][r.eid] = {}); Object.assign(cur, r.p); }
    if (rows.length) last = rows[rows.length - 1].id;
    if (rows.length < 1000) break;
  }
  return { JD, S, team };
}
function frPlace(income: any[], periods: any[], start: string, frmail: any) {   // same as frPlace() in sections.js
  const sentK = new Set<number>(), snapK = new Set<number>(), inSnap = new Map<number, number>();
  periods.forEach(p => { const m = frmail[p.from]; if (m && m.sent) { sentK.add(p.k); if (Array.isArray(m.nums)) { snapK.add(p.k); m.nums.forEach((n: any) => inSnap.set(+n, p.k)); } } });
  const nextOpen = (k: number) => { for (let j = k + 1; j < periods.length; j++) if (!sentK.has(j)) return j; return periods.length - 1; };
  income.forEach(i => {
    const k = Math.floor(daysBetween(start, i.d) / 14); i.pk = k; i.late = false;
    if (i.src !== 'JLS') return;
    if (inSnap.has(+i.num)) { i.pk = inSnap.get(+i.num); i.late = i.pk !== k; return; }
    if (snapK.has(k)) { i.pk = nextOpen(k); i.late = i.pk !== k; }
  });
}
function frExpPlace(expenses: any[], periods: any[], start: string, frmail: any) {   // same as frExpPlace in sections.js
  const out: Record<number, number> = {}, n = periods.length; if (!n) return out;
  const sentK = new Set<number>(), xin = new Map<string, number>(), legacy = new Set<number>();
  periods.forEach(p => { const m = frmail[p.from]; if (m && m.sent) { sentK.add(p.k); if (Array.isArray(m.xids)) m.xids.forEach((id: any) => xin.set(String(id), p.k)); else if (+m.exp > 0) legacy.add(p.k); } });
  const nextOpen = (k: number) => { for (let j = k + 1; j < n; j++) if (!sentK.has(j)) return j; return n - 1; };
  expenses.forEach(e => {
    let k = Math.min(n - 1, Math.max(0, Math.floor(daysBetween(start, e.date) / 14)));
    if (xin.has(String(e.id))) k = xin.get(String(e.id))!;
    else if (sentK.has(k) && !legacy.has(k)) k = nextOpen(k);
    e.pk = k; out[k] = (out[k] || 0) + e.ded;
  });
  return out;
}
const frXids = (F: any, k: number) => F.expenses.filter((e: any) => e.pk === k).map((e: any) => e.id);
const frNums = (F: any, k: number) => F.income.filter((i: any) => i.src === 'JLS' && i.pk === k).map((i: any) => i.num);
const nyDay = (t: string) => t ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)) : '';
function fundCalc(JD: any, S: any) {   // same rules as fundCalc() in sections.js
  const s = S.settings.s || {}, pct = s.frPct != null ? +s.frPct : 40, start = s.frStart || '2026-09-12', t = todayS();
  const income: any[] = [];
  JD.payments.forEach((p: any) => { if (validD(p[2]) && p[2] >= start && p[2] <= t && !p[9]) income.push({ d: p[2], amt: p[3], code: p[1], num: p[0], src: 'JLS' }); });
  Object.values(S.frin).forEach((x: any) => { if (!x.del && x.date >= start) income.push({ d: x.date, amt: +x.amt || 0, note: x.note, src: 'app' }); });
  const exempt = Object.values(S.frex).filter((x: any) => !x.del && x.date >= start) as any[];
  const expenses = Object.entries(S.frexp).filter(([, x]: any) => !x.del && validD(x.date)).map(([id, x]: any) => ({ ...x, id })) as any[];   // dinner expenses
  const paid = Object.values(S.fr).filter((x: any) => !x.del) as any[];
  const periods: any[] = [];
  if (t >= start) { const n = Math.floor(daysBetween(start, t) / 14); for (let k = 0; k <= n; k++) periods.push({ k, from: addDays(start, 14 * k), to: addDays(start, 14 * k + 13), income: 0, count: 0, ex: 0, exp: 0, owed: 0, paid: 0, late: 0, lateN: 0 }); }
  frPlace(income, periods, start, S.frmail);
  income.forEach(i => { const p = periods[i.pk]; if (p) { p.income += i.amt; p.count++; if (i.late) { p.late += i.amt; p.lateN++; } } });
  exempt.forEach(e => { const p = periods[Math.floor(daysBetween(start, e.date) / 14)]; if (p) p.ex += +e.amt || 0; });
  // v2.43: each dinner expense is deducted in the 2 weeks of its date; entered after that period was sent → next unsent
  // period; what a period's income cannot cover carries on (same as fundCalc in sections.js)
  expenses.forEach(e => { const a = +e.amt || 0; e.ded = e.ded == null || e.ded === '' ? a : Math.max(0, Math.min(+e.ded || 0, a)); });   // v1.74: `ded` = part to deduct
  const expK = frExpPlace(expenses, periods, start, S.frmail);
  let carry = 0;
  // a sent period keeps its expenses (frmail.exp)
  periods.forEach(p => { const m = S.frmail[p.from] || {}, base = p.income - p.ex, avail = carry + (expK[p.k] || 0), ded = m.sent && m.exp != null ? +m.exp || 0 : Math.max(0, Math.min(Math.max(base, 0), avail)); p.exp = ded; carry = Math.max(0, avail - ded); p.owed = (base - ded) * pct / 100; p.paid = paid.filter(x => x.date >= p.from && x.date <= p.to).reduce((a, x) => a + (+x.amt || 0), 0); });
  const totPaid = paid.reduce((a, x) => a + (+x.amt || 0), 0);
  return { pct, start, income, expenses, periods, balance: periods.reduce((a, p) => a + p.owed, 0) - totPaid };
}
const SUBJ_DEF = 'טשעקס פאר די פאנדרעיזערס – {from} ביז {to}: {amount}';
const BODY_DEF = 'שלום,\n\nביטע מאכט טשעקס פאר די פאנדרעיזערס פאר די 2 וואכן {from} ביז {to}:\n\nאריינגעקומען: {income} ({count} באצאלונגען){late}\nאן פראצענט: {exempt}\nדינער עקספענסעס: {expenses}\n{pct}% פאר די פאנדרעיזערס: {amount}\n\nשוין באצאלט פאר די 2 וואכן: {paid}\nסך הכל נאך שולדיג ביז היינט: {balance}\n\nבייגעלייגט איז אן Excel מיט די נדבנים און זייערע נדבות פון די 2 וואכן.\n\nא דאנק,\nYG Fund';
const fill = (t: string, F: any, p: any) => { const v: any = { from: frDay(p.from), to: frDay(p.to), count: p.count, income: money(p.income), exempt: money(p.ex), expenses: money(p.exp || 0), pct: F.pct, amount: money(p.owed), paid: money(p.paid), balance: money(F.balance), late: p.late ? '\nדערינען ' + money(p.late) + ' (' + p.lateN + ' באצאלונגען) מיט א דאטום פון פריער, וואס זענען ערשט שפעטער אריין אין JLS' : '' }; return t.replace(/\{(\w+)\}/g, (m, k) => v[k] != null ? v[k] : m); };
const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' } as any)[c]);
function b64(u: Uint8Array) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }

async function send(to: string, cc: string, subject: string, html: string, att: { filename: string, content: string } | null) {
  const toList = to.split(/[,;\s]+/).filter(Boolean), ccList = cc.split(/[,;\s]+/).filter(Boolean);
  const gUser = ENV('GMAIL_USER'), gPass = ENV('GMAIL_APP_PASSWORD').replace(/\s+/g, '');
  const from = ENV('EMAIL_FROM') || 'Yeshivas Maharit Satmar <' + gUser + '>';
  if (gUser && gPass) {
    const tr = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: gUser, pass: gPass }, connectionTimeout: 12000, greetingTimeout: 8000, socketTimeout: 15000 });
    await tr.sendMail({ from, to: toList.join(', '), ...(ccList.length ? { cc: ccList.join(', ') } : {}), subject, html, ...(att ? { attachments: [{ filename: att.filename, content: att.content, encoding: 'base64', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }] } : {}) });
    return;
  }
  if (ENV('BREVO_API_KEY')) {
    const m = from.match(/^\s*(.*?)\s*<([^>]+)>\s*$/), sender = m ? { name: m[1], email: m[2] } : { email: from };
    const r = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': ENV('BREVO_API_KEY'), 'Content-Type': 'application/json' }, body: JSON.stringify({ sender, to: toList.map(email => ({ email })), ...(ccList.length ? { cc: ccList.map(email => ({ email })) } : {}), subject, htmlContent: html, ...(att ? { attachment: [{ name: att.filename, content: att.content }] } : {}) }) });
    if (!r.ok) throw new Error('brevo ' + r.status + ' ' + (await r.text()).slice(0, 200)); return;
  }
  if (ENV('RESEND_API_KEY')) {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + ENV('RESEND_API_KEY'), 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: toList, ...(ccList.length ? { cc: ccList } : {}), subject, html, ...(att ? { attachments: [{ filename: att.filename, content: att.content }] } : {}) }) });
    if (!r.ok) throw new Error('resend ' + r.status + ' ' + (await r.text()).slice(0, 200)); return;
  }
  throw new Error('no e-mail provider is set');
}

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url), key = ENV('FUNDMAIL_KEY');
  const dry = url.searchParams.get('dry') === '1';
  if (dry && (!key || (req.headers.get('x-cron-key') || url.searchParams.get('key')) !== key)) return json({ error: 'forbidden' }, 403);
  try {
    const { JD, S, team } = await loadAll(), s = S.settings.s || {}, t = todayS();
    const post = (ev: any[]) => rest('/rest/v1/events', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(ev) });
    let F = fundCalc(JD, S);
    // sent periods from before v2.00: save the payments they hold now, once
    const fix = F.periods.filter((p: any) => { const m = S.frmail[p.from] || {}; return m.sent && (!Array.isArray(m.nums) || m.exp == null || !Array.isArray(m.xids)); }).map((p: any) => { const m = S.frmail[p.from]; return { k: 'frmail', eid: p.from, p: { ...(Array.isArray(m.nums) ? {} : { nums: frNums(F, p.k) }), ...(m.exp == null ? { exp: r2(p.exp) } : {}), ...(Array.isArray(m.xids) ? {} : { xids: frXids(F, p.k) }) }, by: '⏰ אויטאמאטיש' }; });
    if (fix.length && !dry) { await post(fix); fix.forEach(e => Object.assign(S.frmail[e.eid], e.p)); F = fundCalc(JD, S); }
    const n = F.periods.length;
    if (n < 2) return json({ skipped: 'no finished 2-week period yet' });
    const p = F.periods[n - 2], days = s.frAutoDays != null ? +s.frAutoDays : 2, jlsD = nyDay(JD.importedAt || '');
    const info = { period: p.from + '..' + p.to, amount: r2(p.owed), count: p.count, late: r2(p.late), sendFrom: addDays(p.to, days), auto: !!s.frAuto, office: s.frOffice || '', cc: s.frCc || '', jls: jlsD, fixed: fix.length };
    if ((S.frmail[p.from] || {}).sent) return json({ skipped: 'already sent ' + S.frmail[p.from].sent, ...info });
    // JLS must be imported after the period's last day; else ask the admins (once per period) to update it
    if (!(jlsD > p.to)) {
      if (t < addDays(p.to, 1)) return json({ skipped: 'period just ended', ...info });
      if ((S.frmail[p.from] || {}).jlsAsk) return json({ skipped: 'JLS not updated – already asked ' + S.frmail[p.from].jlsAsk, ...info });
      const to = (s.frJlsTo || team.filter((m: any) => m.is_admin).map((m: any) => m.email).join(',')).trim();
      const subj = '⚠️ ביטע דערהיינטיגט JLS – פאנדרעיזינג חשבון ' + frDay(p.from) + ' ביז ' + frDay(p.to);
      const body = 'שלום,\n\nדי 2 וואכן ' + frDay(p.from) + ' ביז ' + frDay(p.to) + ' זענען פארטיג, און דער פייל פאר די אפיס מיט די פאנדרעיזינג חשבונות דארף גיין.\n\nאבער JLS איז לעצט דערהיינטיגט געווארן ' + (JD.importedAt ? frDay(jlsD) : '—') + ', פאר די 2 וואכן האבן זיך געענדיגט – באצאלונגען פון די לעצטע טעג קענען פעלן.\n\nביטע עפנט די אפליקאציע און דריקט "⟳ דערהיינטיג פון JLS" (מיט Tuition.mdb).' + (s.frAuto ? ' דערנאך ווערט דער אימעיל צום אפיס געשיקט אליין.' : ' דערנאך שיקט דעם אימעיל צום אפיס פון "פאנדרעיזינג חשבונות".') + '\n\nYG Fund';
      if (dry) return json({ dry: true, jlsAsk: { to, subject: subj, body }, ...info });
      if (!to) return json({ skipped: 'JLS not updated, no admin e-mail', ...info });
      await send(to, '', subj, '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#222">' + esc(body).replace(/\n/g, '<br>') + '</div>', null);
      await post([{ k: 'frmail', eid: p.from, p: { jlsAsk: t, jlsAskTo: to }, by: '⏰ אויטאמאטיש' }]);
      return json({ jlsAsked: to, ...info });
    }
    if (!s.frAuto && !dry) return json({ skipped: 'automatic sending is off', ...info });
    if (t < addDays(p.to, days) && !dry) return json({ skipped: 'too early', ...info });
    if (!s.frOffice) return json({ skipped: 'no office e-mail', ...info });
    const subject = fill(s.frMailSubject || SUBJ_DEF, F, p), body = fill(s.frMailBody || BODY_DEF, F, p);
    if (dry) return json({ dry: true, subject, body, ...info });
    const by = new Map(JD.accounts.map((a: any) => [a.c, a]));
    const L = F.income.filter((i: any) => i.pk === p.k).sort((a: any, b: any) => a.d.localeCompare(b.d));
    const rows = [['טאג', 'טאג (אידיש)', '#', 'נאמען', 'English', 'סכום', F.pct + '%', 'פון']].concat(L.map((i: any) => { const a: any = i.code ? by.get(i.code) : null; return [i.d, hebD(i.d), i.code || '', a ? (a.h || a.n) : (i.note || ''), a ? a.n : '', r2(i.amt), r2(i.amt * F.pct / 100), i.src === 'JLS' ? (i.late ? 'JLS – שפעט אריין (פון א פארעכנטע תקופה)' : 'JLS') : 'מאנועל']; }));
    const dm = new Map<any, any>();
    L.forEach((i: any) => { const k = i.code || ('~' + (i.note || '')); const o = dm.get(k) || { code: i.code, note: i.note, n: 0, t: 0, dates: [] }; o.n++; o.t += i.amt; o.dates.push(i.d); dm.set(k, o); });
    const drows = [['#', 'נאמען', 'English', 'טעלעפאן', 'וויפיל נדבות', 'סך הכל', F.pct + '%', 'טעג']].concat([...dm.values()].sort((a: any, b: any) => b.t - a.t).map((o: any) => { const a: any = o.code ? by.get(o.code) : null; return [o.code || '', a ? (a.h || a.n) : (o.note || 'אריינקומען'), a ? a.n : '', a && a.ph && a.ph[0] ? a.ph[0][1] : '', o.n, r2(o.t), r2(o.t * F.pct / 100), o.dates.sort().join(', ')]; }));
    const blob = XLSX.make([
      { name: 'סך הכל', rows: [['', 'סכום'], ['פון', p.from], ['ביז', p.to], ['באצאלונגען', p.count], ['אריינגעקומען', r2(p.income)], ['אן פראצענט', r2(p.ex)], ['דינער עקספענסעס (אראפגערעכנט)', r2(p.exp || 0)], [F.pct + '% פאר די פאנדרעיזערס', r2(p.owed)], ['שוין באצאלט פאר די 2 וואכן', r2(p.paid)], ['נאך שולדיג ביז היינט', r2(F.balance)]], widths: [32, 18] },
      { name: 'נדבנים', rows: drows },
      { name: 'באצאלונגען', rows }]);
    const html = '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#222">' + esc(body).replace(/\n/g, '<br>') + '</div>';
    await send(s.frOffice, s.frCc || '', subject, html, { filename: 'Fundraisers-' + p.from + '-' + p.to + '.xlsx', content: b64(new Uint8Array(await blob.arrayBuffer())) });
    const ev = [{ k: 'frmail', eid: p.from, p: { sent: t, to: s.frOffice, cc: s.frCc || '', amount: r2(p.owed), by: '⏰ אויטאמאטיש', auto: true, nums: frNums(F, p.k), xids: frXids(F, p.k), late: r2(p.late), exp: r2(p.exp || 0) }, by: '⏰ אויטאמאטיש' }];
    if (S.task['frmail-' + p.from] && !S.task['frmail-' + p.from].done) ev.push({ k: 'task', eid: 'frmail-' + p.from, p: { done: true, doneAt: t } as any, by: '⏰ אויטאמאטיש' });
    await post(ev);
    return json({ sent: true, ...info });
  } catch (e) {
    console.error(e);
    return json({ error: String((e as any)?.message || e) }, 500);
  }
}

if ((globalThis as any).Deno) (globalThis as any).Deno.serve(handle);
export { handle };
