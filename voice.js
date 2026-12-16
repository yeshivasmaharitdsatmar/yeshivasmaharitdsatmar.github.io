// 🎤 Dictation + 🎙️ voice notes (v2.46, owner: "talk into the notes – it types in Yiddish or English, or just record a voice note")
// micBar(fieldId, code, back): buttons under a note box.
//  - 🎤 ייִדיש / 🎤 English = the browser's speech recognition (Chrome / Edge; Google's service). Yiddish is written in
//    Hebrew letters, and no browser recognises Yiddish itself, so "ייִדיש" listens with Hebrew (he-IL); words come out
//    in Hebrew spelling and may need a touch-up. The text is added at the end of the box.
//  - 🎙️ Voice note (only where there is an account): records with the microphone (MediaRecorder), uploads the sound to
//    Storage jls/voice/<id>-<ms>.bin (octet-stream, 3 tries, like the task pictures) and saves a `hist` note
//    {code, text: '🎙️ וואויס נאטיץ (m:ss)', voice: {path, type, sec}}; voiceTag(h) shows a ▶ button that plays it.
// State lives in _mic so a re-render (15 s poll) keeps showing the running recording / dictation.
const _mic = { rec: null, dict: null };
const MIC_MAX_SEC = 300;
const micOk = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);
const recOk = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
const micSec = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

function micBar(id, code, back) {
  const d = _mic.dict && _mic.dict.id === id ? _mic.dict : null, r = _mic.rec && _mic.rec.id === id ? _mic.rec : null;
  const b = (on, lang, label) => `<button type="button" class="btn ghost sm mic ${on ? 'on' : ''}" onclick="micDict('${id}','${lang}')">${on ? '⏹ Stop' : label}</button>`;
  return `<div class="micbar" data-mic="${id}" data-code="${+code || ''}" data-back="${esc(back || '')}">${micOk() ? b(d && d.lang === 'he-IL', 'he-IL', '🎤 ייִדיש') + b(d && d.lang === 'en-US', 'en-US', '🎤 English') : ''}${code && recOk()
    ? `<button type="button" class="btn ghost sm mic rec ${r ? 'on' : ''}" onclick="micRec('${id}')">${r ? '⏹ Stop & save <span class="mict">' + micSec((Date.now() - r.t0) / 1000) + '</span>' : '🎙️ Voice note'}</button>` : ''}<span class="mici dim"></span></div>`;
}
function micRefresh(id) { document.querySelectorAll(`.micbar[data-mic="${id}"]`).forEach(el => { el.outerHTML = micBar(id, +el.dataset.code || 0, el.dataset.back || ''); }); }
// ---------- dictation ----------
function micDict(id, lang) {
  const cur = _mic.dict;
  if (cur) { cur.stop = true; try { cur.sr.stop(); } catch (e) {} _mic.dict = null; micRefresh(id); if (cur.id === id && cur.lang === lang) return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast('די בראוזער קען נישט אריינרעדן – נוצט Chrome אדער Edge');
  const sr = new SR(); sr.lang = lang; sr.continuous = true; sr.interimResults = true;
  const st = { id, lang, sr, stop: false };
  sr.onresult = ev => {
    const f = document.getElementById(id); let fin = '', tmp = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) (ev.results[i].isFinal ? (fin += ev.results[i][0].transcript) : (tmp += ev.results[i][0].transcript));
    if (f && fin.trim()) { const v = f.value; f.value = v + (v && !/\s$/.test(v) ? ' ' : '') + fin.trim(); f.dispatchEvent(new Event('input', { bubbles: true })); }
    document.querySelectorAll(`.micbar[data-mic="${id}"] .mici`).forEach(s => { s.textContent = tmp ? '… ' + tmp : ''; });
  };
  sr.onerror = ev => {
    if (ev.error === 'no-speech' || ev.error === 'aborted') return;
    st.stop = true; _mic.dict = null; micRefresh(id);
    toast(ev.error === 'not-allowed' || ev.error === 'service-not-allowed' ? '🎤 די בראוזער האט נישט ערלויבט דעם מייק – קליקט אויפן 🔒 לעבן דער אדרעס און ערלויבט Microphone' : ev.error === 'network' ? '🎤 קען נישט דערגרייכן די אריינרעדן סערוויס (אינטערנעט)' : '🎤 ' + ev.error);
  };
  sr.onend = () => { if (!document.querySelector(`.micbar[data-mic="${id}"]`)) st.stop = true, _mic.dict === st && (_mic.dict = null);
    if (!st.stop && _mic.dict === st) { try { sr.start(); } catch (e) {} } else document.querySelectorAll(`.micbar[data-mic="${id}"] .mici`).forEach(s => { s.textContent = ''; }); };
  _mic.dict = st;
  try { sr.start(); } catch (e) { _mic.dict = null; return toast('🎤 ' + e.message); }
  micRefresh(id);
  const f = document.getElementById(id); if (f) f.focus();
}

// ---------- voice notes ----------
async function micRec(id) {
  const bar = document.querySelector(`.micbar[data-mic="${id}"]`), code = bar ? +bar.dataset.code : 0, back = bar ? bar.dataset.back : '';
  const r = _mic.rec;
  if (r) { if (r.id !== id) return toast('א רעקארדירונג לויפט שוין – דריקט ⏹ דארט'); r.mr.stop(); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) { return toast('🎙️ די בראוזער האט נישט ערלויבט דעם מייק – קליקט אויפן 🔒 לעבן דער אדרעס און ערלויבט Microphone'); }
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
  const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined), parts = [];
  const st = { id, code, mr, t0: Date.now(), timer: 0 };
  mr.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
  mr.onstop = async () => {
    clearInterval(st.timer); stream.getTracks().forEach(t => t.stop()); _mic.rec = null; window._micBusy = false; micRefresh(id);
    const sec = Math.max(1, Math.round((Date.now() - st.t0) / 1000)), blob = new Blob(parts, { type: mr.mimeType || type || 'audio/webm' });
    if (!blob.size) return toast('🎙️ קיין קול נישט רעקארדירט');
    try { await voiceSave(code, blob, sec); } catch (e) { busy(false); return toast('⚠️ ' + e.message); }
    toast('✓ Voice note saved');
    if (back) { try { (new Function(back))(); } catch (e) {} } else if (!$('#ov').classList.contains('on')) render();
  };
  st.timer = setInterval(() => {
    const s = (Date.now() - st.t0) / 1000;
    document.querySelectorAll(`.micbar[data-mic="${id}"] .mict`).forEach(el => { el.textContent = micSec(s); });
    // the window with the button was closed → stop and save what was said; 5 minutes at most
    if ((s >= MIC_MAX_SEC || !document.querySelector(`.micbar[data-mic="${id}"]`)) && mr.state === 'recording') mr.stop();
  }, 500);
  _mic.rec = st; window._micBusy = true;
  mr.start(1000);
  micRefresh(id);
}
async function voiceSave(code, blob, sec) {
  const id = uid(), path = 'voice/' + id + '-' + Date.now() + '.bin';
  busy('לייגט ארויף די וואויס נאטיץ...');
  let up;
  for (let k = 1; k <= 3; k++) {
    up = await sb.storage.from('jls').upload(path, blob, { contentType: 'application/octet-stream', upsert: true });
    if (!up.error) break;
    if (k < 3) await new Promise(r => setTimeout(r, 1500 * k));
  }
  busy(false);
  if (up.error) throw new Error('ארויפלייגן די וואויס נאטיץ (3 מאל פרובירט): ' + up.error.message);
  _voiceUrl.set(path, Promise.resolve(URL.createObjectURL(blob)));
  await emit('hist', id, { code: +code, text: '🎙️ וואויס נאטיץ (' + micSec(sec) + ')', voice: { path, type: blob.type, sec } });
}

// ---------- playing ----------
const _voiceUrl = new Map();
function voiceTag(h) {
  const v = h && h.voice; if (!v || !v.path) return '';
  return ` <button type="button" class="btn ghost sm vplay" data-p="${esc(v.path)}" data-t="${esc(v.type || '')}" onclick="event.stopPropagation();voicePlay(this)">▶ Play</button>`;
}
async function voicePlay(btn) {
  const path = btn.dataset.p, type = btn.dataset.t || 'audio/webm';
  if (!_voiceUrl.has(path)) _voiceUrl.set(path, (async () => {
    const { data, error } = await sb.storage.from('jls').download(path);
    if (error) { _voiceUrl.delete(path); throw error; }
    return URL.createObjectURL(new Blob([await data.arrayBuffer()], { type }));
  })());
  btn.disabled = true; btn.textContent = '⏳';
  try {
    const url = await _voiceUrl.get(path), au = document.createElement('audio');
    au.controls = true; au.autoplay = true; au.src = url; au.className = 'vaudio';
    au.onclick = e => e.stopPropagation();
    btn.replaceWith(au);
  } catch (e) { btn.disabled = false; btn.textContent = '▶ Play'; toast('⚠️ ' + (e.message || e)); }
}
