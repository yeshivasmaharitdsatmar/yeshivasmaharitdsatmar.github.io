// YG Fund – send a fax through FAXAGE (faxage.com, the owner's fax line). Supabase Edge Function "fax",
// Verify JWT OFF (the function checks the caller itself, like "email" and "sola").
//
// Secrets (Supabase > Edge Functions > Secrets, never in the repo): FAXAGE_USER, FAXAGE_COMPANY, FAXAGE_PASSWORD
// = the FAXAGE web login (username, company #, password). The API comes with every FAXAGE account.
// API: https://api.faxage.com/httpsfax.php (HTTPS POST, docs faxage.com/docdl.php?docid=6).
//
// The browser uploads the PDF to Storage jls/fax/<name>.bin first (a large request body to a function
// does not always arrive from the owner's network – same as the e-mail receipts); this function reads it
// with the service key, base64-encodes it for FAXAGE and deletes it.
//
// GET  (no params)                      -> which secrets are set (never their values); ?check=1 also tests the login
// POST {action:'send', to, name, path}  -> {ok, jobid} ; writes event kind fax (id = jobid)
// POST {action:'status', jobid}         -> {ok, status: pending|success|failure, long, done}

const ENV = (k: string) => (globalThis as any).Deno?.env.get(k) || (globalThis as any).process?.env?.[k] || '';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o, null, 1), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
const API = 'https://api.faxage.com/httpsfax.php';
const ERRS: Record<string, string> = {
  ERR01: 'FAXAGE database problem – try again in a few minutes',
  ERR02: 'FAXAGE login is wrong (check FAXAGE_USER / FAXAGE_COMPANY / FAXAGE_PASSWORD in Supabase secrets)',
  ERR03: 'FAXAGE did not accept the file',
  ERR04: 'The fax number must be 10 digits',
  ERR05: 'FAXAGE blocks this number (only USA / Canada)',
  ERR06: 'FAXAGE does not know this job',
  ERR08: 'FAXAGE did not understand the request',
};

function anonKey() { return ENV('SUPABASE_ANON_KEY') || ENV('SUPABASE_PUBLISHABLE_KEY'); }
function svcHeaders() { const k = ENV('SUPABASE_SERVICE_ROLE_KEY'); const h: Record<string, string> = { apikey: k }; if (!k.startsWith('sb_')) h.Authorization = 'Bearer ' + k; return h; }
async function rest(auth: string, path: string, init: RequestInit = {}) {
  return fetch(ENV('SUPABASE_URL') + '/rest/v1/' + path, { ...init, headers: { apikey: anonKey(), Authorization: auth, 'Content-Type': 'application/json', ...(init.headers || {}) } });
}
// The caller must be in table team (RLS shows rows only to team members); returns their team name.
async function caller(auth: string) {
  const r = await rest(auth, 'team?select=email,name');
  if (!r.ok) return null;
  const rows = await r.json();
  if (!rows.length) return null;
  let em = '';
  try { em = String(JSON.parse(atob(auth.slice(7).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || '').toLowerCase(); } catch (_) { /* */ }
  const row = rows.find((t: any) => String(t.email || '').toLowerCase() === em);
  return row ? { name: String(row.name || em), email: em } : null;
}
function b64(u: Uint8Array) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
async function cleanup(path: string) { await fetch(ENV('SUPABASE_URL') + '/storage/v1/object/jls', { method: 'DELETE', headers: { ...svcHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [path] }) }).catch(() => { }); }
const clean = (s: unknown, n = 32) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

async function faxage(fields: [string, string][]) {
  const f = new URLSearchParams();
  f.append('username', ENV('FAXAGE_USER')); f.append('company', ENV('FAXAGE_COMPANY')); f.append('password', ENV('FAXAGE_PASSWORD'));
  for (const [k, v] of fields) f.append(k, v);
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: f.toString() });
  const t = (await r.text()).trim();
  const e = t.match(/^ERR\d+/);
  if (e) return { err: ERRS[e[0]] || t.slice(0, 120), code: e[0], text: t };
  if (!r.ok) return { err: 'FAXAGE HTTP ' + r.status, text: t };
  return { text: t };
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const set = (k: string) => ENV(k) ? 'set' : 'missing';
  if (req.method === 'GET') {
    const out: Record<string, unknown> = { FAXAGE_USER: set('FAXAGE_USER'), FAXAGE_COMPANY: set('FAXAGE_COMPANY'), FAXAGE_PASSWORD: set('FAXAGE_PASSWORD') };
    // ?check=1: harmless status call for a job that does not exist – ERR06 = login works, ERR02 = login wrong. Sends nothing.
    if (new URL(req.url).searchParams.has('check') && ENV('FAXAGE_USER')) { const r = await faxage([['operation', 'status'], ['jobid', '1']]); out.login = r.code === 'ERR02' ? 'wrong' : r.code === 'ERR06' || !r.err ? 'ok' : (r.code || r.err); }
    return json(out);
  }
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'not logged in' }, 401);
  let path = '';
  try {
    const me = await caller(auth);
    if (!me) return json({ error: 'not allowed' }, 403);
    const b = await req.json();
    path = String(b.path || '');
    if (!ENV('FAXAGE_USER') || !ENV('FAXAGE_COMPANY') || !ENV('FAXAGE_PASSWORD')) return json({ error: 'nologin', why: 'FAXAGE login is not set up yet (Supabase secrets FAXAGE_USER, FAXAGE_COMPANY, FAXAGE_PASSWORD)' }, 400);

    if (b.action === 'status') {
      const job = String(b.jobid || '').replace(/\D/g, '');
      if (!job) return json({ error: 'no job id' }, 400);
      const r = await faxage([['operation', 'status'], ['jobid', job]]);
      if (r.err) return json({ error: r.err }, 502);
      const c = r.text.split('\n')[0].split('\t');   // jobid commid destname destnum shortstatus longstatus sendtime completetime xmittime
      const status = c[4] || '';
      return json({ ok: true, jobid: job, status, long: c[5] || '', done: c[7] || '', to: c[3] || '' });
    }

    if (b.action !== 'send') return json({ error: 'unknown action' }, 400);
    const to = String(b.to || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    if (!/^\d{10}$/.test(to)) return json({ error: ERRS.ERR04 }, 400);
    if (!/^fax\/[\w.\-]+\.bin$/.test(path)) return json({ error: 'bad file path' }, 400);
    const r0 = await fetch(ENV('SUPABASE_URL') + '/storage/v1/object/jls/' + path, { headers: svcHeaders() });
    if (!r0.ok) return json({ error: 'could not read the uploaded file (' + r0.status + ')' }, 400);
    const bytes = new Uint8Array(await r0.arrayBuffer());
    if (bytes.length < 100 || bytes.length > 15_000_000) return json({ error: 'bad file size' }, 400);
    const name = clean(String(b.name || '').replace(/[^\x20-\x7e]/g, '')) || 'Fax';   // FAXAGE: plain ASCII only
    const fname = (String(b.filename || 'sign.pdf').match(/[\w.\-]+\.(pdf|jpe?g)$/i) || ['sign.pdf'])[0];
    const r = await faxage([['operation', 'sendfax'], ['recipname', name], ['faxno', to], ['faxfilenames[]', fname], ['faxfiledata[]', b64(bytes)]]);
    if (r.err) { console.error('faxage sendfax', r.code || '', r.text.slice(0, 200)); return json({ error: r.err }, 502); }
    const m = r.text.match(/JOBID:\s*(\d+)/i);
    if (!m) { console.error('faxage sendfax odd answer', r.text.slice(0, 200)); return json({ error: 'FAXAGE answer: ' + r.text.slice(0, 120) }, 502); }
    const jobid = m[1];
    await rest(auth, 'events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([{ k: 'fax', eid: jobid, p: { to, name, file: fname, at: new Date().toISOString() }, by: me.name }]) }).catch(() => { });
    return json({ ok: true, jobid });
  } catch (e) {
    console.error('fax', e);
    return json({ error: String(e) }, 500);
  } finally {
    if (path && /^fax\//.test(path)) await cleanup(path);
  }
}

(globalThis as any).Deno?.serve(handle);
