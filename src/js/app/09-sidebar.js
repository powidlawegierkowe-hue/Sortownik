/* ---------------- Panel boczny: źródła, kategorie ---------------- */
const ICON_FOLDER = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true" style="color:var(--muted)"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`;
function renderSources() {
  $("srcList").innerHTML = S.sources.map(s => `
    <li class="src${s.state === "error" ? " bad" : ""}" data-id="${s.id}">
      <div class="src-top">${ICON_FOLDER}
        <span class="nm" title="${esc(s.name)}">${esc(s.name)}</span>
        <button class="x" data-refresh="${s.id}" title="${s.state === "error" ? "Ponów skanowanie" : "Odśwież: dodaj nowe pliki, usuń zniknięte"}" aria-label="Odśwież folder ${esc(s.name)}"${s.state === "scanning" || s.state === "waiting" || s.needPerm ? " disabled" : ""}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/></svg></button>
        <button class="x rm" data-rm="${s.id}" title="Usuń z listy (pliki zostają na dysku)" aria-label="Usuń folder ${esc(s.name)} z listy">✕</button>
      </div>
      ${s.needPerm ? `<button class="btn sm perm" data-perm="${s.id}">Udziel dostępu, aby wznowić</button>` :
        s.state === "error" ? `<div class="meta err">Błąd: ${esc(s.err)}</div><button class="btn sm perm" data-refresh="${s.id}">Ponów</button>` :
        `<div class="meta"><span data-f="txt"></span><span data-f="pct"></span></div><div class="mini-bar"><i data-f="bar"></i></div>`}
    </li>`).join("");
}
$("srcList").addEventListener("click", async e => {
  const rm = e.target.closest("[data-rm]"), pm = e.target.closest("[data-perm]"), rf = e.target.closest("[data-refresh]");
  if (rm && S.running) { toast("Poczekaj na koniec bieżącej operacji na plikach."); return; }
  if (rm) {
    const s = S.sources.find(x => x.id === rm.dataset.rm); if (!s) return;
    const busy = S.items.some(it => it.src === s && (PENDING.has(it.phase) || it.running));
    if (busy && !(await dialog(`Usunąć „${esc(s.name)}” z listy?`, "Analiza tego folderu jeszcze trwa i zostanie przerwana. Pliki na dysku zostają; wyniki już przeanalizowanych są zapamiętane.", "", "Usuń z listy"))) return;
    removeSource(s);
  }
  if ((rf || rm) && S.running) { toast("Poczekaj na koniec bieżącej operacji na plikach."); return; }
  if (rf) { const s = S.sources.find(x => x.id === rf.dataset.refresh); if (s) scanSource(s, { refresh: S.items.some(it => it.src === s) }); }
  if (pm) {
    const s = S.sources.find(x => x.id === pm.dataset.perm); if (!s) return;
    try { if ((await s.handle.requestPermission({ mode: "read" })) === "granted") scanSource(s); } catch (err) { toast(err.message, "err"); }
  }
});
function renderCats() {
  $("catList").innerHTML = S.cats.map(c => `
    <li class="cat${S.filter.cat === c.key ? " on" : ""}" data-key="${esc(c.key)}" style="--c:${Text.color(c.color)}" role="button" tabindex="0" aria-pressed="${S.filter.cat === c.key}" aria-label="Pokaż tylko: ${esc(c.label)}">
      <span class="dot" aria-hidden="true"></span>
      <span class="lb">${esc(c.label)} ${c.hotkey ? `<kbd class="hk" aria-hidden="true">${c.hotkey}</kbd>` : ""}${c.custom ? `<button class="del" data-ren="${c.key}" title="Zmień nazwę" aria-label="Zmień nazwę kategorii ${esc(c.label)}">✎</button><button class="del" data-del="${c.key}" title="Usuń kategorię" aria-label="Usuń kategorię ${esc(c.label)}">✕</button>` : ""}</span>
      <span class="cnt" data-cnt="${c.key}">0</span>
      <span class="folder"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
        <input value="${esc(c.folder)}" data-folder="${c.key}" title="Nazwa folderu docelowego" aria-label="Folder docelowy dla kategorii ${esc(c.label)}" spellcheck="false"></span>
    </li>`).join("");
}
async function catClick(e) {
  if (e.target.closest("input")) return;
  const del = e.target.closest("[data-del]"), ren = e.target.closest("[data-ren]");
  if (ren) {
    const c = S.catMap.get(ren.dataset.ren);
    const p = dialog("Zmień nazwę kategorii", "Folder docelowy zmienisz w polu pod nazwą.", `<div class="field"><label for="rnName">Nazwa <input type="text" id="rnName" value="${esc(c.label)}" style="width:260px"></label></div>`, "Zapisz");
    if (await p) { const v = $("rnName").value.trim(); if (v) { c.label = v; saveCats(); dirty("sideStruct", "rows", "detail"); } }
    return;
  }
  if (del) {
    const key = del.dataset.del, c = S.catMap.get(key);
    const n = S.items.filter(it => it.cat === key).length;
    if (!(await dialog(`Usunąć kategorię „${esc(c.label)}”?`, n ? `${files(n)} ${pl(n, "jest przypisany", "są przypisane", "jest przypisanych")} do tej kategorii — wrócą do propozycji aplikacji. Ręczne przypisania zostaną usunięte także z pamięci.` : "Żaden plik nie jest do niej przypisany.", "", "Usuń kategorię"))) return;
    S.items.forEach(it => { if (it.cat === key) { it.userSet = false; it.cat = autoCat(it); } });
    await DB.deleteWhere("overrides", v => v === key);
    setCats(S.cats.filter(x => x.key !== key)); saveCats();
    if (S.filter.cat === key) S.filter.cat = null;
    dirty("sideStruct", "viewFull", "detail", "status"); return;
  }
  const li = e.target.closest(".cat"); if (!li) return;
  S.filter.cat = S.filter.cat === li.dataset.key ? null : li.dataset.key;
  S.filter.cats = [];
  grid.scrollTop = 0; dirty("sideStruct", "viewFull"); renderChips();
}
$("catList").addEventListener("click", catClick);
$("catList").addEventListener("change", e => {
  const inp = e.target.closest("[data-folder]"); if (!inp) return;
  const c = S.catMap.get(inp.dataset.folder);
  const { path, warn } = sanitizePath(inp.value);
  if (!path) { inp.value = c.folder; toast("Nazwa folderu nie może być pusta."); return; }
  c.folder = path; inp.value = path; saveCats(); dirty("status");
  if (warn) toast(warn);
  const same = S.cats.filter(x => x !== c && x.folder.toLowerCase() === path.toLowerCase());
  if (same.length) toast(`Uwaga: kategorie „${c.label}” i „${same.map(x => x.label).join("”, „")}” zapiszą pliki do tego samego folderu „${path}”.`, "err");
});
$("catList").addEventListener("keydown", e => {
  if (e.target.matches("input")) { if (e.key === "Enter") e.target.blur(); return; }
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".cat")) { e.preventDefault(); catClick(e); }
});
/* Nazwy folderów bezpieczne w Windows — wspólna implementacja PathRules. */
const sanitizePath = PathRules.sanitize;
function updateCounts() {
  const cnt = {}, bySrc = new Map();
  for (const it of S.items) {
    const e = effectiveCat(it); if (e) cnt[e] = (cnt[e] || 0) + 1;
    let b = bySrc.get(it.src); if (!b) bySrc.set(it.src, b = { n: 0, a: 0, e: 0 });
    b.n++; if (!PENDING.has(it.phase)) b.a++; if (it.phase === "error") b.e++;
  }
  document.querySelectorAll("[data-cnt]").forEach(el => el.textContent = cnt[el.dataset.cnt] || 0);
  for (const s of S.sources) {
    const li = document.querySelector(`.src[data-id="${s.id}"]`); if (!li || s.needPerm || s.state === "error") continue;
    const b = bySrc.get(s) || { n: 0, a: 0, e: 0 };
    const t = li.querySelector("[data-f=txt]"), p = li.querySelector("[data-f=pct]"), bar = li.querySelector("[data-f=bar]");
    if (!t) continue;
    const scanning = s.state === "scanning", waiting = s.state === "waiting";
    t.textContent = waiting ? "czeka na skanowanie…" : scanning ? `szukam… ${files(b.n)}` : files(b.n) + (b.e ? ` · ${b.e} ${pl(b.e, "błąd", "błędy", "błędów")}` : "");
    p.textContent = b.n ? (b.a === b.n && !scanning ? "gotowe" : Math.round(b.a / b.n * 100) + "%") : "";
    bar.style.width = (b.n ? b.a / b.n * 100 : 0) + "%";
    li.classList.toggle("done", !scanning && !waiting && b.n > 0 && b.a === b.n);
  }
  renderChips();
}
function chipDefs() {
  return [["all", "Wszystkie"], ["uncertain", "Niepewne"], ["sure", "Pewne"], ["pending", "W analizie"], ["dups", "Duplikaty"],
    ["done", "Wykonane"], ["error", "Błędy"]];
}
function currentCatFilterLabel() {
  const keys = (S.filter.cats || []).filter(k => S.catMap.has(k));
  if (!keys.length) return "Kategorie ▾";
  if (keys.length === 1) return S.catMap.get(keys[0]).label;
  if (keys.length === S.cats.length) return "Wszystkie kategorie";
  return `Kategorie (${keys.length})`;
}
function renderChips() {
  const c = { all: 0, uncertain: 0, sure: 0, pending: 0, dups: 0, done: 0, error: 0 };
  for (const it of S.items) {
    const eff = effectiveCat(it);
    if (S.filter.cat && eff !== S.filter.cat) continue;
    if (S.filter.cats && S.filter.cats.length && !S.filter.cats.includes(eff)) continue;
    c.all++;
    if (it.phase === "done") c.done++;
    if (it.phase === "error" || it.oErr) c.error++;
    if (PENDING.has(it.phase)) c.pending++;
    if (it.dupOf) c.dups++;
    if (it.phase === "ready") isUncertain(it) ? c.uncertain++ : c.sure++;
  }
  const aerr = S.items.filter(it => it.phase === "error").length;
  const extraOn = !!(S.filter.cats && S.filter.cats.length);
  $("statusChips").innerHTML = chipDefs().filter(([k]) => k === "all" || k === S.filter.status || c[k] > 0).map(([k, l]) =>
    `<button class="chip${S.filter.status === k ? " on" : ""}${k === "error" ? " bad" : ""}" data-st="${k}" aria-pressed="${S.filter.status === k}">${l} <b>${c[k].toLocaleString("pl-PL")}</b></button>`).join("")
    + `<button class="chip altfilt${extraOn ? " on" : ""}" data-othercats="1" aria-pressed="${extraOn}" title="Wybierz, które kategorie mają być właśnie widoczne">${esc(currentCatFilterLabel())}${extraOn ? ` <b>${S.filter.cats.length}</b>` : ""}</button>`
    + (S.filter.status === "error" && aerr ? `<button class="chip" data-retry="1" title="Przeanalizuj ponownie pliki z błędem analizy">↻ Ponów analizę (${aerr})</button>` : "");
}
function openOtherCatsMenu(anchor) {
  menuReturn = menuReturn || document.activeElement;
  menu.setAttribute("aria-label", "Wybierz kategorie do pokazania");
  menu.className = "popover filter-pop";
  const sel = new Set((S.filter.cats || []).filter(k => S.catMap.has(k)));
  menu.innerHTML = `<div class="subh">Pokaż teraz tylko wybrane kategorie</div><div class="acts"><button class="btn sm" data-fsel="all">Wszystkie</button><button class="btn sm" data-fsel="none">Wyczyść</button></div>` +
    S.cats.map(c => `<label class="chk" style="--c:${Text.color(c.color)}"><input type="checkbox" data-fcat="${esc(c.key)}"${sel.has(c.key) ? " checked" : ""}><i></i><span>${esc(c.label)}</span></label>`).join("");
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  const mw = Math.min(320, innerWidth - 16);
  menu.style.width = mw + "px";
  menu.style.left = Math.min(Math.max(8, r.left), innerWidth - mw - 8) + "px";
  menu.style.top = (r.bottom + 8) + "px";
  const apply = () => {
    S.filter.cat = null;
    S.filter.cats = [...menu.querySelectorAll("[data-fcat]:checked")].map(x => x.dataset.fcat);
    grid.scrollTop = 0;
    renderChips();
    dirty("sideStruct", "viewFull", "status");
  };
  menu.onclick = e => {
    const act = e.target.closest("[data-fsel]");
    if (act) {
      const on = act.dataset.fsel === "all";
      menu.querySelectorAll("[data-fcat]").forEach(x => x.checked = on);
      apply();
      return;
    }
  };
  menu.onchange = e => { if (e.target.closest("[data-fcat]")) apply(); };
  const first = menu.querySelector("[data-fcat]"); if (first) first.focus();
}
$("statusChips").addEventListener("click", e => {
  if (e.target.closest("[data-retry]")) { retryErrors(); return; }
  if (e.target.closest("[data-othercats]")) { openOtherCatsMenu(e.target.closest("[data-othercats]")); return; }
  const b = e.target.closest("[data-st]"); if (!b) return;
  S.filter.status = b.dataset.st; grid.scrollTop = 0; renderChips(); dirty("viewFull");
});

