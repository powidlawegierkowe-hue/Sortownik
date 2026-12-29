/* ---------------- Duplikaty: wieloetapowo, niezależnie od klasyfikacji ---------------- */
const bySize = new Map(), dupQ = [], dupPending = new Set(); let dupBusy = false;
function registerSize(it) {
  if (!it.size) return;
  let g = bySize.get(it.size); if (!g) bySize.set(it.size, g = []);
  if (!g.includes(it)) g.push(it);
  if (g.length >= 2) scheduleDup(it.size);
}
function scheduleDup(size) {
  if (dupPending.has(size)) return;
  dupPending.add(size); dupQ.push(size);
  if (!dupBusy) runDupQ();
}
async function runDupQ() {
  dupBusy = true;
  while (dupQ.length) {
    const size = dupQ.shift(); dupPending.delete(size);
    try { await checkGroup(size); } catch (e) { Diagnostics.add("warn", "duplikaty", e); console.warn("Sortownik: wykrywanie duplikatów", e); }
  }
  dupBusy = false; dirty("status");
}
function fnv(bytes, h) { for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 16777619) >>> 0; } return h; }
/* Szybki odcisk jest tylko filtrem: początek + środek + koniec. Ostateczne potwierdzenie zawsze robi sameContent(). */
async function endsPrint(f) {
  const n = 65536, pos = [0];
  if (f.size > n * 3) pos.push(Math.max(0, Math.floor((f.size - n) / 2)));
  if (f.size > n) pos.push(Math.max(0, f.size - n));
  let h = 2166136261;
  for (const o of [...new Set(pos)]) h = fnv(new Uint8Array(await f.slice(o, Math.min(f.size, o + n)).arrayBuffer()), h);
  return h.toString(16).padStart(8, "0") + ":" + f.size;
}
async function fingerprint(it, file = null) {
  if (it.fp) return it.fp;
  file ||= await it.handle.getFile();
  const key = `dupfp|${it.src.id}|${it.relPath}|${file.size}|${file.lastModified}`;
  const cached = await DB.get("cache", key);
  if (cached && cached.fp) {
    it.fp = cached.fp;
    if (!cached._cacheUsed || Date.now() - cached._cacheUsed > 7 * 864e5) DB.put("cache", key, { ...cached, _cacheUsed: Date.now() });
    return it.fp;
  }
  it.fp = await endsPrint(file);
  DB.put("cache", key, { fp: it.fp, _cacheT: Date.now(), _cacheUsed: Date.now() });
  return it.fp;
}
async function sameContent(fa, fb) {
  if (fa.size !== fb.size) return false;
  const CH = 4 * 1024 * 1024;
  for (let o = 0; o < fa.size; o += CH) {
    const [a, b] = await Promise.all([fa.slice(o, o + CH).arrayBuffer(), fb.slice(o, o + CH).arrayBuffer()]);
    if (a.byteLength !== b.byteLength) return false;
    const words = a.byteLength >>> 2, x = new Uint32Array(a, 0, words), y = new Uint32Array(b, 0, words);
    for (let i = 0; i < words; i++) if (x[i] !== y[i]) return false;
    const xb = new Uint8Array(a), yb = new Uint8Array(b);
    for (let i = words << 2; i < xb.length; i++) if (xb[i] !== yb[i]) return false;
  }
  return true;
}
function dupSourceRank(it) {
  const p = S.settings.dupSourcePriority || {};
  const explicit = Number(p[it.src.id]);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const idx = S.sources.findIndex(x => x.id === it.src.id);
  return idx >= 0 ? idx + 1 : 999;
}
function dupNamePenalty(it) {
  const [stem] = stemExt(it.name || "");
  const t = Text.searchKey(stem);
  let p = 0;
  if (/\(\s*\d+\s*\)$/.test(stem)) p += 35;
  if (/(?:^|\W)(copy|kopia|duplicate|duplikat)(?:\W|$)/i.test(stem)) p += 45;
  if (/^(scan|img|image|document|dokument|file|plik)[ _-]*\d*$/i.test(stem.trim())) p += 70;
  if (/\b(scan|skan)[ _-]*\d+\b/i.test(stem)) p += 35;
  if (/untitled|bez nazwy|nowy dokument/.test(t)) p += 55;
  if (/\b(1[5-9]\d{2}|20\d{2})\b/.test(stem)) p -= 3;
  if (/\s[-–—]\s/.test(stem) && stem.length >= 12) p -= 8;
  if (stem.length >= 18 && stem.length <= 150) p -= 4;
  p += Math.min(12, Math.max(0, (it.relDir || "").split("/").filter(Boolean).length - 4));
  return p;
}
function dupKeeperCompare(a, b, strategy = S.settings.dupStrategy || "source-name") {
  if (strategy === "oldest") return (a.mtime - b.mtime) || (dupNamePenalty(a) - dupNamePenalty(b)) || (a.id - b.id);
  if (strategy === "best-name") return (dupNamePenalty(a) - dupNamePenalty(b)) || (dupSourceRank(a) - dupSourceRank(b)) || (a.mtime - b.mtime) || (a.id - b.id);
  return (dupSourceRank(a) - dupSourceRank(b)) || (dupNamePenalty(a) - dupNamePenalty(b)) || (a.mtime - b.mtime) || (a.id - b.id);
}
function suggestDupKeeper(gr) {
  const manual = gr.filter(x => x.dupKeep);
  if (manual.length === 1) return manual[0];
  return gr.slice().sort(dupKeeperCompare)[0];
}
function dupWhy(it, best) {
  if (it !== best) return "";
  const strategy = S.settings.dupStrategy || "source-name";
  if (strategy === "oldest") return "propozycja: najstarszy plik";
  if (strategy === "best-name") return "propozycja: najlepsza nazwa";
  return `propozycja: źródło #${dupSourceRank(it)} + jakość nazwy`;
}
/* Pliki o tym samym odcisku → grupy o identycznej treści (porównanie bajt po bajcie).
   Ten sam wpis systemu plików widziany dwa razy nie tworzy duplikatu. */
async function clusterIdentical(items, area) {
  const clusters = [];
  for (const it of items) {
    let placed = false;
    for (const c of clusters) {
      try {
        if (await c[0].handle.isSameEntry(it.handle)) { placed = true; break; }
        if (await sameContent(await c[0].handle.getFile(), await it.handle.getFile())) { c.push(it); placed = true; break; }
      } catch (e) { Diagnostics.add("warn", area, e, it.name); }
    }
    if (!placed) clusters.push([it]);
  }
  return clusters;
}
async function checkGroup(size) {
  const g = (bySize.get(size) || []).filter(i => !i.removed);
  const groups = new Map();
  for (const it of g) { try { const fp = await fingerprint(it); (groups.get(fp) || groups.set(fp, []).get(fp)).push(it); } catch (e) { unmarkDup(it); } }
  for (const grp of groups.values()) {
    if (grp.length < 2) { unmarkDup(grp[0]); continue; }
    for (const c of await clusterIdentical(grp, "duplikaty")) {
      if (c.length < 2) { unmarkDup(c[0]); continue; }
      const orig = suggestDupKeeper(c);
      for (const it of c) it === orig ? unmarkDup(it) : markDup(it, orig);
    }
  }
}
function markDup(it, orig) { if (it.dupOf === orig.id) return; it.dupOf = orig.id; if (!it.userSet) it.cat = autoCat(it); touched(it); if (S.sel === orig.id) dirty("detail"); }
function unmarkDup(it) { if (!it || !it.dupOf) return; it.dupOf = null; if (!it.userSet) it.cat = autoCat(it); touched(it); }

/* Pełny skan duplikatów działa niezależnie od analizy treści i obejmuje wszystkie podpięte źródła. */
async function scanAllDuplicates() {
  if (S.dupScanning) return dupGroups();
  S.dupScanning = true; S.dupScanProgress = { done: 0, total: 0, stage: "przygotowanie" }; dirty("status");
  try {
    const items = S.items.filter(it => !it.removed);
    const sizes = new Map();
    S.dupScanProgress.total = items.length;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      try {
        const f = await it.handle.getFile();
        it.size = f.size; it.mtime = f.lastModified;
        if (f.size > 0) (sizes.get(f.size) || sizes.set(f.size, []).get(f.size)).push(it);
      } catch (e) { Diagnostics.add("warn", "duplikaty: odczyt", e, it.name); }
      S.dupScanProgress.done = i + 1;
      if (!(i % 30)) { dirty("status"); await new Promise(r => setTimeout(r, 0)); }
    }
    const candidateGroups = [...sizes.values()].filter(g => g.length > 1);
    S.dupScanProgress = { done: 0, total: candidateGroups.reduce((a,g)=>a+g.length,0), stage: "odciski" }; dirty("status");
    const exactClusters = [];
    let done = 0;
    for (const sg of candidateGroups) {
      const byFp = new Map();
      for (const it of sg) {
        try { const f = await it.handle.getFile(), fp = await fingerprint(it, f); (byFp.get(fp) || byFp.set(fp, []).get(fp)).push(it); }
        catch (e) { Diagnostics.add("warn", "duplikaty: fingerprint", e, it.name); }
        done++; S.dupScanProgress.done = done;
        if (!(done % 20)) { dirty("status"); await new Promise(r => setTimeout(r, 0)); }
      }
      for (const fg of byFp.values()) {
        if (fg.length < 2) continue;
        exactClusters.push(...(await clusterIdentical(fg, "duplikaty: porównanie")).filter(c => c.length > 1));
      }
    }
    const member = new Set(exactClusters.flat().map(it => it.id));
    for (const it of items) if (!member.has(it.id)) { if (it.dupOf) unmarkDup(it); it.dupKeep = false; it.dupAct = undefined; }
    for (const c of exactClusters) {
      const keeper = suggestDupKeeper(c);
      for (const it of c) it === keeper ? unmarkDup(it) : markDup(it, keeper);
    }
    saveDupRes();                                      // decyzje dla plików, które przestały być duplikatami, nie wracają po przeładowaniu
    return exactClusters;
  } finally {
    S.dupScanning = false; S.dupScanProgress = null; dirty("view", "rows", "side", "status", "detail");
  }
}
function setDupKeeper(gr, keeperId) {
  const keeper = gr.find(it => it.id === keeperId) || suggestDupKeeper(gr);
  for (const it of gr) {
    it.dupKeep = it === keeper;
    if (it === keeper) { it.dupOf = null; it.dupAct = undefined; }
    else { it.dupOf = keeper.id; it.dupAct = undefined; }
    if (!it.userSet) it.cat = autoCat(it);
    touched(it);
  }
  saveDupRes();
}
function selectedDupActionItems(groups, root) {
  const out = [];
  root.querySelectorAll(".dupg").forEach(g => {
    const gi = +g.dataset.g, gr = groups[gi]; if (!gr) return;
    const keep = +(g.querySelector('input[type="radio"]:checked') || {}).value;
    g.querySelectorAll("[data-dsel]:checked").forEach(cb => { const it = gr.find(x => x.id === +cb.value); if (it && it.id !== keep) out.push(it); });
  });
  return out;
}
function applyDupKeeperChoices(groups, root, leaveUnselected = true) {
  root.querySelectorAll(".dupg").forEach(g => {
    const gr = groups[+g.dataset.g]; if (!gr) return;
    const keep = +(g.querySelector('input[type="radio"]:checked') || {}).value;
    if (!keep) return;
    setDupKeeper(gr, keep);
    if (leaveUnselected) {
      const chosen = new Set([...g.querySelectorAll("[data-dsel]:checked")].map(x => +x.value));
      for (const it of gr) if (it.id !== keep && !chosen.has(it.id)) it.dupAct = "skip";
    }
  });
  saveDupRes();
}

async function moveItemsToSortownikTrash(items) {
  items = [...new Set((items || []).filter(canEdit))];
  if (!items.length) { toast("Nie zaznaczono żadnej nadmiarowej kopii."); return false; }
  if (S.running) { toast("Poczekaj na koniec bieżącej operacji na plikach.", "err"); return false; }
  const ok = await dialog("Przenieść do Kosza Sortownika?", `Przeniesiesz ${files(items.length)} do folderu „${SORTOWNIK_TRASH}” wewnątrz odpowiednich źródeł. Operację będzie można cofnąć przyciskiem „Cofnij”.`,
    `<p class="hint">Kosz Sortownika jest pomijany podczas skanowania. Pliki nie są usuwane z dysku — zmienia się tylko ich lokalizacja.</p>`,
    [{ label:"Anuluj", value:false, focus:true }, { label:"Przenieś do Kosza Sortownika", value:true, primary:true }]);
  if (!ok) return false;
  const srcs = [...new Set(items.map(it => it.src))];
  for (const src of srcs) if (!(await verifyPerm(src.handle, "readwrite"))) { toast(`Brak zgody na zmiany w folderze „${src.name}”.`, "err"); return false; }
  return withOpsLock(async () => {
    await loadBatches();
    const batch = { id:"b"+Date.now().toString(36), t:Date.now(), move:true, kind:"trash", outName:"Kosz Sortownika", outHandle:null, created:[], count:0 };
    S.batches.push(batch); await trimBatches(); await saveBatches();
    const caches = new Map(), moved = [], errors = []; let seq = 0, createdSaved = 0;
    if (V.open && V.it && items.some(it => V.it.id === it.id)) closeViewer();
    for (const it of items) {
      let key = null, base = null, destDir = null, destName = null;
      try {
        const file = await it.handle.getFile();
        if (it.mtime != null && (file.size !== it.size || file.lastModified !== it.mtime)) throw new Error("plik zmienił się od analizy — odśwież folder");
        let cache = caches.get(it.src.id); if (!cache) caches.set(it.src.id, cache = new Map());
        const trashPath = SORTOWNIK_TRASH + (it.relDir ? "/" + it.relDir.replace(/\/$/, "") : "");
        destDir = await getDir(it.src.handle, trashPath, cache, batch.created);
        if (batch.created.length !== createdSaved) { createdSaved = batch.created.length; await saveBatches(); }
        destName = await freeName(destDir, it.name); // Kosz przechowuje każdy przeniesiony egzemplarz osobno, aby Cofnij było jednoznaczne
        key = opKey(batch.id, seq++);
        base = { type:"move", key:it.key, srcId:it.src.id, dir:destDir, destName, srcDir:it.parent, srcName:it.name };
        if (!(await DB.put("journal", key, { ...base, state:"pending" }))) { key = null; throw new Error("nie udało się zapisać historii — plik nie został ruszony"); }
        const requestedDest = destName;
        const c = await copyVerified(file, destDir, requestedDest, { full:true }); destName = c.name; base.destName = destName;
        if (destName !== requestedDest) await DB.put("journal", key, { ...base, state:"pending" });
        const now = await it.handle.getFile();
        if (now.size !== file.size || now.lastModified !== file.lastModified) { try { await destDir.removeEntry(destName); } catch (x) {} throw new Error("oryginał zmienił się w trakcie operacji"); }
        try { await it.parent.removeEntry(it.name); }
        catch (e) { try { await destDir.removeEntry(destName); } catch (x) {} throw new Error(`nie udało się usunąć oryginału (${e.message}) — kopia z Kosza została usunięta`); }
        await DB.put("journal", key, { ...base, state:"done", destSize:c.out.size, destMtime:c.out.lastModified });
        batch.count++; moved.push(it); S.thumbs.delete(it.id);
      } catch (e) {
        if (key) { try { await DB.del("journal", key); } catch (x) {} }
        errors.push(`${it.name}: ${e.message}`); Diagnostics.add("error", "Kosz Sortownika", e, it.relPath);
      }
      await new Promise(r => setTimeout(r, 0));
    }
    if (!batch.count) { S.batches = S.batches.filter(b => b !== batch); } await saveBatches();
    if (moved.length) removeItems(new Set(moved));
    if (errors.length) toast(`Do Kosza Sortownika przeniesiono ${moved.length}; nie udało się: ${errors.length}.`, "err", ...(moved.length ? [{ label:"Cofnij", fn:undo }] : []));
    else toast(`Przeniesiono ${files(moved.length)} do Kosza Sortownika.`, "", { label:"Cofnij", fn:undo });
    return errors.length === 0;
  });
}

function publicationEvidence(it) {
  const r = it && it.res; if (!r) return null;
  const m = r.meta || {}, fe = Naming.filenameEvidence(it.name) || {}, n = it.net || {}, np = nameProp(it), d = np && np.data || {};
  const title = d.title || n.title || m.ocrTitleGuess || m.titleGuess || m.pdfTitle || fe.title || "";
  const author = d.author || Naming.authorsShort(n.authors) || m.ocrAuthorGuess || m.authorGuess || m.pdfAuthor || fe.author || "";
  let doi = String(d.doi || n.doi || m.doi || fe.doi || "").trim().toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
  let isbn = String(d.isbn || n.isbn || m.isbn || fe.isbn || "").replace(/[^0-9Xx]/g, "").toUpperCase();
  const snippet = String(r.snippet || "");
  return { it, title, author, doi, isbn, snippet, type:r.type, subtype:r.subtype || null };
}
function pubTokens(v) {
  const stop = new Set(["the","a","an","and","of","in","on","for","to","i","w","z","na","do","oraz","der","die","das","und","von","de","la","le","et"]);
  return Text.searchKey(v).replace(/[^\p{L}\p{N}]+/gu," ").split(/\s+/).filter(x => x.length > 1 && !stop.has(x));
}
function pubJaccard(a,b) {
  const A=new Set(pubTokens(a)), B=new Set(pubTokens(b)); if (!A.size || !B.size) return 0;
  let hit=0; for (const x of A) if (B.has(x)) hit++; return hit/(A.size+B.size-hit);
}
function pubAuthorSim(a,b) {
  if (!a || !b) return 0;
  const sa = Text.searchKey(Naming.surname(a) || a), sb = Text.searchKey(Naming.surname(b) || b);
  if (sa && sb && sa === sb) return 1;
  return Naming.similar(a,b);
}
function pubPairEvidence(a,b) {
  const t = (a.title && b.title) ? Naming.similar(a.title,b.title) : 0;
  const au = pubAuthorSim(a.author,b.author);
  const tx = (a.snippet && b.snippet) ? pubJaccard(a.snippet,b.snippet) : 0;
  if (a.doi && a.doi === b.doi) return { ok:true, score:1, reason:"ten sam DOI" };
  if (a.isbn && a.isbn === b.isbn) {
    const bookish = a.type === "ksiazka" && b.type === "ksiazka" && a.subtype !== "chapter" && b.subtype !== "chapter";
    if (bookish || t >= .82) return { ok:true, score:bookish ? Math.max(.96, .80 + .12*t + .05*au) : Math.max(.91, .72 + .18*t + .08*au), reason:`ten sam ISBN${t ? ` · tytuł ${Math.round(t*100)}%` : ""}` };
  }
  if (t >= .93 && au >= .72 && (!a.snippet || !b.snippet || tx >= .35)) return { ok:true, score:Math.min(.98,.68+.20*t+.08*au+.04*tx), reason:`tytuł ${Math.round(t*100)}% · autor ${Math.round(au*100)}%${tx ? ` · tekst ${Math.round(tx*100)}%` : ""}` };
  if (t >= .96 && tx >= .70) return { ok:true, score:Math.min(.97,.64+.22*t+.11*tx), reason:`tytuł ${Math.round(t*100)}% · tekst ${Math.round(tx*100)}%` };
  if (t >= .84 && au >= .85 && tx >= .72) return { ok:true, score:Math.min(.96,.52+.18*t+.13*au+.13*tx), reason:`tytuł ${Math.round(t*100)}% · autor ${Math.round(au*100)}% · tekst ${Math.round(tx*100)}%` };
  return { ok:false, score:0, reason:"" };
}
function pubBlockKeys(e) {
  const out = [];
  if (e.doi) out.push("d:" + e.doi);
  if (e.isbn) out.push("i:" + e.isbn);
  const tok = pubTokens(e.title);
  if (tok.length) {
    out.push("t:" + tok.slice(0, 3).join(" "));
    out.push("p:" + tok.join("").slice(0, 24));
    const sur = Text.searchKey(Naming.surname(e.author) || "");
    if (sur) out.push("a:" + sur + "|" + tok.slice(0, 2).join(" "));
  }
  return [...new Set(out.filter(k => k.length > 3))];
}
function pubGroupKey(gr) {
  const raw = gr.map(x => x.it.okey || x.it.key).sort().join("\u001f"), bytes = new TextEncoder().encode(raw);
  return "pg" + fnv(bytes, 2166136261).toString(16).padStart(8, "0") + ":" + gr.length;
}
const idle = () => new Promise(r => setTimeout(r, 0));
/* Etap II: różne pliki tej samej publikacji. Kandydaci są grupowani kluczami (DOI, ISBN, początek tytułu,
   nazwisko + tytuł), pary w obrębie kluczy ocenia pubPairEvidence(), a zgodne pary łączy union-find. */
async function scanPublicationDuplicates() {
  S.dupScanProgress = { done: 0, total: 0, stage: "ta sama publikacja" }; dirty("status");
  try {
    const reps = S.items.filter(it => !it.removed && !it.dupOf && it.res && it.phase !== "queued" && it.phase !== "analyzing");
    const ev = reps.map(publicationEvidence).filter(e => e && (e.title || e.doi || e.isbn) && (e.doi || e.isbn || e.author || e.snippet));
    S.dupScanProgress.total = ev.length;
    const buckets = new Map();
    for (let i = 0; i < ev.length; i++) {
      for (const k of pubBlockKeys(ev[i])) (buckets.get(k) || buckets.set(k, []).get(k)).push(i);
      S.dupScanProgress.done = i + 1;
      if (!(i % 80)) { dirty("status"); await idle(); }
    }
    const parent = ev.map((_, i) => i);
    const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
    const join = (x, y) => { x = find(x); y = find(y); if (x !== y) parent[y] = x; };
    const pairs = new Map();                              // "i:j" → wynik porównania (każda para liczona raz)
    for (const arr of buckets.values()) {
      if (arr.length < 2 || arr.length >= 160) continue; // zbyt ogólny klucz (np. „wstęp”) — pomijamy
      for (let x = 0; x < arr.length; x++) for (let y = x + 1; y < arr.length; y++) {
        const i = Math.min(arr[x], arr[y]), j = Math.max(arr[x], arr[y]), pk = i + ":" + j;
        if (pairs.has(pk)) continue;
        const pe = pubPairEvidence(ev[i], ev[j]);
        pairs.set(pk, pe);
        if (pe.ok) join(i, j);
        if (!(pairs.size % 250)) await idle();
      }
    }
    const groups = new Map();
    ev.forEach((e, i) => { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(i); });
    const out = [];
    for (const idx of groups.values()) {
      if (idx.length < 2) continue;
      const gr = idx.map(i => ev[i]), key = pubGroupKey(gr);
      if (S.pubDupDismiss[key]) continue;
      let best = { score: 0, reason: "zgodne dane bibliograficzne" };
      for (let x = 0; x < idx.length; x++) for (let y = x + 1; y < idx.length; y++) {
        const i = Math.min(idx[x], idx[y]), j = Math.max(idx[x], idx[y]);
        const pe = pairs.get(i + ":" + j) || pubPairEvidence(ev[i], ev[j]);   // para spoza wspólnego klucza — dopiero teraz
        if (pe.ok && pe.score > best.score) best = pe;
      }
      out.push({ key, items: gr.map(x => x.it), evidence: gr, score: best.score, reason: best.reason });
    }
    out.sort((a, b) => b.score - a.score || b.items.length - a.items.length);
    return { groups: out, compared: ev.length, skipped: Math.max(0, reps.length - ev.length) };
  } finally { S.dupScanProgress = null; dirty("status"); }
}
/* zamknięcie bieżącego okna (pierwszy przycisk = Anuluj/Zamknij) i ponowne otwarcie menedżera */
function reopenDialog(fn) {
  const c = $("dialog").querySelector('[data-i="0"]');
  if (c) c.click();
  setTimeout(fn, 0);
}
async function publicationDuplicateManager() {
  const r = await scanPublicationDuplicates();
  const groups = r.groups;
  if (!groups.length) {
    await dialog("Ta sama publikacja — różne pliki", "Nie znaleziono wiarygodnych par różnych plików reprezentujących tę samą publikację.",
      `<p class="hint">Porównano ${r.compared} ${pl(r.compared, "plik", "pliki", "plików")}. Identyczne bajtowo kopie są obsługiwane osobno.</p>`, "OK", null);
    return;
  }
  const fileRow = (it, pref) => `<div class="dupf${it === pref ? " suggested" : ""}">
      <span style="width:14px;text-align:center">${it === pref ? "★" : ""}</span>
      <span><b>${esc(it.name)}</b>${it === pref ? ` <span class="st ok">preferowany</span>` : ""}<br>
        <span class="sub">${esc(it.src.name)}/${esc(it.relPath)} · ${fmtSize(it.size || 0)}${it.res && it.res.format ? ` · ${esc(it.res.format)}` : ""}</span></span>
    </div>`;
  const html = groups.map((g, gi) => {
    const pref = g.items.slice().sort(dupKeeperCompare)[0];
    return `<div class="dupg pubdupg" data-pg="${gi}">
      <div class="dupg-h"><b>Możliwa ta sama publikacja ${gi + 1}</b><span class="pubdup-score">${Math.round(g.score * 100)}%</span>
        <label class="pubdup-dismiss"><input type="checkbox" data-pdismiss="${gi}"><span>to różne publikacje — nie pokazuj ponownie</span></label></div>
      <div class="dup-evidence"><strong>Dlaczego:</strong> ${esc(g.reason)}</div>
      ${g.items.map(it => fileRow(it, pref)).join("")}
    </div>`;
  }).join("");
  const dismissed = Object.keys(S.pubDupDismiss).length;
  const p = dialog("Ta sama publikacja — różne pliki",
    "To nie są identyczne kopie. Sortownik łączy je tylko na podstawie mocnych danych bibliograficznych i podobieństwa tekstu — niczego nie usuwa automatycznie.",
    `<div class="dup-summary"><div><span class="sub">Grupy kandydatów</span><b>${groups.length}</b></div><div><span class="sub">Porównane pliki</span><b>${r.compared}</b></div><div><span class="sub">Automatyczne usuwanie</span><b>wyłączone</b></div></div>
     <div class="dup-bulk">${dismissed ? '<button class="btn sm" id="pubRestore">Przywróć odrzucone grupy</button>' : ""}</div>
     <div class="dup-list">${html}</div>`,
    [{ label: "Zamknij", value: false, focus: true }, { label: "Zapisz odrzucone", value: true, primary: true }]);
  const d = $("dialog"); d.classList.add("wide");
  const restore = $("pubRestore");
  if (restore) restore.onclick = async e => {
    e.preventDefault(); S.pubDupDismiss = {}; await DB.put("kv", "pubdupDismiss", {});
    reopenDialog(publicationDuplicateManager);
  };
  const ok = await p;
  d.classList.remove("wide");
  if (!ok) return;
  d.querySelectorAll("[data-pdismiss]:checked").forEach(cb => { const g = groups[+cb.dataset.pdismiss]; if (g) S.pubDupDismiss[g.key] = Date.now(); });
  await DB.put("kv", "pubdupDismiss", S.pubDupDismiss);
  toast("Zapisano decyzje dotyczące podobnych publikacji.");
}

async function duplicateManager() {
  if (S.running) { toast("Poczekaj na koniec operacji na plikach."); return; }
  if (S.items.filter(i => !i.removed).length < 2) { toast("Dodaj co najmniej dwa pliki, aby szukać duplikatów."); return; }
  let clusters;
  try { clusters = await scanAllDuplicates(); }
  catch (e) { Diagnostics.add("error", "skan duplikatów", e); toast("Skan duplikatów nie powiódł się: " + (e.message || e), "err"); return; }
  const wasted = g => (g.length - 1) * (g[0].size || 0);
  const groups = (clusters || []).slice().sort((a, b) => wasted(b) - wasted(a));
  if (!groups.length) return publicationDuplicateManager();
  const reclaim = groups.reduce((sum, g) => sum + wasted(g), 0);
  const copies = groups.reduce((sum, g) => sum + g.length - 1, 0);
  const dt = t => t ? new Date(t).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" }) : "–";
  const fileRow = (it, gi, best) => {
    const keep = it === best, editable = canEdit(it);
    return `<div class="dup-file-row${keep ? " suggested" : ""}" data-drow="${it.id}">
      <input type="radio" name="dm${gi}" value="${it.id}"${keep ? " checked" : ""} aria-label="Zachowaj ${esc(it.name)}">
      <span><b>${esc(it.name)}</b>${keep ? ` <span class="st ok">Zachowaj</span><span class="dupwhy">${esc(dupWhy(it, best))}</span>` : ""}<br>
        <span class="sub">${esc(it.src.name)}/${esc(it.relPath)} · ${dt(it.mtime)} · źródło #${dupSourceRank(it)}</span></span>
      <label class="dup-action"><input type="checkbox" data-dsel value="${it.id}"${editable ? "" : " data-locked"}${keep || !editable ? " disabled" : " checked"}><span>${editable ? "obejmij akcją" : "niedostępne"}</span></label>
    </div>`;
  };
  const html = groups.map((gr, gi) => {
    const best = suggestDupKeeper(gr);
    return `<div class="dupg" data-g="${gi}">
      <div class="dupg-h"><b>Grupa ${gi + 1}</b><span class="sub">· ${gr.length} ${pl(gr.length, "plik", "pliki", "plików")} · ${fmtSize(gr[0].size || 0)}</span></div>
      ${gr.map(it => fileRow(it, gi, best)).join("")}
    </div>`;
  }).join("");
  const p = dialog("Duplikaty — Etap I: identyczne pliki", "Wybierz egzemplarz „Zachowaj” i zaznacz pozostałe kopie, które mają zostać objęte akcją. Pełna identyczność została potwierdzona bajt po bajcie.",
    `<div class="dup-summary"><div><span class="sub">Grupy</span><b>${groups.length}</b></div><div><span class="sub">Nadmiarowe kopie</span><b>${copies}</b></div><div><span class="sub">Potencjalnie do odzyskania</span><b>${fmtSize(reclaim)}</b></div></div>
     <div class="dup-bulk"><button class="btn sm" id="dmSuggest">Przywróć propozycje automatyczne</button><button class="btn sm" id="dmAll">Zaznacz wszystkie nadmiarowe</button><button class="btn sm" id="dmNone">Odznacz akcje</button><button class="btn sm" id="dmRescan">Skanuj ponownie</button></div>
     <div class="dup-list">${html}</div>`,
    [{ label: "Anuluj", value: false, focus: true }, { label: "Etap II: ta sama publikacja…", value: "pub" }, { label: "Pozostaw wszystkie", value: "leave" },
     { label: "Do Kosza Sortownika", value: "trash", primary: true }, { label: "Usuń zaznaczone…", value: "delete", danger: true }]);
  const d = $("dialog"); d.classList.add("wide");
  // „Zachowaj” nie może być objęty akcją; pliki niedostępne (wykonane, w trakcie) pozostają zablokowane
  const mark = () => d.querySelectorAll(".dupg").forEach(g => {
    const keep = +(g.querySelector('input[type="radio"]:checked') || {}).value;
    g.querySelectorAll(".dup-file-row").forEach(row => {
      const on = +row.dataset.drow === keep;
      row.classList.toggle("suggested", on);
      const st = row.querySelector(".st.ok");
      if (on && !st) row.querySelector("b").insertAdjacentHTML("afterend", ' <span class="st ok">Zachowaj</span>');
      if (!on && st) st.remove();
      const cb = row.querySelector("[data-dsel]");
      if (!cb || cb.hasAttribute("data-locked")) return;
      if (on) { cb.checked = false; cb.disabled = true; }
      else { const was = cb.disabled; cb.disabled = false; if (was && !cb.dataset.user) cb.checked = true; }
    });
  });
  const setAll = on => d.querySelectorAll("[data-dsel]").forEach(x => { x.dataset.user = "1"; if (!x.disabled) x.checked = on; });
  d.onchange = e => { if (e.target.matches("[data-dsel]")) e.target.dataset.user = "1"; mark(); };
  $("dmSuggest").onclick = () => {
    d.querySelectorAll(".dupg").forEach(g => {
      const best = groups[+g.dataset.g].slice().sort(dupKeeperCompare)[0];
      const r = g.querySelector(`input[type="radio"][value="${best.id}"]`); if (r) r.checked = true;
    });
    mark();
  };
  $("dmAll").onclick = () => setAll(true);
  $("dmNone").onclick = () => setAll(false);
  $("dmRescan").onclick = () => reopenDialog(duplicateManager);
  mark();
  const result = await p;
  const selected = result ? selectedDupActionItems(groups, d) : [];
  if (result) applyDupKeeperChoices(groups, d, true);
  d.classList.remove("wide"); d.onchange = null;
  if (!result) return;
  if (result === "pub") return publicationDuplicateManager();
  if (result === "leave") {
    for (const gr of groups) { const keeper = suggestDupKeeper(gr); for (const it of gr) if (it !== keeper) it.dupAct = "skip"; }
    saveDupRes(); toast("Zapisano: wszystkie identyczne kopie pozostają na dyskach.");
  }
  else if (result === "trash") await moveItemsToSortownikTrash(selected);
  else if (result === "delete") await deleteItemsFromDisk(selected);
  try { await scanAllDuplicates(); } catch (e) { Diagnostics.add("warn", "ponowny skan duplikatów", e); }
  dirty("view", "rows", "side", "status", "detail");
  await publicationDuplicateManager();
}

