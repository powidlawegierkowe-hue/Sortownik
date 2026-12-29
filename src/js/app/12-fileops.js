/* ---------------- Operacje na plikach: pomocnicze ---------------- */
async function verifyPerm(h, mode) {
  try { if ((await h.queryPermission({ mode })) === "granted") return true; return (await h.requestPermission({ mode })) === "granted"; }
  catch (e) { return false; }
}
function splitExt(n) { const i = n.lastIndexOf("."); return i > 0 ? [n.slice(0, i), n.slice(i)] : [n, ""]; }
/* stan nazwy w folderze: "free" | "file" (z uchwytem) | "dir"; inne błędy (uprawnienia, dysk) są zgłaszane dalej */
async function probe(dir, name) {
  try { return { kind: "file", h: await dir.getFileHandle(name) }; }
  catch (e) { if (e.name === "NotFoundError") return { kind: "free" }; if (e.name === "TypeMismatchError") return { kind: "dir" }; throw e; }
}
// nazwa z dopiskiem „ (2)”, „ (przywrócony)” — skrócona tak, by całość mieściła się w limicie 255 znaków
function withSuffix(stem, suffix, ext) { const room = 240 - suffix.length - ext.length; return (stem.length > room ? stem.slice(0, room).trim() : stem) + suffix + ext; }
async function freeName(dir, name) {
  const [stem, ext] = stemExt(name); let cand = name, k = 2;
  while ((await probe(dir, cand)).kind !== "free") cand = withSuffix(stem, ` (${k++})`, ext);
  return cand;
}
function destFolderOf(it) {
  const c = S.catMap.get(effectiveCat(it) || "do_sprawdzenia") || S.catMap.get("do_sprawdzenia");
  return S.settings.preserve && it.relDir ? c.folder + "/" + it.relDir.replace(/\/$/, "") : c.folder;
}
async function getDir(root, path, cache, created, { create = true } = {}) {
  if (cache.has(path)) return cache.get(path);
  let d = root, acc = "";
  for (const rawPart of path.split("/")) {
    const part = PathRules.assertPart(rawPart);
    acc = acc ? acc + "/" + part : part;
    if (cache.has(acc)) { d = cache.get(acc); continue; }
    let next;
    try { next = await d.getDirectoryHandle(part); }
    catch (e) {
      if (e.name !== "NotFoundError") throw e;
      if (!create) return null;
      next = await d.getDirectoryHandle(part, { create: true });
      if (created) created.push({ parent: d, name: part });
    }
    if (await next.isSameEntry(d)) throw new Error(`system plików nie przyjął nazwy folderu „${part}”`);
    cache.set(acc, next); d = next;
  }
  return d;
}
/* nazwa docelowa: wolna, albo pominięcie gdy leży tam identyczny plik */
async function resolveName(dir, it, file, want = it.name) {
  const [stem, ext] = stemExt(want);
  let cand = want, k = 2;
  for (;;) {
    const p = dir ? await probe(dir, cand) : { kind: "free" };
    if (p.kind === "free") return { name: cand, renamed: cand !== want };
    if (p.kind === "file") {
      const other = await p.h.getFile();
      if (other.size === file.size && await sameContent(file, other)) return { skip: true, name: cand };
    }
    cand = withSuffix(stem, ` (${k++})`, ext);
  }
}
/* kopiowanie z weryfikacją — tryb stabilny.
   Nie używamy FileSystemHandle.move() przy operacjach seryjnych: w Chromium/pochodnych ta eksperymentalna
   ścieżka potrafi destabilizować renderer. Zapisujemy strumieniowo pod wolną nazwą, weryfikujemy, a przy
   błędzie usuwamy wyłącznie plik utworzony przez Sortownik. */
async function copyVerified(file, dir, name, opts = {}) {
  const full = !!opts.full;
  let final = name, created = false, fh = null;
  try {
    // File System Access API nie ma atomowego create-exclusive. Robimy kilka kontroli i nigdy nie
    // nadpisujemy pliku, który w międzyczasie pojawił się jako niepusty.
    for (let attempt = 0; attempt < 50; attempt++) {
      if ((await probe(dir, final)).kind !== "free") final = await freeName(dir, name);
      if ((await probe(dir, final)).kind !== "free") { final = await freeName(dir, final); continue; }
      const cand = await dir.getFileHandle(final, { create: true });
      const before = await cand.getFile();
      if (before.size > 0) { final = await freeName(dir, name); continue; }
      fh = cand; created = true; break;
    }
    if (!fh) throw new Error("nie udało się bezpiecznie zarezerwować nazwy pliku docelowego");
    const w = await fh.createWritable({ keepExistingData: false });
    await file.stream().pipeTo(w);
    const out = await fh.getFile();
    if (out.size !== file.size || await endsPrint(out) !== await endsPrint(file)) throw new Error("kopia różni się od oryginału");
    // Przy PRZENOSZENIU źródło może być jedynym egzemplarzem. Wtedy sprawdzamy całą zawartość bajt po bajcie.
    if (full && !(await sameContent(file, out))) throw new Error("pełna weryfikacja kopii nie powiodła się");
    return { out, name: final, handle: fh };
  } catch (e) {
    if (created) { try { await dir.removeEntry(final); } catch (x) {} }
    throw new Error(`kopiowanie nieudane (${e.message}) — niepełna kopia usunięta`);
  }
}

async function caseOnlyRenameVerified(file, dir, oldName, newName) {
  const [, ext] = stemExt(oldName);
  const tmpWant = `Sortownik_tmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}${ext}`;
  const tmp = await copyVerified(file, dir, tmpWant, { full: true });
  let oldRemoved = false;
  try {
    const current = await (await dir.getFileHandle(oldName)).getFile();
    if (current.size !== file.size || current.lastModified !== file.lastModified) throw new Error("oryginał zmienił się w trakcie zmiany nazwy");
    await dir.removeEntry(oldName); oldRemoved = true;
    const tmpFile = await tmp.handle.getFile();
    const fin = await copyVerified(tmpFile, dir, newName, { full: true });
    if (fin.name !== newName) {
      try { await dir.removeEntry(fin.name); } catch (e) {}
      throw new Error(`w folderze pojawił się plik „${newName}”`);
    }
    let tempLeft = null;
    try { await dir.removeEntry(tmp.name); } catch (e) { tempLeft = tmp.name; }
    return { ...fin, tempLeft };
  } catch (e) {
    if (!oldRemoved) { try { await dir.removeEntry(tmp.name); } catch (x) {} throw e; }
    // Stara nazwa została już usunięta. Najpierw próbujemy ją odtworzyć; jeśli się nie uda,
    // plik tymczasowy pozostaje na dysku jako bezpieczny egzemplarz danych.
    try {
      const tp = await probe(dir, tmp.name);
      if (tp.kind === "file") {
        const restored = await copyVerified(await tp.h.getFile(), dir, oldName, { full: true });
        if (restored.name === oldName) { try { await dir.removeEntry(tmp.name); } catch (x) {} }
      }
      throw e;
    } catch (restoreErr) {
      if (restoreErr === e) throw e;
      throw new Error(`${e.message}; nie udało się odtworzyć starej nazwy — dane pozostawiono jako „${tmp.name}”`);
    }
  }
}

/* ---------------- Jedna karta naraz: blokady Web Locks ---------------- */
let otherTab = false;
const OTHER_TAB_MSG = "Sortownik jest otwarty w innej karcie — tam wykonuj kopiowanie, przenoszenie i cofanie (albo zamknij tamtą kartę).";
function instanceLock() {
  if (!navigator.locks) return;
  navigator.locks.request("sortownik-instance", { ifAvailable: true }, lock => {
    if (lock) return new Promise(() => {});           // trzymana do zamknięcia karty
    otherTab = true; showTabBanner(); dirty("status");
    // gdy tamta karta zostanie zamknięta — przejmij rolę
    navigator.locks.request("sortownik-instance", () => { otherTab = false; showTabBanner(); dirty("status"); return new Promise(() => {}); });
    return null;
  });
}
function showTabBanner() {
  const el = $("tabBanner"); if (!el) return;
  el.hidden = !otherTab;
  el.innerHTML = otherTab ? `<div class="banner">${OTHER_TAB_MSG} Tutaj możesz przeglądać wyniki; operacje na plikach są zablokowane, żeby karty nie wchodziły sobie w drogę.</div>` : "";
}
function withOpsLock(fn) {
  if (otherTab) { toast(OTHER_TAB_MSG, "err"); return Promise.resolve(false); }
  if (!navigator.locks) return fn();
  return navigator.locks.request("sortownik-ops", { ifAvailable: true }, lock => {
    if (!lock) { toast("Inna karta Sortownika właśnie wykonuje operacje na plikach — poczekaj, aż skończy.", "err"); return false; }
    return fn();
  });
}

/* ---------------- Dziennik operacji: wpis po każdym pliku (przetrwa zamknięcie karty) ---------------- */
async function loadBatches() {
  let idx = await DB.get("kv", "batches"); if (!Array.isArray(idx)) idx = [];
  const old = await DB.get("kv", "journal");                      // migracja dziennika z v3.1 (cała partia w jednym wpisie)
  if (Array.isArray(old) && old.length) {
    for (const b of old) {
      const id = "b" + b.t; let i = 0;
      for (const op of b.ops || []) {
        await DB.put("journal", opKey(id, i++), { state: "done", type: op.type === "movecopy" ? "move" : op.type, dir: op.dir, destName: op.name, srcDir: op.srcDir || null, srcName: op.srcName || null, key: null, srcId: op.srcId || null });
      }
      idx.push({ id, t: b.t, move: !!b.move, outName: "", outHandle: null, created: b.created || [], count: i });
    }
    await DB.del("kv", "journal");
    await DB.put("kv", "batches", idx);
  }
  S.batches = idx;
}
async function trimBatches() {
  const keep = new Set();
  let normal = 0, renames = 0;
  for (let i = S.batches.length - 1; i >= 0; i--) {
    const b = S.batches[i], isRename = b.kind === "rename";
    if (isRename ? renames < 30 : normal < 10) { keep.add(b); if (isRename) renames++; else normal++; }
  }
  const drop = S.batches.filter(b => !keep.has(b));
  if (!drop.length) return;
  S.batches = S.batches.filter(b => keep.has(b));
  for (const b of drop) await DB.deleteWhere("journal", (v, k) => String(k).startsWith(b.id + ":"));
}
const saveBatches = () => DB.put("kv", "batches", S.batches.map(({ id, t, move, kind, outName, outHandle, created, count }) => ({ id, t, move, kind, outName, outHandle, created, count })));
function opKey(bid, i) { return `${bid}:${String(i).padStart(6, "0")}`; }

/* ---------------- Przegląd partii przed wykonaniem (co → dokąd) ---------------- */
async function preflight(tg) {
  const dirs = new Map(), planned = new Map(), rows = [];
  const rb = $("runBtn");
  for (const it of tg) {
    if (rb && rb.dataset.checking && rows.length % 25 === 0) rb.textContent = `Sprawdzam ${rows.length} / ${tg.length}…`;
    const folder = destFolderOf(it);
    let action = "go", name = it.name, note = "";
    try {
      const file = await it.handle.getFile();
      if (file.size !== it.size || file.lastModified !== it.mtime) { action = "changed"; note = "plik zmienił się od analizy"; }
      else {
        const dir = await getDir(S.out.handle, folder, dirs, null, { create: false });
        const r = await resolveName(dir, it, file, targetName(it));
        name = r.name;
        if (r.skip) { action = "skip"; note = "identyczny plik już jest w folderze docelowym"; }
        else {
          const k = (folder + "/" + name).toLowerCase(), prev = planned.get(k);
          if (prev) {                                   // dwa pliki z partii o tej samej nazwie do jednego folderu
            if (prev.size === file.size && await sameContent(prev.file, file)) { action = "skip"; note = "identyczny z innym plikiem z tej partii"; }
            else { const [st, ex] = splitExt(name); let n2 = 2; while (planned.has((folder + "/" + `${st} (${n2})${ex}`).toLowerCase())) n2++; name = `${st} (${n2})${ex}`; action = "rename"; }
          } else if (r.renamed) action = "rename";
          if (action !== "skip") planned.set((folder + "/" + name).toLowerCase(), { size: file.size, file });
        }
      }
    } catch (e) { action = "error"; note = e.message; }
    rows.push({ it, folder, name, action, note, newName: targetName(it) !== it.name });
  }
  return rows;
}
function csvCell(v) { let s = String(v ?? ""); if (/^[\t\r\n]|^[\s\uFEFF]*[=+\-@]/.test(s)) s = "'" + s; /* Excel nie potraktuje tekstu jak formuły */ return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function planCsv(rows, move) {
  const act = { go: move ? "przeniesienie" : "kopia", rename: (move ? "przeniesienie" : "kopia") + " ze zmianą nazwy", skip: "pominięcie", changed: "wstrzymane (plik zmieniony)", error: "błąd" };
  return [["Plik", "Skąd", "Dokąd", "Działanie", "Kategoria", "Pewność reguł", "Uwagi"].join(";"),
    ...rows.map(r => [r.it.name, `${r.it.src.name}/${r.it.relPath}`, `${S.out.name}/${r.folder}/${r.name}`, act[r.action], (S.catMap.get(effectiveCat(r.it)) || {}).label || "",
      r.it.res ? Math.round(r.it.res.conf * 100) + "%" : "", r.note].map(csvCell).join(";"))].join("\r\n");
}
function downloadText(text, name, type = "text/csv;charset=utf-8") {
  const blob = new Blob([type.startsWith("text/csv") ? "﻿" + text : text], { type });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const stamp = t => { const d = new Date(t), p2 = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}`; };

