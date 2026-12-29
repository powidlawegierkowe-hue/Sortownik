const APP_VERSION = "@VERSION@", DB_SCHEMA = 3;
const $ = id => document.getElementById(id);
queueMicrotask(() => { if ($("appVersion")) $("appVersion").textContent = "v" + APP_VERSION; });
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtSize = b => b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : b >= 1e6 ? (b / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1e3)) + " kB";
const pl = (n, one, few, many) => n === 1 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? few : many;
const files = n => `${n.toLocaleString("pl-PL")} ${pl(n, "plik", "pliki", "plików")}`;
const ROW = 46;
const TYPE_LABEL = { artykul: "artykuł", ksiazka: "książka", material: "materiał", nuty: "nuty", chapter: "rozdział w pracy zbiorowej" };
const LANG_SHORT = { cyr: "CYR", cjk: "CJK", xx: "INNY", el: "EL", ar: "AR", he: "HE" };
const LANG_NAME = { pl: "polski", en: "angielski", de: "niemiecki", fr: "francuski", it: "włoski", es: "hiszpański",
  cyr: "cyrylica", el: "grecki", cjk: "chiński/japoński/koreański", ar: "arabski", he: "hebrajski", xx: "inny (alfabet łaciński)" };

/* Wspólne reguły tekstu i ścieżek — jedna implementacja dla UI, wyszukiwarki i folderów docelowych. */
const Text = Object.freeze({
  searchKey(v) { return String(v || "").toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l").replace(/\s+/g, " ").trim(); },
  color(v, fallback = "#64748b") { return /^#[0-9a-f]{6}$/i.test(String(v || "")) ? String(v) : fallback; },
  short(v, n = 72) { const x = String(v || ""); return x.length > n ? x.slice(0, Math.max(1, n - 1)) + "…" : x; }
});
const PathRules = (() => {
  const RESERVED = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\..*)?$/i;
  function sanitize(v) {
    let warn = "";
    const parts = String(v || "").split(/[\\/]+/).map(p => {
      let x = p.replace(/[<>:"|?*\u0000-\u001f]/g, "_").trim().replace(/[. ]+$/, "");
      if (x === "." || x === "..") { x = x.replace(/\./g, "_"); warn = "Niebezpieczny segment ścieżki został zmieniony."; }
      if (RESERVED.test(x)) { const old = x; x = x.replace(/^([^\s.]+)/, "$1_"); warn = `„${old}” to nazwa zastrzeżona w Windows — zmieniona na „${x}”.`; }
      if (x.length > 100) { x = x.slice(0, 100).trim(); warn = "Zbyt długa nazwa folderu została skrócona do 100 znaków."; }
      return x;
    }).filter(Boolean);
    const path = parts.join("/");
    if (path.length > 180) warn = "Bardzo długa ścieżka — w Windows razem z nazwą pliku może przekroczyć limit 260 znaków.";
    return { path, warn };
  }
  function assertPart(part) {
    if (!part || part === "." || part === ".." || /[\\/\u0000-\u001f]/.test(part)) throw new Error(`niebezpieczna nazwa folderu „${part || "(pusta)"}”`);
    return part;
  }
  return Object.freeze({ sanitize, assertPart });
})();
const Diagnostics = {
  entries: [],
  add(level, area, error, extra = "") {
    const msg = error && (error.stack || error.message) ? (error.stack || error.message) : String(error || "");
    this.entries.push({ t: new Date().toISOString(), level, area, msg, extra: String(extra || "") });
    if (this.entries.length > 120) this.entries.splice(0, this.entries.length - 120);
  },
  text() { return this.entries.map(x => `[${x.t}] ${x.level.toUpperCase()} ${x.area}${x.extra ? " · " + x.extra : ""}\n${x.msg}`).join("\n\n"); }
};
window.addEventListener("error", e => Diagnostics.add("error", "window", e.error || e.message));
window.addEventListener("unhandledrejection", e => Diagnostics.add("error", "promise", e.reason));

/* ---------------- IndexedDB: schemat z migracjami ---------------- */
const DB = {
  db: null, ok: false, warned: false,
  open() {
    return new Promise(res => {
      let rq;
      try { rq = indexedDB.open("sortownik-pdf", DB_SCHEMA); } catch (e) { console.warn("Sortownik: IndexedDB niedostępne", e); return res(null); }
      rq.onupgradeneeded = ev => {
        const d = rq.result, old = ev.oldVersion;
        if (old < 1) for (const s of ["kv", "cache", "overrides"]) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        if (old < 2) {                       // v3.2: dziennik operacji po jednym wpisie + statystyka trafności
          if (!d.objectStoreNames.contains("journal")) d.createObjectStore("journal");
          if (!d.objectStoreNames.contains("feedback")) d.createObjectStore("feedback");
        }
        if (old < 3 && !d.objectStoreNames.contains("names")) d.createObjectStore("names");     // v4: ręcznie ustawione nazwy plików
      };
      rq.onsuccess = () => { this.db = rq.result; this.ok = true; res(this.db); };
      rq.onerror = () => { console.warn("Sortownik: nie udało się otworzyć IndexedDB", rq.error); res(null); };
      rq.onblocked = () => console.warn("Sortownik: IndexedDB zablokowane przez inną kartę");
    });
  },
  tx(store, mode, fn) {
    if (!this.db) return Promise.resolve(mode === "readwrite" ? false : undefined);
    return new Promise(res => {
      try {
        const t = this.db.transaction(store, mode); const r = fn(t.objectStore(store));
        t.oncomplete = () => res(mode === "readwrite" ? true : r && r.result);
        t.onerror = t.onabort = () => { this.fail(store, t.error); res(mode === "readwrite" ? false : undefined); };
      } catch (e) { this.fail(store, e); res(mode === "readwrite" ? false : undefined); }
    });
  },
  fail(store, e) {
    console.warn(`Sortownik: błąd IndexedDB (${store})`, e);
    if (!this.warned) { this.warned = true; toast("Nie udało się zapisać danych w przeglądarce — ustawienia, pamięć analiz lub historia mogą nie zostać zachowane.", "err"); }
  },
  get(s, k) { return this.tx(s, "readonly", st => st.get(k)); },
  put(s, k, v) { return this.tx(s, "readwrite", st => st.put(v, k)); },
  del(s, k) { return this.tx(s, "readwrite", st => st.delete(k)); },
  clear(s) { return this.tx(s, "readwrite", st => st.clear()); },
  all(s, range) {
    if (!this.db) return Promise.resolve(null);
    return new Promise(res => {
      const out = [];
      try {
        const rq = this.db.transaction(s, "readonly").objectStore(s).openCursor(range || null);
        rq.onsuccess = () => { const c = rq.result; if (c) { out.push([c.key, c.value]); c.continue(); } else res(out); };
        rq.onerror = () => res(null);                 // null = błąd odczytu (odróżnia od pustej listy)
      } catch (e) { res(null); }
    });
  },
  deleteWhere(s, pred) {
    if (!this.db) return Promise.resolve(0);
    return new Promise(res => {
      let n = 0;
      try {
        const t = this.db.transaction(s, "readwrite"), rq = t.objectStore(s).openCursor();
        rq.onsuccess = () => { const c = rq.result; if (c) { if (pred(c.value, c.key)) { c.delete(); n++; } c.continue(); } };
        t.oncomplete = () => res(n); t.onerror = () => res(n);
      } catch (e) { res(n); }
    });
  }
};

