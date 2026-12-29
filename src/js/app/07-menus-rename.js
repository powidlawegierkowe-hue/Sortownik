/* ---------------- Menu pod prawym przyciskiem myszy (także klawisz menu / Shift+F10) ---------------- */
rowsEl.addEventListener("contextmenu", e => {
  const row = e.target.closest(".row"); if (!row) return;
  e.preventDefault();
  const id = +row.dataset.id;
  if (!S.checked.has(id)) select(id);                  // prawy klik na niezaznaczonym pliku działa na ten plik
  openRowMenu({ left: e.clientX, top: e.clientY, bottom: e.clientY, right: e.clientX }, id);
});
const canEdit = it => it && !it.removed && it.phase !== "done" && it.phase !== "busy";
function openRowMenu(at, id) {
  const ids = targetsFor(id).filter(x => S.byId.has(x)); if (!ids.length) return;
  const its = ids.map(x => S.byId.get(x)), one = its.length === 1 ? its[0] : null, editable = its.filter(canEdit);
  const withProp = editable.filter(it => { const p = nameProp(it); return p && targetName(it) !== p.name + stemExt(it.name)[1]; });
  const renamed = editable.filter(it => targetName(it) !== it.name);
  const userNamed = editable.filter(it => it.nameUser != null);
  const ext = one ? stemExt(one.name)[1] : "";
  const item = (act, label, key, enabled = true, extra = "") => `<button class="mi" role="menuitem" data-mact="${act}"${enabled ? "" : " disabled"}${extra}><span>${label}</span>${key ? `<kbd>${key}</kbd>` : ""}</button>`;
  const sep = `<div class="msep" role="separator"></div>`;
  const n = x => x.length > 1 ? ` (${x.length})` : "";
  let h = `<div class="mhead">${one ? esc(one.name) : `Dla ${files(its.length)}`}</div>`;
  if (one) h += item("rename", "Zmień nazwę…", "F2", canEdit(one));
  if (renamed.length) h += item("orig", "Zachowaj oryginalną nazwę" + (one ? "" : "" + n(renamed)), "");
  if (one) h += item("renameNow", "Zmień nazwę teraz", "", canEdit(one), ` title="Od razu zmienia nazwę pliku w jego obecnym folderze"`);
  if (one) { const p = nameProp(one); if (p && canEdit(one) && targetName(one) !== p.name + ext) h += item("prop", `Nadaj proponowaną: <em>${esc(p.name + ext)}</em>`, ""); }
  else if (withProp.length) h += item("prop", "Nadaj proponowane nazwy" + n(withProp), "");
  if (userNamed.length) h += item("auto", "Nazwa automatyczna (wg ustawień)" + (one ? "" : n(userNamed)), "");
  if (its.some(it => it.dupOf || S.items.some(x => x.dupOf === it.id))) h += sep + item("dups", "Rozstrzygnij duplikaty…", "");
  h += sep + item("cat", "Zmień kategorię…", "", editable.length > 0) + item("confirm", "Zatwierdź propozycję" + (one ? "" : n(editable)), "Enter", editable.some(it => it.res && !it.userSet));
  h += sep;
  if (one) h += item("view", "Podgląd", "Spacja") + item("open", (Formats.kindOf(one.name) || "pdf") === "pdf" ? "Otwórz w nowej karcie" : "Pobierz kopię do otwarcia", "O")
    + item("copyloc", "Kopiuj lokalizację pliku", "", true, ` title="Kopiuje ścieżkę względną od folderu źródłowego"`);
  h += item("quickmove", `Przenieś do: ${esc(S.quick ? S.quick.name : "wybierz folder…")}` + (one ? "" : n(editable)), "", editable.length > 0, ` title="Natychmiastowe przeniesienie poza zwykłe kategorie Sortownika"`);
  if (one && one.res && Naming.canLookup(one.res, one.name) && canEdit(one) && one.netState !== "pending") h += item("net", "Szukaj danych w internecie", "");
  const ocrable = editable.filter(it => it.res && Engine.needsOcr(it.res) && it.ocrState !== "queued" && it.ocrState !== "running");
  if (ocrable.length) h += item("ocr", "Rozpoznaj tekst (OCR)" + n(ocrable), "");
  const again = editable.filter(it => !it.running && !PENDING.has(it.phase));
  if (again.length) h += item("again", "Analizuj ponownie" + n(again), "");
  h += sep + item("check", ids.every(x => S.checked.has(x)) && S.checked.size ? "Odznacz" : "Zaznacz", "X");
  h += sep + item("delete", "Usuń z dysku…" + (one ? "" : n(editable)), "", editable.length > 0, ` title="Trwale usuwa plik z folderu źródłowego"`);
  menuReturn = document.activeElement;
  menu.setAttribute("aria-label", "Działania na pliku");
  menu.innerHTML = h; menu.hidden = false;
  const mh = menu.offsetHeight, mw = menu.offsetWidth;
  menu.style.left = Math.max(8, Math.min(at.left, innerWidth - mw - 8)) + "px";
  menu.style.top = Math.max(8, Math.min(at.top, innerHeight - mh - 8)) + "px";
  menu.onclick = async e => {
    const b = e.target.closest("[data-mact]"); if (!b || b.disabled) return;
    const a = b.dataset.mact; closeMenu();
    if (a === "rename") return renameDialog(one);
    if (a === "renameNow") return renameDialog(one, true);
    if (a === "dups") return dupDialog();
    if (a === "prop") { for (const it of (one ? [one] : withProp)) { const p = nameProp(it); if (p) setUserName(it, p.name); } return; }
    if (a === "orig") { renamed.forEach(it => setUserName(it, "")); return; }
    if (a === "auto") { userNamed.forEach(it => setUserName(it, null)); return; }
    if (a === "cat") return openCatMenu(at, editable.map(it => it.id));
    if (a === "confirm") return confirmItems(editable.map(it => it.id), { report: editable.length > 1 });
    if (a === "view") { select(one.id); return openViewer(); }
    if (a === "open") return openPdf(one);
    if (a === "copyloc") return copyFileLocation(one);
    if (a === "quickmove") return quickMoveItems(editable);
    if (a === "delete") return deleteItemsFromDisk(editable);
    if (a === "net") return requestLookup(one, true);
    if (a === "ocr") { if (!S.settings.ocr && !(await enableOcr())) return; ocrable.forEach(it => { it.ocrState = null; requestOcr(it, true); }); return; }
    if (a === "again") { again.forEach(retryItem); return; }
    if (a === "check") { const all = ids.every(x => S.checked.has(x)) && S.checked.size; ids.forEach(x => all ? S.checked.delete(x) : S.checked.add(x)); dirty("rows", "status"); }
  };
  (menu.querySelector(".mi:not([disabled])") || menu.querySelector(".mi")).focus();
}
function fileLocationText(it) {
  if (!it) return "";
  const root = String(it.src && it.src.name || "").replace(/[\\/]+$/g, "");
  const rel = String(it.relPath || it.name || "").replace(/\\/g, "/").replace(/^\/+/, "");
  return [root, rel].filter(Boolean).join("/").replace(/\//g, "\\");
}
async function copyText(text) {
  if (!text) return false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch (e) {}
  const ta = document.createElement("textarea");
  ta.value = text; ta.setAttribute("readonly", "");
  ta.style.position = "fixed"; ta.style.left = "-9999px"; ta.style.top = "0";
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, ta.value.length);
  let ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
  ta.remove(); return ok;
}
async function copyFileLocation(it) {
  const path = fileLocationText(it);
  if (!path) return toast("Nie udało się ustalić lokalizacji pliku.", "err");
  const ok = await copyText(path);
  if (ok) toast(`Skopiowano: ${path}`);
  else toast(`Nie udało się skopiować automatycznie. Lokalizacja: ${path}`, "err");
}

async function setQuickFolder(handle, { refresh = true } = {}) {
  if (!handle) return false;
  // Folder szybkiego przenoszenia może leżeć wewnątrz źródła (będzie pomijany podczas skanowania),
  // ale nie może być samym źródłem ani folderem nadrzędnym źródła.
  for (const s of S.sources) {
    try {
      if (await handle.isSameEntry(s.handle) || (await handle.resolve(s.handle)) !== null) {
        toast(`Folder „${handle.name}” nie może być folderem źródłowym ani jego folderem nadrzędnym.`, "err");
        return false;
      }
    } catch (e) {}
  }
  S.quick = { handle, name: handle.name };
  await DB.put("kv", "quickDest", handle);
  if (refresh) {
    for (const s of S.sources) if (s.state !== "scanning" && s.state !== "waiting") scanSource(s, { refresh: true });
  }
  return true;
}
async function ensureQuickFolder() {
  if (!S.quick) {
    const h = await pickDir("readwrite", "sortownik-quick");
    if (!h || !(await setQuickFolder(h))) return null;
  }
  if (!(await verifyPerm(S.quick.handle, "readwrite"))) {
    toast(`Brak zgody na zapis w folderze „${S.quick.name}”. Zmień folder w Ustawieniach albo nadaj mu ponownie uprawnienia.`, "err");
    return null;
  }
  return S.quick.handle;
}
async function quickMoveItems(items) {
  items = (items || []).filter(canEdit);
  if (!items.length) return;
  if (S.running) return toast("Poczekaj na koniec bieżącej operacji na plikach.", "err");
  const dest = await ensureQuickFolder(); if (!dest) return;
  const bySrc = new Map(); for (const it of items) bySrc.set(it.src, true);
  for (const src of bySrc.keys()) if (!(await verifyPerm(src.handle, "readwrite"))) return toast(`Brak zgody na zmiany w folderze „${src.name}”.`, "err");
  return withOpsLock(async () => {
    const moved = [], errors = [];
    if (V.open && V.it && items.some(it => V.it.id === it.id)) closeViewer();
    for (const it of items) {
      try {
        let sameDir = false; try { sameDir = await it.parent.isSameEntry(dest); } catch (e) {}
        if (sameDir) throw new Error("plik już znajduje się w wybranym folderze");
        const file = await it.handle.getFile();
        if (it.mtime != null && (file.size !== it.size || file.lastModified !== it.mtime)) throw new Error("plik zmienił się od analizy — odśwież folder");
        const rn = await resolveName(dest, it, file, it.name);
        if (rn.skip) {
          // W celu leży identyczny plik, ale przed usunięciem ponownie sprawdzamy, czy źródło nie zmieniło się od odczytu.
          const now = await it.handle.getFile();
          if (now.size !== file.size || now.lastModified !== file.lastModified) throw new Error("oryginał zmienił się w trakcie operacji — nie został usunięty");
          await it.parent.removeEntry(it.name);
        } else {
          const c = await copyVerified(file, dest, rn.name, { full: true });
          try {
            const now = await it.handle.getFile();
            if (now.size !== file.size || now.lastModified !== file.lastModified) throw new Error("oryginał zmienił się w trakcie operacji");
            await it.parent.removeEntry(it.name);
          }
          catch (e) { try { await dest.removeEntry(c.name); } catch (x) {} throw new Error(`nie udało się usunąć oryginału (${e.message}) — kopia docelowa usunięta`); }
        }
        moved.push(it);
        S.thumbs.delete(it.id);
      } catch (e) { errors.push(`${it.name}: ${e.message}`); }
      await new Promise(r => setTimeout(r, 0));
    }
    if (moved.length) removeItems(new Set(moved));
    if (errors.length) { console.warn("Sortownik: szybkie przenoszenie", errors); toast(`Przeniesiono ${moved.length}; nie udało się: ${errors.length}.`, "err"); }
    else toast(`Przeniesiono ${files(moved.length)} do „${S.quick.name}”.`);
    return errors.length === 0;
  });
}
async function deleteItemsFromDisk(items) {
  items = (items || []).filter(canEdit);
  if (!items.length) return;
  if (S.running) return toast("Poczekaj na koniec bieżącej operacji na plikach.", "err");
  const names = items.slice(0, 8).map(it => `<li>${esc(fileLocationText(it))}</li>`).join("") + (items.length > 8 ? `<li>…i ${items.length - 8} więcej</li>` : "");
  const ok = await dialog("Usunąć z dysku?", items.length === 1 ? "Ta operacja jest trwała i nie będzie dostępna w funkcji Cofnij." : `Trwale usuniesz ${files(items.length)}. Tej operacji nie można cofnąć w Sortowniku.`, `<ul style="margin:6px 0 0 18px">${names}</ul>`,
    [{ label: "Anuluj", value: false, focus: true }, { label: items.length === 1 ? "Usuń plik" : `Usuń ${items.length} plików`, value: true, danger: true }]);
  if (!ok) return false;
  const bySrc = new Map(); for (const it of items) bySrc.set(it.src, true);
  for (const src of bySrc.keys()) if (!(await verifyPerm(src.handle, "readwrite"))) return toast(`Brak zgody na usuwanie w folderze „${src.name}”.`, "err");
  return withOpsLock(async () => {
    const deleted = [], errors = [];
    if (V.open && V.it && items.some(it => V.it.id === it.id)) closeViewer();
    for (const it of items) {
      try {
        const file = await it.handle.getFile();
        if (it.mtime != null && (file.size !== it.size || file.lastModified !== it.mtime)) throw new Error("plik zmienił się od analizy — odśwież folder");
        await it.parent.removeEntry(it.name);
        deleted.push(it);
        S.thumbs.delete(it.id);
      } catch (e) { errors.push(`${it.name}: ${e.message}`); }
      await new Promise(r => setTimeout(r, 0));
    }
    if (deleted.length) removeItems(new Set(deleted));
    if (errors.length) { console.warn("Sortownik: usuwanie", errors); toast(`Usunięto ${deleted.length}; nie udało się: ${errors.length}.`, "err"); }
    else toast(`Usunięto z dysku ${files(deleted.length)}.`);
    return errors.length === 0;
  });
}
function canOcrName(it) {
  const k = Formats.kindOf(it && it.name) || "pdf";
  return !!(it && it.res && (k === "pdf" || k === "djvu") && it.res.pages >= 1);
}
function ocrLineText(line) {
  return (line && line.words || []).map(w => w.t).join(" ").replace(/\s+/g, " ").trim();
}
function ocrNormLine(s) {
  return String(s || "").replace(/[|]+/g, "I").replace(/\s+/g, " ").trim();
}
function likelyPersonName(s) {
  s = ocrNormLine(s);
  // Najpierw wspólna logika silnika — dzięki temu OCR nie ma osobnej, rozjeżdżającej się listy stopni i afiliacji.
  const cleaned = Engine.cleanAuthor ? Engine.cleanAuthor(s) : s;
  if (!cleaned || cleaned.length < 4 || cleaned.length > 100 || /[!?]/.test(cleaned) || /@/.test(cleaned) || /\d{4}-\d{4}-\d{4}-\d{3}[\dX]/i.test(cleaned)) return 0;
  if (Engine.isPerson && Engine.isPerson(cleaned)) return .98;
  const inst = /(?<!\p{L})(?:uniwersytet\p{L}*|university|akademi\p{L}*|academy|wydział\p{L}*|wydzial\p{L}*|faculty|politechnik\p{L}*|instytut\p{L}*|institute|department|katedr\p{L}*|laborator\p{L}*|laboratory|school of)(?!\p{L})/iu;
  const addr = /(?<!\p{L})(?:katowice|warszawa|warsaw|krak[oó]w|pozna[nń]|wroc[łl]aw|gda[nń]sk|łódź|lodz|polska|poland|usa)(?!\p{L})/iu;
  if (inst.test(cleaned) || addr.test(cleaned)) return 0;
  const people = cleaned.split(/\s*(?:;|&|\band\b|\boraz\b)\s*/i).filter(Boolean);
  if (!people.length || people.length > 4) return 0;
  let total = 0;
  for (const person of people) {
    const toks = person.replace(/,$/, "").split(/\s+/).filter(Boolean);
    if (toks.length < 2 || toks.length > 5) return 0;
    let proper = 0, letters = 0;
    for (const t0 of toks) {
      const t = t0.replace(/^[^\p{L}]+|[^\p{L}.'’-]+$/gu, "");
      if (!t) continue;
      letters++;
      if (/^\p{Lu}[\p{Ll}\p{M}'’-]{1,}$/u.test(t) || /^\p{Lu}\.$/u.test(t)) proper++;
    }
    if (letters < 2 || proper < Math.max(2, letters - 1)) return 0;
    total += .55 + proper * .12 - Math.max(0, toks.length - 3) * .05;
  }
  return Math.min(.92, total / people.length);
}
function ocrCropTop(canvas) {
  const frac = .42, srcH = Math.max(1, Math.round(canvas.height * frac));
  const scale = Math.max(1.35, Math.min(1.9, 2600 / Math.max(1, canvas.width)));
  const cv = document.createElement("canvas");
  cv.width = Math.round(canvas.width * scale); cv.height = Math.round(srcH * scale);
  const ctx = cv.getContext("2d", { alpha: false });
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(canvas, 0, 0, canvas.width, srcH, 0, 0, cv.width, cv.height);
  return cv;
}
// Kotwice nagłówka i szum (DOI, ISSN, e-mail, ORCID…) — te same reguły co w silniku dla warstwy tekstowej PDF.
function ocrHeaderCut(lines, max = 20) {
  const idx = lines.findIndex(x => Engine.isHeaderLandmark(ocrNormLine(typeof x === "string" ? x : x.text)));
  return idx >= 0 ? lines.slice(0, idx) : lines.slice(0, max);
}
const ocrNoiseLine = s => Engine.headerNoise(ocrNormLine(s));
function mergeOcrTitleLines(lines) {
  const out = [];
  for (const raw of lines.slice(0, 4)) {
    const s = ocrNormLine(raw);
    if (!s || ocrNoiseLine(s) || likelyPersonName(s) >= .65) break;
    if (out.length && /[.!?]$/.test(out[out.length - 1]) && out[out.length - 1].length > 24) break;
    if (out.length && /-$/.test(out[out.length - 1]) && /^\p{Ll}/u.test(s)) out[out.length - 1] = out[out.length - 1].slice(0, -1) + s;
    else out.push(s);
  }
  let t = out.join(" ").replace(/\s+/g, " ").trim();
  const letters = t.replace(/[^\p{L}]/gu, "");
  if (letters.length > 8 && letters === letters.toUpperCase()) t = t.toLocaleLowerCase("pl").replace(/(^|[.!?]\s+)(\p{L})/gu, (m,a,b)=>a+b.toLocaleUpperCase("pl"));
  return t;
}
function ocrNameCandidates(pages) {
  const rows = [], seen = new Set();
  const add = row => {
    row.text = ocrNormLine(row.text);
    if (!row.text || row.text.length < 2 || row.text.length > 220 || ocrNoiseLine(row.text)) return;
    const k = row.text.toLocaleLowerCase("pl").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!k || seen.has(k)) return;
    seen.add(k); rows.push(row);
  };
  for (const pg of pages) {
    const H = pg.H || 1;
    const layout = [];
    for (let i = 0; i < (pg.o.lines || []).length; i++) { const l = pg.o.lines[i], txt = ocrLineText(l); if (txt) layout.push({ l, i, text: txt }); }
    for (const x of ocrHeaderCut(layout, pg.p === 1 ? 22 : 16)) {
      const l = x.l, txt = x.text, h = Math.max(1, (l.y1 || 0) - (l.y0 || 0)), y = Math.max(0, Math.min(1, (l.y0 || 0) / H));
      const words = (l.words || []).length, person = likelyPersonName(txt);
      let rank = h * 2.35 + Math.max(0, .72 - y) * 44 + Math.min(10, words) * 1.25 + Math.max(0, (l.conf || 0) - 40) * .09;
      if (txt.length > 150) rank -= 20;
      if (pg.p === 1 && y < .34 && person) rank += 50 * person;
      add({ page: pg.p, index: x.i, text: txt, conf: Math.round(l.conf || 0), h, y, rank, person, source: "layout" });
    }
    const raw = ocrHeaderCut((pg.o.rawLines || []).map(ocrNormLine).filter(Boolean), pg.p === 1 ? 20 : 12);
    raw.forEach((txt, i) => { const person = likelyPersonName(txt); add({ page: pg.p, index: 1000+i, text: txt, conf: Math.round(pg.o.conf || 0), h: 0, y: Math.min(.9, i/Math.max(20,raw.length)), rank: (pg.p===1?86:50)-i*2.2+person*42, person, source:"raw", early:i<9 }); });
    if (pg.p === 1 && pg.topO) {
      const topRaw = ocrHeaderCut((pg.topO.rawLines || []).map(ocrNormLine).filter(Boolean), 20);
      topRaw.forEach((txt,i)=>{ const person=likelyPersonName(txt); add({page:1,index:2000+i,text:txt,conf:Math.round(pg.topO.conf||0),h:0,y:Math.min(.41,i/Math.max(22,topRaw.length)),rank:100-i*1.8+person*54,person,source:"top",early:true}); });
    }
  }
  const mandatory = rows.filter(x => x.page === 1 && (x.early || x.person >= .65)).slice(0,12);
  const best = rows.slice().sort((a,b)=>b.rank-a.rank).slice(0,20);
  const keep = new Set([...mandatory,...best].map(x=>`${x.page}:${x.index}:${x.source}`));
  return rows.filter(x=>keep.has(`${x.page}:${x.index}:${x.source}`)).sort((a,b)=>a.page-b.page||b.person-a.person||b.rank-a.rank).slice(0,20);
}
function preselectOcrRoles(candidates, autoTitle, autoAuthor) {
  const sim = (a, b) => a && b ? Naming.similar(a, b) : 0;
  if (!autoTitle) {
    const top = candidates.filter(c => c.page === 1 && c.person < .65).sort((a,b)=>b.rank-a.rank).slice(0,5).map(c=>c.text);
    autoTitle = mergeOcrTitleLines(top);
  }
  let bestT = -1, bestTS = 0, bestA = -1, bestAS = 0;
  candidates.forEach((c, i) => {
    let st = Math.max(sim(c.text, autoTitle), autoTitle && autoTitle.toLowerCase().includes(c.text.toLowerCase()) ? .92 : 0);
    let sa = Math.max(sim(c.text, autoAuthor), autoAuthor && autoAuthor.toLowerCase().includes(c.text.toLowerCase()) ? .92 : 0);
    // Niezależna heurystyka nazwiska/imienia. Nie wymaga, żeby guessTitleAuthor() zadziałał.
    sa = Math.max(sa, c.person || 0);
    // Gdy automatyczny tytuł zawiódł, preferuj duży/wysoko położony tekst, ale nie linię wyglądającą jak osoba.
    if (!autoTitle && !(c.person >= .65) && c.text.split(/\s+/).length >= 3) st = Math.max(st, Math.min(.88, .45 + c.rank / 220));
    if (st > bestTS) { bestTS = st; bestT = i; }
    if (sa > bestAS) { bestAS = sa; bestA = i; }
  });
  return candidates.map((c, i) => {
    let role = "", guess = "";
    if (i === bestA && bestAS >= .66) { role = "author"; guess = "prawdopodobnie autor"; }
    else if (i === bestT && bestTS >= .45) { role = "title"; guess = "prawdopodobnie tytuł"; }
    else if (c.person >= .72) guess = "możliwy autor";
    return { ...c, role, guess };
  });
}
async function ocrNameEvidence(it) {
  if (!canOcrName(it)) throw new Error("OCR tytułu i autora jest dostępny dla PDF i DJVU.");
  await ocrTimeLimit(Ocr.init(), 240000, "pobieranie silnika OCR trwa zbyt długo — sprawdź połączenie z internetem");
  const file = await it.handle.getFile();
  if (file.size !== it.size || file.lastModified !== it.mtime) throw new Error("plik zmienił się od analizy — odśwież folder");
  const pageList = it.res.pages > 1 ? [1, 2] : [1];
  const imgs = await renderPagesForOcr(it, file, pageList, "przygotowanie pierwszych stron do OCR trwa zbyt długo");
  const pages = [];
  try {
    for (const { p, cv } of imgs) {
      const o = await ocrTimeLimit(Ocr.recognize(cv, { psm: 3, lang: it.res.langCode === "pl" ? "pol" : undefined }), 120000, `rozpoznawanie strony ${p} trwa zbyt długo`);
      let topO = null;
      if (p === 1) {
        const top = ocrCropTop(cv);
        try { topO = await ocrTimeLimit(Ocr.recognize(top, { psm: 11, lang: it.res.langCode === "pl" ? "pol" : undefined }), 120000, "dodatkowe rozpoznawanie górnej części pierwszej strony trwa zbyt długo"); }
        finally { top.width = top.height = 0; }
      }
      const ta = Engine.titleAuthorFromOcr(o, cv.height);
      pages.push({ p, o, topO, W: cv.width, H: cv.height, ta });
      cv.width = cv.height = 0;
    }
  } finally {
    for (const x of imgs) if (x.cv && (x.cv.width || x.cv.height)) x.cv.width = x.cv.height = 0;
  }
  if (!pages.length) throw new Error("Nie udało się przygotować strony do OCR.");
  const auto = pages.map(x => x.ta).find(x => x && x.title) || pages[0].ta || { title: "", author: "", conf: 0 };
  const candidates = preselectOcrRoles(ocrNameCandidates(pages), auto.title || "", auto.author || "");
  if (!candidates.length) throw new Error("OCR nie odczytał czytelnych linii tekstu z pierwszych dwóch stron.");
  const conf = Math.round(pages.reduce((s, x) => s + (x.o.conf || 0), 0) / pages.length);
  return { pages, candidates, autoTitle: auto.title || "", autoAuthor: auto.author || "", conf };
}
function saveOcrNameEvidence(it, title, author, conf) {
  it.res.meta = it.res.meta || {};
  it.res.meta.ocrTitleGuess = title || "";
  it.res.meta.ocrAuthorGuess = author || "";
  it.res.meta.ocrNameConf = conf || 0;
  it._npKey = null;
  if (it.ckey) { const { raw, ...rest } = it.res; DB.put("cache", it.ckey, { ...rest, _cacheT: Date.now(), _cacheUsed: Date.now() }); }
  touched(it); dirty("detail", "status");
}
// Narzędzie „Aa” jak w Wordzie — działa wyłącznie na zaznaczonym fragmencie pól OCR.
const CaseTools = (() => {
  const PL = "pl-PL";
  const lower = s => String(s || "").toLocaleLowerCase(PL);
  const upper = s => String(s || "").toLocaleUpperCase(PL);
  const capFirst = s => {
    let done = false;
    return Array.from(s).map(ch => {
      if (!done && /\p{L}/u.test(ch)) { done = true; return upper(ch); }
      return ch;
    }).join("");
  };
  const sentence = s => {
    const a = Array.from(lower(s));
    let cap = true;
    for (let i = 0; i < a.length; i++) {
      const ch = a[i];
      if (cap && /\p{L}/u.test(ch)) { a[i] = upper(ch); cap = false; continue; }
      if (/[.!?]/u.test(ch) || ch === "\n" || ch === "\r") cap = true;
    }
    return a.join("");
  };
  const eachWord = s => lower(s).replace(/(^|[^\p{L}\p{M}])(\p{L})/gu, (m, sep, ch) => sep + upper(ch));
  const properName = s => {
    const particles = new Set(["de","del","della","der","den","van","von","da","di","do","dos","das","la","le","du","z","ze"]);
    const words = lower(s).split(/(\s+)/);
    let wordNo = 0;
    return words.map(part => {
      if (/^\s+$/u.test(part) || !/\p{L}/u.test(part)) return part;
      const bare = part.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
      const isParticle = wordNo > 0 && particles.has(bare);
      wordNo++;
      return isParticle ? part : part.replace(/(^|[^\p{L}\p{M}])(\p{L})/gu, (m, sep, ch) => sep + upper(ch));
    }).join("");
  };
  const toggle = s => Array.from(String(s || "")).map(ch => {
    if (!/\p{L}/u.test(ch)) return ch;
    const lo = lower(ch), up = upper(ch);
    return ch === up && ch !== lo ? lo : up;
  }).join("");
  const ops = {
    sentence, lower, upper, words: eachWord, proper: properName, toggle
  };
  return { transform(kind, s) { return (ops[kind] || (x => x))(s); } };
})();

let activeCaseMenu = null;
function closeCaseMenu(refocus = false) {
  if (!activeCaseMenu) return;
  const { pop, btn, input } = activeCaseMenu;
  if (pop && pop.isConnected) pop.remove();
  if (btn && btn.isConnected) btn.setAttribute("aria-expanded", "false");
  activeCaseMenu = null;
  if (refocus && input && input.isConnected) input.focus();
}
function openCaseMenu(btn, input) {
  closeCaseMenu(false);
  const start = input.selectionStart == null ? 0 : input.selectionStart;
  const end = input.selectionEnd == null ? 0 : input.selectionEnd;
  if (start === end) {
    toast("Zaznacz fragment tekstu, którego wielkość liter chcesz zmienić.");
    input.focus();
    return;
  }
  const items = [
    ["sentence", "Jak w zdaniu"],
    ["lower", "małe litery"],
    ["upper", "WIELKIE LITERY"],
    ["words", "Każdy Wyraz Wielką Literą"],
    ["proper", "Nazwa własna / imię i nazwisko"],
    ["toggle", "Odwróć wielkość liter"]
  ];
  const pop = document.createElement("div");
  pop.className = "case-pop"; pop.setAttribute("role", "menu");
  pop.innerHTML = items.map(([k, label], i) => `${i === 5 ? '<div class="case-sep"></div>' : ''}<button type="button" role="menuitem" data-case-op="${k}">${label}</button>`).join("");
  document.body.appendChild(pop);
  const r = btn.getBoundingClientRect(), pr = pop.getBoundingClientRect();
  let left = Math.min(window.innerWidth - pr.width - 8, Math.max(8, r.right - pr.width));
  let top = r.bottom + 5;
  if (top + pr.height > window.innerHeight - 8) top = Math.max(8, r.top - pr.height - 5);
  pop.style.left = `${left}px`; pop.style.top = `${top}px`;
  btn.setAttribute("aria-expanded", "true");
  activeCaseMenu = { pop, btn, input, start, end };
  pop.onclick = e => {
    const opBtn = e.target.closest("[data-case-op]"); if (!opBtn) return;
    e.preventDefault(); e.stopPropagation();
    const state = activeCaseMenu; if (!state) return;
    const before = state.input.value.slice(0, state.start), selected = state.input.value.slice(state.start, state.end), after = state.input.value.slice(state.end);
    const changed = CaseTools.transform(opBtn.dataset.caseOp, selected);
    state.input.value = before + changed + after;
    const newEnd = state.start + changed.length;
    closeCaseMenu(false);
    state.input.focus(); state.input.setSelectionRange(state.start, newEnd);
    state.input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const first = pop.querySelector("button"); if (first) first.focus({ preventScroll: true });
}
function bindCaseTools(root) {
  if (!root) return;
  root.querySelectorAll(".case-btn[data-case-for]").forEach(btn => {
    const input = root.querySelector("#" + btn.dataset.caseFor); if (!input) return;
    // pointerdown nie może odebrać zaznaczenia z pola tekstowego.
    btn.onpointerdown = e => e.preventDefault();
    btn.onclick = e => { e.preventDefault(); e.stopPropagation(); openCaseMenu(btn, input); };
  });
}
document.addEventListener("pointerdown", e => {
  if (activeCaseMenu && !activeCaseMenu.pop.contains(e.target) && e.target !== activeCaseMenu.btn) closeCaseMenu(false);
}, true);
document.addEventListener("keydown", e => {
  if (activeCaseMenu && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeCaseMenu(true); }
}, true);

function ocrChooserHtml(result) {
  const rows = result.candidates.map((c, i) => `<div class="ocr-line">
    <div class="txt"><span class="pg">s.${c.page}</span>${esc(c.text)}${c.guess ? `<span class="guess">${esc(c.guess)}</span>` : ""}</div>
    <select data-ocr-role="${i}" aria-label="Rola tekstu: ${esc(c.text)}"><option value=""${!c.role ? " selected" : ""}>Pomiń</option><option value="title"${c.role === "title" ? " selected" : ""}>Tytuł</option><option value="author"${c.role === "author" ? " selected" : ""}>Autor</option></select>
  </div>`).join("");
  return `<div class="ocr-pick" id="rnOcrPick">
    <div class="ocr-pick-head"><b>Co jest autorem, a co tytułem?</b> OCR pokazuje tekst z pierwszych stron i zaznacza najbardziej prawdopodobne role. Sprawdź je; przy każdej linii możesz wybrać <b>Tytuł</b>, <b>Autor</b> albo <b>Pomiń</b>.</div>
    <div class="ocr-pick-list">${rows}</div>
    <div class="ocr-edit">
      <label for="rnOcrTitle">Tytuł</label><div class="ocr-field"><input id="rnOcrTitle" type="text" spellcheck="false"><button type="button" class="case-btn" data-case-for="rnOcrTitle" aria-label="Zmień wielkość liter w zaznaczonym tekście tytułu" aria-haspopup="menu" aria-expanded="false" title="Wielkość liter zaznaczenia">Aa</button></div>
      <label for="rnOcrAuthor">Autor</label><div class="ocr-field"><input id="rnOcrAuthor" type="text" spellcheck="false"><button type="button" class="case-btn" data-case-for="rnOcrAuthor" aria-label="Zmień wielkość liter w zaznaczonym tekście autora" aria-haspopup="menu" aria-expanded="false" title="Wielkość liter zaznaczenia">Aa</button></div>
    </div>
    <div class="ocr-pick-foot"><span class="sub">OCR: ${result.conf}% · nic nie zostanie zapisane, dopóki nie klikniesz „Użyj w nazwie”.</span><button class="btn sm primary" id="rnOcrUse">Użyj w nazwie</button></div>
  </div>`;
}
// okno zmiany nazwy: stabilne podczas edycji; OCR nie zamyka okna i wymaga potwierdzenia roli odczytanych linii
async function renameDialog(it, immediateOnly = false) {
  if (!canEdit(it)) return;
  const [stem, ext] = stemExt(it.name), p = nameProp(it), cur = stemExt(targetName(it))[0];
  const verb = S.settings.mode === "move" ? "przeniesieniu" : "skopiowaniu";
  const pr = dialog(immediateOnly ? "Zmień nazwę teraz" : "Zmień nazwę",
    immediateOnly
      ? `Nowa nazwa zostanie nadana od razu w obecnym folderze. Oryginał: <b>${esc(it.name)}</b>`
      : `Nazwa, pod jaką plik trafi do folderu docelowego po ${verb}. Oryginał: <b>${esc(it.name)}</b>`,
    `<div class="d-name"><label class="sr-only" for="rnIn">Nowa nazwa (bez rozszerzenia)</label><input type="text" id="rnIn" value="${esc(cur)}" spellcheck="false"><span class="ext">${esc(ext)}</span></div>
     <p class="hint" id="rnPrev"></p>
     <div class="d-name-act">${p ? `<button class="btn sm" id="rnProp" title="${esc(p.src)}">Wstaw propozycję</button>` : ""}<button class="btn sm" id="rnOrig">Wstaw oryginalną</button>${canOcrName(it) ? `<button class="btn sm" id="rnOcr" title="OCR pierwszych dwóch stron; potem wskażesz, co jest tytułem i autorem">OCR: odczytaj tytuł i autora</button>` : ""}</div>
     <p class="hint" id="rnOcrInfo"></p><div id="rnOcrArea"></div>
     ${p ? `<p class="hint">Propozycja: <b>${esc(p.name + ext)}</b> <span class="sub">(${esc(p.src)} · ${esc(Q_LABEL[p.quality])})</span></p>` : `<p class="hint">Brak danych do automatycznej propozycji.</p>`}
     <p class="hint">${immediateOnly ? `<b>Zmień nazwę teraz</b> — plik od razu dostanie nową nazwę w swoim obecnym folderze.` : `<b>Zmień nazwę</b> — nazwa zostanie nadana dopiero przy ${verb}. <b>Zmień teraz</b> — plik od razu dostanie nową nazwę w swoim folderze.`} Okno zamyka się tylko przyciskiem lub klawiszem Esc.</p>`,
    immediateOnly
      ? [{ label: "Anuluj", value: false }, { label: "Zmień nazwę teraz", value: "now", primary: true }]
      : [{ label: "Anuluj", value: false }, { label: "Zmień teraz", value: "now" }, { label: "Zmień nazwę", value: "later", primary: true }]);
  $("modal").dataset.lockClose = "1"; // kliknięcie obok okna nie może zgubić ręcznie wpisanej nazwy
  const inp = $("rnIn");
  const prev = () => { const live = $("rnIn"); if (!live) return; const v = Naming.sanitize(live.value) || stem; const el = $("rnPrev"); if (el) el.innerHTML = `Plik: <b>${esc(v + ext)}</b>${v !== live.value.trim() && live.value.trim() ? " <span class=\"sub\">(znaki niedozwolone w Windows zostaną zamienione)</span>" : ""}`; };
  const protectEditKeys = e => {
    // Skróty edycyjne (Ctrl+C/V/X/A/Z/Y) należą do pola i nie mogą uruchamiać skrótów aplikacji ani zamykać okna.
    if (e.ctrlKey || e.metaKey) { e.stopPropagation(); return; }
    // Enter pozostaje w polu; zapis wykonuje się przyciskami na dole, żeby przypadkowe Enter nie zamknęło edycji.
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); }
  };
  if (inp) {
    inp.oninput = prev; inp.onkeydown = protectEditKeys; prev(); setTimeout(() => { const live = $("rnIn"); if (live) { live.focus(); live.select(); } }, 0);
    const bp = $("rnProp"); if (bp) bp.onclick = e => { e.preventDefault(); const live = $("rnIn"); if (live) { live.value = p.name; prev(); live.focus(); } };
    const orig = $("rnOrig"); if (orig) orig.onclick = e => { e.preventDefault(); const live = $("rnIn"); if (live) { live.value = stem; prev(); live.focus(); } };
    const bo = $("rnOcr");
    if (bo) bo.onclick = async e => {
      e.preventDefault(); e.stopPropagation();
      const info = $("rnOcrInfo"), area = $("rnOcrArea");
      bo.disabled = true; bo.textContent = "OCR: rozpoznawanie…";
      if (info) info.innerHTML = `<span class="spin" style="display:inline-block;vertical-align:-2px"></span> Czytam pierwsze dwie strony. To może potrwać kilkanaście sekund…`;
      if (area) area.innerHTML = "";
      try {
        const result = await ocrNameEvidence(it);
        const liveArea = $("rnOcrArea"), liveInfo = $("rnOcrInfo");
        if (!liveArea) return;
        $("dialog").classList.add("wide");
        liveArea.innerHTML = ocrChooserHtml(result);
        if (liveInfo) liveInfo.innerHTML = `OCR zakończony. Sprawdź linie poniżej i przypisz im rolę. Automatyczne rozpoznanie jest tylko podpowiedzią.`;
        const titleIn = $("rnOcrTitle"), authorIn = $("rnOcrAuthor");
        bindCaseTools(liveArea);
        const roles = () => [...liveArea.querySelectorAll("[data-ocr-role]")];
        const sync = () => {
          const t = [], a = [];
          for (const s of roles()) {
            const c = result.candidates[+s.dataset.ocrRole]; if (!c) continue;
            if (s.value === "title") t.push(c.text); else if (s.value === "author") a.push(c.text);
          }
          if (titleIn) titleIn.value = t.join(" ").replace(/\s+/g, " ").trim();
          if (authorIn) authorIn.value = a.join("; ").replace(/\s+/g, " ").trim();
        };
        roles().forEach(s => s.onchange = sync); sync();
        if (titleIn) titleIn.onkeydown = protectEditKeys;
        if (authorIn) authorIn.onkeydown = protectEditKeys;
        const use = $("rnOcrUse");
        if (use) use.onclick = ev => {
          ev.preventDefault(); ev.stopPropagation();
          const title = (titleIn && titleIn.value || "").trim(), author = (authorIn && authorIn.value || "").trim();
          if (!title) { if (liveInfo) liveInfo.innerHTML = `<span class="errt">Wskaż przynajmniej jedną linię jako tytuł albo wpisz tytuł ręcznie.</span>`; titleIn && titleIn.focus(); return; }
          saveOcrNameEvidence(it, title, author, result.conf);
          const m = it.res.meta || {}, fe = Naming.filenameEvidence(it.name);
          const d = { title, author: Naming.authorsShort(author), year: (m.yearStrong ? m.year : "") || fe.year || "", isbn: m.isbn || fe.isbn || "", doi: m.doi || fe.doi || "" };
          const nn = Naming.build(S.settings.nameTemplate, d), liveInp = $("rnIn");
          if (liveInp && nn) { liveInp.value = nn; prev(); liveInp.focus(); }
          if (liveInfo) liveInfo.innerHTML = `Użyto OCR: <b>${esc(title)}</b>${author ? ` · ${esc(author)}` : " · bez autora"}. Możesz jeszcze poprawić nazwę ręcznie.`;
          closeCaseMenu(false); liveArea.innerHTML = ""; $("dialog").classList.remove("wide");
          if (S.settings.online) { it.netState = null; requestLookup(it, true); }
        };
      } catch (err) {
        const liveInfo = $("rnOcrInfo"); if (liveInfo) liveInfo.innerHTML = `<span class="errt">OCR: ${esc(err.message || String(err))}</span>`;
      } finally {
        const liveBtn = $("rnOcr"); if (liveBtn) { liveBtn.disabled = false; liveBtn.textContent = "OCR: odczytaj tytuł i autora"; }
      }
    };
  }
  const initialVal = inp ? inp.value.trim() : null;
  const ok = await pr;
  closeCaseMenu(false);
  const v = $("rnIn") ? $("rnIn").value.trim() : initialVal;
  if (!ok || v == null) return;
  if (ok === "now") return renameNow(it, v);
  setUserName(it, !v || v === stem ? "" : v);
  toast(`Nazwa po ${verb}: ${targetName(it)}`);
}
// nowy klucz pliku po zmianie nazwy w źródle (pamięć analiz, ręczne przypisania, decyzje o duplikatach)
function rekey(it, newName) {
  const oldKey = it.key;
  S.byKey.delete(oldKey);
  it.name = newName; it.relPath = it.relDir + newName; it.key = `${it.src.id}|${it.relPath}`;
  S.byKey.set(it.key, it);
  return oldKey;
}
async function refreshKeys(it) {
  const f = await it.handle.getFile();
  const oldOkey = it.okey;
  it.size = f.size; it.mtime = f.lastModified;
  it.okey = `${it.key}|${it.size}|${it.mtime}`; it.ckey = `${Engine.ENGINE_VERSION}|${it.okey}`;
  if (it.res) { const { raw, ...rest } = it.res; DB.put("cache", it.ckey, { ...rest, _cacheT: Date.now(), _cacheUsed: Date.now() }); }
  if (it.userSet && it.cat) DB.put("overrides", it.okey, it.cat);
  if (oldOkey && oldOkey !== it.okey) { DB.del("overrides", oldOkey); DB.del("names", oldOkey); }
}
/* „Zmień teraz”: nazwa pliku zmieniana od razu w folderze źródłowym (z wpisem w historii — do cofnięcia) */
async function renameNow(it, v) {
  if (!canEdit(it) || it.running) { toast("Plik jest właśnie analizowany lub przetwarzany — spróbuj za chwilę.", "err"); return false; }
  if (otherTab) { toast(OTHER_TAB_MSG, "err"); return false; }
  const [stem, ext] = stemExt(it.name);
  const clean = Naming.sanitize(v || "");
  if (!clean) { toast("Podaj nową nazwę.", "err"); return false; }
  const newName = clean + ext;
  if (newName === it.name) { setUserName(it, ""); toast("Plik ma już tę nazwę."); return true; }
  if (!(await verifyPerm(it.src.handle, "readwrite"))) { toast(`Brak zgody na zmiany w folderze „${it.src.name}”.`, "err"); return false; }
  return withOpsLock(async () => {
    try {
      const f = await it.handle.getFile();
      if (it.mtime != null && (f.size !== it.size || f.lastModified !== it.mtime)) throw new Error("plik zmienił się od analizy — odśwież folder");
      // bez nadpisywania: nazwa musi być wolna (także przy innej wielkości liter — Windows ich nie rozróżnia)
      const p = await probe(it.parent, newName);
      if (p.kind !== "free" && newName.toLowerCase() !== it.name.toLowerCase()) throw new Error(`w folderze jest już plik „${newName}”`);
      await loadBatches();
      const batch = { id: "b" + Date.now().toString(36), t: Date.now(), move: true, kind: "rename", outName: it.src.name, outHandle: it.src.handle, created: [], count: 0 };
      const key = opKey(batch.id, 0);
      const oldName = it.name;
      const base = { type: "move", key: null, srcId: it.src.id, dir: it.parent, destName: newName, srcDir: it.parent, srcName: oldName };
      S.batches.push(batch); await trimBatches(); await saveBatches();
      if (!(await DB.put("journal", key, { ...base, key: `${it.src.id}|${it.relDir}${newName}`, state: "pending" }))) { S.batches = S.batches.filter(b => b !== batch); await saveBatches(); throw new Error("nie udało się zapisać historii operacji — nazwa nie została zmieniona"); }
      // Bez FileSystemHandle.move(): pełna weryfikacja przed usunięciem starego pliku.
      // Zmiana wyłącznie wielkości liter wymaga przejścia przez bezpieczną nazwę tymczasową na Windows.
      const caseOnly = newName !== oldName && newName.toLocaleLowerCase("pl") === oldName.toLocaleLowerCase("pl");
      let c;
      if (caseOnly) {
        c = await caseOnlyRenameVerified(f, it.parent, oldName, newName);
      } else {
        c = await copyVerified(f, it.parent, newName, { full: true });
        if (c.name !== newName) {
          try { await it.parent.removeEntry(c.name); } catch (x) {}
          throw new Error(`w folderze pojawił się plik „${newName}” — nazwa nie została zmieniona`);
        }
        try {
          const now = await it.handle.getFile();
          if (now.size !== f.size || now.lastModified !== f.lastModified) throw new Error("oryginał zmienił się w trakcie zmiany nazwy");
          await it.parent.removeEntry(oldName);
        }
        catch (e) {
          try { await it.parent.removeEntry(newName); } catch (x) {}
          throw new Error(`nie udało się usunąć pliku pod starą nazwą (${e.message}) — zmiana wycofana`);
        }
      }
      it.handle = c.handle || await it.parent.getFileHandle(newName);
      rekey(it, newName);
      await refreshKeys(it);
      await DB.put("journal", key, { ...base, key: it.key, state: "done", destSize: it.size, destMtime: it.mtime });
      batch.count = 1; await saveBatches();
      it.nameUser = ""; DB.put("names", it.okey, "");             // ta nazwa zostaje też przy kopiowaniu/przenoszeniu
      touched(it); dirty("rows", "detail", "status");
      toast(`Zmieniono nazwę: ${oldName} → ${newName}${c.tempLeft ? `; pozostała dodatkowa kopia „${c.tempLeft}”` : ""}`, c.tempLeft ? "err" : "", { label: "Cofnij", fn: undo });
      return true;
    } catch (e) {
      toast("Nie zmieniono nazwy: " + e.message, "err"); console.error("Sortownik: zmiana nazwy", e);
      return false;
    }
  });
}
rowsEl.addEventListener("dblclick", e => { const row = e.target.closest(".row"); if (row && !e.target.closest("[data-act]")) { select(+row.dataset.id); openViewer(); } });
function toggleAllVisible() {
  const all = S.view.length && S.view.every(id => S.checked.has(id));
  if (all) S.view.forEach(id => S.checked.delete(id)); else S.view.forEach(id => S.checked.add(id));
  dirty("rows", "status");
}
$("checkAll").addEventListener("click", toggleAllVisible);
$("checkAll").addEventListener("keydown", e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); toggleAllVisible(); } });
function toggleCheck(id, range) {
  if (range && S.anchor != null) {
    const a = S.view.indexOf(S.anchor), b = S.view.indexOf(id);
    if (a >= 0 && b >= 0) { const [x, y] = a < b ? [a, b] : [b, a]; for (let i = x; i <= y; i++) S.checked.add(S.view[i]); }
  } else { S.checked.has(id) ? S.checked.delete(id) : S.checked.add(id); S.anchor = id; }
  dirty("rows", "status");
}
function targetsFor(id) { return S.checked.size && (id == null || S.checked.has(id)) ? [...S.checked] : id != null ? [id] : []; }
function renderBulk() {
  const n = S.checked.size;
  $("bulk").hidden = !n;
  if (!n) return;
  const vis = new Set(S.view); let hidden = 0;
  for (const id of S.checked) if (!vis.has(id)) hidden++;
  $("bulkCount").innerHTML = `Zaznaczono ${files(n)}${hidden ? ` · <b>${hidden} poza bieżącym widokiem</b> (też zostaną uwzględnione)` : ""}`;
}

