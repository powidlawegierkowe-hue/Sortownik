/* ---------------- Panel szczegółów ---------------- */
function closeDetail() { S.sel = null; $("app").classList.add("no-detail"); dirty("rows", "detail"); }
function renderDetail() {
  const el = $("detail");
  const it = S.sel != null ? S.byId.get(S.sel) : null;
  // Panel jest przebudowywany także przez zdarzenia w tle (miniatura, OCR, wyszukiwanie online).
  // Pole, w którym właśnie piszesz, zachowuje treść, kursor i fokus.
  const ae = document.activeElement;
  const editing = it && ae && ae.id && ae.tagName === "INPUT" && el.contains(ae) && el.dataset.item === String(it.id)
    ? { id: ae.id, value: ae.value, start: ae.selectionStart, end: ae.selectionEnd } : null;
  el.dataset.item = it ? String(it.id) : "";
  if (!it) {
    el.innerHTML = `<div class="d-empty">Wybierz plik z listy, żeby zobaczyć podgląd i powód propozycji.
      <div class="keys"><kbd>↑</kbd><kbd>↓</kbd> poprzedni / następny plik <kbd>Spacja</kbd> duży podgląd (strony: ← →)
      <kbd>1</kbd>–<kbd>9</kbd> ustaw kategorię i przejdź dalej <kbd>Enter</kbd> zatwierdź propozycję
      <kbd>X</kbd> zaznacz <kbd>O</kbd> otwórz plik w nowej karcie</div></div>`;
    return;
  }
  const r = it.res, m = (r && r.meta) || {};
  const th = S.thumbs.get(it.id);
  if (!th && !it.thumbPending && !it.removed && it.phase !== "busy") queueMicrotask(() => { if (S.sel === it.id && !S.thumbs.has(it.id) && !it.thumbPending) requestThumb(it); });
  const thumb = th && th !== "err" ? `<img src="${th}" alt="Pierwsza strona dokumentu">` : th === "err" ? `<span class="sub">brak podglądu</span>` : `<span class="spin" aria-label="Wczytywanie podglądu"></span>`;
  const catOpts = S.cats.map(c => `<option value="${esc(c.key)}"${it.cat === c.key ? " selected" : ""}>${esc(c.label)}</option>`).join("");
  const eff = effectiveCat(it), effC = eff && S.catMap.get(eff);
  let conf = "";
  if (r) {
    const t = S.settings.threshold, c = r.conf, noRuleConfidence = !it.userSet && (r.category === "do_sprawdzenia" || !!it.dupOf);
    const col = it.userSet ? "var(--ok)" : noRuleConfidence ? "var(--faint)" : c >= t ? "var(--ok)" : c >= t - 0.2 ? "var(--warn)" : "var(--err)";
    conf = `<div class="d-conf" title="Pewność reguł: przewaga punktowa nad drugą kategorią, nie prawdopodobieństwo"><div class="meter"><i style="width:${it.userSet ? 100 : noRuleConfidence ? 4 : Math.max(4, c * 100)}%;background:${col}"></i></div>
      <span>${it.userSet ? "ustawione przez Ciebie" : noRuleConfidence ? "pewność reguł –" : "pewność reguł " + Math.round(c * 100) + "%"}</span></div>`;
    if (!it.userSet && eff !== it.cat && it.phase !== "done") conf += `<div class="note">Pewność poniżej progu — przy sortowaniu trafi do „${esc(effC.label)}”. Zatwierdź (Enter) albo wybierz kategorię, żeby to zmienić.</div>`;
  }
  let dup = "";
  if (it.dupOf) {
    const o = S.byId.get(it.dupOf);
    dup = `<div class="note dupn">Duplikat — identyczna zawartość jak <a href="#" data-goto="${it.dupOf}">${esc(o ? o.src.name + "/" + o.relPath : "inny plik")}</a>.${S.settings.dupFolder && !it.userSet ? " Trafi do „Duplikaty”." : ""}</div>`;
  } else {
    const n = S.items.filter(x => x.dupOf === it.id).length;
    if (n) dup = `<div class="note dupn">Ten plik ma ${n} ${pl(n, "duplikat", "duplikaty", "duplikatów")} (oznaczone „⧉ duplikat”).</div>`;
  }
  const why = r && r.why && r.why.length ? `<div class="d-sec"><h4>Dlaczego</h4><ul class="why">${r.why.map(w =>
    `<li class="${w.k === r.type ? "" : "alt"}"><span class="pt">+${w.v % 1 ? w.v.toFixed(1) : w.v}</span><span>${esc(w.t)}${w.k !== r.type ? ` <span class="sub">(${TYPE_LABEL[w.k]})</span>` : ""}</span></li>`).join("")}</ul></div>` : "";
  const kv = (label, v) => v ? `<dt>${label}</dt><dd>${v}</dd>` : "";
  const ids = r ? kv("Tytuł", esc(m.titleGuess || m.pdfTitle)) + kv("Autor", esc(m.authorGuess || m.pdfAuthor)) + kv("Rok", esc(m.yearStrong ? m.year : (m.pubYear || ""))) +
    kv("DOI", m.doi ? `<a href="https://doi.org/${encodeURIComponent(m.doi).replace(/%2F/gi, "/")}" target="_blank" rel="noopener">${esc(m.doi)}</a>` : "") +
    kv("ISBN", esc(m.isbn)) + kv("ISSN", esc(m.issn)) + kv("Program", esc(m.creator)) : "";
  const feats = r ? kv("Typ", esc(TYPE_LABEL[r.subtype] || TYPE_LABEL[r.type] || "skan bez tekstu")) +
    kv("Język", r.langCode ? `${esc(LANG_NAME[r.langCode] || Engine.langName(r.langCode))} (${r.langFromMeta ? "z metadanych" : Math.round(r.langConf * 100) + "%"})` : "–") +
    kv("Tekst ciągły", Math.round(r.prose * 100) + "%") + kv("Znaki/str.", r.cpp.toLocaleString("pl-PL")) +
    kv("Format", esc(r.format || "PDF")) +
    kv("Strony", r.pages ? `${approxPages(r) ? "ok. " + r.pages + " (szacowane z długości tekstu)" : r.pages}${r.landscape > 0.6 ? " (poziome)" : ""}` : "") + kv("Pięciolinie", r.staves == null ? "" : r.staves ? "tak (" + r.staves + ")" : "nie") +
    kv("Zmieniony", it.mtime ? new Date(it.mtime).toLocaleDateString("pl-PL") : "") +
    kv("Analiza", `${r.stage === 2 ? "dokładna" : "szybka"}, ${r.ms} ms`) : "";
  let ocrSec = "";
  if (r && it.phase !== "done") {
    if (it.ocrState === "queued" || it.ocrState === "running") ocrSec = `<div class="sub" style="margin-top:8px"><span class="spin" style="display:inline-block;vertical-align:-2px"></span> ${it.ocrState === "running" ? (Ocr.state.state === "loading" ? `pobieranie silnika OCR… ${Math.round(Ocr.state.progress * 100)}%` : "rozpoznawanie tekstu (OCR)…") : "czeka na OCR"} — plik zostanie przeniesiony po rozpoznaniu tekstu</div>`;
    else if (it.ocrState === "err") ocrSec = `<div class="note err">OCR nieudany: ${esc(it.ocrErr || "")} <button class="btn sm" id="dOcr">Spróbuj ponownie</button></div>`;
    else if (Engine.needsOcr(r)) ocrSec = `<div class="d-row" style="margin-top:8px"><button class="btn" id="dOcr">Rozpoznaj tekst (OCR)</button><span class="sub">skan bez warstwy tekstowej</span></div>`;
  }
  let nameSec = "";
  if (r && it.phase !== "done") {
    const [, ext] = stemExt(it.name), p = nameProp(it), tn = targetName(it);
    const val = stemExt(tn)[0];
    const how = it.nameUser != null ? (it.nameUser ? "nazwa ustawiona przez Ciebie" : "zostanie oryginalna nazwa")
      : !S.settings.rename ? "zmiana nazw wyłączona w Ustawieniach" : p ? `${nameOk(p) ? "propozycja" : "propozycja poniżej progu — zostaje oryginalna nazwa"}: ${p.src} · ${Q_LABEL[p.quality]}` : "brak danych do nazwy — zostaje oryginalna";
    const net = it.netState === "pending" ? " · szukam w internecie…" : it.netState === "none" ? " · w internecie nie znaleziono" : it.netState === "err" ? ` · błąd wyszukiwania (${it.netErr || ""})` : "";
    nameSec = `<div class="d-sec"><h4>Nazwa po ${S.settings.mode === "move" ? "przeniesieniu" : "skopiowaniu"}</h4>
      <div class="d-name"><label class="sr-only" for="dName">Nowa nazwa pliku (bez rozszerzenia)</label><input type="text" id="dName" value="${esc(val)}" spellcheck="false"><span class="ext">${esc(ext)}</span></div>
      <div class="sub" id="dNameHow" style="margin-top:4px">${esc(how + net)}</div>
      <div class="d-name-act"><button class="btn sm" id="dNameDlg" title="Zmień nazwę (F2)">Zmień nazwę…</button>${p && (it.nameUser != null || !nameOk(p) || !S.settings.rename) ? `<button class="btn sm" id="dNameProp" title="${esc(p.name + ext)}">Użyj propozycji</button>` : ""}${tn !== it.name ? `<button class="btn sm" id="dNameOrig">Zachowaj oryginalną</button>` : ""}${it.nameUser != null ? `<button class="btn sm" id="dNameAuto">Automatycznie</button>` : ""}${Naming.canLookup(r, it.name) && it.netState !== "pending" && !(it.net && ["doi", "isbn", "pii"].includes(it.net.matchKind)) ? `<button class="btn sm" id="dNameNet" title="Wyśle tylko identyfikator albo wskazówki bibliograficzne (tytuł, autor, rok) do obsługiwanych katalogów">Szukaj w internecie</button>` : ""}</div>
      ${it.net && it.net.alternatives && it.net.alternatives.length ? `<div class="choice"><b>Inne możliwe dopasowania</b>${it.net.alternatives.map((a, i) => `<div style="margin-top:7px"><button class="btn sm" data-net-alt="${i}">Wybierz</button> <span>${esc(Naming.authorsShort(a.authors) || "—")} · ${esc(a.title)}${a.year ? ` (${esc(a.year)})` : ""} <span class="sub">${esc(a.via || "")} · ${Math.round((a.score || 0) * 100)}%</span></span></div>`).join("")}</div>` : ""}</div>`;
  }
  el.innerHTML = `
    <div class="d-head"><span class="sub">Szczegóły pliku</span><button class="icon-btn" id="dX" title="Zamknij panel (Esc)" aria-label="Zamknij panel szczegółów">✕</button></div>
    <div class="d-thumb" data-act="viewer" title="Duży podgląd (Spacja)">${thumb}</div>
    <div class="d-body">
      <h3>${esc(it.name)}</h3>
      <div class="d-path">${esc(it.src.name)}/${esc(it.relDir)} · ${fmtSize(it.size || 0)}${r && r.pages ? ` · ${pagesTxt(r)}` : ""}</div>
      ${it.phase === "done" ? `<div class="note${it.done.warn ? "" : " okn"}">${esc(it.done.text)}</div>` : `
      <div class="d-row"><label class="sr-only" for="dCat">Kategoria</label><select id="dCat">${catOpts}</select><button class="btn" id="dOk" title="Enter"${it.userSet || !it.cat ? " disabled" : ""}>Zatwierdź</button></div>`}
      ${conf}${dup}
      ${r && r.reason ? `<div class="note">${esc(r.reason)}</div>` : ""}
      ${it.aErr ? `<div class="note err">Błąd analizy: ${esc(it.aErr)} <button class="btn sm" id="dRetry">Analizuj ponownie</button></div>` : ""}
      ${it.oErr ? `<div class="note err">Błąd operacji: ${esc(it.oErr)}</div>` : ""}
      ${it.phase === "refining" ? `<div class="sub" style="margin-top:6px"><span class="pulse" style="display:inline-block"></span> trwa dokładniejsza analiza — plik zostanie przeniesiony dopiero po niej (albo po ręcznym zatwierdzeniu)</div>` : ""}
      ${it.phase === "queued" || it.phase === "analyzing" ? `<div class="sub" style="margin-top:10px"><span class="spin" style="display:inline-block;vertical-align:-2px"></span> Plik jest analizowany jako następny…</div>` : ""}
      ${ocrSec}
      ${nameSec}
      ${why}
      ${ids ? `<div class="d-sec"><h4>Rozpoznane dane</h4><dl class="kv">${ids}</dl></div>` : ""}
      ${feats ? `<div class="d-sec"><h4>Cechy dokumentu</h4><dl class="kv">${feats}</dl></div>` : ""}
      ${r && r.snippet ? `<div class="d-sec"><details><summary class="sub" style="cursor:pointer">Fragment tekstu</summary><div class="snip">${esc(r.snippet)}</div></details></div>` : ""}
      <div class="d-actions"><button class="btn" id="dView">Podgląd <kbd>Spacja</kbd></button><button class="btn" id="dOpen">Nowa karta <kbd>O</kbd></button></div>
    </div>`;
  const sel = $("dCat"); if (sel) sel.onchange = () => assign([it.id], sel.value);
  const dn = $("dName");
  if (dn) {
    const commit = () => { const v = dn.value.trim(), cur = stemExt(targetName(it))[0]; if (v === cur) return; setUserName(it, v === stemExt(it.name)[0] || !v ? "" : v); };
    dn.onchange = commit;
    dn.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); commit(); dn.blur(); } else if (e.key === "Escape") { dn.value = stemExt(targetName(it))[0]; } };
    const b1 = $("dNameProp"); if (b1) b1.onclick = () => { const p = nameProp(it); setUserName(it, p ? p.name : null); };
    const b2 = $("dNameOrig"); if (b2) b2.onclick = () => setUserName(it, "");
    const b3 = $("dNameAuto"); if (b3) b3.onclick = () => setUserName(it, null);
    const b4 = $("dNameNet"); if (b4) b4.onclick = () => requestLookup(it, true);
    el.querySelectorAll("[data-net-alt]").forEach(b => b.onclick = () => {
      const a = it.net && it.net.alternatives && it.net.alternatives[+b.dataset.netAlt]; if (!a) return;
      it.net = { ...a, alternatives: [] }; it.netState = "ok"; it.netErr = null; touched(it); dirty("detail", "status");
      const np = nameProp(it); if (np) setUserName(it, np.name);
    });
    const b5 = $("dNameDlg"); if (b5) b5.onclick = () => renameDialog(it);
  }
  const rtb = $("dRetry"); if (rtb) rtb.onclick = () => retryItem(it);
  const ob = $("dOcr");
  if (ob) ob.onclick = async () => { if (!S.settings.ocr && !(await enableOcr())) return; it.ocrState = null; requestOcr(it, true); };
  const ok = $("dOk"); if (ok) ok.onclick = () => confirmItems([it.id], { advance: true });
  $("dOpen").onclick = () => openPdf(it);
  $("dView").onclick = () => openViewer();
  $("dX").onclick = closeDetail;
  el.querySelector(".d-thumb").onclick = () => openViewer();
  const g = el.querySelector("[data-goto]"); if (g) g.onclick = e => { e.preventDefault(); const id = +g.dataset.goto; if (!S.view.includes(id)) { S.filter = { cat: null, cats: [], status: "all", q: "", qKey: "" }; $("q").value = ""; rebuildView(true); dirty("sideStruct"); } select(id, true); };
  if (editing) {
    const x = $(editing.id);
    if (x && x.tagName === "INPUT") { x.value = editing.value; x.focus({ preventScroll: true }); try { x.setSelectionRange(editing.start, editing.end); } catch (e) {} }
  }
}

/* ---------------- Podgląd pełnoekranowy (Spacja) ---------------- */
const V = { open: false, it: null, doc: null, page: 1, token: 0, ret: null };
async function openViewer() {
  if (S.sel == null || V.open) return;
  V.open = true; V.ret = document.activeElement;
  $("viewer").hidden = false;
  await viewerLoad(S.byId.get(S.sel));
  $("vStage").focus({ preventScroll: true });
}
function closeViewer() {
  if (!V.open) return;
  V.open = false; V.token++;
  if (V.doc) V.doc.close(); V.doc = null; V.it = null;
  $("vStage").replaceChildren();
  $("viewer").hidden = true;
  (V.ret && V.ret.focus ? V.ret : grid).focus({ preventScroll: true });
}
async function viewerLoad(it) {
  const tok = ++V.token;
  if (V.doc) { V.doc.close(); V.doc = null; }
  V.it = it; V.page = 1;
  $("vStage").innerHTML = `<span class="spin big" aria-label="Wczytywanie"></span>`;
  viewerChrome();
  if (!it) return;
  try {
    const f = await it.handle.getFile();
    const d = await Engine.openViewer(f);
    if (tok !== V.token) { d.close(); return; }
    V.doc = d; viewerChrome(); await viewerRender();
  } catch (e) {
    if (V.doc) { try { V.doc.close(); } catch (x) {} V.doc = null; }
    if (tok === V.token) $("vStage").innerHTML = `<div class="note err">Nie można wyświetlić: ${esc(e.message || e)}</div>`;
  }
}
function viewerText(d, pg) {
  const box = document.createElement("div");
  box.className = "v-text"; box.setAttribute("role", "document"); box.setAttribute("aria-label", `Tekst, część ${pg} z ${d.pages}`);
  let html = "";
  if (pg === 1) html += `<div class="v-text-head"><span class="fmt">${esc(d.format)}</span>${d.meta && d.meta.title ? `<b>${esc(d.meta.title)}</b>` : ""}${d.meta && d.meta.author ? `<span class="sub">${esc(d.meta.author)}</span>` : ""}<span class="cov"></span></div>`;
  const blocks = d.page(pg);
  let inList = false;
  for (const b of blocks) {
    if (b.k === "li" && !inList) { html += "<ul>"; inList = true; } else if (b.k !== "li" && inList) { html += "</ul>"; inList = false; }
    html += b.k === "h" ? `<h3>${esc(b.t)}</h3>` : b.k === "li" ? `<li>${esc(b.t)}</li>` : b.k === "cell" ? `<p class="cell">${esc(b.t)}</p>` : `<p>${esc(b.t)}</p>`;
  }
  if (inList) html += "</ul>";
  if (!blocks.length) html += `<p class="sub">Brak tekstu do wyświetlenia.</p>`;
  if (pg === d.pages && d.more) html += `<p class="sub">Podgląd pokazuje początek dokumentu. Całość otworzysz w programie do czytania (np. Calibre) — klawisz <kbd>O</kbd>.</p>`;
  box.innerHTML = html;
  if (pg === 1 && d.cover) d.cover(220).then(cv => { const c = box.querySelector(".cov"); if (c && cv) { cv.style.maxWidth = "110px"; cv.style.height = "auto"; c.replaceWith(cv); } }).catch(() => {});
  return box;
}
async function viewerRender() {
  if (!V.doc) return;
  const tok = V.token, pg = V.page, st = $("vStage");
  if (V.doc.kind === "text") { st.replaceChildren(viewerText(V.doc, pg)); st.scrollTop = 0; viewerChrome(); return; }
  const box = st.getBoundingClientRect();
  try {
    const sz = await V.doc.size(pg);
    const scale = Math.max(0.1, Math.min((box.width - 32) / sz.w, (box.height - 32) / sz.h));
    const dpr = window.devicePixelRatio || 1;
    const cv = await V.doc.render(pg, Math.round(sz.w * scale * dpr));
    if (tok !== V.token || pg !== V.page) { cv.width = cv.height = 0; return; }
    cv.style.width = Math.round(sz.w * scale) + "px"; cv.style.height = Math.round(sz.h * scale) + "px";
    cv.setAttribute("role", "img"); cv.setAttribute("aria-label", `Strona ${pg} z ${V.doc.pages}`);
    const old = st.querySelector("canvas"); if (old) old.width = old.height = 0;
    st.replaceChildren(cv);
  } catch (e) { if (tok === V.token) st.innerHTML = `<div class="note err">Błąd renderowania strony: ${esc(e.message || e)}</div>`; }
  viewerChrome();
}
function viewerChrome() {
  const it = V.it; if (!it) return;
  const r = it.res;
  $("vName").textContent = it.name;
  const pos = S.view.indexOf(it.id);
  $("vInfo").textContent = `${it.src.name}/${it.relDir}${r && r.pages ? " · " + pagesTxt(r) : ""}${pos >= 0 ? ` · plik ${pos + 1} z ${S.view.length}` : ""}`;
  $("vPage").textContent = V.doc ? `${V.page} / ${V.doc.pages}` : "";
  $("vPrev").disabled = !V.doc || V.page <= 1; $("vNext").disabled = !V.doc || V.page >= V.doc.pages;
  const eff = effectiveCat(it);
  $("vSide").innerHTML = `<h4>Kategoria</h4><div class="v-cats">${S.cats.map(c => `<button class="mi${it.cat === c.key ? " cur" : ""}" data-key="${esc(c.key)}" style="--c:${Text.color(c.color)}"><i></i><span>${esc(c.label)}</span>${c.hotkey ? `<kbd>${c.hotkey}</kbd>` : ""}</button>`).join("")}</div>
    <div class="v-meta">${it.userSet ? `<span class="st ok">✓ ustawione przez Ciebie</span>` : r ? `pewność reguł <b>${Math.round(r.conf * 100)}%</b>${eff && eff !== it.cat ? ` → trafi do „${esc(S.catMap.get(eff).label)}”` : ""}` : "analiza…"}
    ${it.dupOf ? `<div class="note dupn">Duplikat innego pliku</div>` : ""}${r && r.reason ? `<div class="note">${esc(r.reason)}</div>` : ""}
    ${r && r.why && r.why.length ? `<ul class="why">${r.why.slice(0, 4).map(w => `<li class="${w.k === r.type ? "" : "alt"}"><span class="pt">+${w.v % 1 ? w.v.toFixed(1) : w.v}</span><span>${esc(w.t)}</span></li>`).join("")}</ul>` : ""}</div>`;
}
$("vSide").addEventListener("click", e => { const b = e.target.closest("[data-key]"); if (b && V.it) viewerAssign(b.dataset.key); });
function viewerAssign(key, confirm) {
  const id = V.it.id;
  S.sel = id;
  if (confirm) confirmItems([id], { advance: true }); else assign([id], key, { advance: true });
  const next = S.byId.get(S.sel);
  if (next && next.id !== id) viewerLoad(next); else viewerChrome();
}
function viewerStep(d) {
  const i = S.view.indexOf(V.it ? V.it.id : -1);
  const j = Math.max(0, Math.min(S.view.length - 1, (i < 0 ? 0 : i) + d));
  if (S.view[j] == null || S.view[j] === (V.it && V.it.id)) return;
  select(S.view[j], true); viewerLoad(S.byId.get(S.view[j]));
}
function viewerPage(d) { if (!V.doc) return; const p = Math.max(1, Math.min(V.doc.pages, V.page + d)); if (p !== V.page) { V.page = p; viewerRender(); } }
$("vPrev").onclick = () => viewerPage(-1); $("vNext").onclick = () => viewerPage(1); $("vClose").onclick = closeViewer;
$("vUp").onclick = () => viewerStep(-1); $("vDown").onclick = () => viewerStep(1);
let viewerWheelLock = 0;
$("vStage").addEventListener("wheel", e => {
  if (!V.doc || V.doc.kind === "text") return;                         // EPUB/DOCX/TXT: zwykłe przewijanie tekstu
  if (Math.abs(e.deltaY) < 70 || Date.now() < viewerWheelLock) return; // touchpad: jeden gest = najwyżej jedna strona
  e.preventDefault(); viewerWheelLock = Date.now() + 320; viewerPage(e.deltaY > 0 ? 1 : -1);
}, { passive: false });
function viewerKey(e) {
  const k = e.key;
  if (k === "Escape" || k === " ") { e.preventDefault(); closeViewer(); return; }
  if (k === "ArrowRight" || k === "PageDown") { e.preventDefault(); viewerPage(1); return; }
  if (k === "ArrowLeft" || k === "PageUp") { e.preventDefault(); viewerPage(-1); return; }
  if (k === "Home") { e.preventDefault(); if (V.doc) { V.page = 1; viewerRender(); } return; }
  if (k === "End") { e.preventDefault(); if (V.doc) { V.page = V.doc.pages; viewerRender(); } return; }
  if (k === "ArrowDown" || k === "j") { e.preventDefault(); viewerStep(1); return; }
  if (k === "ArrowUp" || k === "k") { e.preventDefault(); viewerStep(-1); return; }
  if (k === "Enter") { e.preventDefault(); if (V.it && V.it.cat) viewerAssign(V.it.cat, true); return; }
  if (k.toLowerCase() === "o" && V.it) { openPdf(V.it); return; }
  if (k.toLowerCase() === "x" && V.it) { toggleCheck(V.it.id, false); return; }
  if (k === "Tab") { trapFocus(e, $("viewer")); return; }
  const c = S.cats.find(c => c.hotkey === k);
  if (c && V.it) { e.preventDefault(); viewerAssign(c.key); }
}

