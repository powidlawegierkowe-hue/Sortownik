/* ---------------- Pasek stanu ---------------- */
let lastRate = 0;
function runScope() {
  const base = S.checked.size ? [...S.checked] : S.view;
  const eligible = [], excluded = { analysis: 0, refining: 0, done: 0, missing: 0, dupskip: 0 };
  for (const id of base) {
    const it = S.byId.get(id); if (!it) continue;
    const why = blockReason(it);
    if (why) excluded[why]++; else eligible.push(it);
  }
  return { eligible, excluded, fromChecked: S.checked.size > 0 };
}
function renderStatus() {
  let total = 0, first = 0, fin = 0, deep = 0, errs = 0;
  for (const it of S.items) {
    total++;
    if (it.phase !== "queued" && it.phase !== "analyzing") first++;
    if (!PENDING.has(it.phase)) fin++;
    if (it.phase === "refining") deep++;
    if (it.phase === "error") errs++;
  }
  $("progFill").style.width = (total ? (fin - errs) / total * 100 : 0) + "%";
  $("progErr").style.left = (total ? (fin - errs) / total * 100 : 0) + "%";
  $("progErr").style.width = (total ? errs / total * 100 : 0) + "%";
  $("progDeep").style.width = (total ? first / total * 100 : 0) + "%";
  const now = performance.now();
  S.doneTimes = S.doneTimes.filter(t => now - t < 8000);
  const rate = S.doneTimes.length / Math.min(8, Math.max(1, (now - (S.doneTimes[0] || now)) / 1000));
  lastRate = rate || lastRate;
  const left = total - fin, scanning = S.sources.some(s => s.state === "scanning" || s.state === "waiting");
  const busy = left > 0 || scanning;
  let txt;
  if (!total) txt = scanning ? "Szukam dokumentów…" : "Brak plików";
  else if (busy) {
    const eta = lastRate > 0 ? left / lastRate : 0;
    txt = `<b>${(fin - errs).toLocaleString("pl-PL")}</b> / ${total.toLocaleString("pl-PL")} przeanalizowano` + (errs ? ` · <span class="errt">${errs} ${pl(errs, "błąd", "błędy", "błędów")} analizy</span>` : "") +
      (deep ? ` · ${deep} w doprecyzowaniu` : "") + (pool.paused ? " · <b>wstrzymano</b> (trwające zadania dokończą się)" : lastRate && eta > 0 && S.doneTimes.length > 2 ? ` · ${lastRate.toFixed(1)} plików/s · ~${eta < 60 ? Math.ceil(eta) + " s" : Math.ceil(eta / 60) + " min"}` : "");
  } else {
    let unc = 0, done = 0, dups = 0, oerr = 0;
    for (const i of S.items) { if (isUncertain(i)) unc++; if (i.phase === "done") done++; if (i.dupOf) dups++; if (i.oErr) oerr++; }
    txt = `Przeanalizowano <b>${files(total - errs)}</b>` + (errs ? ` · <span class="errt">${errs} ${pl(errs, "błąd", "błędy", "błędów")} analizy</span>` : "") + (unc ? ` · <b>${unc}</b> do sprawdzenia` : "") +
      (dups ? ` · ${dups} ${pl(dups, "duplikat", "duplikaty", "duplikatów")}` : "") + (done ? ` · wykonano: ${done}` : "") + (oerr ? ` · <span class="errt">${oerr} nieudanych operacji</span>` : "");
  }
  const active = S.items.find(it => it.running && !it.removed);
  if (active && busy) txt += ` · teraz: <b>${esc(Text.short(active.name, 58))}</b>`;
  const np = Naming.pending();
  if (np) txt += ` · wyszukiwanie danych online: ${np}`;
  const no = ocrQ.length + (ocrBusy ? 1 : 0);
  if (no) txt += Ocr.state.state === "loading" ? ` · pobieranie OCR ${Math.round(Ocr.state.progress * 100)}%` : ` · OCR: ${no} ${pl(no, "plik", "pliki", "plików")}`;
  $("progText").innerHTML = txt;
  document.title = busy && total ? `(${Math.floor(fin / total * 100)}%) Sortownik` : "Sortownik";
  if (S.wasBusy && !busy && total) announce(`Analiza zakończona: ${files(total)}.`);
  S.wasBusy = busy;
  $("pauseBtn").hidden = !(left > 0) || S.running;
  $("pauseBtn").textContent = pool.paused ? "Wznów analizę" : "Wstrzymaj analizę";
  $("stopBtn").hidden = !S.running;
  const sc = runScope(), n = sc.eligible.length, verb = S.settings.mode === "move" ? "Przenieś" : "Kopiuj";
  const rb = $("runBtn");
  if (!S.running && rb.dataset.checking !== "1") {
    rb.disabled = !n;
    rb.textContent = `${verb} ${sc.fromChecked ? "zaznaczone" : S.filter.cat || S.filter.status !== "all" || S.filter.q ? "widoczne" : "wszystkie"} (${n.toLocaleString("pl-PL")})`;
    const rev = S.settings.toReview ? sc.eligible.filter(it => effectiveCat(it) === "do_sprawdzenia" && it.cat !== "do_sprawdzenia").length : 0;
    const wait = sc.excluded.analysis + sc.excluded.refining;
    $("runInfo").innerHTML = S.out ? `do: <b>${esc(S.out.name)}</b>${S.outPerm !== "granted" ? ` <span class="errt">(wymaga zgody)</span>` : ""}${rev ? `<br>${rev} ${pl(rev, "niepewny", "niepewne", "niepewnych")} → „Do sprawdzenia”` : wait ? `<br>${wait} czeka na koniec analizy` : ""}` : `<span style="color:var(--warn)">wybierz folder docelowy</span>`;
  } else if (S.running) { rb.disabled = true; rb.textContent = "Trwa…"; }
  const lb = S.batches.length ? S.batches[S.batches.length - 1] : null;
  $("undoBtn").hidden = !lb || S.running;
  if (lb) $("undoBtn").textContent = lb.kind === "rename" ? "Cofnij zmianę nazwy" : `Cofnij ostatnie (${lb.count})`;
  $("reportBtn").hidden = !S.lastReport || S.running;
  const dg = dupGroups(), du = dg.filter(gr => !groupResolved(gr)).length;
  $("dupBtn").hidden = S.items.filter(i => !i.removed).length < 2 || S.running;
  $("dupBtn").disabled = !!S.dupScanning;
  if (S.dupScanning && S.dupScanProgress) { const p=S.dupScanProgress; $("dupBtn").textContent = `Duplikaty: ${p.stage} ${p.done}/${p.total}`; }
  else $("dupBtn").textContent = dg.length ? (du ? `Duplikaty: ${dg.length} grup` : `Duplikaty (${dg.length})`) : "Duplikaty";
  $("dupBtn").classList.toggle("warnb", du > 0);
}
$("pauseBtn").onclick = () => { pool.paused = !pool.paused; if (!pool.paused) pool.pump(); dirty("status"); };
$("stopBtn").onclick = () => { S.stopOps = true; $("stopBtn").disabled = true; $("stopBtn").textContent = "Zatrzymuję po bieżącym…"; };
setInterval(() => { if (S.items.length) dirty("status"); }, 1000);

/* ---------------- Folder docelowy, tryb, motyw ---------------- */
async function refreshOutPerm() {
  if (!S.out) return;
  try { S.outPerm = await S.out.handle.queryPermission({ mode: "readwrite" }); } catch (e) { S.outPerm = "prompt"; }
  $("outBtn").classList.toggle("needperm", S.outPerm !== "granted");
  $("outState").textContent = S.outPerm === "granted" ? "Folder docelowy" : "Folder docelowy · kliknij, aby zezwolić";
  dirty("status");
}
function setOutput(handle) {
  S.out = { handle, name: handle.name };
  DB.put("kv", "out", handle);
  $("outName").textContent = handle.name; $("outBtn").classList.remove("missing");
  $("outBtn").setAttribute("aria-label", `Folder docelowy: ${handle.name}. Zmień`);
  return refreshOutPerm();
}
$("outBtn").onclick = async () => {
  if (S.running) { toast("Poczekaj na koniec bieżącej operacji na plikach."); return; }
  if (S.out && S.outPerm !== "granted") {
    try { await S.out.handle.requestPermission({ mode: "readwrite" }); } catch (e) {}
    await refreshOutPerm();
    if (S.outPerm === "granted") { toast(`Zezwolono na zapis w „${S.out.name}”. Kliknij ponownie, aby wybrać inny folder.`); return; }
  }
  const h = await pickDir("readwrite"); if (!h) return;
  await setOutput(h);
  const hit = await nestingCheck(S.sources);
  for (const s of hit) if (s.state !== "scanning" && s.state !== "waiting") scanSource(s, { refresh: true });
};
function renderMode() { document.querySelectorAll("#modeSeg button").forEach(b => { const on = b.dataset.mode === S.settings.mode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }); }
$("modeSeg").onclick = e => { const b = e.target.closest("[data-mode]"); if (!b) return; S.settings.mode = b.dataset.mode; saveSettings(); renderMode(); dirty("status", "rows", "side"); };
const THEMES = { auto: "Motyw: automatyczny (jak w systemie)", light: "Motyw: jasny", dark: "Motyw: ciemny" };
function applyTheme() {
  const t = S.settings.theme || "auto";
  if (t === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  try { localStorage.setItem("sortownik-theme", t); } catch (e) {}
  const b = $("themeBtn"); b.title = THEMES[t]; b.setAttribute("aria-label", THEMES[t] + ". Zmień");
  b.querySelectorAll("[data-t]").forEach(p => p.style.display = p.dataset.t === t ? "" : "none");
}
$("themeBtn").onclick = () => { const order = ["auto", "light", "dark"]; S.settings.theme = order[(order.indexOf(S.settings.theme || "auto") + 1) % 3]; saveSettings(); applyTheme(); };

