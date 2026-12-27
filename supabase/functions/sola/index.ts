// YG Fund – charge credit cards through Sola (Cardknox). Supabase Edge Function "sola", Verify JWT OFF
// (the function checks the caller itself, like "email").
//
// Secret (Supabase > Edge Functions > Secrets, never in the repo): SOLA_XKEY = the gateway's transaction key.
//
// Card data never touches our database or logs: the browser types the card number and CVV into Sola's own
// iFields (iframes on cdn.cardknox.com) and sends us only the one-time tokens (SUT), which go straight to the
// gateway. Kept in the event log: the result (ref number, last 4, card type) and, if asked, Sola's reusable
// card token (xToken) per account – useless without SOLA_XKEY, which only this function has.
//
// GET  ?check=1                       -> is the key working? (harmless report call, no charge)
// POST {action:'charge', code, amount, camp, note, sut, cvv, exp, name, zip, street, save, useSaved}
//      -> cc:sale; on approval writes events: chg (id = ref), hist (note on the account), task (enter in JLS),
//         card (saved token) when save is checked.
// POST {action:'card', code}          -> {saved: {last4, type, exp, at}} or {saved: null}

const ENV = (k: string) => (globalThis as any).Deno?.env.get(k) || (globalThis as any).process?.env?.[k] || '';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o, null, 1), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
const GATEWAY = 'https://x1.cardknox.com/gatewayjson';
const MAX_AMT = 25000;
const base = () => ({ xKey: ENV('SOLA_XKEY'), xVersion: '5.0.0', xSoftwareName: 'YG Fund', xSoftwareVersion: '1.0' });

function anonKey() { return ENV('SUPABASE_ANON_KEY') || ENV('SUPABASE_PUBLISHABLE_KEY'); }
async function rest(auth: string, path: string, init: RequestInit = {}) {
  return fetch(ENV('SUPABASE_URL') + '/rest/v1/' + path, { ...init, headers: { apikey: anonKey(), Authorization: auth, 'Content-Type': 'application/json', ...(init.headers || {}) } });
}
// The caller must be in table team (RLS shows rows only to team members); returns their team name.
async function caller(auth: string) {
  const r = await rest(auth, 'team?select=email,name,is_admin');
  if (!r.ok) return null;
  const rows = await r.json();
  if (!rows.length) return null;
  let em = '';
  try { em = String(JSON.parse(atob(auth.slice(7).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || '').toLowerCase(); } catch (_) { /* */ }
  const row = rows.find((t: any) => String(t.email || '').toLowerCase() === em);
  return row ? { name: String(row.name || em), email: em, admins: rows.filter((t: any) => t.is_admin && t.name).map((t: any) => String(t.name)) } : null;
}
async function events(auth: string, list: { k: string, eid: string, p: unknown }[], by: string) {
  const r = await rest(auth, 'events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(list.map(e => ({ ...e, by }))) });
  if (!r.ok) console.error('events insert failed', r.status, (await r.text()).slice(0, 200));
  return r.ok;
}
// Latest saved card of an account (event kind card, id = code), merged like the app's applyEvent
async function savedCard(auth: string, code: number) {
  const r = await rest(auth, `events?select=p&k=eq.card&eid=eq.${code}&order=id.asc`);
  if (!r.ok) return null;
  const st = (await r.json()).reduce((s: any, x: any) => Object.assign(s, x.p), {});
  return st.token && !st.del ? st : null;
}
async function settings(auth: string) {
  const r = await rest(auth, 'events?select=p&k=eq.settings&eid=eq.s&order=id.asc');
  if (!r.ok) return {};
  return (await r.json()).reduce((s: any, x: any) => Object.assign(s, x.p), {});
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const clean = (s: unknown, n = 100) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

async function gateway(body: Record<string, unknown>) {
  const r = await fetch(GATEWAY, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...base(), ...body }) });
  const t = await r.text();
  try { return JSON.parse(t); } catch { return Object.fromEntries(new URLSearchParams(t)); }
}

async function check() {
  if (!ENV('SOLA_XKEY')) return json({ ok: false, why: 'SOLA_XKEY is not set' });
  const today = new Date().toISOString().slice(0, 10);
  const r = await fetch('https://x1.cardknox.com/reportjson', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...base(), xCommand: 'Report:All', xBeginDate: today, xEndDate: today, xMaxRecords: 1 }) });
  const d = await r.json().catch(() => ({}));
  return json({ ok: d.xResult === 'S' || d.xResult === 'A', http: r.status, xResult: d.xResult ?? null, xStatus: d.xStatus ?? null, xError: d.xError ?? null });
}

// Sola's own card vault (Recurring API: customers + saved payment methods). GET ?vault=1 = counts only –
// no names, no tokens, no card digits – to see whether JLS's cards live there and how customers are numbered.
async function recur(path: string, body: Record<string, unknown>) {
  const r = await fetch('https://api.cardknox.com/v2/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: ENV('SOLA_XKEY'), 'X-Recurring-Api-Version': '2.1' }, body: JSON.stringify({ SoftwareName: 'YG Fund', SoftwareVersion: '1.0', ...body }) });
  return r.json().catch(() => ({ Result: 'E', Error: 'HTTP ' + r.status }));
}
async function vault() {
  if (!ENV('SOLA_XKEY')) return json({ ok: false, why: 'SOLA_XKEY is not set' });
  const out: any = { customers: 0, withNumber: 0, numberLooksLikeCode: 0, paymentMethods: 0, cc: 0, errors: [] };
  let next = '';
  for (let i = 0; i < 20; i++) {
    const d: any = await recur('ListCustomers', { PageSize: 500, NextToken: next });
    if (d.Result !== 'S') { out.errors.push('customers: ' + (d.Error || d.Result)); break; }
    for (const c of d.Customers || []) { out.customers++; if (c.CustomerNumber) { out.withNumber++; if (/^\d{1,6}$/.test(String(c.CustomerNumber))) out.numberLooksLikeCode++; } }
    next = d.NextToken || ''; if (!next) break;
  }
  next = '';
  for (let i = 0; i < 20; i++) {
    const d: any = await recur('ListPaymentMethods', { PageSize: 500, NextToken: next });
    if (d.Result !== 'S') { out.errors.push('methods: ' + (d.Error || d.Result)); break; }
    for (const m of d.PaymentMethods || []) { out.paymentMethods++; if (m.TokenType === 'CC') out.cc++; }
    next = d.NextToken || ''; if (!next) break;
  }
  return json(out);
}

// GET ?stats=1 = counts only (no names, digits or amounts): what the gateway's own report holds for the last 30 days
async function report(cmd: string, from: string, to: string, extra: Record<string, unknown> = {}) {
  const r = await fetch('https://x1.cardknox.com/reportjson', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...base(), xCommand: cmd, xBeginDate: from, xEndDate: to, xMaxRecords: 1000, xGetNewest: true, ...extra }) });
  const d: any = await r.json().catch(() => ({ xResult: 'E', xError: 'HTTP ' + r.status }));
  let rows = d.xReportData || []; if (typeof rows === 'string') try { rows = JSON.parse(rows); } catch { rows = []; }
  return { ok: d.xResult === 'S' || d.xResult === 'A', error: d.xError || '', rows: rows as any[] };
}
const dayAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
async function stats() {
  const K = ENV('SUPABASE_SERVICE_ROLE_KEY');
  const blob = await (await fetch(ENV('SUPABASE_URL') + '/storage/v1/object/jls/jls.json.gz', { headers: { apikey: K, Authorization: 'Bearer ' + K } })).blob();
  const J = JSON.parse(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text());
  const codes = new Map(J.accounts.map((a: any) => [String(a.c), a])), pays = new Set(J.payments.map((p: any) => String(p[0]))), pl = new Set(J.pledges.map((p: any) => String(p[0])));
  const R = await report('Report:All', dayAgo(30), dayAgo(-1), { xFields: 'xRefNum,xName,xStreet,xZip,xExp,xInvoice,xPONum,xDescription,xSoftwareName,xAmount,xResponseResult,xCustom01,xCustom02,xEnteredDate,xMaskedCardNumber,xErrorCode' });
  const c: any = {}, add = (k: string) => { c[k] = (c[k] || 0) + 1; }, ws = (t: string) => t.toLowerCase().match(/[a-z]{3,}/g) || [];
  for (const x of R.rows) {
    const jls = !!x.xPONum; add('software ' + x.xSoftwareName + ' | ' + x.xDescription + ' | ' + x.xResponseResult);
    for (const f of ['xPONum', 'xInvoice']) { const v = String(x[f] || ''); if (!v) continue; add(f + ' shape ' + v.replace(/[a-z]/gi, 'a').replace(/\d/g, '9')); const a: any = codes.get(v);
      if (a) { add(f + ' is account'); if (ws(x.xName || '').some((w: string) => ws(a.n || '').includes(w))) add(f + ' account + same name'); if (x.xZip && (a.a || '').includes(x.xZip)) add(f + ' account + same zip'); }
      if (pays.has(v)) add(f + ' is YG payment'); if (pl.has(v)) add(f + ' is YG pledge'); }
    if (jls) { const nm = ws(x.xName || '').sort().join(' '), H = J.accounts.filter((a: any) => ws(a.n || '').sort().join(' ') === nm); add('name matches ' + Math.min(H.length, 3)); }
    add('exp MMYY month ok ' + (+String(x.xExp).slice(0, 2) <= 12)); add('errcode ' + x.xErrorCode + ' ' + x.xResponseResult);
  }
  const au = await report('Report:Auth', dayAgo(95), dayAgo(-1));
  return json({ c, err: R.error, distinctPO: new Set(R.rows.map(x => x.xPONum)).size, distinctInv: new Set(R.rows.map(x => x.xInvoice)).size, auth95: [au.rows.length, au.error] });
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url);
  if (req.method === 'GET' && url.searchParams.has('vault')) return vault();
  if (req.method === 'GET' && url.searchParams.has('stats')) return stats();
  if (req.method === 'GET') return url.searchParams.has('check') ? check() : json({ SOLA_XKEY: ENV('SOLA_XKEY') ? 'set' : 'missing' });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'not logged in' }, 401);
  if (!ENV('SOLA_XKEY')) return json({ error: 'SOLA_XKEY is not set' }, 500);
  try {
    const me = await caller(auth);
    if (!me) return json({ error: 'not allowed' }, 403);
    const b = await req.json();
    const code = Math.trunc(+b.code || 0);
    if (!(code > 0)) return json({ error: 'bad account' }, 400);

    if (b.action === 'card') {
      const c = await savedCard(auth, code);
      return json({ saved: c ? { last4: c.last4, type: c.type, exp: c.exp, at: c.at } : null });
    }
    // owner (v2.35): save a card for later without charging it – Cardknox cc:save returns a reusable xToken, $0
    if (b.action === 'save') {
      const sut = String(b.sut || ''), exp = String(b.exp || '').replace(/\D/g, '');
      if (!sut || sut.length > 400) return json({ error: 'card number missing' }, 400);
      if (!/^(0[1-9]|1[0-2])\d{2}$/.test(exp)) return json({ error: 'bad expiration (MMYY)' }, 400);
      const d = await gateway({ xCommand: 'cc:save', xCardNum: sut, xExp: exp, ...(b.cvv ? { xCVV: String(b.cvv).slice(0, 400) } : {}),
        xName: clean(b.name, 60), xZip: clean(b.zip, 10), xStreet: clean(b.street, 60), xCustom01: String(code), xCustom02: clean(me.name, 40) });
      const last4 = String(d.xMaskedCardNumber || '').slice(-4), type = d.xCardType || '';
      console.log('sola save', JSON.stringify({ code, by: me.name, result: d.xResult, status: d.xStatus, error: d.xError }));
      if (d.xResult !== 'A' || !d.xToken) return json({ ok: false, result: d.xResult, status: d.xStatus, error: d.xError || 'no token' });
      const now = new Date().toISOString();
      await events(auth, [
        { k: 'card', eid: String(code), p: { token: d.xToken, last4, type, exp, at: now, by: me.name, del: false } },
        { k: 'hist', eid: uid(), p: { code, text: `💾 קארטל געשפארט (נישט געטשארדזשט): ${type} ••${last4}` } },
      ], me.name);
      return json({ ok: true, last4, type, exp });
    }
    if (b.action !== 'charge') return json({ error: 'unknown action' }, 400);

    const amount = Math.round(+b.amount * 100) / 100;
    if (!(amount > 0) || amount > MAX_AMT) return json({ error: 'bad amount' }, 400);
    const camp = Math.trunc(+b.camp || 0), note = clean(b.note, 200), acctName = clean(b.acctName, 80);
    const invoice = 'YG' + code + '-' + Date.now().toString(36).toUpperCase();
    const sale: Record<string, unknown> = {
      xCommand: 'cc:sale', xAmount: amount.toFixed(2), xInvoice: invoice,
      xCustom01: String(code), xCustom02: clean(me.name, 40), xCustom03: camp ? String(camp) : '',
      xDescription: note || 'YG Fund', xName: clean(b.name, 60), xZip: clean(b.zip, 10), xStreet: clean(b.street, 60),
    };
    let saved: any = null;
    if (b.useSaved) {
      saved = await savedCard(auth, code);
      if (!saved) return json({ error: 'no saved card for this account' }, 400);
      sale.xToken = saved.token;
    } else {
      const sut = String(b.sut || ''), exp = String(b.exp || '').replace(/\D/g, '');
      if (!sut || sut.length > 400) return json({ error: 'card number missing' }, 400);
      if (!/^(0[1-9]|1[0-2])\d{2}$/.test(exp)) return json({ error: 'bad expiration (MMYY)' }, 400);
      sale.xCardNum = sut; sale.xExp = exp;
      if (b.cvv) sale.xCVV = String(b.cvv).slice(0, 400);
    }
    const d = await gateway(sale);
    const res = { result: d.xResult, status: d.xStatus, error: d.xError || '', ref: String(d.xRefNum || ''), auth: d.xAuthCode || '', last4: String(d.xMaskedCardNumber || '').slice(-4) || (saved && saved.last4) || '', type: d.xCardType || (saved && saved.type) || '' };
    console.log('sola charge', JSON.stringify({ code, amount, by: me.name, result: res.result, status: res.status, error: res.error, ref: res.ref }));
    if (res.result !== 'A') return json({ ok: false, ...res });

    // Approved: record it, note it on the account, and a to-do to enter it in JLS
    const now = new Date().toISOString(), S = await settings(auth);
    // owner (v2.13): only the admin enters charges in JLS – setting chgWho, else every admin, never simply who charged
    const who = Array.isArray(S.chgWho) && S.chgWho.length ? S.chgWho : me.admins.length ? me.admins : [me.name];
    const desc = `${money(amount)} · ${res.type} ••${res.last4} · Ref #${res.ref}${res.auth ? ' · Auth ' + res.auth : ''}`;
    const ev: { k: string, eid: string, p: unknown }[] = [
      { k: 'chg', eid: res.ref || invoice, p: { code, amt: amount, camp, note, last4: res.last4, type: res.type, ref: res.ref, auth: res.auth, invoice, at: now, by: me.name, saved: !!b.useSaved } },
      { k: 'hist', eid: uid(), p: { code, text: `💳 טשארדזשט ${desc}${note ? ' – ' + note : ''}` } },
      { k: 'task', eid: 'chg-' + (res.ref || invoice), p: { title: `💳 ענטער אין JLS: ${acctName ? acctName + ' ' : ''}#${code} – ${desc} – טשארדזשט דורך ${me.name}`, code, cat: 'proj', pri: 'high', due: now.slice(0, 10), whos: who, who: who[0] || '', who2: who[1] || '', note: `קאמפעין: ${camp || '—'}${note ? '\n' + note : ''}\nInvoice ${invoice}`, from: me.name, created: now, chg: res.ref || invoice } },
    ];
    if (b.save && !b.useSaved && d.xToken) ev.push({ k: 'card', eid: String(code), p: { token: d.xToken, last4: res.last4, type: res.type, exp: String(b.exp || '').replace(/\D/g, ''), at: now, by: me.name, del: false } });
    await events(auth, ev, me.name);
    return json({ ok: true, ...res, invoice, savedCard: ev.some(e => e.k === 'card') });
  } catch (e) {
    console.error('sola error', String(e));
    return json({ error: String(e) }, 500);
  }
}

(globalThis as any).Deno?.serve(handle);
