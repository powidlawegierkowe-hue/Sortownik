/* ---------------- OCR skanów (v4.1): kolejka po jednym pliku, obrazy stron z puli wątków ---------------- */
const ocrQ = []; let ocrBusy = false;
const exclusiveFor = name => Formats.kindOf(name) === "djvu" ? "djvu" : null;   // DJVU: jeden wątek DjVu.js naraz
// obrazy stron do OCR renderowane w puli (pas „urgent” działa także przy wstrzymanej analizie)
function renderPagesForOcr(it, file, pageList, timeoutMsg) {
  return timeLimit(new Promise((res, rej) => pool.push({ it: null, exclusive: exclusiveFor(it.name),
    run: async w => res(await Engine.renderForOcr(file, it.name, w, it.res.pages, pageList)), onError: rej }, "urgent")), 180000, timeoutMsg);
}
function timeLimit(promise, ms, msg) { let t; return Promise.race([promise.finally(() => clearTimeout(t)), new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })]); }
async function ocrTimeLimit(promise, ms, msg) {
  try { return await timeLimit(promise, ms, msg); }
  catch (e) { try { await Ocr.stop(); } catch (x) {} throw e; }
}
function requestOcr(it, force) {
  if (!it.res || it.ocrState === "queued" || it.ocrState === "running" || it.phase === "done") return;
  if (!force && (!S.settings.ocr || it.ocrState || !Engine.needsOcr(it.res))) return;
  it.ocrState = "queued"; it.ocrErr = null; ocrQ.push(it); touched(it); dirty("status");
  ocrPump();
}
async function ocrPump() {
  if (ocrBusy) return; ocrBusy = true;
  while (ocrQ.length) {
    const it = ocrQ.shift();
    if (it.removed || it.phase === "done" || !it.res) { it.ocrState = null; continue; }
    it.ocrState = "running"; touched(it); dirty("status");
    try {
      await ocrTimeLimit(Ocr.init(), 240000, "pobieranie silnika OCR trwa zbyt długo — sprawdź połączenie z internetem");
      const file = await it.handle.getFile();
      if (file.size !== it.size || file.lastModified !== it.mtime) throw new Error("plik zmienił się od analizy");
      const imgs = await renderPagesForOcr(it, file, null, "przygotowanie stron do OCR trwa zbyt długo");
      const pages = [];
      try {
        for (const { p, cv } of imgs) {
          if (it.removed || it.phase === "done") break;
          pages.push({ p, o: await ocrTimeLimit(Ocr.recognize(cv), 120000, "rozpoznawanie strony trwa zbyt długo"), W: cv.width, H: cv.height });
          cv.width = cv.height = 0;
        }
      } finally { for (const x of imgs) if (x.cv) x.cv.width = x.cv.height = 0; }   // zwolnij bitmapy także po błędzie
      if (it.removed || it.phase === "done") { it.ocrState = null; continue; }
      const r = await Engine.applyOcr(it.res, pages, it.name);
      it.ocrState = "done";
      setResult(it, r);
      if (it.ckey) { const { raw, ...rest } = r; DB.put("cache", it.ckey, { ...rest, _cacheT: Date.now(), _cacheUsed: Date.now() }); }
      requestLookup(it);
    } catch (e) {
      it.ocrState = "err"; it.ocrErr = e.message || String(e);
      console.warn("Sortownik: OCR", it.relPath, e); Diagnostics.add("warn", "OCR", e, it.relPath);
      toastOnce("ocr", "OCR: " + it.ocrErr, "err");
    }
    touched(it); dirty("status", "side"); if (S.sel === it.id) dirty("detail");
  }
  ocrBusy = false; dirty("status");
}
async function enableOcr() {
  const ok = await dialog("Włączyć OCR skanów?", "Rozpoznawanie tekstu działa w przeglądarce, na Twoim komputerze — treść plików nigdzie nie jest wysyłana.",
    `<p class="hint">Przy pierwszym włączeniu zostanie pobrane z serwisu jsDelivr ok. 10 MB (silnik Tesseract.js oraz dane języka polskiego i angielskiego). Potem OCR działa także bez internetu.</p>
     <p class="hint">OCR obejmuje skany PDF i DJVU bez warstwy tekstowej (4 strony z każdego pliku, kilka–kilkanaście sekund na plik). Nuty nie są rozpoznawane.</p>`, "Włącz OCR");
  if (!ok) return false;
  S.settings.ocr = true; saveSettings();
  try { await Ocr.init(); } catch (e) { toast(e.message, "err"); return false; }
  S.items.forEach(it => { if (it.phase === "ready") requestOcr(it); });
  toast("OCR gotowy — skany są rozpoznawane w tle.", "ok");
  dirty("detail", "status");
  return true;
}
const Q_LABEL = { high: "pewne dane", mid: "dane odgadnięte — sprawdź", low: "za mało danych" };
const fmtOf = it => { const k = Formats.kindOf(it.name); return k && k !== "pdf" ? Formats.label(it.name) : null; };
const fmtBadge = it => { const f = fmtOf(it); return f ? `<span class="fmt" title="format ${esc(f)}">${esc(f)}</span>` : ""; };
// strony „wirtualne” (~2200 znaków) w formatach bez układu stron
const approxPages = r => !!(r && r.pagesApprox);
const pagesTxt = r => r && r.pages ? `${approxPages(r) ? "ok. " : ""}${r.pages} str.` : "";
function rowHtml(it) {
  const tn = it.phase !== "done" && it.res ? targetName(it) : it.name;
  const sub = tn !== it.name ? `<span class="newname" title="Nowa nazwa po ${S.settings.mode === "move" ? "przeniesieniu" : "skopiowaniu"}">→ ${esc(tn)}</span>`
    : `${esc(it.src.name)}/${esc(it.relDir)} · ${it.size ? fmtSize(it.size) : "…"}`;
  const t = it.res && it.res.meta && (it.res.meta.titleGuess || it.res.meta.pdfTitle);
  const ck = S.checked.has(it.id);
  return `<div class="row${S.sel === it.id ? " sel" : ""}${it.phase === "done" ? " done" : ""}" data-id="${it.id}" id="r${it.id}" role="option" aria-selected="${S.sel === it.id}">
    <div><span class="cb${ck ? " on" : ""}" data-act="check" role="checkbox" aria-checked="${ck}" aria-label="Zaznacz ${esc(it.name)}"></span></div>
    <div title="${esc(it.relPath)}${t ? "\n" + esc(t) : ""}"><div class="fn">${fmtBadge(it)}${esc(it.name)}</div><div class="sub">${sub}</div></div>
    <div class="num"${approxPages(it.res) ? ' title="liczba stron szacowana z długości tekstu"' : ""}>${it.res ? (it.res.pages ? (approxPages(it.res) ? "~" : "") + it.res.pages : "–") : ""}</div><div>${langCell(it)}</div>
    <div>${catChip(it)}</div><div>${confCell(it)}</div><div>${statusCell(it)}</div></div>`;
}
let rowsPointerDown = false, rowsRenderPending = false;
function renderRows() {
  if (rowsPointerDown) { rowsRenderPending = true; return; }
  rowsRenderPending = false;
  const n = S.view.length;
  $("gridSpacer").style.height = n * ROW + "px";
  const top = grid.scrollTop, h = grid.clientHeight || 600;
  const start = Math.max(0, Math.floor(top / ROW) - 8), end = Math.min(n, Math.ceil((top + h) / ROW) + 8);
  let html = "";
  for (let i = start; i < end; i++) { const it = S.byId.get(S.view[i]); if (it) html += rowHtml(it); }
  rowsEl.style.transform = `translateY(${start * ROW}px)`;
  rowsEl.innerHTML = html;
  if (S.sel != null && document.getElementById("r" + S.sel)) grid.setAttribute("aria-activedescendant", "r" + S.sel);
  else grid.removeAttribute("aria-activedescendant");
  const empty = !(S.sources.length > 0 || S.items.length > 0);
  $("empty").hidden = !empty;
  $("gwrap").style.visibility = empty ? "hidden" : "visible";
  const all = S.view.length && S.view.every(id => S.checked.has(id));
  $("checkAll").classList.toggle("on", !!all); $("checkAll").setAttribute("aria-checked", String(!!all));
  $("resortBtn").hidden = !(S.sortStale && S.sort !== "found");
}
let rowsFrame = 0;
const scheduleRows = () => { if (!rowsFrame) rowsFrame = requestAnimationFrame(() => { rowsFrame = 0; renderRows(); }); };
grid.addEventListener("scroll", scheduleRows, { passive: true });
window.addEventListener("resize", () => { scheduleRows(); if (V.open && V.doc) viewerRender(); });
rowsEl.addEventListener("pointerdown", e => { if (e.target.closest(".row")) rowsPointerDown = true; });
document.addEventListener("pointerup", () => { if (!rowsPointerDown) return; rowsPointerDown = false; if (rowsRenderPending) scheduleRows(); });
document.addEventListener("pointercancel", () => { if (!rowsPointerDown) return; rowsPointerDown = false; if (rowsRenderPending) scheduleRows(); });

rowsEl.addEventListener("click", e => {
  const row = e.target.closest(".row"); if (!row) return;
  const id = +row.dataset.id;
  const act = e.target.closest("[data-act]");
  if (act && act.dataset.act === "check") { toggleCheck(id, e.shiftKey); return; }
  if (act && act.dataset.act === "cat") { const rect = act.getBoundingClientRect(); select(id); openCatMenu(rect, targetsFor(id)); return; }
  if (e.ctrlKey || e.metaKey) { toggleCheck(id, false); return; }
  if (e.shiftKey) { toggleCheck(id, true); return; }
  select(id); grid.focus({ preventScroll: true });
});
