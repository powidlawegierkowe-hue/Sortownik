/* ---------------- Pasek wyszukiwania, sortowanie, operacje grupowe ---------------- */
let qTimer = 0;
$("q").addEventListener("input", e => { clearTimeout(qTimer); qTimer = setTimeout(() => { S.filter.q = e.target.value.trim(); S.filter.qKey = searchKey(S.filter.q); grid.scrollTop = 0; dirty("viewFull"); }, 120); });
$("sortSel").onchange = e => { S.sort = e.target.value; dirty("viewFull"); };
$("resortBtn").onclick = () => dirty("viewFull");
$("bulkCat").onclick = e => openCatMenu(e.currentTarget, [...S.checked]);
$("bulkOk").onclick = () => confirmItems([...S.checked], { report: true });
$("bulkClear").onclick = () => { S.checked.clear(); dirty("rows", "status"); };
const addClick = async () => { const h = await pickDir("read"); if (h) addSource(h); };
$("addSrcBtn").onclick = addClick; $("emptyAdd").onclick = addClick;

/* ---------------- Klawiatura ---------------- */
document.addEventListener("keydown", e => {
  if (!$("modal").hidden) return;
  if (V.open) { viewerKey(e); return; }
  if (!menu.hidden) return;
  const tag = (e.target.tagName || "").toLowerCase();
  if (e.key === "Escape") {
    if (tag === "input") return e.target.blur();
    if (S.checked.size) { S.checked.clear(); dirty("rows", "status"); return; }
    if (S.sel != null) { closeDetail(); return; }
    return;
  }
  if (tag === "input" || tag === "select" || tag === "textarea") return;
  if (tag === "button" && (e.key === " " || e.key === "Enter")) return;
  if (e.target.closest && e.target.closest(".cat")) return;
  if (e.key === "/") { e.preventDefault(); $("q").focus(); return; }
  if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); move(1); return; }
  if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); move(-1); return; }
  if (e.key === "PageDown") { e.preventDefault(); move(Math.floor(grid.clientHeight / ROW)); return; }
  if (e.key === "PageUp") { e.preventDefault(); move(-Math.floor(grid.clientHeight / ROW)); return; }
  if (e.key === "Home") { e.preventDefault(); move(-1e9); return; }
  if (e.key === "End") { e.preventDefault(); move(1e9); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); S.view.forEach(id => S.checked.add(id)); dirty("rows", "status"); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === " ") { if (S.sel != null) { e.preventDefault(); openViewer(); } return; }
  if (e.key.toLowerCase() === "x" && S.sel != null) { e.preventDefault(); toggleCheck(S.sel, e.shiftKey); return; }
  if (e.key === "Enter") { const t = targetsFor(S.sel); if (t.length) { e.preventDefault(); confirmItems(t, { advance: !S.checked.size, report: S.checked.size > 1 }); } return; }
  if (e.key.toLowerCase() === "o" && S.sel != null) { openPdf(S.byId.get(S.sel)); return; }
  if (e.key.toLowerCase() === "r" && S.sel != null && $("dName")) { e.preventDefault(); $("dName").focus(); $("dName").select(); return; }
  if (e.key === "F2" && S.sel != null) { e.preventDefault(); renameDialog(S.byId.get(S.sel)); return; }
  if ((e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) && S.sel != null) {
    e.preventDefault(); const r = document.getElementById("r" + S.sel); const b = r ? r.getBoundingClientRect() : { left: 300, top: 200 };
    openRowMenu({ left: b.left + 40, top: b.top + 30 }, S.sel); return;
  }
  const cat = S.cats.find(c => c.hotkey === e.key);
  if (cat) { const t = targetsFor(S.sel); if (t.length) { e.preventDefault(); assign(t, cat.key, { advance: !S.checked.size }); } }
});

/* ---------------- Przeciągnij i upuść foldery ---------------- */
let dragDepth = 0;
window.addEventListener("dragenter", e => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { dragDepth++; document.body.classList.add("drag-over"); } });
window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("drag-over"); } });
window.addEventListener("dragover", e => e.preventDefault());
window.addEventListener("drop", async e => {
  e.preventDefault(); dragDepth = 0; document.body.classList.remove("drag-over");
  const items = [...(e.dataTransfer ? e.dataTransfer.items : [])].filter(i => i.kind === "file");
  if (items.length && !items[0].getAsFileSystemHandle) { toast("Ta przeglądarka nie udostępnia folderów przez przeciąganie — użyj przycisku „Dodaj folder”.", "err"); return; }
  const ps = items.map(i => i.getAsFileSystemHandle());          // uchwyty trzeba pobrać w trakcie zdarzenia
  let dirs = 0, other = 0;
  for (const p of ps) {
    try { const h = await p; if (h && h.kind === "directory") { dirs++; await addSource(h); } else other++; }
    catch (err) { toast("Nie udało się dodać upuszczonego elementu: " + err.message, "err"); }
  }
  if (!dirs && other) toast("Upuść folder (nie pojedyncze pliki).");
});

/* ---------------- Start ---------------- */
async function firstRun() {
  if (S.settings.firstRunDone) return;
  const v = await dialog("Witaj w Sortowniku", "Jak aplikacja ma odkładać pliki do folderów kategorii? Zmienisz to w każdej chwili przełącznikiem w górnym pasku.", `
    <div class="choice"><b>Kopiuj</b> — oryginały zostają na miejscu, w folderze docelowym powstają uporządkowane kopie. Najbezpieczniej na początek.</div>
    <div class="choice"><b>Przenoś</b> — pliki znikają z folderów źródłowych i trafiają do kategorii. Ostatnie 10 operacji można cofnąć przyciskiem „Cofnij”.</div>`,
    [{ label: "Przenoś", value: "move" }, { label: "Kopiuj (zalecane)", value: "copy", primary: true }]);
  S.settings.mode = v === "move" ? "move" : "copy"; S.settings.firstRunDone = true;
  await saveSettings(); renderMode(); dirty("status", "side");
}
async function boot() {
  try { await Engine.init(); }
  catch (e) {
    $("banner").innerHTML = `<div class="banner">Nie udało się uruchomić silnika analizy (${esc(e.message)}). Użyj aktualnej przeglądarki Edge lub Chrome.</div>`;
    console.error(e); return;
  }
  instanceLock();
  await DB.open();
  if (!DB.ok) $("banner").innerHTML = `<div class="banner">Pamięć przeglądarki (IndexedDB) jest niedostępna — ustawienia, wyniki analiz i historia operacji nie zostaną zachowane po zamknięciu karty.</div>`;
  const [cats, st, srcs, out, known, dres, layout, quickDest, pubDismiss] = await Promise.all(["categories", "settings", "sources", "out", "knownSources", "dupres", "layout", "quickDest", "pubdupDismiss"].map(k => DB.get("kv", k)));
  if (dres && typeof dres === "object") S.dupRes = dres;
  if (pubDismiss && typeof pubDismiss === "object") S.pubDupDismiss = pubDismiss;
  if (quickDest) S.quick = { handle: quickDest, name: quickDest.name };
  if (layout && typeof layout === "object") { if (layout.side >= 220 && layout.side <= 520) Layout.side = layout.side; if (layout.detail >= 260 && layout.detail <= 720) Layout.detail = layout.detail; }
  if (st) { S.settings = normalizeSettings(st); if (!("firstRunDone" in st)) S.settings.firstRunDone = false; }
  applyTheme();
  initSplitters();
  if (cats && cats.length) {
    const byKey = new Map(cats.map(c => [c.key, c]));
    const merged = BUILTIN.map(b => ({ ...b, folder: (byKey.get(b.key) || b).folder }));
    // własne kategorie: tylko poprawne klucze i kolory (dane z pamięci/importu nie mogą wstrzyknąć kodu)
    cats.filter(c => c.custom && VALID_KEY.test(String(c.key)) && c.label).forEach(c => merged.push({ ...c, label: String(c.label), color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : EXTRA_COLORS[0] }));
    setCats(merged);
  } else setCats(BUILTIN.map(b => ({ ...b })));
  pool = new Engine.Pool(S.settings.workers || autoWorkers());
  pool.onChange = () => dirty("status");
  if (Array.isArray(known)) S.known = known;
  await loadBatches();
  autoThreshold();                                   // tryb automatyczny: próg zgodny z dotychczasowymi decyzjami
  if (out) await setOutput(out);
  renderMode();
  if (!window.showDirectoryPicker) {
    $("banner").innerHTML = `<div class="banner">Ta przeglądarka nie pozwala wybierać folderów. Otwórz ten plik w <b>Microsoft Edge</b> albo <b>Google Chrome</b>.</div>`;
    $("addSrcBtn").disabled = $("emptyAdd").disabled = true;
  }
  if (Array.isArray(srcs)) for (const s of srcs) {
    // pominięcie źródeł zagnieżdżonych (zapisanych przez wcześniejsze wersje)
    let nested = false;
    for (const o of srcs) { if (o === s) continue; try { if (await o.handle.resolve(s.handle)) { nested = true; break; } } catch (e) {} }
    if (nested) { toast(`Pominięto źródło „${s.name}” — leży wewnątrz innego źródła z listy.`); continue; }
    const src = { id: s.id, name: s.name, handle: s.handle, state: "idle", found: 0 };
    if (!S.known.some(k => k.id === s.id)) S.known.push({ id: s.id, name: s.name, handle: s.handle });
    S.sources.push(src);
    let perm = "prompt"; try { perm = await s.handle.queryPermission({ mode: "read" }); } catch (e) {}
    if (perm === "granted") scanSource(src); else src.needPerm = true;
  }
  dirty("sideStruct", "viewFull", "detail", "status");
  // porządki w pamięci: wyniki starszych wersji silnika i stare wpisy wyszukiwania online
  setTimeout(() => DB.deleteWhere("cache", (v, k) => {
    k = String(k);
    if (k.startsWith("net|") || k.startsWith("net2|") || k.startsWith("net3|")) return true;
    if (/^\d+\|/.test(k) && !k.startsWith(Engine.ENGINE_VERSION + "|")) return true;
    if (k.startsWith("net4|") && v && ((v._cacheT && Date.now() - v._cacheT > 365 * 864e5) || (v.none && v.t && Date.now() - v.t > 30 * 864e5))) return true;
    if (k.startsWith("dupfp|") && v && v._cacheUsed && Date.now() - v._cacheUsed > 365 * 864e5) return true;
    if (k.startsWith(Engine.ENGINE_VERSION + "|") && v && v._cacheUsed && Date.now() - v._cacheUsed > 180 * 864e5) return true;
    return false;
  }), 5000);
  /* TEST-ONLY-BEGIN */
  window.__booted = true;
  /* TEST-ONLY-END */
  await firstRun();
}
/* TEST-ONLY-BEGIN */
// dostęp dla testów automatycznych — tylko gdy test ustawił znacznik przed uruchomieniem strony
if (window.__autoConfirm !== undefined) window.__app = { renameNow, dupDialog, duplicateManager, publicationDuplicateManager, scanAllDuplicates, scanPublicationDuplicates, moveItemsToSortownikTrash, suggestDupKeeper, dupGroups, resolveGroup, openRowMenu, renameDialog, showLicenses, retryItem, retryErrors, enableOcr, requestOcr, targetName, nameProp, setUserName, requestLookup, quickMoveItems, deleteItemsFromDisk, setQuickFolder, S, V, addSource, setOutput, runScope, preflight, execute: async (move) => execute(await preflight(runScope().eligible), move), executeRows: execute, undo, assign, confirmItems,
                 get pool() { return pool; }, flushNow, scanSource, downloadReport, openViewer, closeViewer, selfTest, showAccuracy, blockReason, effectiveCat, DB,
                 removeSource, autoThreshold, thresholdAdvice, applyThreshold, dialog };
/* TEST-ONLY-END */
boot();
