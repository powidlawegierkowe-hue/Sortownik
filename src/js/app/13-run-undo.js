/* ---------------- Duplikaty: rozstrzygnięcie PRZED kopiowaniem / przenoszeniem ---------------- */
function dupGroups() {
  const g = new Map();
  for (const it of S.items) {
    if (it.removed || !it.dupOf) continue;
    const k = S.byId.get(it.dupOf); if (!k || k.removed) continue;
    if (!g.has(k.id)) g.set(k.id, [k]);
    g.get(k.id).push(it);
  }
  // grupy, w których coś jeszcze można zrobić
  return [...g.values()].filter(gr => gr.some(it => it.phase !== "done" && it.phase !== "busy"));
}
const groupResolved = gr => gr.slice(1).every(it => it.dupAct === "skip" || it.dupAct === "folder");
function waitDupIdle(ms = 60000) {
  const t0 = Date.now();
  return new Promise(res => { const tick = () => (!dupBusy && !dupQ.length) || Date.now() - t0 > ms ? res() : setTimeout(tick, 150); tick(); });
}
function saveDupRes() {
  const m = {}, live = new Set();
  for (const it of S.items) {
    if (!it.okey) continue;
    live.add(it.okey);
    if (it.dupKeep || it.dupAct) m[it.okey] = { keep: !!it.dupKeep, act: it.dupAct || null };
  }
  // decyzje dla plików spoza bieżącej listy (inne źródła, pliki jeszcze wczytywane) zostają — najwyżej 5000 ostatnich
  const foreign = Object.entries(S.dupRes || {}).filter(([k]) => !live.has(k)).slice(-5000);
  for (const [k, v] of foreign) m[k] = v;
  S.dupRes = m; DB.put("kv", "dupres", m);
}
// wybór pliku, który zostaje, i losu pozostałych kopii
function resolveGroup(gr, keeperId, act) {
  const keeper = gr.find(it => it.id === keeperId) || gr[0];
  for (const it of gr) {
    if (it === keeper) { it.dupOf = null; it.dupKeep = true; it.dupAct = undefined; }
    else { it.dupOf = keeper.id; it.dupKeep = false; it.dupAct = act; }
    if (!it.userSet) it.cat = autoCat(it);
    touched(it);
  }
}
async function dupDialog() {
  await waitDupIdle();
  const groups = dupGroups();
  if (!groups.length) { toast("Nie znaleziono duplikatów (identycznej treści) wśród dodanych plików."); return true; }
  const verb = S.settings.mode === "move" ? "przeniesienie" : "kopiowanie";
  const MAX = 300;
  const dt = t => t ? new Date(t).toLocaleDateString("pl-PL") : "";
  const html = groups.slice(0, MAX).map((gr, gi) => {
    const act = gr.slice(1).find(it => it.dupAct) ? gr.slice(1).find(it => it.dupAct).dupAct : (S.settings.dupFolder ? "folder" : "skip");
    return `<div class="dupg" data-g="${gi}"><div class="dupg-h"><b>Grupa ${gi + 1}</b> <span class="sub">· ${gr.length} ${pl(gr.length, "plik", "pliki", "plików")} o identycznej treści · ${fmtSize(gr[0].size || 0)}</span>
      <select data-dact aria-label="Co zrobić z pozostałymi kopiami w grupie ${gi + 1}"><option value="skip"${act === "skip" ? " selected" : ""}>pozostałe: nie ruszaj (zostają w źródle)</option><option value="folder"${act === "folder" ? " selected" : ""}>pozostałe: do folderu „Duplikaty”</option></select></div>
      ${gr.map((it, i) => `<label class="dupf${it.phase === "done" ? " done" : ""}"><input type="radio" name="dk${gi}" value="${it.id}"${i === 0 ? " checked" : ""}${it.phase === "done" || it.phase === "busy" ? " disabled" : ""}>
        <span><b>${esc(it.name)}</b>${i === 0 ? ` <span class="st ok">zostaje</span>` : ""}<br><span class="sub">${esc(it.src.name)}/${esc(it.relDir)} · zmieniony ${dt(it.mtime)}${it.res ? " · " + esc((S.catMap.get(it.res.category) || {}).label || "") : ""}${it.phase === "done" ? " · już wykonany" : ""}</span></span></label>`).join("")}</div>`;
  }).join("");
  const p = dialog(`Duplikaty — ${groups.length} ${pl(groups.length, "grupa", "grupy", "grup")}`,
    `Wybierz, który plik z każdej grupy ma trafić do kategorii (${verb}). Pozostałe kopie mogą zostać w źródle albo trafić do folderu „Duplikaty”. Pliki nie są usuwane.`,
    `<div class="dup-bulk"><button class="btn sm" id="dupOld">Wszędzie zostaw najstarszy</button><button class="btn sm" id="dupAllSkip">Wszystkie kopie: nie ruszaj</button><button class="btn sm" id="dupAllFolder">Wszystkie kopie: do „Duplikaty”</button></div>
     <div class="dup-list">${html}</div>${groups.length > MAX ? `<p class="hint">Pokazano ${MAX} z ${groups.length} grup — pozostałe rozstrzygniesz po zapisaniu tych.</p>` : ""}`,
    [{ label: "Anuluj", value: false }, { label: "Zapisz decyzje", value: true, primary: true }]);
  const d = $("dialog"); d.classList.add("wide");
  const mark = () => d.querySelectorAll(".dupg").forEach(g => g.querySelectorAll(".dupf").forEach(l => { const on = l.querySelector("input").checked, st = l.querySelector(".st.ok"); if (on && !st) l.querySelector("b").insertAdjacentHTML("afterend", ` <span class="st ok">zostaje</span>`); if (!on && st) st.remove(); }));
  d.onchange = mark;
  const byAll = v => d.querySelectorAll("[data-dact]").forEach(sel => sel.value = v);
  $("dupAllSkip").onclick = () => byAll("skip"); $("dupAllFolder").onclick = () => byAll("folder");
  $("dupOld").onclick = () => { d.querySelectorAll(".dupg").forEach(g => { const gr = groups[+g.dataset.g]; const old = gr.filter(it => it.phase !== "done").sort((a, b) => (a.mtime - b.mtime) || (a.id - b.id))[0]; const r = old && g.querySelector(`input[value="${old.id}"]`); if (r) r.checked = true; }); mark(); };
  const choice = [...d.querySelectorAll(".dupg")].map(g => () => ({ g: +g.dataset.g, keep: +(g.querySelector("input:checked") || {}).value, act: g.querySelector("[data-dact]").value }));
  const ok = await p;
  d.classList.remove("wide"); d.onchange = null;
  if (!ok) return false;
  for (const f of choice) { const c = f(); resolveGroup(groups[c.g], c.keep, c.act); }
  saveDupRes();
  dirty("view", "rows", "side", "status", "detail");
  const left = dupGroups().filter(gr => !groupResolved(gr)).length;
  toast(left ? `Zapisano decyzje. Do rozstrzygnięcia zostało ${left} ${pl(left, "grupa", "grupy", "grup")}.` : "Zapisano decyzje dotyczące duplikatów.");
  return true;
}
$("dupBtn").onclick = () => duplicateManager();

async function runClick() {
  if (otherTab) { toast(OTHER_TAB_MSG, "err"); return; }
  // duplikaty rozstrzygamy przed operacją: najpierw dokończ wyszukiwanie, potem zapytaj o nierozstrzygnięte grupy
  if (dupBusy || dupQ.length) { const rb0 = $("runBtn"); rb0.textContent = "Sprawdzam duplikaty…"; rb0.disabled = true; await waitDupIdle(); dirty("status"); }
  {
    const sc0 = runScope(), inScope = new Set(sc0.eligible.map(it => it.id));
    const open = dupGroups().filter(gr => !groupResolved(gr) && gr.some(it => inScope.has(it.id)));
    if (open.length) {
      const c = await dialog("Najpierw duplikaty", `Wśród plików do ${S.settings.mode === "move" ? "przeniesienia" : "skopiowania"} jest ${open.length} ${pl(open.length, "grupa", "grupy", "grup")} plików o identycznej treści, bez Twojej decyzji.`, "",
        [{ label: "Anuluj", value: false }, { label: "Proponowany zostaje, kopie w źródle", value: "skip" }, { label: "Proponowany zostaje, kopie do „Duplikaty”", value: "folder" }, { label: "Rozstrzygnij…", value: "dlg", primary: true }]);
      if (!c) return;
      if (c === "dlg") { if (!(await dupDialog())) return; if (dupGroups().some(gr => !groupResolved(gr) && gr.some(it => inScope.has(it.id)))) return; }
      else { for (const gr of open) resolveGroup(gr, gr[0].id, c); saveDupRes(); dirty("view", "rows", "side", "status"); }
    }
  }
  const sc = runScope(); if (!sc.eligible.length) return;
  if (!S.out) { const h = await pickDir("readwrite"); if (!h) return; await setOutput(h); }
  if (!(await verifyPerm(S.out.handle, "readwrite"))) { toast("Brak zgody na zapis w folderze docelowym.", "err"); await refreshOutPerm(); return; }
  await refreshOutPerm();
  const move = S.settings.mode === "move";
  const rb = $("runBtn"); rb.dataset.checking = "1"; rb.disabled = true; rb.textContent = "Sprawdzam…";
  let rows;
  try { rows = await preflight(sc.eligible); } finally { rb.dataset.checking = ""; dirty("status"); }
  const cnt = { go: 0, rename: 0, skip: 0, changed: 0, error: 0 };
  rows.forEach(r => cnt[r.action]++);
  const named = rows.filter(r => r.newName && (r.action === "go" || r.action === "rename")).length;
  const groups = new Map();
  for (const r of rows) if (r.action === "go" || r.action === "rename") (groups.get(r.folder) || groups.set(r.folder, []).get(r.folder)).push(r);
  const tbl = [...groups.entries()].sort((a, b) => b[1].length - a[1].length).map(([f, list]) => `<tr><td>${esc(f)}
      <div class="p">${list.slice(0, 3).map(r => esc(r.name) + (r.action === "rename" ? " <i>(nazwa zajęta — dopisano numer)</i>" : "")).join(", ")}${list.length > 3 ? ` <i>+ ${list.length - 3} więcej</i>` : ""}</div></td><td>${list.length}</td></tr>`).join("");
  const ex = sc.excluded, vis = new Set(S.view);
  const hidden = sc.fromChecked ? sc.eligible.filter(it => !vis.has(it.id)).length : 0;
  const scope = [
    sc.fromChecked ? `${files(sc.eligible.length)} zaznaczonych${hidden ? `, w tym <b>${hidden} poza bieżącym widokiem</b>` : ""}` : `${files(sc.eligible.length)} widocznych`,
    ex.analysis ? `${ex.analysis} czeka na analizę (pominięte)` : "", ex.refining ? `${ex.refining} czeka na dokładną analizę (pominięte)` : "",
    ex.done ? `${ex.done} już wykonanych` : "", ex.missing ? `${ex.missing} brakujących na dysku` : "", ex.dupskip ? `${ex.dupskip} ${pl(ex.dupskip, "duplikat zostaje", "duplikaty zostają", "duplikatów zostaje")} w źródle` : ""
  ].filter(Boolean).join(" · ");
  const n = cnt.go + cnt.rename;
  const choice = await dialog(`${move ? "Przenieść" : "Skopiować"} ${files(n)}?`,
    `Do folderu <b>${esc(S.out.name)}</b>. ${move ? "Pliki źródłowe zostaną usunięte dopiero po pełnym porównaniu kopii z oryginałem. Kopia otrzyma nową systemową datę modyfikacji; data oryginału będzie w raporcie CSV. Operację można cofnąć." : "Oryginały zostaną na miejscu."}<br><span class="sub">${scope}</span>`,
    `<table class="sum-table">${tbl || `<tr><td>Nic do zrobienia</td><td></td></tr>`}</table>
     <p class="hint">${[named ? `${named} ${pl(named, "plik dostanie", "pliki dostaną", "plików dostanie")} nową nazwę z danych dokumentu (wyłączysz to w Ustawieniach)` : "",
       cnt.rename ? `${cnt.rename} z dopisanym numerem (w folderze jest już inny plik o tej nazwie)` : "", cnt.skip ? `${cnt.skip} pominiętych — identyczny plik już tam jest` : "",
       cnt.changed ? `<b>${cnt.changed} wstrzymanych — plik zmienił się od analizy</b> (odśwież folder)` : "", cnt.error ? `<b>${cnt.error} z błędem sprawdzania</b>` : ""].filter(Boolean).join("<br>")}</p>`,
    [{ label: "Eksportuj plan (CSV)", value: "csv", keep: true, fn: () => downloadText(planCsv(rows, move), `sortownik-plan-${stamp(Date.now())}.csv`) },
     { label: "Anuluj", value: false }, { label: `${move ? "Przenieś" : "Kopiuj"} ${n}`, value: true, primary: true, disabled: !n }]);
  if (choice !== true) return;
  if (move && !DB.ok && !(await dialog("Brak historii operacji", "Pamięć przeglądarki jest niedostępna, więc tego przeniesienia nie będzie można cofnąć.", `<p class="hint">Bezpieczniej użyć trybu „Kopiuj”.</p>`, "Przenieś mimo to"))) return;
  if (move) {
    for (const src of new Set(rows.map(r => r.it.src)))
      if (!(await verifyPerm(src.handle, "readwrite"))) { toast(`Brak zgody na zmiany w folderze „${src.name}” — potrzebna do przenoszenia.`, "err"); return; }
  }
  await execute(rows, move);
}
$("runBtn").onclick = runClick;

/* ---------------- Wykonanie ---------------- */
async function execute(rows, move) {
  return withOpsLock(() => executeLocked(rows, move));
}
async function executeLocked(rows, move) {
  await loadBatches();                                  // indeks partii mógł zmienić się w innej karcie
  // Przed operacją zwalniamy podgląd i miniatury dotyczące przenoszonych plików.
  // Dzięki temu PDF.js nie trzyma równolegle aktywnego odczytu tego samego pliku podczas zapisu/usuwania.
  const transferIds = new Set(rows.map(r => r.it.id));
  clearTimeout(thumbTimer);
  if (V.open && V.it && transferIds.has(V.it.id)) closeViewer();
  for (const r of rows) S.thumbs.delete(r.it.id);
  S.running = true; S.stopOps = false; $("stopBtn").disabled = false; $("stopBtn").textContent = "Zatrzymaj po bieżącym";
  dirty("status", "sideStruct");
  try {
  const batch = { id: "b" + Date.now().toString(36), t: Date.now(), move, outName: S.out.name, outHandle: S.out.handle, created: [], count: 0 };
  S.batches.push(batch); await trimBatches(); await saveBatches();
  const dirs = new Map(), report = [];
  let ok = 0, bad = 0, skipped = 0, stopped = 0, warned = 0, planOmitted = 0, notReady = 0, seq = 0, createdSaved = 0;
  const rowsSet = new Set(rows.map(r => r.it)); pool.clear(j => j.it && rowsSet.has(j.it));
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], { it } = row;
    if (S.stopOps) { stopped++; report.push(reportRow(it, "", "nie wykonano (zatrzymano)")); continue; }
    $("runInfo").innerHTML = `${move ? "Przenoszenie" : "Kopiowanie"} <b>${i + 1}</b> / ${rows.length}<br><span title="${esc(it.name)}">${esc(Text.short(it.name, 48))}</span>`;
    // wykonujemy dokładnie zatwierdzony plan: wiersze wstrzymane lub z błędem sprawdzania są pomijane i jawnie raportowane
    if (row.action === "changed" || row.action === "error") {
      const note = row.note || "wstrzymane w planie"; planOmitted++; it.oErr = `Operacja pominięta: ${note}`;
      report.push(reportRow(it, "", "pominięto (" + note + ")")); touched(it); continue;
    }
    if (blockReason(it) || it.removed) { notReady++; report.push(reportRow(it, "", "pominięto (analiza w toku lub już wykonane)")); continue; }
    const prevPhase = it.phase;
    it.phase = "busy"; it.oErr = null; dirty("rows");
    const folder = row.folder;                        // folder i nazwa zamrożone w planie
    let key = null, changed = false, name = null, base = null, warn = null;
    try {
      const file = await it.handle.getFile();
      if (file.size !== it.size || file.lastModified !== it.mtime) throw new Error("plik zmienił się od analizy — odśwież folder i sprawdź ponownie");
      const dir = await getDir(S.out.handle, folder, dirs, batch.created);
      if (batch.created.length !== createdSaved) { createdSaved = batch.created.length; await saveBatches(); }
      const want = row.name;
      const target = await resolveName(dir, it, file, want);
      if (target.skip) {
        it.phase = "done"; it.done = { kind: "skipped", short: "pominięto", text: `Pominięto — identyczny plik już jest w ${S.out.name}/${folder}/${target.name}` };
        report.push(reportRow(it, `${folder}/${target.name}`, "pominięto (identyczny plik już jest)"));
        skipped++; S.checked.delete(it.id);
      } else {
        name = target.name;
        key = opKey(batch.id, seq++);
        base = { type: move ? "move" : "copy", key: it.key, srcId: it.src.id, dir, destName: name, srcDir: it.parent, srcName: it.name };
        // wpis w dzienniku PRZED operacją — bez niego nie dałoby się cofnąć, więc nie ryzykujemy
        if (!(await DB.put("journal", key, { ...base, state: "pending" }))) { key = null; throw new Error("nie udało się zapisać historii operacji w pamięci przeglądarki — plik nie został ruszony"); }
        let outFile;
        if (move) {
          // Stabilne przenoszenie = zweryfikowana kopia + usunięcie źródła.
          // Celowo nie wywołujemy it.handle.move(), nawet jeśli przeglądarka je oferuje.
          const c = await copyVerified(file, dir, name, { full: true });
          outFile = c.out;
          if (c.name !== name) { name = c.name; base.destName = name; await DB.put("journal", key, { ...base, state: "pending" }); }
          changed = true;
          try {
            // Jeszcze raz upewniamy się, że źródło nie zmieniło się pomiędzy kopiowaniem a usunięciem.
            const now = await it.handle.getFile();
            if (now.size !== file.size || now.lastModified !== file.lastModified) throw new Error("oryginał zmienił się w trakcie operacji");
            await it.parent.removeEntry(it.name);
          } catch (e) {
            warn = `skopiowano i zweryfikowano, ale nie udało się usunąć oryginału (${e.message}) — plik jest w obu miejscach`;
            base.type = "copy";
          }
          if (!warn) {
            it.handle = c.handle || await dir.getFileHandle(name);
            it.parent = dir;
          }
        } else {
          const c = await copyVerified(file, dir, name);
          outFile = c.out; if (c.name !== name) { name = c.name; base.destName = name; }
          changed = true;
        }
        await DB.put("journal", key, { ...base, state: "done", destSize: outFile.size, destMtime: outFile.lastModified });
        finishOk();
      }
    } catch (e) {
      if (changed) {
        // plik JEST już w celu — zapisujemy to w dzienniku (do cofnięcia), zamiast udawać, że nic się nie stało
        warn = warn || `operacja wykonana, ale wystąpił błąd po jej zakończeniu (${e.message}) — sprawdź plik`;
        try { await DB.put("journal", key, { ...base, state: "done", destSize: null, destMtime: null }); } catch (x) {}
        finishOk();
      } else {
        it.phase = prevPhase; it.oErr = `${move ? "Przenoszenie" : "Kopiowanie"} nieudane: ${e.message}`; bad++;
        if (key) await DB.del("journal", key);           // nic nie zostało zmienione — wpis niepotrzebny
        report.push(reportRow(it, folder, "błąd: " + e.message));
        console.error("Sortownik: operacja na pliku", it.relPath, e); Diagnostics.add("error", "operacja na pliku", e, it.relPath);
        toastOnce("op", it.oErr, "err");
        if (move) {
          S.stopOps = true;
          toastOnce("movehalt", "Przenoszenie zostało zatrzymane po błędzie. Oryginał tego pliku nie został usunięty; sprawdź raport przed wznowieniem.", "err");
        }
      }
    }
    function finishOk() {
      batch.count++;
      const verb = base.type === "move" ? "Przeniesiono" : "Skopiowano";
      it.phase = "done";
      it.done = { kind: base.type === "move" ? "moved" : "copied", short: folder.split("/")[0], warn: !!warn, name,
                  text: `${verb} do ${S.out.name}/${folder}/${name}${name !== it.name ? " (nowa nazwa)" : ""}${warn ? " — " + warn : ""}` };
      report.push(reportRow(it, `${folder}/${name}`, warn ? (base.type === "copy" && move ? "skopiowano; oryginał NIE usunięty" : "wykonano z ostrzeżeniem") : verb.toLowerCase()));
      if (warn) { warned++; toastOnce("warn", `${it.name}: ${warn}`, "err"); }
      ok++; S.checked.delete(it.id);
    }
    touched(it);
    flushNow();
    // Oddajemy rendererowi klatkę po każdym pliku; przy dużych PDF-ach zapobiega to kumulacji pracy UI/GC.
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (!batch.count) S.batches = S.batches.filter(b => b !== batch);
  await saveBatches();
  S.lastReport = { t: batch.t, move, rows: report };
  const msg = `${move ? "Przeniesiono" : "Skopiowano"} ${files(ok)}${skipped ? `, pominięto ${skipped} (identyczne już były)` : ""}${planOmitted ? `, wstrzymano ${planOmitted} (błąd sprawdzania lub zmiana pliku)` : ""}${notReady ? `, pominięto ${notReady} (niegotowe)` : ""}${bad ? `, nieudane: ${bad} (zostały zaznaczone)` : ""}${stopped ? `, nie wykonano ${stopped} (zatrzymano)` : ""}${warned ? `, ${warned} z ostrzeżeniem` : ""}.`;
  announce(msg);
  toast(msg, bad || warned || planOmitted ? "err" : "", batch.count ? { label: "Cofnij", fn: undo } : null, { label: "Raport CSV", fn: downloadReport });
  return true;
  } catch (e) {
    console.error("Sortownik: nieoczekiwany błąd operacji seryjnej", e); Diagnostics.add("error", "operacja seryjna", e);
    toast("Operacja została przerwana przez nieoczekiwany błąd: " + (e.message || e), "err");
    return false;
  } finally {
    S.running = false; S.stopOps = false;
    dirty("view", "rows", "side", "sideStruct", "status", "detail");
  }
}
function reportRow(it, dest, status) {
  const r = it.res;
  return { name: it.name, newName: dest ? dest.split("/").pop() : "", from: `${it.src.name}/${it.relPath}`, to: dest ? `${S.out.name}/${dest}` : "", cat: (S.catMap.get(effectiveCat(it)) || {}).label || "",
           conf: r ? Math.round(r.conf * 100) + "%" : "", user: it.userSet ? "tak" : "", dup: it.dupOf ? "tak" : "", originalMtime: it.mtime ? new Date(it.mtime).toISOString() : "", status };
}
function downloadReport() {
  const rep = S.lastReport; if (!rep) return;
  const head = ["Plik", "Nowa nazwa", "Skąd", "Dokąd", "Kategoria", "Pewność reguł", "Ustawione ręcznie", "Duplikat", "Data oryginału", "Status"];
  downloadText([head.join(";"), ...rep.rows.map(r => [r.name, r.newName && r.newName !== r.name ? r.newName : "", r.from, r.to, r.cat, r.conf, r.user, r.dup, r.originalMtime || "", r.status].map(csvCell).join(";"))].join("\r\n"), `sortownik-raport-${stamp(rep.t)}.csv`);
}
$("reportBtn").onclick = downloadReport;

/* ---------------- Cofanie: według stanu na dysku, bez nadpisywania, nieudane zostają do ponowienia ---------------- */
async function undo() {
  if (S.running) return;
  if (otherTab) { toast(OTHER_TAB_MSG, "err"); return; }
  const last = S.batches[S.batches.length - 1]; if (!last) return;
  const when = new Date(last.t).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" });
  const ok0 = last.kind === "rename"
    ? await dialog("Cofnąć zmianę nazwy?", `Zmiana nazwy z ${esc(when)} w folderze „${esc(last.outName || "")}”.`, `<p class="hint">Plik wróci do poprzedniej nazwy.</p>`, "Cofnij")
    : await dialog("Cofnąć ostatnią operację?", `Partia z ${esc(when)}: ${files(last.count)} ${last.move ? "przeniesionych" : "skopiowanych"} do „${esc(last.outName || "folderu docelowego")}”.`,
    `<p class="hint">${last.move ? "Pliki wrócą do folderów źródłowych, pod oryginalnymi nazwami." : "Kopie zostaną usunięte z folderu docelowego — ale tylko te, których oryginały nadal leżą w źródle bez zmian. Pozostałe kopie zostaną na miejscu."}</p>`, "Cofnij");
  if (!ok0) return;
  return withOpsLock(undoLocked);
}
async function undoLocked() {
  await loadBatches();
  const batch = S.batches[S.batches.length - 1]; if (!batch || S.running) return;
  const range = IDBKeyRange.bound(batch.id + ":", batch.id + ":￿");
  const all = await DB.all("journal", range);
  if (all === null) { toast("Nie udało się odczytać historii operacji z pamięci przeglądarki — spróbuj ponownie.", "err"); return; }
  const ops = all.filter(([, v]) => v && (v.state === "done" || v.state === "pending"));
  if (!ops.length) { S.batches.pop(); await saveBatches(); dirty("status"); toast("Brak operacji do cofnięcia w tej partii."); return; }
  const outH = batch.outHandle || (S.out && S.out.handle);
  if (outH && !(await verifyPerm(outH, "readwrite"))) { toast(`Brak zgody na zmiany w folderze „${batch.outName || "docelowym"}”.`, "err"); return; }
  if (batch.move) {
    for (const id of new Set(ops.map(([, o]) => o.srcId).filter(Boolean))) {
      const s = S.sources.find(x => x.id === id) || S.known.find(x => x.id === id);
      if (s && !(await verifyPerm(s.handle, "readwrite"))) { toast(`Brak zgody na zmiany w folderze źródłowym „${s.name}”.`, "err"); return; }
    }
  } else {
    for (const id of new Set(ops.map(([, o]) => o.srcId).filter(Boolean))) {
      const s = S.sources.find(x => x.id === id) || S.known.find(x => x.id === id);
      if (s) await verifyPerm(s.handle, "read");        // do sprawdzenia, czy oryginały nadal są na miejscu
    }
  }
  S.running = true; dirty("status", "sideStruct");
  try {
  let ok = 0, kept = 0, renamed = 0, bad = 0;
  const notes = [];
  const restoreItem = (it) => { if (it && it.phase === "done") { it.phase = it.res ? "ready" : (it.aErr ? "error" : "queued"); it.done = null; it.oErr = null; touched(it); } };
  for (let i = ops.length - 1; i >= 0; i--) {
    const [k, op] = ops[i];
    $("runInfo").innerHTML = `Cofanie <b>${ops.length - i}</b> / ${ops.length}`;
    try {
      const destP = await probe(op.dir, op.destName);
      let srcP = { kind: "free" };
      if (op.srcDir) { try { srcP = await probe(op.srcDir, op.srcName); } catch (e) { srcP = { kind: "unknown" }; } }
      const it = op.key ? S.byKey.get(op.key) : null;
      if (op.type === "copy") {
        if (destP.kind !== "file") { await DB.del("journal", k); ok++; restoreItem(it); continue; }            // kopii już nie ma
        const dest = await destP.h.getFile();
        if (op.state === "done" && op.destSize != null && (dest.size !== op.destSize || dest.lastModified !== op.destMtime)) {
          notes.push(`${op.destName}: kopia zmieniona po skopiowaniu — pozostawiona`); kept++; await DB.del("journal", k); continue;
        }
        // kopię usuwamy tylko wtedy, gdy oryginał nadal istnieje i ma identyczną treść
        let origOk = false;
        if (srcP.kind === "file") { try { const src = await srcP.h.getFile(); origOk = src.size === dest.size && await sameContent(src, dest); } catch (e) {} }
        if (!origOk) {
          notes.push(`${op.destName}: oryginału nie ma już w źródle (albo się zmienił) — kopia pozostawiona, bo może być jedynym egzemplarzem`);
          kept++; await DB.del("journal", k); restoreItem(it); continue;
        }
        await op.dir.removeEntry(op.destName);
      } else {                                                                                    // przeniesienie
        if (destP.kind !== "file") {
          if (op.state === "pending") { await DB.del("journal", k); ok++; continue; }           // nie doszło do skutku
          throw new Error("pliku nie ma już w folderze docelowym");
        }
        if (op.state === "pending" && srcP.kind === "file") {
          // przerwane w trakcie: jeśli w źródle i w celu jest ta sama treść — usuwamy zdublowany cel; inaczej przywracamy jak zwykłe przeniesienie
          let same = false;
          try { const a = await srcP.h.getFile(), b = await destP.h.getFile(); same = a.size === b.size && await sameContent(a, b); } catch (e) {}
          if (same) {
            await op.dir.removeEntry(op.destName); await DB.del("journal", k); ok++;
            restoreItem(it);
            continue;
          }
        }
        let back = op.srcName;
        if (srcP.kind !== "free") {
          const [st, ex] = stemExt(op.srcName);
          back = await freeName(op.srcDir, `${st} (przywrócony)${ex}`); renamed++;
          notes.push(`${op.srcName}: w starym miejscu jest już inny plik — przywrócony jako „${back}”`);
        }
        let h = destP.h;
        const destFile = await h.getFile();
        const c = await copyVerified(destFile, op.srcDir, back, { full: true });
        back = c.name;
        try {
          const nowDest = await h.getFile();
          if (nowDest.size !== destFile.size || nowDest.lastModified !== destFile.lastModified) throw new Error("plik docelowy zmienił się podczas cofania");
          await op.dir.removeEntry(op.destName);
        }
        catch (e) { try { await op.srcDir.removeEntry(back); } catch (x) {} throw new Error(`nie można usunąć pliku z folderu docelowego (${e.message}) — nic nie zmieniono`); }
        h = c.handle || await op.srcDir.getFileHandle(back);
        if (it) { it.handle = h; it.parent = op.srcDir; rekey(it, back); if (batch.kind === "rename") { try { await refreshKeys(it); } catch (e) {} it.nameUser = undefined; touched(it); } }
      }
      await DB.del("journal", k);
      restoreItem(it);
      ok++;
    } catch (e) { bad++; notes.push(`${op.destName}: ${e.message}`); console.error("Sortownik: cofanie", op, e); }
  }
  const leftAll = await DB.all("journal", range);
  const left = leftAll === null ? bad : leftAll.filter(([, v]) => v && (v.state === "done" || v.state === "pending")).length;
  let cleaned = 0;
  if (!left) {
    for (let i = (batch.created || []).length - 1; i >= 0; i--) {
      const c = batch.created[i];
      try { await c.parent.removeEntry(c.name); cleaned++; } catch (e) { /* folder niepusty — zostaje */ }
    }
    S.batches = S.batches.filter(b => b !== batch);
  } else batch.count = left;
  await saveBatches();
  const msg = `Cofnięto ${files(ok)}${renamed ? `, ${renamed} przywrócono pod zmienioną nazwą` : ""}${kept ? `, ${kept} ${pl(kept, "kopię", "kopie", "kopii")} pozostawiono` : ""}${cleaned ? `, usunięto ${cleaned} ${pl(cleaned, "pusty folder", "puste foldery", "pustych folderów")}` : ""}${bad ? `, nie udało się: ${bad} (można ponowić)` : ""}.`;
  announce(msg); toast(msg, bad ? "err" : "");
  if (notes.length) console.info("Sortownik — szczegóły cofania:\n" + notes.join("\n"));
  if (notes.length && (bad || renamed || kept) /* TEST-ONLY-BEGIN */ && !window.__autoConfirm /* TEST-ONLY-END */) dialog("Szczegóły cofania", "", `<ul class="hint" style="margin:0;padding-left:18px">${notes.slice(0, 30).map(n => `<li>${esc(n)}</li>`).join("")}${notes.length > 30 ? `<li>… i ${notes.length - 30} więcej</li>` : ""}</ul>`, "OK", null);
  S.lastUndoNotes = notes;
  if (batch.kind === "trash") {
    const ids = new Set(ops.map(([,o]) => o.srcId).filter(Boolean));
    for (const id of ids) { const src = S.sources.find(x => x.id === id); if (src && src.state !== "scanning" && src.state !== "waiting") scanSource(src, { refresh:true }); }
  }
  return true;
  } catch (e) {
    console.error("Sortownik: nieoczekiwany błąd cofania", e);
    toast("Cofanie przerwane przez nieoczekiwany błąd: " + (e.message || e), "err");
    return false;
  } finally {
    S.running = false;
    dirty("view", "rows", "side", "sideStruct", "status", "detail");
  }
}
$("undoBtn").onclick = undo;

