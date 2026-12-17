// YG Fund – send a picture text (MMS) to the caller's own phone. Supabase Edge Function "mms",
// Verify JWT OFF (the function checks the caller itself, like "fax" and "email").
//
// Used by tzetl.html (🖨️ פרנס פאוסטער, v2.50): the browser uploads a JPG to Storage jls/mms/<name>.jpg
// (content type image/jpeg), then POST {path} here. The function makes a signed link to it (24 h – Twilio
// fetches the picture itself, a few seconds later) and sends it through the Twilio REST API to the caller's
// first team.phone, from setting twBot / secret TWILIO_FROM / the bot number (same as the sms function's twSend).
// Pictures older than 2 days in jls/mms/ are deleted on each call.
//
// GET  -> which secrets are set (never their values)
// POST {path, body?} -> {ok, sid, to}

const ENV = (k: string) => (globalThis as any).Deno?.env.get(k) || (globalThis as any).process?.env?.[k] || '';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o, null, 1), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
const BOT_NUM = '+18456060420';

function anonKey() { return ENV('SUPABASE_ANON_KEY') || ENV('SUPABASE_PUBLISHABLE_KEY'); }
function svcHeaders() { const k = ENV('SUPABASE_SERVICE_ROLE_KEY'); const h: Record<string, string> = { apikey: k }; if (!k.startsWith('sb_')) h.Authorization = 'Bearer ' + k; return h; }
const digits10 = (s: string) => String(s || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');

// The caller must be in table team (RLS shows rows only to team members).
async function caller(auth: string) {
  const r = await fetch(ENV('SUPABASE_URL') + '/rest/v1/team?select=email,name,phone', { headers: { apikey: anonKey(), Authorization: auth } });
  if (!r.ok) return null;
  const rows = await r.json();
  let em = '';
  try { em = String(JSON.parse(atob(auth.slice(7).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || '').toLowerCase(); } catch (_) { /* */ }
  const row = rows.find((t: any) => String(t.email || '').toLowerCase() === em);
  if (!row) return null;
  const phone = String(row.phone || '').split(',').map(digits10).find(p => p.length === 10) || '';
  return { name: String(row.name || em), email: em, phone };
}
async function settings() {
  const r = await fetch(ENV('SUPABASE_URL') + '/rest/v1/events?k=eq.settings&select=p&order=at', { headers: svcHeaders() });
  const S: Record<string, any> = {};
  if (r.ok) for (const e of await r.json()) Object.assign(S, e.p || {});
  return S;
}
async function sweep() {
  try {
    const r = await fetch(ENV('SUPABASE_URL') + '/storage/v1/object/list/jls', { method: 'POST', headers: { ...svcHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: 'mms/', limit: 1000 }) });
    if (!r.ok) return;
    const old = Date.now() - 2 * 864e5;
    const del = (await r.json()).filter((f: any) => +(String(f.name).split('-')[0]) < old).map((f: any) => 'mms/' + f.name);
    if (del.length) await fetch(ENV('SUPABASE_URL') + '/storage/v1/object/jls', { method: 'DELETE', headers: { ...svcHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: del }) });
  } catch (_) { /* */ }
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const set = (k: string) => ENV(k) ? 'set' : 'missing';
  if (req.method === 'GET') return json({ app: 'YG Fund MMS', TWILIO_AUTH_TOKEN: set('TWILIO_AUTH_TOKEN'), TWILIO_ACCOUNT_SID: set('TWILIO_ACCOUNT_SID') });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'not logged in' }, 401);
  try {
    const me = await caller(auth);
    if (!me) return json({ error: 'not allowed' }, 403);
    if (!me.phone) return json({ error: 'nophone' }, 400);
    const b = await req.json();
    const path = String(b.path || '');
    if (!/^mms\/[\w.-]+\.jpg$/.test(path)) return json({ error: 'bad path' }, 400);
    const st = await settings();
    const sid = ENV('TWILIO_ACCOUNT_SID') || st.twSid || '', tok = ENV('TWILIO_AUTH_TOKEN');
    if (!sid || !tok) return json({ error: 'no Twilio account SID / auth token' }, 500);
    const sg = await fetch(ENV('SUPABASE_URL') + '/storage/v1/object/sign/jls/' + path, { method: 'POST', headers: { ...svcHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 86400 }) });
    const sj = await sg.json().catch(() => ({}));
    const signed = sj.signedURL || sj.signedUrl;
    if (!sg.ok || !signed) return json({ error: 'sign: ' + (sj.message || sg.status) }, 500);
    const url = ENV('SUPABASE_URL') + '/storage/v1' + (String(signed).startsWith('/') ? '' : '/') + signed;
    const from = st.twBot || ENV('TWILIO_FROM') || BOT_NUM;
    const f = new URLSearchParams({ To: '+1' + me.phone, Body: String(b.body || '🖨️ פרנס פאוסטער').slice(0, 300), MediaUrl: url });
    if (/^MG/.test(from)) f.set('MessagingServiceSid', from); else f.set('From', from);
    const r = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json', { method: 'POST', headers: { Authorization: 'Basic ' + btoa(sid + ':' + tok), 'Content-Type': 'application/x-www-form-urlencoded' }, body: f });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return json({ error: 'Twilio ' + r.status + ' ' + (j.code || '') + ' ' + String(j.message || '').slice(0, 140) }, 502);
    sweep();
    return json({ ok: true, sid: j.sid, to: me.phone.slice(0, 3) + '-' + me.phone.slice(3, 6) + '-' + me.phone.slice(6) });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
}
if ((globalThis as any).Deno) (globalThis as any).Deno.serve(handle);
