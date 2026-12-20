// ⏰ Call reminders (owner, v2.17): on any account (fund account window + tuition family window) pick a day and a time;
// at that time the program texts that team member (first phone in team.phone, from the SMS bot's number) to call
// this person: name, phones, JLS account number and an optional note. Event kind `crm` (id = uid):
// {code, at = ISO time, who = team name, note, del} – the `sms` function (GET ?rmd=1, every minute by pg_cron) sends it
// and writes {sent, sentAt} (or {err}, {skip}).
const crmPhone = n => { const t = TEAM.find(x => x.name === n); return t && t.phone ? String(t.phone).split(/[,;\/]+/)[0].trim() : ''; };
const crmOf = code => Object.entries(S.crm || {}).filter(([, x]) => +x.code === +code && !x.del).sort((a, b) => (a[1].at || '').localeCompare(b[1].at || ''));
const crmWhen = iso => { const d = new Date(iso); return isNaN(d) ? '—' : fmtDual(calIso(d)) + ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
// small gold pills in the window header for reminders still to come
function crmPills(code) {
  const L = crmOf(code).filter(([, x]) => !x.sent && !x.skip);
  return L.map(([, x]) => `<span class="tag" style="background:#fff4d6;color:#7a5200;cursor:pointer" onclick="crmForm(${code})" title="${esc(x.who || '')}${x.note ? ' – ' + esc(x.note) : ''}">⏰ ${crmWhen(x.at)}</span>`).join(' ');
}
// v2.57 (owner): SMS or e-mail (crm.how), the last choice is remembered on this computer
const crmHow = () => { try { return localStorage.getItem('yg_crmhow') || 'sms'; } catch (e) { return 'sms'; } };
function crmBack(code) { return AREA === 'tu' && typeof TU !== 'undefined' && TU ? `tuFamily(${code})` : `openAcct(${code})`; }
function crmForm(code) {
  code = +code;
  const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0);
  const hh = String(d.getHours()).padStart(2, '0') + ':00';
  const team = TEAM.filter(t => t.name), mine = team.some(t => t.name === me) ? me : (team[0] || {}).name || '';
  const L = crmOf(code);
  modal(`<h2>⏰ Remind me to call – ${esc(acctName(code))} <small class="dim">#${code}</small></h2>
   <p class="sub">אין דער צייט קומט א טעקסט (SMS) אדער אן אימעיל מיט זיין נאמען, טעלעפאן און אקאונט נומער.</p>
   <div class="grid2">
    <label class="f">טאג${dateField('crd', calIso(d))}</label>
    <label class="f">צייט<input id="crt" type="time" value="${hh}" style="direction:ltr"></label>
    <label class="f">צו וועמען שיקן דעם טעקסט<select id="crw">${team.map(t => `<option value="${esc(t.name)}" ${t.name === mine ? 'selected' : ''}>${esc(t.name)}${t.phone ? '' : ' (קיין טעלעפאן!)'}</option>`).join('')}</select></label>
    <label class="f">ווי אזוי<select id="crh">${[['sms', '📱 SMS'], ['email', '✉️ Email'], ['both', '📱 SMS + ✉️ Email']].map(([k, l]) => `<option value="${k}" ${k === crmHow() ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="f" style="grid-column:1/-1">נאטיץ (אפציאנאל)<input id="crn" placeholder="למשל: פרעגן וועגן דינער"></label></div>
   <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" onclick="${crmBack(code)}">Back</button><button class="btn gold" onclick="crmSave(${code})">⏰ Save reminder</button></div>
   ${L.length ? `<h3 style="margin:16px 0 6px">⏰ רימיינדערס</h3>${L.map(([id, x]) => `<div class="ph"><span>${x.how === 'email' ? '✉️ ' : x.how === 'both' ? '📱✉️ ' : ''}${crmWhen(x.at)} · ${esc(x.who || '')}${x.note ? ' · ' + esc(x.note) : ''}
     ${x.sent ? ' <span class="tag ok">✓ געשיקט</span>' : x.skip ? ' <span class="tag gray">נישט געשיקט' + (x.err ? ' – ' + esc(x.err) : '') + '</span>' : x.err ? ' <span class="tag late">⚠️ ' + esc(x.err) + '</span>' : ' <span class="tag gray">ווארט</span>'}</span>
     ${x.sent ? '' : `<button class="btn ghost sm" onclick="crmDel('${id}',${code})">✕ Delete</button>`}</div>`).join('')}` : ''}`, 'narrow');
}
async function crmSave(code) {
  const day = $('#crd').value, tm = $('#crt').value, who = $('#crw').value;
  if (!day || !tm) { toast('⚠️ קלייבט א טאג און א צייט'); return; }
  const at = new Date(day + 'T' + tm);
  if (isNaN(at)) { toast('⚠️ די צייט איז נישט גוט'); return; }
  if (at.getTime() < Date.now() - 60e3) { toast('⚠️ די צייט איז שוין פארביי'); return; }
  if (!who) { toast('⚠️ קלייבט צו וועמען'); return; }
  const how = $('#crh') ? $('#crh').value : 'sms', em = (TEAM.find(x => x.name === who) || {}).email;
  if (how !== 'email' && !crmPhone(who) && !confirm(who + ' האט נישט קיין טעלעפאן אין Settings > users, דער טעקסט וועט נישט אנקומען. פונדעסטוועגן אפהיטן?')) return;
  if (how !== 'sms' && !em) { toast('⚠️ ' + who + ' האט נישט קיין אימעיל'); return; }
  try { localStorage.setItem('yg_crmhow', how); } catch (e) { }
  await emit('crm', uid(), { code, at: at.toISOString(), who, how, note: $('#crn').value.trim(), sent: false });
  await emit('hist', uid(), { code, text: '⏰ רימיינדער צו קאלן: ' + crmWhen(at.toISOString()) + (who !== me ? ' (פאר ' + who + ')' : '') });
  toast('✓ Saved – the reminder comes ' + at.toLocaleString('en-US', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
  if (AREA === 'tu' && typeof TU !== 'undefined' && TU) tuFamily(code); else openAcct(code);   // v2.57 (owner): close the reminder form and go back to the window that was open
}
async function crmDel(id, code) {
  if (!confirm('אויסמעקן דעם רימיינדער?')) return;
  await emit('crm', id, { del: true });
  toast('✓ Deleted'); crmForm(code);
}
