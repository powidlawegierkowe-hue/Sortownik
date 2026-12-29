/* ---------------- Zaznaczenie, nawigacja ---------------- */
let thumbTimer = 0;
function select(id, scroll) {
  S.sel = id; if (!S.checked.size) S.anchor = id;
  $("app").classList.remove("no-detail");
  const it = S.byId.get(id);
  if (it && (it.phase === "queued" || it.phase === "refining")) pool.promote(j => j.it === it);
  clearTimeout(thumbTimer);
  if (it && !S.thumbs.has(id)) thumbTimer = setTimeout(() => requestThumb(it), 180);
  if (scroll) scrollToId(id);
  dirty("rows", "detail"); flushNow();
}
function scrollToId(id) {
  const i = S.view.indexOf(id); if (i < 0) return;
  const top = i * ROW, h = grid.clientHeight;
  if (top < grid.scrollTop) grid.scrollTop = top;
  else if (top + ROW > grid.scrollTop + h) grid.scrollTop = top + ROW - h;
}
function move(delta) {
  if (!S.view.length) return;
  let i = S.sel != null ? S.view.indexOf(S.sel) : -1;
  i = i < 0 ? 0 : Math.max(0, Math.min(S.view.length - 1, i + delta));
  select(S.view[i], true);
}
function requestThumb(it) {
  if (S.thumbs.has(it.id) || it.thumbPending || it.removed) return;
  it.thumbPending = true;
  pool.push({ it: null, exclusive: exclusiveFor(it.name), run: async w => {
    if (S.sel !== it.id || it.removed) { it.thumbPending = false; return; }      // użytkownik już przeszedł dalej
    try { const f = await it.handle.getFile(); S.thumbs.set(it.id, await Engine.thumbnail(f, w, 300, it.res && it.res.meta && (it.res.meta.pdfTitle || it.res.meta.titleGuess))); }
    catch (e) { S.thumbs.set(it.id, "err"); }
    it.thumbPending = false;
    if (S.thumbs.size > 80) S.thumbs.delete(S.thumbs.keys().next().value);
    if (S.sel === it.id) dirty("detail");
  }, onError: () => { it.thumbPending = false; } }, "urgent");
}
async function openPdf(it) {
  if (!it) return;
  const k = Formats.kindOf(it.name) || "pdf";
  if (k !== "pdf") {
    // inne formaty: pobranie pod własną nazwą (otworzy je domyślny program); HTML nigdy nie jest uruchamiany w przeglądarce
    try {
      const f = await it.handle.getFile();
      const url = URL.createObjectURL(new Blob([f], { type: "application/octet-stream" }));
      const a = document.createElement("a"); a.href = url; a.download = it.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      toast(`Pobrano kopię „${it.name}” — otwórz ją z paska pobierania przeglądarki.`);
    } catch (e) { toast("Nie można otworzyć pliku: " + e.message, "err"); }
    return;
  }
  const w = window.open("", "_blank");               // okno otwierane od razu, w geście użytkownika (odporne na blokadę)
  if (w) try { w.opener = null; } catch (e) {}
  try {
    const f = await it.handle.getFile(); const url = URL.createObjectURL(new Blob([f], { type: "application/pdf" }));
    if (w && !w.closed) w.location.href = url;
    else { const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove(); }
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) { if (w) w.close(); toast("Nie można otworzyć pliku: " + e.message, "err"); }
}

/* ---------------- Przypisywanie kategorii + statystyka trafności ---------------- */
function recordFeedback(it, finalCat, source = "manual") {
  if (!it.res || !it.okey || it.dupOf) return;
  DB.put("feedback", it.okey, { pred: it.res.category, final: finalCat, conf: +it.res.conf.toFixed(3), type: it.res.type, pages: it.res.pages, source, t: Date.now() });
  if (source !== "bulk") scheduleAutoThreshold();          // nowa decyzja może zmienić proponowany próg
}
function assign(ids, key, { advance } = {}) {
  const before = S.sel != null ? S.view.indexOf(S.sel) : -1;
  const feedbackSource = ids.length > 1 ? "bulk" : "manual";
  for (const id of ids) {
    const it = S.byId.get(id); if (!it || it.phase === "done" || it.phase === "busy") continue;
    it.cat = key; it.userSet = true; it.oErr = null;
    if (it.okey) DB.put("overrides", it.okey, key);
    recordFeedback(it, key, feedbackSource);
  }
  afterAssign(before, advance);
}
function confirmItems(ids, { advance, report } = {}) {
  const before = S.sel != null ? S.view.indexOf(S.sel) : -1;
  const feedbackSource = ids.length > 1 ? "bulk" : "manual";
  let ok = 0, noRes = 0, other = 0;
  for (const id of ids) {
    const it = S.byId.get(id);
    if (!it || it.phase === "done" || it.phase === "busy") { other++; continue; }
    if (!it.cat || (!it.res && it.phase !== "error")) { noRes++; continue; }
    it.userSet = true; it.oErr = null; if (it.okey) DB.put("overrides", it.okey, it.cat);
    recordFeedback(it, it.cat, feedbackSource); ok++;
  }
  afterAssign(before, advance);
  if (report) toast(`Zatwierdzono ${files(ok)}${noRes ? `; pominięto ${noRes} bez wyniku analizy` : ""}${other ? `; pominięto ${other} już wykonanych` : ""}.`);
}
function afterAssign(before, advance) {
  rebuildView(false);
  if (S.sel != null) {
    let i = S.view.indexOf(S.sel);
    if (i < 0) i = Math.min(before, S.view.length - 1);
    else if (advance) i = Math.min(i + 1, S.view.length - 1);
    if (i >= 0 && S.view[i] != null) select(S.view[i], true);
  }
  dirty("rows", "side", "status", "detail"); flushNow();
}

/* ---------------- Menu kategorii ---------------- */
const menu = $("menu");
let menuReturn = null;
function openCatMenu(anchor, ids) {
  if (!ids.length) return;
  menuReturn = menuReturn || document.activeElement;
  menu.setAttribute("aria-label", "Wybierz kategorię");
  const one = ids.length === 1 ? S.byId.get(ids[0]) : null;
  menu.innerHTML = (ids.length > 1 ? `<div class="sub" style="padding:5px 9px">Dla ${files(ids.length)}</div>` : "") +
    S.cats.map(c => `<button class="mi${one && one.cat === c.key ? " cur" : ""}" role="menuitem" data-key="${esc(c.key)}" style="--c:${Text.color(c.color)}"><i></i><span>${esc(c.label)}</span>${c.hotkey ? `<kbd>${c.hotkey}</kbd>` : ""}</button>`).join("");
  menu.hidden = false;
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor, mh = menu.offsetHeight, mw = menu.offsetWidth;
  menu.style.left = Math.min(r.left, innerWidth - mw - 8) + "px";
  menu.style.top = (r.bottom + mh + 8 > innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4) + "px";
  menu.onclick = e => { const b = e.target.closest(".mi"); if (!b) return; closeMenu(); assign(ids, b.dataset.key); };
  (menu.querySelector(".mi.cur") || menu.querySelector(".mi")).focus();
}
function closeMenu() { menu.hidden = true; menu.className = "popover"; menu.onclick = menu.onchange = null; if (menuReturn && menuReturn.focus) menuReturn.focus({ preventScroll: true }); menuReturn = null; }
menu.addEventListener("keydown", e => {
  const items = [...menu.querySelectorAll(".mi:not([disabled])")], i = items.indexOf(document.activeElement);
  if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); }
  else if (e.key === "Tab") { e.preventDefault(); }
  else if (menu.querySelector("[data-mact]")) { /* menu działań: bez skrótów kategorii */ }
  else { const c = S.cats.find(c => c.hotkey === e.key); if (c) { e.preventDefault(); e.stopPropagation(); menu.querySelector(`[data-key="${CSS.escape(c.key)}"]`).click(); } }
});
document.addEventListener("mousedown", e => { if (!menu.hidden && !menu.contains(e.target) && !e.target.closest("[data-act=cat],#bulkCat,[data-othercats]")) closeMenu(); });

