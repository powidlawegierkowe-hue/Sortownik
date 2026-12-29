/* ---------------- Kategorie ---------------- */
const BUILTIN = [
  { key: "pl_ksiazki", label: "Polskie książki", folder: "Polskie książki", color: "#c2410c" },
  { key: "pl_artykuly", label: "Polskie artykuły", folder: "Polskie artykuły", color: "#db2777" },
  { key: "en_ksiazki", label: "Angielskie książki", folder: "Angielskie książki", color: "#2563eb" },
  { key: "en_artykuly", label: "Angielskie artykuły", folder: "Angielskie artykuły", color: "#0891b2" },
  { key: "materialy", label: "Materiały", folder: "Materiały", color: "#7c3aed" },
  { key: "nuty", label: "Nuty", folder: "Nuty", color: "#059669" },
  { key: "inne", label: "Inne", folder: "Inne", color: "#64748b" },
  { key: "do_sprawdzenia", label: "Do sprawdzenia", folder: "Do sprawdzenia", color: "#ca8a04" },
  { key: "duplikaty", label: "Duplikaty", folder: "Duplikaty", color: "#a21caf" }
];
const VALID_KEY = /^c_[a-z0-9]{1,24}$/;
const EXTRA_COLORS = ["#9333ea", "#e11d48", "#0d9488", "#65a30d", "#ea580c", "#4f46e5", "#be185d"];
const DEFAULT_SETTINGS = { mode: "copy", threshold: 0.6, toReview: true, preserve: false, workers: 0, dupFolder: true, dupStrategy: "source-name", dupSourcePriority: {}, theme: "light", firstRunDone: false,
  rename: true, nameTemplate: "{autor} - {tytuł} ({rok})", nameMin: "mid", online: false, ocr: false,
  autoThreshold: false, thresholdTarget: Calibration.DEFAULTS.target };
const SETTING_ENUMS = { mode: ["copy", "move"], theme: ["auto", "light", "dark"], nameMin: ["high", "mid"], dupStrategy: ["source-name", "best-name", "oldest"] };
/* ustawienia z pamięci lub importu: tylko znane klucze, właściwe typy i dozwolone wartości */
function normalizeSettings(src) {
  const out = { ...DEFAULT_SETTINGS };
  if (src && typeof src === "object") for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in src && typeof src[k] === typeof DEFAULT_SETTINGS[k]) out[k] = src[k];
  for (const [k, allowed] of Object.entries(SETTING_ENUMS)) if (!allowed.includes(out[k])) out[k] = DEFAULT_SETTINGS[k];
  out.threshold = Number.isFinite(out.threshold) ? Math.min(0.95, Math.max(0.3, out.threshold)) : DEFAULT_SETTINGS.threshold;
  if (![0, 1, 2, 3, 4, 6, 8].includes(out.workers)) out.workers = 0;
  if (!Calibration.TARGETS.includes(out.thresholdTarget)) out.thresholdTarget = DEFAULT_SETTINGS.thresholdTarget;
  if (!out.dupSourcePriority || Array.isArray(out.dupSourcePriority)) out.dupSourcePriority = {};
  if (!out.nameTemplate.trim()) out.nameTemplate = DEFAULT_SETTINGS.nameTemplate;
  return out;
}

/* ---------------- Stan ---------------- */
const S = {
  sources: [], known: [], out: null, outPerm: "granted", quick: null,
  cats: [], catMap: new Map(),
  items: [], byId: new Map(), byKey: new Map(), nextId: 1,
  view: [], sel: null, anchor: null, checked: new Set(),
  filter: { cat: null, cats: [], status: "all", q: "", qKey: "" }, sort: "found", sortStale: false,
  settings: { ...DEFAULT_SETTINGS },
  dupRes: {}, pubDupDismiss: {}, dupScanning: false, dupScanProgress: null, batches: [], running: false, stopOps: false, doneTimes: [], thumbs: new Map(), lastReport: null, wasBusy: false
};
const SORTOWNIK_TRASH = "_Kosz Sortownika";
const autoWorkers = () => Math.min(6, Math.max(2, (navigator.hardwareConcurrency || 4) - 1));
let pool;
const Layout = { side: 276, detail: 360 };
function applyLayout() {
  document.documentElement.style.setProperty("--side-w", Layout.side + "px");
  document.documentElement.style.setProperty("--detail-w", Layout.detail + "px");
}
async function saveLayout() {
  if (!DB.ok) return;
  try { await DB.put("kv", "layout", { side: Layout.side, detail: Layout.detail }); } catch (e) {}
}
function startSplitDrag(which, ev) {
  if (matchMedia("(max-width: 1180px)").matches) return;
  ev.preventDefault();
  const app = $("app"), side = $("splitSide"), detail = $("splitDetail");
  const minSide = 220, maxSide = Math.min(520, innerWidth - 420);
  const minDetail = 260, maxDetail = Math.min(720, innerWidth - 320);
  const move = e => {
    if (which === "side") Layout.side = Math.max(minSide, Math.min(maxSide, e.clientX));
    else Layout.detail = Math.max(minDetail, Math.min(maxDetail, innerWidth - e.clientX));
    applyLayout();
  };
  const up = async () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    side.classList.remove("drag"); detail.classList.remove("drag");
    await saveLayout();
  };
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
  (which === "side" ? side : detail).classList.add("drag");
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up, { once: true });
}
function initSplitters() {
  $("splitSide").addEventListener("pointerdown", e => startSplitDrag("side", e));
  $("splitDetail").addEventListener("pointerdown", e => startSplitDrag("detail", e));
  applyLayout();
}
function toggleSidebar(force) {
  if (!matchMedia("(max-width: 1719px)").matches) return;
  const app = $("app"), hide = force == null ? !app.classList.contains("side-hidden") : !!force;
  app.classList.toggle("side-hidden", hide);
  $("sideToggle").setAttribute("aria-pressed", hide ? "true" : "false");
}
$("sideToggle").onclick = () => toggleSidebar();
matchMedia("(min-width: 1720px)").addEventListener?.("change", e => { if (e.matches) { $("app").classList.remove("side-hidden"); $("sideToggle").setAttribute("aria-pressed", "false"); } });

function setCats(list) {
  S.cats = list; S.catMap = new Map(list.map(c => [c.key, c]));
  S.cats.forEach((c, i) => c.hotkey = i < 9 ? String(i + 1) : null);
}
const saveCats = () => DB.put("kv", "categories", S.cats.map(({ key, label, folder, color, custom }) => ({ key, label, folder, color, custom })));
const saveSettings = () => DB.put("kv", "settings", S.settings);
const saveSources = () => DB.put("kv", "sources", S.sources.map(s => ({ id: s.id, name: s.name, handle: s.handle })));

/* ---------------- Fazy i reguły ---------------- */
const PENDING = new Set(["queued", "analyzing", "refining"]);
function autoCat(it) {
  // duplikat: decyzja użytkownika (do „Duplikaty” / pominąć) ma pierwszeństwo przed ustawieniem ogólnym
  if (it.dupOf && (it.dupAct === "folder" || (!it.dupAct && S.settings.dupFolder))) return "duplikaty";
  if (it.res) return it.res.category;
  return it.phase === "error" ? "do_sprawdzenia" : null;
}
function isUncertain(it) {
  if (it.phase !== "ready" || it.userSet || !it.res) return false;
  if (it.cat === "duplikaty" && it.dupOf) return false;
  return it.res.conf < S.settings.threshold || it.cat === "do_sprawdzenia";
}
/* kategoria, której faktycznie użyje sortowanie (także w filtrach i licznikach) */
function effectiveCat(it) {
  if (!it.cat) return null;
  if (!it.userSet && it.cat !== "duplikaty" && S.settings.toReview && it.res && it.res.conf < S.settings.threshold) return "do_sprawdzenia";
  return it.cat;
}
/* czy plik może teraz zostać przeniesiony/skopiowany; jeśli nie — dlaczego */
function blockReason(it) {
  if (it.running) return "analysis";
  if (it.phase === "queued" || it.phase === "analyzing") return "analysis";
  if (it.phase === "refining" && !it.userSet) return "refining";
  if ((it.ocrState === "queued" || it.ocrState === "running") && !it.userSet) return "refining";   // czeka na OCR
  if (it.phase === "busy" || it.phase === "done") return "done";
  if (it.dupOf && it.dupAct === "skip") return "dupskip";                  // duplikat, który ma zostać w źródle
  if (it.phase === "error" && /przeniesiony lub usunięty/.test(it.aErr || "")) return "missing";
  return null;
}
const searchKey = Text.searchKey;
function searchHay(it) {
  const m = it.res && it.res.meta || {};
  const sig = [it.name, targetName(it), it.relDir, m.titleGuess || "", m.authorGuess || "", m.pdfTitle || "", m.pdfAuthor || ""].join("\u001f");
  if (it._searchSig !== sig) { it._searchSig = sig; it._searchHay = searchKey(sig); }
  return it._searchHay || "";
}
function passes(it) {
  const f = S.filter, eff = effectiveCat(it);
  if (f.cat && eff !== f.cat) return false;
  if (f.cats && f.cats.length && !f.cats.includes(eff)) return false;
  switch (f.status) {
    case "uncertain": if (!isUncertain(it)) return false; break;
    case "sure": if (it.phase !== "ready" || isUncertain(it)) return false; break;
    case "pending": if (!PENDING.has(it.phase)) return false; break;
    case "dups": if (!it.dupOf) return false; break;
    case "done": if (it.phase !== "done") return false; break;
    case "error": if (!(it.phase === "error" || it.oErr)) return false; break;
  }
  if (f.q) {
    const hay = searchHay(it), q = f.qKey || searchKey(f.q);
    if (!q.split(/\s+/).filter(Boolean).every(w => hay.includes(w))) return false;
  }
  return true;
}
const catOrder = k => { const i = S.cats.findIndex(c => c.key === k); return i < 0 ? 999 : i; };
const collator = new Intl.Collator("pl", { numeric: true, sensitivity: "base" });
function sortItems(arr) {
  const s = S.sort;
  if (s === "found") return arr;
  const a = arr.slice();
  if (s === "conf") a.sort((x, y) => (x.res ? (x.userSet ? 2 : x.res.conf) : 3) - (y.res ? (y.userSet ? 2 : y.res.conf) : 3));
  if (s === "name") a.sort((x, y) => collator.compare(x.name, y.name));
  if (s === "cat") a.sort((x, y) => catOrder(effectiveCat(x)) - catOrder(effectiveCat(y)) || collator.compare(x.name, y.name));
  if (s === "pages") a.sort((x, y) => (y.res ? y.res.pages : -1) - (x.res ? x.res.pages : -1));
  if (s === "size") a.sort((x, y) => y.size - x.size);
  if (s === "mtime") a.sort((x, y) => y.mtime - x.mtime);
  return a;
}
function rebuildView(full) {
  const list = S.items.filter(passes);
  if (full || S.sort === "found") { S.view = sortItems(list).map(i => i.id); S.sortStale = false; }
  else {
    const ids = new Set(list.map(i => i.id));
    const kept = S.view.filter(id => ids.has(id)); const keptSet = new Set(kept);
    const added = list.filter(i => !keptSet.has(i.id)).map(i => i.id);
    if (added.length) S.sortStale = true;
    S.view = kept.concat(added);
  }
}
function touched(it) {                  // każda zmiana danych pliku: odśwież widok; przy sortowaniu innym niż „znalezienia” — oznacz jako nieaktualne
  if (S.sort !== "found") S.sortStale = true;
  dirty("view", "rows", "side", "status");
  if (S.sel === it.id) dirty("detail");
}

/* ---------------- Odświeżanie UI (zbiorcze) ---------------- */
const D = { view: false, viewFull: false, rows: false, side: false, sideStruct: false, detail: false, status: false };
let uiTimer = 0;
function dirty(...kinds) {
  for (const k of kinds) D[k] = true;
  if (!uiTimer) uiTimer = setTimeout(() => { uiTimer = 0; requestAnimationFrame(flush); }, 60);
}
function flushNow() { clearTimeout(uiTimer); uiTimer = 0; flush(); }
function flush() {
  if (D.view || D.viewFull) { rebuildView(D.viewFull); D.rows = true; }
  if (D.sideStruct) { renderSources(); renderCats(); }
  if (D.side || D.sideStruct) updateCounts();
  if (D.rows) { renderRows(); renderBulk(); }
  if (D.detail) renderDetail();
  if (D.status || D.side) renderStatus();
  if (V.open && (D.rows || D.detail)) viewerChrome();
  for (const k in D) D[k] = false;
}
function announce(msg) { const a = $("announce"); a.textContent = ""; setTimeout(() => a.textContent = msg, 50); }

