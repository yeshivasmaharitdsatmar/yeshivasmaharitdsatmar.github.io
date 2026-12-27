// 💳 A monthly card that stopped (owner, v2.69): when somebody's card was charged for a few months and the month came
// that it ended, an office-work task asks to call him for a new donation for the next year.
//  · a JLS plan with an end date (JD.ccplans): as soon as that day has come;
//  · every other card (most JLS plans have no dates): when the next monthly charge is more than a week late in the
//    newest JLS data. Only the import's date counts, so old data never looks like a stopped card.
// One task per account and end month (id ccend-<code>-<yyyy-mm of the last charge>), from "⏰ אויטאמאטיש" so the 🔔 and
// the 24-hour e-mail reminder work as for any task somebody else gave.
const CE_MIN = 3, CE_LATE = 38, CE_BACK = 100;   // charges in a row; days without a charge = stopped; older stops are not brought up
const CE_CARD = /credit|visa|master ?card|american express|amex|discover|\bojc\b|matbia|pledger/i;
const ceDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

// asOf = day of the JLS data, today = now. → [{code, last, first, n, amt, total, end}]
function cardEnds(jd, asOf, today) {
  const by = new Map(), plans = new Map(), out = [];
  jd.payments.forEach(p => { if (!p[9] && p[3] > 0 && p[2] && p[2] <= asOf && CE_CARD.test(p[4] || '')) { const c = +p[1]; by.has(c) ? by.get(c).push(p) : by.set(c, [p]); } });
  (jd.ccplans || []).forEach(p => { const c = +p[0]; plans.has(c) ? plans.get(c).push(p) : plans.set(c, [p]); });
  by.forEach((P, code) => {
    if (!P.some(p => ceDays(p[2], asOf) <= CE_BACK)) return;
    const pl = plans.get(code) || [];
    if (pl.some(p => p[3] && p[3] > today && ceDays(today, p[3]) > 31)) return;   // another plan goes on
    const amts = new Map(), newest = P.reduce((m, p) => p[2] > m ? p[2] : m, '');
    P.forEach(p => { const a = p[3].toFixed(2); amts.has(a) ? amts.get(a).add(p[2]) : amts.set(a, new Set([p[2]])); });
    const runs = [];
    amts.forEach((D, a) => {   // the newest row of monthly charges of one amount
      const d = [...D].sort().reverse(), run = [d[0]];
      for (let i = 1; i < d.length; i++) { const g = ceDays(d[i], run[run.length - 1]); if (g < 20) continue; if (g > 70) break; run.push(d[i]); }
      const last = run[0], first = run[run.length - 1], gone = ceDays(last, asOf);
      if (run.length < CE_MIN || gone > CE_BACK || ceDays(last, newest) > 20) return;
      const plan = pl.find(p => p[3] && p[3] <= today && Math.abs(p[4] - a) < 0.01 && Math.abs(ceDays(last, p[3])) <= 45);
      if (plan || gone > CE_LATE) runs.push({ last, first, n: run.length, amt: +a, end: plan ? plan[3] : '' });
    });
    // still charged for another amount (a second card that goes on) → nothing ended
    if (!runs.length || (ceDays(newest, asOf) <= CE_LATE && !runs.some(r => r.end && r.last === newest))) return;
    runs.sort((x, y) => y.last.localeCompare(x.last));
    out.push({ code, last: runs[0].last, first: runs.reduce((m, r) => r.first < m ? r.first : m, '9'), n: Math.max(...runs.map(r => r.n)), amt: runs.reduce((s, r) => s + r.amt, 0), total: runs.reduce((s, r) => s + r.n * r.amt, 0), end: runs[0].end });
  });
  return out;
}

async function ensureCardEndTasks() {
  if (!JD || !JD.importedAt || AREA === 'tu') return;
  const key = JD.importedAt + todayS();
  if (ensureCardEndTasks.done === key) return;   // once per JLS file and day
  ensureCardEndTasks.done = key;
  const s = SET().chgWho, adm = TEAM.filter(t => t.is_admin && t.name).map(t => t.name), whos = Array.isArray(s) && s.length ? s : adm.length ? adm : [me];
  const old = Object.keys(S.task).filter(id => id.startsWith('ccend-'));
  for (const x of cardEnds(JD, iso(new Date(JD.importedAt)), todayS())) {
    if (!IDX.by.has(x.code)) continue;
    // already told about this stop (the last charge can move by a month when JLS gets a late payment)
    if (old.some(id => { const [, c, m] = id.match(/^ccend-(\d+)-(\d{4}-\d\d)$/) || []; return +c === x.code && Math.abs(ceDays(m + '-15', x.last)) < 75; })) continue;
    const open = (IDX.pl.get(x.code) || {}).open || 0;
    const p = {
      title: `💳 די קארטל האט זיך אויפגעהערט – בעטן פאר נאך א יאר: ${acctName(x.code)}`, code: x.code, cat: 'call', pri: 'norm', due: todayS(), whos,
      note: `${money(x.amt)} א חודש, ${x.n} חדשים (${engD(x.first)} – ${engD(x.last)}), צוזאמען ${money(x.total)}.${x.end ? ` דער פלאן אין JLS האט זיך געענדיגט ${engD(x.end)}.` : ' עס איז נישט אריינגעקומען קיין נייע באצאלונג – קוקט אויך צי די קארטל איז נישט דינייט.'}${open > 0.009 ? ` נאך אפן אויף פלעדזשעס: ${money(open)}.` : ''}`,
      from: '⏰ אויטאמאטיש', created: new Date().toISOString(), done: false, priv: false, repeat: '' };
    p.subj = '💳 קארטל געענדיגט – בעטן נאכאמאל'; p.subjOf = subjText(p);   // its own short subject, no AI needed
    await emitTask(`ccend-${x.code}-${x.last.slice(0, 7)}`, p);
  }
}
if (typeof module !== 'undefined') module.exports = { cardEnds };
