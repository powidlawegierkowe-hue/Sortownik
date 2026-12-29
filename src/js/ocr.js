/* ============================================================
   Ocr — rozpoznawanie tekstu w skanach (Tesseract.js 7, Apache-2.0)
   Biblioteka główna jest osadzona w pliku; wątek, rdzeń WebAssembly i dane języków pol/eng
   są pobierane przy pierwszym użyciu OCR i weryfikowane SHA-384. Modele językowe pozostają w IndexedDB.
   PDF-y z cyfrową warstwą tekstową korzystają z ekstrakcji tytułu/autora całkowicie offline.
   ============================================================ */
const Ocr = (() => {
  "use strict";
  const VER = "7.0.0";
  // Pliki pobierane z jsDelivr są sprawdzane skrótem SHA-384 (Subresource Integrity) — podmieniony plik zostanie odrzucony.
  const CDN = "https://cdn.jsdelivr.net/npm/";
  const FILES = {
    worker: [`tesseract.js@${VER}/dist/worker.min.js`, "sha384-iUyp1FxLBc4DYaSwxT1/G6elMdSh3vvQffNSmMiySoXDpk2XfS9ZcM4RjPSiqiw3"],
    coreSimd: [`tesseract.js-core@${VER}/tesseract-core-simd-lstm.wasm.js`, "sha384-1PHRxr8cs/w6IDh6HZYHEHS+Li9cfjahWYKnioD1xvjs7wZD20qpwhD2+ZvhDmHU"],
    core: [`tesseract.js-core@${VER}/tesseract-core-lstm.wasm.js`, "sha384-ljppwjVnA7rpAU/v9enQiR6pXDStaEAYw9I+7ddiEynJcmDNnjHCmcvizBeO3cSA"],
    pol: ["@tesseract.js-data/pol@1.0.0/4.0.0_best_int/pol.traineddata.gz", "sha384-2CKxwXI7//OlArAuo2Sr69vczHCUSs4kElZB4CGRR5uvTF5x7hwaUeJ0Woiboz/5"],
    eng: ["@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz", "sha384-JI+fraGAoc5GBGIliuqzHRnP1nJyrukg5ggNSBv/TO+YOVj+6Te6XXQOx7ia10xq"]
  };
  const CACHE_PATH = "sortownik-v2";                   // własna część pamięci Tesseract.js — tylko sprawdzone dane
  const LANGS = ["pol", "eng"];
  let worker = null, initP = null, activeLang = "pol+eng", generation = 0;
  const st = { state: "off", progress: 0, status: "", error: null };
  const listeners = new Set();
  const emit = () => listeners.forEach(f => { try { f(st); } catch (e) {} });
  const SIMD = (() => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } })();

  async function fetchVerified([path, integrity]) {
    const opt = { credentials: "omit", referrerPolicy: "no-referrer" };
    let r;
    try { r = await fetch(CDN + path, { ...opt, integrity, cache: "force-cache" }); }
    catch (e) {
      // przy niezgodnym skrócie przeglądarka zgłasza ogólny błąd sieci — sprawdzamy, co faktycznie przyszło (plik nie jest uruchamiany)
      let bad = false;
      try {
        const r2 = await fetch(CDN + path, { ...opt, cache: "no-store" });
        if (r2.ok) { const h = await crypto.subtle.digest("SHA-384", await r2.arrayBuffer()); bad = "sha384-" + btoa(String.fromCharCode(...new Uint8Array(h))) !== integrity; }
      } catch (x) {}
      if (bad) throw new Error(`plik ${path.split("/").pop()} z jsDelivr nie zgadza się z oczekiwanym skrótem SHA-384`);
      throw e;
    }
    if (!r.ok) throw new Error(`nie pobrano ${path.split("/").pop()} (HTTP ${r.status})`);
    return r.arrayBuffer();
  }
  // pamięć danych języków Tesseract.js (idb-keyval: baza „keyval-store”, magazyn „keyval”)
  function kvStore(mode, fn) {
    return new Promise((res, rej) => {
      const rq = indexedDB.open("keyval-store");
      rq.onupgradeneeded = () => { if (!rq.result.objectStoreNames.contains("keyval")) rq.result.createObjectStore("keyval"); };
      rq.onerror = () => rej(rq.error);
      rq.onsuccess = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains("keyval")) {         // baza bez magazynu — dodaj go w nowej wersji
          const v = db.version + 1; db.close();
          const r2 = indexedDB.open("keyval-store", v);
          r2.onupgradeneeded = () => r2.result.createObjectStore("keyval");
          r2.onerror = () => rej(r2.error);
          r2.onsuccess = () => run(r2.result);
        } else run(db);
      };
      function run(db) {
        const t = db.transaction("keyval", mode), req = fn(t.objectStore("keyval"));
        t.oncomplete = () => { db.close(); res(req && req.result); };
        t.onerror = t.onabort = () => { db.close(); rej(t.error); };
      }
    });
  }
  async function matchesIntegrity(data, integrity) {
    if (!data || !integrity || !crypto.subtle) return false;
    try {
      const u8 = data instanceof Uint8Array ? data : data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer || data);
      const h = await crypto.subtle.digest("SHA-384", u8);
      return "sha384-" + btoa(String.fromCharCode(...new Uint8Array(h))) === integrity;
    } catch (e) { return false; }
  }
  async function ensureLang(lang, share) {
    const key = `${CACHE_PATH}/${lang}.traineddata`, integrity = FILES[lang][1];
    const have = await kvStore("readonly", s => s.get(key)).catch(() => undefined);
    if (have && await matchesIntegrity(have, integrity)) return;
    if (have) await kvStore("readwrite", s => s.delete(key)).catch(() => {});
    const buf = await fetchVerified(FILES[lang]);
    const u8 = new Uint8Array(buf);
    if (!(await matchesIntegrity(u8, integrity))) throw new Error(`model języka ${lang} nie przeszedł kontroli integralności`);
    await kvStore("readwrite", s => s.put(u8, key));
    st.progress = Math.min(0.9, st.progress + share); emit();
  }

  function init() {
    if (initP) return initP;
    if (typeof Tesseract === "undefined") return Promise.reject(new Error("brak biblioteki Tesseract.js"));
    const gen = generation;
    st.state = "loading"; st.error = null; st.progress = 0; emit();
    initP = (async () => {
      try {
        const [wbuf, cbuf] = await Promise.all([fetchVerified(FILES.worker), fetchVerified(SIMD ? FILES.coreSimd : FILES.core)]);
        st.progress = 0.4; emit();
        for (const l of LANGS) await ensureLang(l, 0.25);
        // rdzeń i wątek w jednym skrypcie: przy file:// wątek nie może doczytać drugiego adresu blob:,
        // a gdy TesseractCore jest już zdefiniowany, Tesseract.js nie pobiera rdzenia sam
        const workerUrl = URL.createObjectURL(new Blob([cbuf, "\n;\n", wbuf], { type: "text/javascript" }));
        let created;
        try {
          created = await Tesseract.createWorker(LANGS, 1, {
            workerPath: workerUrl, workerBlobURL: false, corePath: "osadzony-rdzen.js",
            cachePath: CACHE_PATH, cacheMethod: "readOnly", langPath: "https://invalid.invalid/brak-danych",
            logger: m => { if (gen === generation && m) { st.status = m.status || st.status; if (typeof m.progress === "number") st.progress = Math.max(st.progress, 0.9 + Math.max(0, Math.min(1, m.progress)) * 0.1); emit(); } },
            errorHandler: e => console.warn("Sortownik: OCR", e)
          });
        } finally { try { URL.revokeObjectURL(workerUrl); } catch (e) {} }
        if (gen !== generation) { try { await created.terminate(); } catch (e) {} throw new Error("OCR został zatrzymany"); }
        worker = created;
        // AUTO (PSM 3) jest lepsze dla stron tytułowych z oddzielnymi blokami (autor w rogu, tytuł pośrodku).
        activeLang = "pol+eng";
        await worker.setParameters({ preserve_interword_spaces: "1", tessedit_pageseg_mode: "3" });
        if (gen !== generation) { try { await worker.terminate(); } catch (e) {} worker = null; throw new Error("OCR został zatrzymany"); }
        st.state = "ready"; st.progress = 1; emit();
        return true;
      } catch (e) {
        if (gen !== generation) throw new Error("OCR został zatrzymany");
        st.state = "error"; st.error = (e && e.message) || String(e); initP = null; worker = null; emit();
        const integ = /skrótem/.test(st.error);
        throw new Error(integ ? "odrzucono pobrany plik OCR: " + st.error + " — mógł zostać podmieniony, OCR nie został uruchomiony"
          : "nie udało się uruchomić OCR (" + st.error + ") — przy pierwszym uruchomieniu potrzebne jest połączenie z internetem");
      }
    })();
    return initP;
  }

  // rozpoznanie jednej strony; wynik: słowa z położeniem (piksele obrazu)
  let chain = Promise.resolve();
  function recognize(canvas, opts = {}) {
    const gen = generation;
    const job = chain.then(async () => {
      if (gen !== generation) throw new Error("OCR został zatrzymany");
      await init();
      if (gen !== generation || !worker) throw new Error("OCR został zatrzymany");
      const w = worker;
      // Każde zadanie ustawia tryb jawnie, bo worker jest współdzielony. AUTO=3 dla całej strony,
      // SPARSE_TEXT=11 dla wycinka górnej części strony tytułowej.
      const psm = String(opts.psm || 3);
      const lang = opts.lang === "pol" ? "pol" : opts.lang === "eng" ? "eng" : "pol+eng";
      if (lang !== activeLang && w.reinitialize) { await w.reinitialize(lang); if (gen !== generation) throw new Error("OCR został zatrzymany"); activeLang = lang; }
      await w.setParameters({ preserve_interword_spaces: "1", tessedit_pageseg_mode: psm });
      if (gen !== generation) throw new Error("OCR został zatrzymany");
      const { data } = await w.recognize(canvas, {}, { blocks: true, text: true });
      const lines = [];
      for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
        const words = (l.words || []).filter(w => w.text && w.text.trim() && w.confidence >= 15)
          .map(w => ({ t: String(w.text || "").normalize("NFC"), x0: w.bbox.x0, x1: w.bbox.x1 }));
        if (words.length) lines.push({ y0: l.bbox.y0, y1: l.bbox.y1, words, conf: l.confidence });
      }
      // Nie polegamy wyłącznie na strukturze blocks. Tesseract potrafi poprawnie zwrócić data.text,
      // a jednocześnie pominąć drobny blok w danych geometrycznych. Surowe linie są drugim źródłem.
      const rawLines = String(data.text || "").normalize("NFC").split(/\r?\n/).map(x => x.replace(/\s+/g, " ").trim()).filter(Boolean);
      return { lines, rawLines, conf: data.confidence, text: data.text || "" };
    });
    chain = job.catch(() => {});
    return job;
  }
  async function stop() {
    generation++;
    const w = worker; worker = null; initP = null; chain = Promise.resolve(); activeLang = "pol+eng";
    if (w) { try { await w.terminate(); } catch (e) {} }
    st.state = "off"; st.progress = 0; st.status = ""; emit();
  }

  return { init, recognize, stop, state: st, on: f => { listeners.add(f); return () => listeners.delete(f); }, LANGS, VER };
})();
