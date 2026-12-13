// 💳 Charge a credit card from an account (owner, v1.99) – through Sola (Cardknox).
// The card number and CVV are typed into Sola's own iFields (iframes from cdn.cardknox.com): our page, our database
// and our logs never see them. The browser gets one-time tokens (SUT) and the Edge Function "sola" (which alone holds
// the secret SOLA_XKEY) runs the sale. On approval the function writes: chg (id = ref number), a hist note, a task
// "💳 ענטער אין JLS" for setting chgWho (default: who charged), and – when "Save card" is checked – card (id = code:
// Sola's reusable token + last 4), so the next charge (also by SMS) needs no number.
// Settings: solaIfKey = the iFields key (public by design, Sola portal > Settings > Gateway Settings > Keys),
// chgWho = [names] who get the JLS to-do. Link from SMS: SITE#chg=<code>&amt=<amount> opens this form after login.
// read by charge.html (iframe) as parent.chgIfKey() – a function declaration is a window property, app.js's const SET is not
function chgIfKey() { return (SET() || {}).solaIfKey || ''; }
const chgCard = c => { const x = (S.card || {})[c]; return x && x.token && !x.del ? x : null; };
const chgList = c => Object.entries(S.chg || {}).filter(([, x]) => +x.code === +c).map(([id, x]) => Object.assign({ id }, x)).sort((a, b) => (b.at || '').localeCompare(a.at || ''));

function chgForm(code, amt, camp) {
  code = +code; const a = IDX.by.get(code); if (!a) return toast('אקאונט #' + code + ' נישט געפונען');
  if (!SET().solaIfKey) return chgSetup(code);
  const sc = chgCard(code), nm = (a.n || '').trim(), zip = ((a.a || '').match(/\b(\d{5})(?:-\d{4})?\s*$/) || [])[1] || '';
  const street = (a.a || '').split(',')[0] || '';
  modal(`<h2>💳 Charge a card – ${esc(a.h || a.n)} <small class="dim">#${code}</small></h2>
   <div class="grid2">
    <label class="f">💵 סכום ($)<input id="cgamt" type="number" min="1" step="0.01" inputmode="decimal" value="${amt ? esc(String(amt)) : ''}" style="direction:ltr;font-size:18px;font-weight:700"></label>
    <label class="f">🎯 קאמפעין<select id="cgcamp">${goalCampOpts(code, camp || goalCampDefault()).replace('כל קאמפעינס (לויט יאר)', '—')}</select></label>
    <label class="f" style="grid-column:1/-1">נאטיץ (קומט אין JLS אפיס ארבעט)<input id="cgnote" maxlength="150"></label>
   </div>
   ${sc ? `<div class="chgsaved"><label><input type="radio" name="cgsrc" value="saved" checked onchange="chgSrc()"> 💾 געשפארטע קארטל: <b>${esc(sc.type || '')} ••${esc(sc.last4 || '')}</b> <small class="dim">${sc.exp ? esc(sc.exp.slice(0, 2) + '/' + sc.exp.slice(2)) : ''}</small></label>
     <label><input type="radio" name="cgsrc" value="new" onchange="chgSrc()"> ➕ א נייע קארטל</label></div>` : ''}
   <div id="cgnew" style="${sc ? 'display:none' : ''}">
    <div class="chgcard">
     <iframe id="cgfr" src="charge.html?${(document.querySelector('meta[name=app-version]') || {}).content || ''}" style="border:0;width:100%;height:96px"></iframe>
     <div class="grid2">
      <label class="f">Exp (MM/YY)<input id="cgexp" placeholder="MM/YY" inputmode="numeric" autocomplete="cc-exp" maxlength="5" style="direction:ltr" oninput="chgExpFmt(this)"></label>
      <label class="f">Name on card<input id="cgname" autocomplete="cc-name" value="${esc(nm)}" style="direction:ltr"></label>
      <label class="f">Zip<input id="cgzip" inputmode="numeric" maxlength="10" value="${esc(zip)}" style="direction:ltr"></label>
     </div>
     <input id="cgstreet" type="hidden" value="${esc(street)}">
     <label class="chk"><input type="checkbox" id="cgsave" checked> 💾 Save card for next time <small class="dim">(Sola token, נישט די נומער)</small></label>
    </div>
   </div>
   <div id="cgmsg" class="chgerr"></div>
   <div class="row" style="justify-content:space-between;margin-top:12px">
    <span>${isAdmin() ? `<button class="btn ghost sm" onclick="chgSetup(${code})">⚙️ Settings</button>` : ''}</span>
    <span><button class="btn ghost" onclick="openAcct(${code})">Back</button> <button class="btn" id="cgsv" onclick="chgSaveOnly(${code})" style="${sc ? 'display:none' : ''}">💾 Save card only</button> <button class="btn gold" id="cggo" onclick="chgGo(${code})">💳 Charge</button></span></div>
   <div class="sub" style="margin-top:8px">🔒 די קארטל נומער גייט גלייך צו Sola – זי ווערט נישט אפגעהיט אין די פראגראם.</div>`, 'chgwin');
}
function chgSrc() { const n = (document.querySelector('input[name=cgsrc]:checked') || {}).value === 'new'; $('#cgnew').style.display = n ? '' : 'none'; $('#cgsv').style.display = n ? '' : 'none'; }
function chgExpFmt(e) { let v = e.value.replace(/\D/g, '').slice(0, 4); if (v.length > 2) v = v.slice(0, 2) + '/' + v.slice(2); e.value = v; }
async function chgGo(code) {
  const amt = Math.round(+$('#cgamt').value * 100) / 100, msg = $('#cgmsg'), btn = $('#cggo');
  if (!(amt > 0)) { msg.textContent = 'שרייבט א סכום'; return; }
  const useSaved = (document.querySelector('input[name=cgsrc]:checked') || {}).value === 'saved';
  const body = { action: 'charge', code, amount: amt, camp: +$('#cgcamp').value || 0, note: $('#cgnote').value.trim(), acctName: acctName(code) };
  if (useSaved) body.useSaved = true;
  else {
    const exp = $('#cgexp').value.replace(/\D/g, '');
    if (!/^(0[1-9]|1[0-2])\d{2}$/.test(exp)) { msg.textContent = 'Exp: MM/YY'; return; }
    Object.assign(body, { exp, name: $('#cgname').value.trim(), zip: $('#cgzip').value.trim(), street: $('#cgstreet').value, save: $('#cgsave').checked });
  }
  const sc = chgCard(code);
  if (!confirm(`💳 טשארדזשן ${money(amt)} ${useSaved && sc ? '(••' + sc.last4 + ') ' : ''}פאר ${acctName(code)}?`)) return;
  btn.disabled = true; msg.textContent = '⏳ …';
  try {
    if (!useSaved) {
      const fw = ($('#cgfr') || {}).contentWindow;
      if (!fw || !fw.ifReady || !fw.ifReady()) throw new Error('⚠️ Sola iFields האט זיך נישט געלאדנט (אינטערנעט / פילטער?)');
      Object.assign(body, await fw.cardTokens());
    }
    const { data, error } = await sb.functions.invoke('sola', { body });
    if (error) { let t = ''; try { t = (await error.context.json()).error; } catch (e) { } throw new Error(t || error.message); }
    if (!data.ok) { msg.textContent = '❌ ' + (data.status || 'Declined') + (data.error ? ': ' + data.error : ''); btn.disabled = false; return; }
    await pullLog().catch(() => { });
    modal(`<h2>✅ Approved</h2><div class="stats"><div class="stat s-green"><i>💳</i><b>${money(amt)}</b><span>${esc(data.type)} ••${esc(data.last4)}</span></div><div class="stat s-blue"><i>#</i><b style="font-size:16px">${esc(data.ref)}</b><span>Ref · Auth ${esc(data.auth || '—')}</span></div></div>
      <div class="sub">🗂️ אן אפיס ארבעט "ענטער אין JLS" איז צוגעלייגט.${data.savedCard ? ' 💾 די קארטל איז געשפארט.' : ''}</div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" onclick="openAcct(${code})">Open account</button> <button class="btn ghost" onclick="closeM();render()">Close</button></div>`);
  } catch (e) {
    msg.textContent = e.message === 'card' ? '❌ קוקט איבער די קארטל נומער / CVV' : '❌ ' + e.message;
    btn.disabled = false;
    if (!useSaved) try { $('#cgfr').contentWindow.cardClear(); } catch (x) { }
  }
}
// 💾 owner (v2.35): save the card for later without charging (Sola cc:save → token; nothing is charged)
async function chgSaveOnly(code) {
  const msg = $('#cgmsg'), btn = $('#cgsv');
  const exp = $('#cgexp').value.replace(/\D/g, '');
  if (!/^(0[1-9]|1[0-2])\d{2}$/.test(exp)) { msg.textContent = 'Exp: MM/YY'; return; }
  const old = chgCard(code);
  if (old && !confirm(`עס איז שוין דא א געשפארטע קארטל (••${old.last4}). פארביטן?`)) return;
  btn.disabled = true; msg.textContent = '⏳ …';
  try {
    const fw = ($('#cgfr') || {}).contentWindow;
    if (!fw || !fw.ifReady || !fw.ifReady()) throw new Error('⚠️ Sola iFields האט זיך נישט געלאדנט (אינטערנעט / פילטער?)');
    const body = Object.assign({ action: 'save', code, exp, name: $('#cgname').value.trim(), zip: $('#cgzip').value.trim(), street: $('#cgstreet').value }, await fw.cardTokens());
    const { data, error } = await sb.functions.invoke('sola', { body });
    if (error) { let t = ''; try { t = (await error.context.json()).error; } catch (e) { } throw new Error(t || error.message); }
    if (!data.ok) throw new Error((data.status || 'Declined') + (data.error ? ': ' + data.error : ''));
    await pullLog().catch(() => { });
    toast(`💾 ${data.type} ••${data.last4} געשפארט – נישט געטשארדזשט`);
    openAcct(code);
  } catch (e) {
    msg.textContent = e.message === 'card' ? '❌ קוקט איבער די קארטל נומער / CVV' : '❌ ' + e.message;
    btn.disabled = false;
    try { $('#cgfr').contentWindow.cardClear(); } catch (x) { }
  }
}
// ⚙️ admin: iFields key + who gets the "enter in JLS" to-do
function chgSetup(code) {
  if (!isAdmin()) return modal(`<h2>💳 Charge</h2><div class="empty">דער אדמין דארף ערשט אריינלייגן דעם Sola iFields key (⚙️).</div><div class="row" style="justify-content:flex-end"><button class="btn ghost" onclick="closeM()">Close</button></div>`);
  const s = SET();
  modal(`<h2>⚙️ Sola – Charge settings</h2>
   <label class="f">🔑 iFields key <small class="dim">(Sola portal › Settings › Gateway Settings › Keys – דער "iFields" key, נישט דער API key)</small><input id="cgik" style="direction:ltr" value="${esc(s.solaIfKey || '')}" placeholder="ifields_..."></label>
   <div class="f" style="margin-top:10px"><span>🗂️ ווער באקומט די אפיס ארבעט "ענטער אין JLS" (ליידיג = דער אדמין)</span>${whoPick('cgwho', s.chgWho || [])}</div>
   <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn ghost" onclick="${code ? `chgForm(${code})` : 'closeM()'}">Back</button> <button class="btn" onclick="chgSetSave(${code || 0})">Save</button></div>`);
}
async function chgSetSave(code) {
  const k = $('#cgik').value.trim();
  if (k && /^xk_|_key|^[a-z0-9]{30,}$/i.test(k) && !/ifield/i.test(k) && !confirm('דאס זעט נישט אויס ווי אן iFields key. דער API key (xKey) טאר נישט אריין דא – ער איז נאר אין Supabase. האלט ווייטער?')) return;
  await emit('settings', 's', { solaIfKey: k, chgWho: whoPickVals('cgwho') });
  toast('✓ Saved'); code ? chgForm(code) : closeM();
}
// small list in the account's payments tab
function chgBox(code) {
  const L = chgList(code), sc = chgCard(code);
  if (!L.length && !sc) return '';
  return `<div class="box acb-green" style="margin-bottom:10px"><div class="k">💳 געטשארדזשט דא אין די פראגראם${sc ? ` · 💾 ${esc(sc.type || '')} ••${esc(sc.last4 || '')} <button class="btn ghost sm" onclick="chgForget(${code})">✕ Forget card</button>` : ''}</div>
   ${L.map(x => `<div class="ph"><span>${fmtD((x.at || '').slice(0, 10))} · <b>${money(x.amt)}</b> · ${esc(x.type || '')} ••${esc(x.last4 || '')} <small class="dim">Ref #${esc(x.ref || x.id)} · ${esc(x.by || '')}</small></span></div>`).join('')}</div>`;
}
async function chgForget(code) { if (!confirm('אויסמעקן די געשפארטע קארטל?')) return; await emit('card', String(code), { token: '', del: true }); openAcct(code); }
// SITE#chg=<code>&amt=<n> (link from the SMS bot) → open the form once the data is loaded
function chgFromHash() {
  const h = new URLSearchParams(location.hash.slice(1)); const c = +h.get('chg');
  if (!c) return false;
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { }
  let n = 0; const t = setInterval(() => {   // wait for the JLS data
    if (IDX && IDX.by && IDX.by.size) { clearInterval(t); chgForm(c, +h.get('amt') || '', +h.get('camp') || 0); }
    else if (++n > 240) clearInterval(t);
  }, 500);
  return true;
}
