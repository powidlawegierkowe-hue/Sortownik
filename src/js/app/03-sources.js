/* ---------------- Źródła: stałe identyfikatory, skanowanie (maks. 2 naraz) ---------------- */
let pickerBusy = false;
async function pickDir(mode, pickerId = null) {
  if (pickerBusy) { toast("Okno wyboru folderu jest już otwarte."); return null; }
  pickerBusy = true;
  try { return await window.showDirectoryPicker({ mode, id: pickerId || (mode === "readwrite" ? "sortownik-out" : "sortownik-src") }); }
  catch (e) {
    if (e.name !== "AbortError") toast("Nie udało się otworzyć folderu: " + e.message + ". Jeśli to folder systemowy (Pulpit, Dokumenty, dysk C:), wybierz podfolder.", "err");
    return null;
  } finally { setTimeout(() => { pickerBusy = false; }, 250); }
}
const newId = () => "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
/* ten sam folder dodany ponownie dostaje ten sam identyfikator → wraca pamięć analiz i ręczne przypisania */
async function stableSourceId(handle) {
  for (const k of S.known) { try { if (await k.handle.isSameEntry(handle)) return k.id; } catch (e) {} }
  const id = newId();
  S.known.push({ id, name: handle.name, handle }); S.known = S.known.slice(-60);
  DB.put("kv", "knownSources", S.known);
  return id;
}
async function addSource(handle) {
  if (S.running) { toast("Poczekaj na koniec bieżącej operacji na plikach."); return; }
  const inner = [];
  for (const s of S.sources) {
    if (await s.handle.isSameEntry(handle)) { toast(`Folder „${handle.name}” jest już na liście.`); return; }
    // źródła zagnieżdżone dawałyby każdy plik dwa razy (i fałszywe duplikaty)
    let path = null; try { path = await s.handle.resolve(handle); } catch (e) {}
    if (path) { toast(`Folder „${handle.name}” jest już częścią źródła „${s.name}” (${path.join("/")}) — nie dodano go drugi raz.`, "err"); return; }
    let rev = null; try { rev = await handle.resolve(s.handle); } catch (e) {}
    if (rev) inner.push(s);
  }
  if (inner.length) {
    const ok = await dialog("Folder zawiera dodane już źródła", `„${esc(handle.name)}” zawiera: ${inner.map(s => "„" + esc(s.name) + "”").join(", ")}.`,
      `<p class="hint">Żeby żaden plik nie był liczony dwa razy, te foldery zostaną zastąpione nowym (wyniki analiz są zapamiętane).</p>`, "Zastąp");
    if (!ok) return;
    inner.forEach(removeSource);
  }
  const src = { id: await stableSourceId(handle), name: handle.name, handle, state: "waiting", found: 0 };
  S.sources.push(src); saveSources();
  dirty("sideStruct", "status");
  await nestingCheck([src]);
  await scanSource(src);
}
async function nestingCheck(srcs) {
  if (!S.out) return [];
  const hit = [];
  for (const s of srcs) {
    try {
      if (await s.handle.isSameEntry(S.out.handle)) { hit.push(s); toast(`Folder docelowy to ten sam folder co źródło „${s.name}”. Foldery kategorii będą w nim pomijane przy skanowaniu.`); continue; }
      const rel = await s.handle.resolve(S.out.handle);
      if (rel) { hit.push(s); toast(`Folder docelowy leży wewnątrz źródła „${s.name}” (${rel.join("/")}). Jego zawartość będzie pomijana przy skanowaniu.`); }
    } catch (e) { console.warn("Sortownik: sprawdzanie zagnieżdżenia", e); }
  }
  return hit;
}
let scansActive = 0; const scanWait = [];
async function scanSlot() { if (scansActive < 2) { scansActive++; return; } await new Promise(r => scanWait.push(r)); scansActive++; }
function scanRelease() { scansActive--; const n = scanWait.shift(); if (n) n(); }
async function scanSource(src, { refresh = false } = {}) {
  if (src.state === "scanning" || (src.state === "waiting" && src.queued)) return;
  src.state = "waiting"; src.queued = true; src.needPerm = false; src.err = null; dirty("sideStruct");
  await scanSlot();
  src.queued = false;
  if (src.removed) { scanRelease(); return; }
  src.state = "scanning"; dirty("sideStruct");
  let outIsSrc = false; const outTop = new Set();
  if (S.out) { try { outIsSrc = await src.handle.isSameEntry(S.out.handle); } catch (e) {} }
  if (outIsSrc) S.cats.forEach(c => outTop.add(c.folder.split("/")[0].trim().toLowerCase()));
  const existing = new Map(), seen = new Set();
  if (refresh) for (const it of S.items) if (it.src === src) existing.set(it.relPath, it);
  const changed = []; let added = 0;
  const walk = async (dir, rel, depth) => {
    for await (const [name, h] of dir.entries()) {
      if (src.removed) return;
      if (name.startsWith(".") || name.startsWith("$") || name.startsWith("~$")) continue;
      if (h.kind === "directory") {
        if (/_(files|pliki)$/i.test(name)) continue;          // zasoby zapisanych stron WWW (obrazy, skrypty)
        if (depth === 0 && name.toLocaleLowerCase("pl-PL") === SORTOWNIK_TRASH.toLocaleLowerCase("pl-PL")) continue; // odwracalny kosz Sortownika nie wraca do skanowania
        if (depth === 0 && outIsSrc && outTop.has(name.toLowerCase())) continue;
        if (S.out) { try { if (await h.isSameEntry(S.out.handle)) continue; } catch (e) {} }
        if (S.quick) { try { if (await h.isSameEntry(S.quick.handle)) continue; } catch (e) {} }
        await walk(h, rel + name + "/", depth + 1);
      } else if (Formats.SCAN_RE.test(name)) {
        const old = refresh ? existing.get(rel + name) : null;
        if (old) {
          seen.add(old);
          if (old.phase === "done" || old.phase === "busy") continue;
          if (old.phase === "error") { old.handle = h; old.parent = dir; retryItem(old); continue; }     // odświeżenie ponawia nieudane analizy
          try {
            const f = await h.getFile();
            if (old.mtime != null && (f.size !== old.size || f.lastModified !== old.mtime)) changed.push([old, h, dir, rel, name]);
            else { old.handle = h; old.parent = dir; }
          } catch (e) {}
        } else { addItem(src, h, dir, rel, name); added++; }
      }
    }
  };
  try { await walk(src.handle, "", 0); src.state = "scanned"; }
  catch (e) {
    src.state = "error"; src.err = e.message;
    console.error(`Sortownik: błąd odczytu folderu „${src.name}”`, e);
    toast(`Błąd odczytu folderu „${src.name}”: ${e.message}`, "err");
  } finally { scanRelease(); }
  if (refresh && src.state !== "error") {
    const gone = [...existing.values()].filter(it => !seen.has(it) && it.phase !== "done" && it.phase !== "busy");
    removeItems(new Set([...gone, ...changed.map(c => c[0])]));
    for (const [, h, dir, rel, name] of changed) addItem(src, h, dir, rel, name);
    toast(`Odświeżono „${src.name}”: nowe ${added + changed.length}, usunięte ${gone.length}.`);
  }
  dirty("sideStruct", "status", "view");
}
function removeItems(set) {
  if (!set.size) return;
  const sizes = new Set();
  for (const it of set) {
    it.removed = true; S.byId.delete(it.id); if (S.byKey.get(it.key) === it) S.byKey.delete(it.key); S.checked.delete(it.id); S.thumbs.delete(it.id);
    if (it.size) sizes.add(it.size);
  }
  pool.clear(j => j.it && set.has(j.it));
  S.items = S.items.filter(it => !set.has(it));
  for (const sz of sizes) { const g = bySize.get(sz); if (g) bySize.set(sz, g.filter(i => !i.removed)); scheduleDup(sz); }
  if (S.sel != null && !S.byId.has(S.sel)) S.sel = null;
  dirty("viewFull", "side", "status", "detail");
}
function removeSource(src) {
  src.removed = true;
  removeItems(new Set(S.items.filter(it => it.src === src)));
  S.sources = S.sources.filter(s => s !== src); saveSources();
  dirty("viewFull", "sideStruct", "status", "detail");
}
function addItem(src, handle, parent, relDir, name) {
  const it = { id: S.nextId++, key: `${src.id}|${relDir}${name}`, src, handle, parent, relDir, name, relPath: relDir + name, size: 0, mtime: 0,
               phase: "queued", running: false, res: null, cat: null, userSet: false, dupOf: null, aErr: null, oErr: null, done: null };
  S.items.push(it); S.byId.set(it.id, it); S.byKey.set(it.key, it); src.found++;
  prepQ.push(it); pumpPrep();
  dirty("view", "side", "status");
}

/* pamięć podręczna: plik bez zmian (źródło, ścieżka, rozmiar, data) = wynik bez ponownej analizy */
const prepQ = []; let prepActive = 0;
const PREP_LIMIT = Math.min(16, Math.max(4, (navigator.hardwareConcurrency || 4) * 2));
function pumpPrep() {
  while (prepActive < PREP_LIMIT && prepQ.length) {
    const it = prepQ.shift(); prepActive++;
    prepare(it).finally(() => { prepActive--; pumpPrep(); });
  }
}
async function prepare(it) {
  if (it.removed) return;
  try { const f = await it.handle.getFile(); it.size = f.size; it.mtime = f.lastModified; }
  catch (e) { return fail(it, e); }
  registerSize(it);
  it.okey = `${it.key}|${it.size}|${it.mtime}`;
  it.ckey = `${Engine.ENGINE_VERSION}|${it.okey}`;
  const [c, o, nm] = await Promise.all([DB.get("cache", it.ckey), DB.get("overrides", it.okey), DB.get("names", it.okey)]);
  if (it.removed) return;
  if (typeof nm === "string") it.nameUser = nm;
  const dr = S.dupRes[it.okey]; if (dr) { it.dupKeep = !!dr.keep; it.dupAct = dr.act || undefined; }
  if (o && S.catMap.has(o)) { it.cat = o; it.userSet = true; }
  if (c) {
    setResult(it, c);
    const now = Date.now(), used = c._cacheUsed || c._cacheT || 0;
    if (!used || now - used > 7 * 864e5) DB.put("cache", it.ckey, { ...it.res, _cacheT: c._cacheT || now, _cacheUsed: now });
    if (c.stage === 1 && Engine.needsDeep(c)) { it.phase = "refining"; enqueue(it, 1); } else finish(it, false);
  } else enqueue(it, 1);
}
function enqueue(it, stage) {
  if (!pool.pending() && !pool.running()) S.doneTimes = [];     // nowa partia — nowy pomiar szybkości
  const job = { it, stage, exclusive: exclusiveFor(it.name),
    run: w => runJob(job, w), onError: e => { it.running = false; fail(it, e); } };
  pool.push(job, stage === 1 ? "s1" : "s2");
}
const stale = it => it.removed || it.phase === "done" || it.phase === "busy";
async function runJob(job, w) {
  const it = job.it;
  if (stale(it)) return;
  if (!it.res) it.phase = "analyzing";
  it.running = true; dirty("rows", "status");
  const file = await it.handle.getFile();
  const r = await Engine.analyze(file, it.name, w, job.stage === 1 ? null : (it.raw || null));
  it.running = false;
  if (stale(it)) { it.raw = null; return; }        // plik przeniesiony lub źródło usunięte w trakcie analizy
  if (job.stage === 1 && Engine.needsDeep(r)) {
    setResult(it, r); it.raw = r; it.phase = "refining"; enqueue(it, 2); touched(it);
  } else { it.raw = null; setResult(it, r); finish(it, true); }
}
function setResult(it, r) {
  const { raw, _cacheT, _cacheUsed, ...rest } = r;
  it.res = rest; it.aErr = null;
  if (it.phase !== "done" && it.phase !== "busy") it.phase = "ready";
  if (!it.userSet) it.cat = autoCat(it);
  touched(it);
}
// ponowna analiza pliku z błędem (np. przekroczony czas przy wielu dużych plikach naraz)
function retryItem(it) {
  if (!it || it.removed || it.phase === "done" || it.phase === "busy" || it.running) return false;
  it.aErr = null; it.raw = null; it.res = null; it.phase = "queued"; it.ocrState = null;
  if (!it.userSet) it.cat = null;
  touched(it); enqueue(it, 1); dirty("status", "side");
  return true;
}
function retryErrors() { let n = 0; for (const it of S.items) if (it.phase === "error" && retryItem(it)) n++; if (n) toast(`Ponawiam analizę: ${files(n)}.`); }
function finish(it, fresh) {
  if (it.phase === "refining") it.phase = "ready";
  requestOcr(it);
  requestLookup(it);
  if (fresh) { if (it.ckey) DB.put("cache", it.ckey, { ...it.res, _cacheT: Date.now(), _cacheUsed: Date.now() }); S.doneTimes.push(performance.now()); }
  touched(it);
}
function fail(it, e) {
  if (it.removed) return;
  const n = e && e.name;
  it.aErr = n === "PasswordException" ? "plik zabezpieczony hasłem" : n === "InvalidPDFException" ? "uszkodzony plik lub to nie jest PDF"
    : n === "NotFoundError" ? "plik został przeniesiony lub usunięty"
    : n === "NotReadableError" ? "nie można odczytać pliku (zmieniony lub przeniesiony podczas analizy?)"
    : /central directory|zip file|local file header|invalid signature/i.test(e && e.message) ? "uszkodzony plik (błędne archiwum ZIP)"
    : (e && e.message) || String(e);
  if (it.phase !== "done") it.phase = "error";
  it.raw = null;
  if (!it.userSet) it.cat = autoCat(it);
  touched(it);
}

