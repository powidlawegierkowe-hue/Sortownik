/* ---------------- Dobór progu pewności (moduł Calibration) ---------------- */
async function feedbackRows() {
  return ((await DB.all("feedback")) || []).map(([, v]) => v).filter(v => v && v.pred && v.final);
}
async function thresholdAdvice() {
  return Calibration.evaluate(await feedbackRows(), { target: S.settings.thresholdTarget });
}
const pct0 = v => Math.round(v * 100) + "%";
function applyThreshold(t) {
  S.settings.threshold = t; saveSettings();
  dirty("view", "rows", "side", "status", "detail");
}
/* tryb automatyczny: po nowych decyzjach (z opóźnieniem) i przy starcie */
let autoThTimer = 0;
function scheduleAutoThreshold(delay = 3000) {
  if (!S.settings.autoThreshold) return;
  clearTimeout(autoThTimer);
  autoThTimer = setTimeout(autoThreshold, delay);
}
async function autoThreshold({ quiet = false } = {}) {
  if (!S.settings.autoThreshold) return null;
  const a = await thresholdAdvice(), cur = S.settings.threshold;
  if (!Calibration.worthChanging(cur, a.recommended)) return a;
  applyThreshold(a.recommended);
  if (!quiet) toast(`Próg pewności dobrany automatycznie: ${pct0(cur)} → ${pct0(a.recommended)} (${a.reason}).`);
  return a;
}
/* tabela kandydatów progu — w oknie „Trafność” */
function thresholdTableHtml(a) {
  const cur = S.settings.threshold;
  // tylko progi, przy których zmienia się liczba plików — plus obecny i proponowany
  const isCur = c => Math.abs(c.t - cur) < 1e-9;
  const shown = a.candidates.filter((c, i, all) => c.n > 0 && (i === 0 || c.n !== all[i - 1].n || c.t === a.recommended || isCur(c)));
  const rows = shown.map(c => {
    const mark = c.t === a.recommended ? " class=\"hit\"" : "";
    const tags = [c.t === a.recommended ? "proponowany" : "", isCur(c) ? "obecny" : ""].filter(Boolean).join(", ");
    return `<tr${mark}><td>${pct0(c.t)}${tags ? ` <span class="p">(${tags})</span>` : ""}</td><td>${pct0(c.acc)} <span class="p">≥ ${pct0(c.lower)}</span></td><td>${pct0(c.coverage)} <span class="p">(${c.n})</span></td></tr>`;
  }).join("");
  return `<table class="sum-table th-table"><tr><td class="p">próg</td><td class="p">trafność · ostrożnie</td><td class="p">trafi prosto do kategorii</td></tr>${rows}</table>`;
}
function thresholdAdviceHtml(a) {
  const cur = S.settings.threshold;
  const head = a.recommended == null
    ? `Brak propozycji — ${esc(a.reason)}.`
    : Calibration.worthChanging(cur, a.recommended)
      ? `Proponowany próg: <b>${pct0(a.recommended)}</b> (obecnie ${pct0(cur)}) — ${esc(a.reason)}.`
      : `Obecny próg ${pct0(cur)} jest zgodny z propozycją (${esc(a.reason)}).`;
  return `<p>${head}</p><p class="hint">Cel: ostrożna trafność ≥ ${pct0(a.target)} (dolna granica przedziału ufności, nie sama średnia). Liczone na ${a.usable} pojedynczych decyzjach; zatwierdzenia zbiorcze i pliki bez propozycji kategorii są pomijane.</p>`;
}
