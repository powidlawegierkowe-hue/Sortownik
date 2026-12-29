/* ---------------- Ustawienia ---------------- */
function ocrStatusText() {
  const o = Ocr.state;
  return o.state === "ready" ? "gotowy" : o.state === "loading" ? `pobieranie… ${Math.round(o.progress * 100)}%` : o.state === "error" ? "błąd: " + o.error : S.settings.ocr ? "włączony (uruchomi się przy pierwszym skanie)" : "wyłączony";
}
function mlStatusText() {
  return ({ ready: "włączony", available: "dostępny", downloadable: "do pobrania (ok. kilka MB)", downloading: "pobieranie…",
            unavailable: "niedostępny na tym urządzeniu", unsupported: "brak w tej przeglądarce — używana heurystyka", error: "błąd — używana heurystyka", none: "sprawdzanie…" })[Engine.LangML.state] || Engine.LangML.state;
}
$("settingsBtn").onclick = async () => {
  const s = S.settings;
  S._skipSettingsApply = false;
  const w = [0, 1, 2, 3, 4, 6, 8].map(n => `<option value="${n}"${s.workers === n ? " selected" : ""}>${n ? n : "auto (" + autoWorkers() + ")"}</option>`).join("");
  const p = dialog("Ustawienia", `Sortownik ${APP_VERSION} · silnik analizy v${Engine.ENGINE_VERSION} · pdf.js ${Engine.pdfVersion} · schemat danych v${DB_SCHEMA}`, `
    <div class="field"><label for="stTh">Próg pewności reguł <span><input type="range" id="stTh" min="0.3" max="0.95" step="0.05" value="${s.threshold}"> <b id="stThV">${Math.round(s.threshold * 100)}%</b></span></label>
      <p>Pliki poniżej progu są oznaczane „⚠ sprawdź”. Pewność to przewaga punktowa nad drugą kategorią, nie prawdopodobieństwo — dobierz próg na podstawie „Trafności”.</p>
      <label for="stAutoTh">Dobieraj próg automatycznie z Twoich decyzji <input type="checkbox" id="stAutoTh"${s.autoThreshold ? " checked" : ""}></label>
      <label for="stThT">Cel: ostrożna trafność co najmniej <select id="stThT">${Calibration.TARGETS.map(v => `<option value="${v}"${s.thresholdTarget === v ? " selected" : ""}>${Math.round(v * 100)}%</option>`).join("")}</select></label>
      <p id="stThAdv">Liczę propozycję progu…</p></div>
    <div class="field"><label for="stRev">Niepewne pliki odkładaj do „Do sprawdzenia” <input type="checkbox" id="stRev"${s.toReview ? " checked" : ""}></label></div>
    <div class="field"><label for="stDup">Duplikaty odkładaj do „Duplikaty” <input type="checkbox" id="stDup"${s.dupFolder ? " checked" : ""}></label>
      <p>Duplikat = identyczna zawartość bajt po bajcie. Moduł „Duplikaty” porównuje wszystkie podpięte źródła, także na różnych dyskach. „Kosz Sortownika” to folder <code>${SORTOWNIK_TRASH}</code> w danym źródle; jest pomijany podczas skanowania i operację można cofnąć.</p></div>
    <div class="field"><label>Ta sama publikacja, różne pliki <span>${Object.keys(S.pubDupDismiss).length ? `ukrytych grup: ${Object.keys(S.pubDupDismiss).length}` : "aktywne"}</span></label>
      <p>Drugi etap porównuje DOI, ISBN, tytuł, autora i fragment tekstu. Nigdy automatycznie nie usuwa takich plików.</p>${Object.keys(S.pubDupDismiss).length ? '<button class="btn sm" id="stPubRestore">Przywróć odrzucone grupy</button>' : ''}</div>
    <h4 class="dh">Wybór egzemplarza „Zachowaj”</h4>
    <div class="field"><label for="stDupStrategy">Automatyczna propozycja <select id="stDupStrategy"><option value="source-name"${s.dupStrategy === "source-name" ? " selected" : ""}>priorytet źródła + jakość nazwy</option><option value="best-name"${s.dupStrategy === "best-name" ? " selected" : ""}>najlepsza nazwa pliku</option><option value="oldest"${s.dupStrategy === "oldest" ? " selected" : ""}>najstarszy plik</option></select></label>
      <p>To tylko propozycja. Moduł nigdy nie usuwa plików automatycznie.</p>${S.sources.length ? `<div class="dup-priority">${S.sources.map((src,i)=>`<span>${esc(src.name)}</span><input type="number" min="1" max="99" step="1" data-dupsrc="${esc(src.id)}" value="${Number((s.dupSourcePriority||{})[src.id]) || i+1}" aria-label="Priorytet źródła ${esc(src.name)}">`).join("")}</div><p class="hint">1 = najwyższy priorytet. Przy kilku dyskach ustaw wyżej bibliotekę główną, niżej np. Pobrane lub archiwum.</p>` : `<p class="hint">Dodaj foldery źródłowe, aby ustawić ich priorytet.</p>`}</div>
    <div class="field"><label for="stPres">Zachowuj podfoldery źródła <input type="checkbox" id="stPres"${s.preserve ? " checked" : ""}></label></div>
    <div class="field"><label for="stW">Liczba wątków analizy <select id="stW">${w}</select></label></div>
    <div class="field"><label>Wykrywacz języka przeglądarki <span id="stML">${esc(mlStatusText())}</span></label>
      <p>Chrome i Edge mają wbudowany model rozpoznawania języka (działa lokalnie, bez wysyłania tekstu). Gdy jest dostępny, Sortownik używa go zamiast własnej heurystyki — dokładniej rozpoznaje np. czeski czy słowacki.</p>
      ${Engine.LangML.state === "downloadable" || Engine.LangML.state === "downloading" ? `<button class="btn sm" id="stMLget">Pobierz model języka</button>` : ""}</div>
    <h4 class="dh">Nazwy plików</h4>
    <div class="field"><label for="stRen">Nadawaj nowe nazwy przy kopiowaniu i przenoszeniu <input type="checkbox" id="stRen"${s.rename ? " checked" : ""}></label>
      <p>W trybie „Kopiuj” oryginały zachowują swoje nazwy. Nazwę każdego pliku zmienisz w panelu szczegółów (klawisz <kbd>R</kbd>).</p></div>
    <div class="field"><label for="stTpl">Wzór nazwy <input type="text" id="stTpl" value="${esc(s.nameTemplate)}" style="width:250px" spellcheck="false"></label>
      <p>Pola: <code>{autor}</code> <code>{tytuł}</code> <code>{rok}</code> <code>{isbn}</code> <code>{doi}</code>. Puste pola i ich nawiasy znikają. Przykład: <b id="stTplEx"></b></p></div>
    <div class="field"><label for="stQ">Zmieniaj nazwę, gdy dane są <select id="stQ"><option value="high"${s.nameMin === "high" ? " selected" : ""}>tylko pewne (metadane, DOI, ISBN)</option><option value="mid"${s.nameMin !== "high" ? " selected" : ""}>pewne lub odgadnięte z pierwszej strony</option></select></label></div>
    <div class="field"><label for="stNet">Szukaj danych w internecie <input type="checkbox" id="stNet"${s.online ? " checked" : ""}></label>
      <p>Uzupełnia tytuł, autorów, rok i identyfikatory z Crossref, DataCite, OpenAlex, Open Library i Google Books. Najpierw używa DOI/ISBN/PII; gdy ich brak, może wysłać odgadnięty tytuł, nazwisko autora i rok z dokumentu lub nazwy pliku. Całe pliki nigdy nie opuszczają komputera. Bez logowania i bez adresu e-mail. Każdy serwis ma osobny limit; wyszukiwanie listowe Crossref jest ograniczone do ok. 1 zapytania/s.</p></div>
    <h4 class="dh">OCR skanów</h4>
    <div class="field"><label for="stOcr">Rozpoznawaj tekst w skanach bez warstwy tekstowej <input type="checkbox" id="stOcr"${s.ocr ? " checked" : ""}></label>
      <p>Tesseract.js działa na Twoim komputerze; przy pierwszym włączeniu pobiera ok. 10 MB (silnik oraz język polski i angielski). Stan: <b id="stOcrSt">${esc(ocrStatusText())}</b></p></div>
    <h4 class="dh">Szybkie przenoszenie</h4>
    <div class="field"><label>Folder polecenia „Przenieś do” <span id="stQuickName"><b>${esc(S.quick ? S.quick.name : "nie wybrano")}</b></span></label>
      <p>Pliki przenoszone tą komendą omijają kategorie i zwykły folder docelowy. Jeśli ten folder leży wewnątrz folderu źródłowego, Sortownik pomija go podczas skanowania.</p>
      <div class="tools"><button class="btn sm" id="stQuickPick">${S.quick ? "Zmień folder…" : "Wybierz folder…"}</button>${S.quick ? `<button class="btn sm" id="stQuickClear">Usuń wybór</button>` : ""}</div></div>
    <h4 class="dh">Dane i narzędzia</h4>
    <div class="tools">
      <button class="btn sm" data-tool="selftest">Autotest</button>
      <button class="btn sm" data-tool="errors">Kopiuj log błędów</button>
      <button class="btn sm" data-tool="licenses">Licencje</button>
      <button class="btn sm" data-tool="export">Eksportuj ustawienia</button>
      <button class="btn sm" data-tool="import">Importuj ustawienia…</button>
    </div>
    <div class="tools">
      <button class="btn sm" data-tool="cache">Wyczyść pamięć analiz</button>
      <button class="btn sm" data-tool="overrides">Usuń ręczne przypisania (kategorie i nazwy)</button>
      <button class="btn sm" data-tool="history">Wyczyść historię operacji</button>
      <button class="btn sm" data-tool="feedback">Wyczyść statystykę trafności</button>
      <button class="btn sm" data-tool="defaults">Przywróć ustawienia domyślne</button>
      <button class="btn sm danger" data-tool="all">Pełny reset…</button>
    </div>
    <input type="file" id="impFile" accept=".json,application/json" hidden>`, "Gotowe", null);
  $("stTh").oninput = e => $("stThV").textContent = Math.round(e.target.value * 100) + "%";
  // propozycja progu liczona na bieżąco dla wybranego celu; „Ustaw” przesuwa suwak (zapis po „Gotowe”)
  const thAdvice = async () => {
    const box = $("stThAdv"); if (!box) return;
    const a = Calibration.evaluate(await feedbackRows(), { target: +$("stThT").value });
    if (!$("stThAdv")) return;
    const slider = +$("stTh").value;
    box.innerHTML = a.recommended == null ? `Propozycja: brak — ${esc(a.reason)}.`
      : `Propozycja: <b>${pct0(a.recommended)}</b> — ${esc(a.reason)}.${Calibration.worthChanging(slider, a.recommended) ? ` <button class="btn sm" id="stThUse">Ustaw ${pct0(a.recommended)}</button>` : ""}`;
    const use = $("stThUse");
    if (use) use.onclick = e => { e.preventDefault(); $("stTh").value = a.recommended; $("stThV").textContent = pct0(a.recommended); thAdvice(); };
  };
  const syncAutoTh = () => { $("stTh").disabled = $("stAutoTh").checked; };
  $("stThT").onchange = thAdvice; $("stAutoTh").onchange = syncAutoTh; syncAutoTh(); thAdvice();
  const tplEx = () => { $("stTplEx").textContent = Naming.build($("stTpl").value, { author: "Kowalska, Nowak", title: "Rubato w nagraniach pianistów", year: "2021", isbn: "9788301000014", doi: "10.1234/abc" }) + ".pdf"; };
  $("stTpl").oninput = tplEx; tplEx();
  const quickPick = $("stQuickPick");
  if (quickPick) quickPick.onclick = async () => {
    const h = await pickDir("readwrite", "sortownik-quick");
    if (h && await setQuickFolder(h)) {
      if ($("stQuickName")) $("stQuickName").innerHTML = `<b>${esc(S.quick.name)}</b>`;
      quickPick.textContent = "Zmień folder…";
      let clear = $("stQuickClear");
      if (!clear) { clear = document.createElement("button"); clear.className = "btn sm"; clear.id = "stQuickClear"; clear.textContent = "Usuń wybór"; quickPick.after(clear); }
      clear.onclick = async () => { S.quick = null; await DB.del("kv", "quickDest"); if ($("stQuickName")) $("stQuickName").innerHTML = "<b>nie wybrano</b>"; quickPick.textContent = "Wybierz folder…"; clear.remove(); };
      toast(`Folder szybkiego przenoszenia: „${S.quick.name}”.`);
    }
  };
  const quickClear = $("stQuickClear");
  if (quickClear) quickClear.onclick = async () => { S.quick = null; await DB.del("kv", "quickDest"); if ($("stQuickName")) $("stQuickName").innerHTML = "<b>nie wybrano</b>"; quickPick.textContent = "Wybierz folder…"; quickClear.remove(); };
  const pubRestore = $("stPubRestore");
  if (pubRestore) pubRestore.onclick = async e => { e.preventDefault(); S.pubDupDismiss = {}; await DB.put("kv", "pubdupDismiss", {}); pubRestore.disabled = true; pubRestore.textContent = "Przywrócono odrzucone grupy"; };
  const mlb = $("stMLget");
  if (mlb) mlb.onclick = async () => {
    mlb.disabled = true; $("stML").textContent = "pobieranie…";
    const tm = setInterval(() => { if ($("stML")) $("stML").textContent = `pobieranie… ${Math.round(Engine.LangML.progress * 100)}%`; }, 400);
    const ok = await Engine.LangML.init(true);
    clearInterval(tm);
    if ($("stML")) $("stML").textContent = mlStatusText();
    if (ok) { mlb.remove(); toast("Wykrywacz języka gotowy — nowe analizy będą go używać. Aby przeanalizować wcześniejsze pliki ponownie, wyczyść pamięć analiz.", "ok"); }
    else mlb.disabled = false;
  };
  $("dialog").querySelectorAll("[data-tool]").forEach(b => b.onclick = () => settingsTool(b.dataset.tool));
  $("impFile").onchange = importSettings;
  const accepted = await p;
  const skipApply = !!S._skipSettingsApply; S._skipSettingsApply = false;
  if (!accepted || skipApply || !$("stTh")) return;
  const dupWas = s.dupFolder;
  const netWas = s.online, ocrWas = s.ocr, ocrNow = $("stOcr").checked;
  s.rename = $("stRen").checked; s.nameTemplate = $("stTpl").value.trim() || Naming.DEFAULT_TEMPLATE; s.nameMin = $("stQ").value; s.online = $("stNet").checked;
  if (s.online && !netWas) S.items.forEach(it => { if (it.phase === "ready") requestLookup(it); });
  if (ocrNow && !ocrWas) setTimeout(enableOcr, 0);
  else if (!ocrNow && ocrWas) { s.ocr = false; ocrQ.splice(0).forEach(it => { it.ocrState = null; touched(it); }); }
  s.autoThreshold = $("stAutoTh").checked; s.thresholdTarget = +$("stThT").value;
  s.threshold = +$("stTh").value; s.toReview = $("stRev").checked; s.preserve = $("stPres").checked; s.workers = +$("stW").value; s.dupFolder = $("stDup").checked;
  s.dupStrategy = $("stDupStrategy") ? $("stDupStrategy").value : "source-name";
  s.dupSourcePriority = {}; $("dialog").querySelectorAll("[data-dupsrc]").forEach(el => { const n=Math.max(1,Math.min(99,+el.value||99)); s.dupSourcePriority[el.dataset.dupsrc]=n; });
  if (dupWas !== s.dupFolder) S.items.forEach(it => { if (!it.userSet && it.dupOf) it.cat = autoCat(it); });
  pool.setSize(s.workers || autoWorkers()); saveSettings();
  if (s.autoThreshold) autoThreshold();
  dirty("view", "rows", "side", "status", "detail");
};
async function settingsTool(t) {
  const closeSettings = () => { const g = $("dialog").querySelector(".primary"); if (g) g.click(); };
  if (t === "selftest") { closeSettings(); return selfTest(); }
  if (t === "errors") {
    const txt = Diagnostics.text();
    if (!txt) return toast("Brak zapisanych błędów w tej sesji.");
    try { await navigator.clipboard.writeText(txt); return toast("Skopiowano log błędów do schowka."); }
    catch (e) { Diagnostics.add("warn", "schowek", e); return downloadText(txt, `sortownik-bledy-${stamp(Date.now())}.txt`, "text/plain"); }
  }
  if (t === "licenses") { closeSettings(); return setTimeout(showLicenses, 0); }
  if (t === "export") {
    const data = { app: "Sortownik PDF", version: APP_VERSION, exported: new Date().toISOString(), settings: S.settings,
                   categories: S.cats.map(({ key, label, folder, color, custom }) => ({ key, label, folder, color, custom })) };
    return downloadText(JSON.stringify(data, null, 2), `sortownik-ustawienia-${stamp(Date.now())}.json`, "application/json");
  }
  if (t === "import") return $("impFile").click();
  if (t === "cache") { await DB.clear("cache"); return toast("Wyczyszczono pamięć analiz."); }
  if (t === "overrides") { await DB.clear("overrides"); await DB.clear("names"); S.items.forEach(it => { it.nameUser = undefined; if (it.userSet) { it.userSet = false; it.cat = autoCat(it); } }); dirty("view", "rows", "side", "status", "detail"); return toast("Usunięto ręczne przypisania kategorii i nazw."); }
  if (t === "history") { await DB.clear("journal"); S.batches = []; await saveBatches(); dirty("status"); return toast("Wyczyszczono historię operacji (cofanie niedostępne)."); }
  if (t === "feedback") { await DB.clear("feedback"); return toast("Wyczyszczono statystykę trafności."); }
  if (t === "defaults") {
    S._skipSettingsApply = true;
    closeSettings();
    S.settings = { ...DEFAULT_SETTINGS, firstRunDone: true, mode: S.settings.mode }; await saveSettings();
    setCats(BUILTIN.map(b => ({ ...b }))); await saveCats(); applyTheme(); pool.setSize(autoWorkers());
    S.items.forEach(it => { if (!it.userSet) it.cat = autoCat(it); });
    dirty("sideStruct", "view", "rows", "status", "detail"); return toast("Przywrócono ustawienia i kategorie domyślne.");
  }
  if (t === "all") {
    closeSettings();
    if (!(await dialog("Pełny reset?", "Usunie ustawienia, kategorie, listę folderów, pamięć analiz, ręczne przypisania, statystykę i historię operacji (cofanie przestanie być możliwe). Pliki na dysku nie zostaną zmienione.", "", [{ label: "Anuluj", value: false, focus: true }, { label: "Resetuj wszystko", value: true, danger: true }]))) return;
    for (const st of ["kv", "cache", "overrides", "journal", "feedback", "names"]) await DB.clear(st);
    try { localStorage.removeItem("sortownik-theme"); } catch (e) {}
    location.reload();
  }
}
async function importSettings(e) {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!d || d.app !== "Sortownik PDF" || !Array.isArray(d.categories)) throw new Error("to nie jest plik ustawień Sortownika");
    const byKey = new Map(d.categories.map(c => [c.key, c]));
    const merged = BUILTIN.map(b => ({ ...b, folder: sanitizePath((byKey.get(b.key) || b).folder || b.folder).path || b.folder }));
    d.categories.filter(c => c.custom && c.key && c.label).forEach(c => merged.push({ key: VALID_KEY.test(String(c.key)) ? String(c.key) : "c_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), label: String(c.label), folder: sanitizePath(String(c.folder || c.label)).path || String(c.label), color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : EXTRA_COLORS[0], custom: true }));
    setCats(merged); await saveCats();
    if (d.settings && typeof d.settings === "object") { S.settings = normalizeSettings({ ...S.settings, ...d.settings }); S.settings.firstRunDone = true; await saveSettings(); }
    applyTheme(); renderMode(); pool.setSize(S.settings.workers || autoWorkers());
    S._skipSettingsApply = true;
    const g = $("dialog").querySelector(".primary"); if (g && !$("modal").hidden) g.click();
    S.items.forEach(it => { if (!it.userSet) it.cat = autoCat(it); });
    dirty("sideStruct", "view", "rows", "status", "detail");
    toast("Zaimportowano ustawienia i kategorie.");
  } catch (err) { toast("Import nieudany: " + err.message, "err"); }
  e.target.value = "";
}
function showLicenses() {
  const el = document.getElementById("licenses-src");
  let L = []; try { L = JSON.parse(el ? el.textContent : "[]"); } catch (e) {}
  dialog("Licencje", "Sortownik korzysta z bibliotek open source. Poniżej ich licencje i źródła.",
    L.map(l => `<details class="lic"><summary><b>${esc(l.name)}</b> — ${esc(l.license)}</summary><p class="hint">${esc(l.note || "")} Źródło: <a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.url)}</a></p><pre>${esc(l.text)}</pre></details>`).join(""), "OK", null);
}
$("helpBtn").onclick = () => dialog("Skróty klawiszowe", "Najszybciej: filtr „Niepewne”, Spacja (duży podgląd), potem cyfry lub Enter dla kolejnych plików.", `
  <dl class="kv" style="grid-template-columns:130px 1fr;gap:8px 12px">
    <dt><kbd>↑</kbd> <kbd>↓</kbd></dt><dd>poprzedni / następny plik (także w podglądzie)</dd>
    <dt><kbd>Spacja</kbd> / 2× klik</dt><dd>duży podgląd; <kbd>←</kbd> <kbd>→</kbd> strony, <kbd>Spacja</kbd>/<kbd>Esc</kbd> zamknij</dd>
    <dt><kbd>1</kbd> – <kbd>9</kbd></dt><dd>ustaw kategorię (zaznaczonym albo bieżącemu) i przejdź dalej</dd>
    <dt><kbd>Enter</kbd></dt><dd>zatwierdź propozycję i przejdź dalej</dd>
    <dt><kbd>X</kbd></dt><dd>zaznacz / odznacz plik</dd>
    <dt><kbd>Shift</kbd>+klik</dt><dd>zaznacz zakres</dd>
    <dt><kbd>Ctrl</kbd>+<kbd>A</kbd></dt><dd>zaznacz wszystkie widoczne</dd>
    <dt><kbd>O</kbd></dt><dd>PDF: otwórz w nowej karcie przeglądarki; inne formaty: pobierz kopię do otwarcia w domyślnym programie</dd>
    <dt><kbd>F2</kbd> / <kbd>R</kbd></dt><dd>zmień nazwę, pod jaką plik trafi do folderu docelowego (okno albo pole w panelu szczegółów)</dd>
    <dt>prawy przycisk</dt><dd>menu działań na pliku (lub zaznaczonych): nazwa, kategoria, podgląd, OCR, ponowna analiza; z klawiatury: <kbd>Shift</kbd>+<kbd>F10</kbd></dd>
    <dt><kbd>/</kbd></dt><dd>szukaj</dd>
    <dt><kbd>Esc</kbd></dt><dd>zamknij menu / odznacz / zamknij panel szczegółów</dd>
  </dl><p class="hint" style="margin-top:14px"><a href="#" id="licLink">Licencje bibliotek</a></p>`, "OK", null);
document.addEventListener("click", e => { if (e.target && e.target.id === "licLink") { e.preventDefault(); const g = $("dialog").querySelector(".primary"); if (g) g.click(); setTimeout(showLicenses, 0); } });
$("addCatBtn").onclick = async () => {
  const p = dialog("Nowa kategoria", "Pliki przypiszesz do niej ręcznie — z menu kategorii w wierszu pliku albo w panelu szczegółów.", `
    <div class="field"><label for="ncName">Nazwa <input type="text" id="ncName" placeholder="np. Kameralistyka" style="width:260px"></label></div>
    <div class="field"><label for="ncFolder">Folder docelowy <input type="text" id="ncFolder" placeholder="np. Nuty/Kameralistyka" style="width:260px"></label></div>`, "Dodaj");
  if (!(await p)) return;
  const name = $("ncName").value.trim(); if (!name) return;
  const { path, warn } = sanitizePath($("ncFolder").value || name);
  if (warn) toast(warn);
  const usedC = new Set(S.cats.map(c => c.color));
  const color = EXTRA_COLORS.find(c => !usedC.has(c)) || EXTRA_COLORS[S.cats.length % EXTRA_COLORS.length];
  setCats([...S.cats, { key: "c_" + Date.now().toString(36), label: name, folder: path || name, color, custom: true }]);
  saveCats(); dirty("sideStruct");
};

