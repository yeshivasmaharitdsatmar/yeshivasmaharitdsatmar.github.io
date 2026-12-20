// YG Fund – short AI subjects for office work (🗂️ אפיס ארבעט, v2.61, owner). Supabase Edge Function "subj",
// Verify JWT OFF (the function checks the caller itself, like "mms", "fax" and "email").
//
// The app sends the text of tasks whose subject is missing; the function asks an AI model for a short subject
// (2–6 words, same language as the task) and returns them. The app saves them on the task (task.subj).
// Key: secret ANTHROPIC_API_KEY (Claude), GEMINI_API_KEY (Google, free tier) or OPENAI_API_KEY – only in Supabase > Edge Functions > Secrets.
//
// GET  -> which secrets are set (never their values)
// POST {items: [{id, text}]} (max 25) -> {subj: {id: "subject"}}  |  {error: 'nokey'}

const ENV = (k: string) => (globalThis as any).Deno?.env.get(k) || (globalThis as any).process?.env?.[k] || '';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o, null, 1), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
const anonKey = () => ENV('SUPABASE_ANON_KEY') || ENV('SUPABASE_PUBLISHABLE_KEY');

// The caller must be in table team (RLS shows rows only to team members).
async function isTeam(auth: string) {
  const r = await fetch(ENV('SUPABASE_URL') + '/rest/v1/team?select=email', { headers: { apikey: anonKey(), Authorization: auth } });
  if (!r.ok) return false;
  let em = '';
  try { em = String(JSON.parse(atob(auth.slice(7).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || '').toLowerCase(); } catch (_) { /* */ }
  return !!em && (await r.json()).some((t: any) => String(t.email || '').toLowerCase() === em);
}

const PROMPT = `You write very short subject lines for an office to-do list of a yeshiva (Hasidic Yiddish, Hebrew words, English loanwords).
For each task below write ONE subject of 2 to 6 words that says what has to be done, so a person knows the task without opening it.
Use the same language and spelling as the task (usually Yiddish in Hebrew letters). Keep names of people, places and amounts if they matter. No quotes, no emoji, no full stop.
Answer ONLY with a JSON object {"<id>": "<subject>", ...} for every id.`;

async function ask(items: { id: string, text: string }[]) {
  const body = PROMPT + '\n\n' + items.map(i => `[${i.id}]\n${i.text}`).join('\n\n');
  let out = '';
  if (ENV('ANTHROPIC_API_KEY')) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': ENV('ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: ENV('SUBJ_MODEL') || 'claude-haiku-5-5', max_tokens: 2000, messages: [{ role: 'user', content: body }] })
    });
    const d = await r.json();
    if (!r.ok) throw new Error('Claude ' + r.status + ': ' + (d.error && d.error.message || ''));
    out = (d.content || []).map((c: any) => c.text || '').join('');
  } else if (ENV('GEMINI_API_KEY')) {   // Google Gemini – has a free tier (aistudio.google.com, no card)
    const model = ENV('SUBJ_MODEL') || 'gemini-flash-latest';
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'POST',
      headers: { 'x-goog-api-key': ENV('GEMINI_API_KEY'), 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: body }] }], generationConfig: { responseMimeType: 'application/json' } })
    });
    const d = await r.json();
    if (!r.ok) throw new Error('Gemini ' + r.status + ': ' + (d.error && d.error.message || ''));
    out = ((d.candidates || [])[0]?.content?.parts || []).map((c: any) => c.text || '').join('');
  } else if (ENV('OPENAI_API_KEY')) {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + ENV('OPENAI_API_KEY'), 'content-type': 'application/json' },
      body: JSON.stringify({ model: ENV('SUBJ_MODEL') || 'gpt-4o-mini', response_format: { type: 'json_object' }, messages: [{ role: 'user', content: body }] })
    });
    const d = await r.json();
    if (!r.ok) throw new Error('OpenAI ' + r.status + ': ' + (d.error && d.error.message || ''));
    out = d.choices[0].message.content || '';
  } else return null;
  const m = out.match(/\{[\s\S]*\}/);
  const o = m ? JSON.parse(m[0]) : {};
  const res: Record<string, string> = {};
  for (const i of items) if (typeof o[i.id] === 'string' && o[i.id].trim()) res[i.id] = o[i.id].trim().replace(/^["'„“]+|["'”.]+$/g, '').slice(0, 80);
  return res;
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const set = (k: string) => ENV(k) ? 'set' : 'missing';
  if (req.method === 'GET') return json({ app: 'YG Fund task subjects', ANTHROPIC_API_KEY: set('ANTHROPIC_API_KEY'), GEMINI_API_KEY: set('GEMINI_API_KEY'), OPENAI_API_KEY: set('OPENAI_API_KEY') });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'not logged in' }, 401);
  try {
    if (!(await isTeam(auth))) return json({ error: 'not allowed' }, 403);
    const b = await req.json();
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 25)
      .map((i: any) => ({ id: String(i.id || '').replace(/[^\w-]/g, '').slice(0, 40), text: String(i.text || '').slice(0, 1500) }))
      .filter((i: any) => i.id && i.text.trim());
    if (!items.length) return json({ subj: {} });
    const subj = await ask(items);
    if (!subj) return json({ error: 'nokey' });
    return json({ subj });
  } catch (e) {
    console.error('subj', e);
    return json({ error: String((e as Error).message || e) }, 500);
  }
}
if ((globalThis as any).Deno) (globalThis as any).Deno.serve(handle);
