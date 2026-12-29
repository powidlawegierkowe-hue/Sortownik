/* ============================================================
   SILNIK ANALIZY DOKUMENTÓW (PDF + formaty e-booków i biurowe przez Formats)
   - pdf.js wbudowany, wątki robocze z Blob URL (działa z file://)
   - odczyt tylko potrzebnych fragmentów pliku (PDFDataRangeTransport)
   - pula wątków + kolejka priorytetów (pilne > etap 1 > etap 2)
   - cechy: indeks tekstu ciągłego, pokrycie strony tekstem, wypunktowania,
     orientacja stron, język per strona, sygnały nut, DOI/ISBN/ISSN, tytuł/autor
   - klasyfikator punktowy z uzasadnieniem
   ============================================================ */
const Engine = (() => {
  "use strict";
  const ENGINE_VERSION = 14;
  const SMALL_FILE = 3 * 1024 * 1024;        // mniejsze pliki czytamy w całości (mniej przełączeń)
  const JOB_TIMEOUT = 90000;

  // pdf.js 6 jest modułem ES: ładujemy go z tekstu osadzonego w pliku (blob:), tak samo wątek roboczy.
  // Dekodery skanów JPX/JBIG2 (wasm) są osadzone i podawane przez własną fabrykę danych — bez sieci.
  let pdfjsLib = null, workerUrl = null, BlobRangeTransport = null, EmbeddedData = null;
  const WASM = {};
  const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function init() {
    const libEl = document.getElementById("pdfjs-src"), wEl = document.getElementById("pdfjs-worker-src"), wasmEl = document.getElementById("pdfjs-wasm");
    const libUrl = URL.createObjectURL(new Blob([libEl.textContent], { type: "text/javascript" }));
    try { pdfjsLib = await import(libUrl); }
    finally { try { URL.revokeObjectURL(libUrl); } catch (e) {} }
    workerUrl = URL.createObjectURL(new Blob([wEl.textContent], { type: "text/javascript" }));
    if (wasmEl) { for (const [k, v] of Object.entries(JSON.parse(wasmEl.textContent))) WASM[k] = fromB64(v); wasmEl.remove(); }
    libEl.remove(); wEl.remove();
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
    // Odczyt fragmentów pliku na żądanie pdf.js. Błąd odczytu (plik przeniesiony / zmieniony
    // w trakcie) przerywa analizę od razu, zamiast czekać na limit czasu.
    BlobRangeTransport = class extends pdfjsLib.PDFDataRangeTransport {
      constructor(file) { super(file.size, null); this.file = file; this.error = null; this.onFail = null; }
      requestDataRange(begin, end) {
        this.file.slice(begin, end).arrayBuffer()
          .then(b => this.onDataRange(begin, new Uint8Array(b)))
          .catch(e => {
            if (this.error) return;
            this.error = e;
            console.warn("Sortownik: błąd odczytu fragmentu pliku", this.file.name, e);
            this.onFail && this.onFail(e);
          });
      }
    };
    EmbeddedData = class {
      constructor() {}
      async fetch({ kind, filename }) {
        if (kind === "wasmUrl" && WASM[filename]) return WASM[filename].slice();
        throw new Error(`brak osadzonych danych: ${kind}/${filename}`);
      }
    };
    LangML.init(false).catch(() => {});          // model już pobrany → użyj od razu; pobranie wymaga kliknięcia w Ustawieniach
    return pdfjsLib.version;
  }
  function newWorker() {
    return new pdfjsLib.PDFWorker({ port: new Worker(workerUrl), verbosity: 0 });   // zwykły wątek — moduły są blokowane przy file://
  }


  async function openDoc(file, worker, opts = {}) {
    const p = { worker, disableAutoFetch: true, disableStream: true, isEvalSupported: false, enableScripting: false,
                disableFontFace: !opts.fonts, verbosity: 0, stopAtErrors: false,
                BinaryDataFactory: EmbeddedData, useWorkerFetch: false };
    let rt = null;
    if (file.size <= SMALL_FILE) p.data = new Uint8Array(await file.arrayBuffer());
    else { rt = new BlobRangeTransport(file); p.range = rt; p.length = file.size; p.rangeChunkSize = 131072; }
    const task = pdfjsLib.getDocument(p);
    if (rt) { task._rt = rt; rt.onFail = () => { try { task.destroy(); } catch (e) {} }; }
    return task;
  }
  const readError = (task, e) => (task && task._rt && task._rt.error) || e;

  function withTimeout(promise, ms, onTimeout) {
    let t;
    return Promise.race([
      promise.finally(() => clearTimeout(t)),
      new Promise((_, rej) => { t = setTimeout(() => { onTimeout && onTimeout(); rej(new Error("przekroczono czas analizy")); }, ms); })
    ]);
  }

  /* ---------------- Pula wątków ---------------- */
  class Pool {
    constructor(size) {
      this.size = size; this.slots = []; this.q = { urgent: [], s1: [], s2: [] };
      this.paused = false; this.onIdle = null; this.onChange = null; this.s1Streak = 0;
      this.exclusiveActive = new Set();
    }
    setSize(n) {
      this.size = n;
      // zwolnij bezczynne wątki ponad limit (zajęte zostaną zwolnione po zakończeniu zadania)
      for (let i = this.slots.length - 1; i >= n; i--) {
        const sl = this.slots[i];
        if (!sl.busy) { if (sl.worker) try { sl.worker.destroy(); } catch (e) {} this.slots.splice(i, 1); }
      }
      this.pump();
    }
    push(job, lane = "s1") { this.q[lane].push(job); this.pump(); }
    promote(pred) {
      for (const lane of ["s1", "s2"]) {
        const i = this.q[lane].findIndex(pred);
        if (i >= 0) { this.q.urgent.push(this.q[lane].splice(i, 1)[0]); return true; }
      }
      return false;
    }
    pending() { return this.q.urgent.length + this.q.s1.length + this.q.s2.length; }
    running() { return this.slots.filter(s => s.busy).length; }
    clear(pred) { for (const l in this.q) this.q[l] = this.q[l].filter(j => !pred(j)); }
    canRun(job) { return !job || !job.exclusive || !this.exclusiveActive.has(job.exclusive); }
    take(lane) {
      const q = this.q[lane], i = q.findIndex(j => this.canRun(j));
      return i >= 0 ? q.splice(i, 1)[0] : null;
    }
    // pilne > etap 1, ale co 4. zadanie z etapu 2 — żeby doprecyzowanie nie czekało na koniec tysięcy plików.
    // Zadania z tym samym `exclusive` (np. DJVU) pozostają w kolejce, zamiast zajmować wolne sloty i czekać na blokadę.
    next() {
      let job = this.take("urgent"); if (job) return job;
      if (this.q.s2.length && (this.s1Streak >= 3 || !this.q.s1.length)) {
        job = this.take("s2"); if (job) { this.s1Streak = 0; return job; }
      }
      job = this.take("s1"); if (job) { this.s1Streak++; return job; }
      job = this.take("s2"); if (job) { this.s1Streak = 0; return job; }
      return null;
    }
    pump() {
      while (this.slots.length < this.size) this.slots.push({ busy: false, worker: null, uses: 0 });
      for (const slot of this.slots) {
        if (slot.busy) continue;
        if (this.slots.indexOf(slot) >= this.size) continue;
        const job = this.paused ? this.take("urgent") : this.next();   // wstrzymanie dotyczy analizy — miniatury, OCR i autotest działają dalej
        if (!job) break;
        this.run(slot, job);
      }
      if (!this.paused && !this.running() && !this.pending() && this.onIdle) this.onIdle();
    }
    async run(slot, job) {
      slot.busy = true; slot.job = job;
      if (job.exclusive) this.exclusiveActive.add(job.exclusive);
      if (!slot.worker || slot.uses > 400) {       // okresowe odświeżenie wątku (pamięć)
        if (slot.worker) try { slot.worker.destroy(); } catch (e) {}
        slot.worker = newWorker(); slot.uses = 0;
      }
      slot.uses++;
      try { await job.run(slot.worker); }
      catch (e) {
        if (String(e && e.message).includes("Worker was destroyed")) { slot.worker = null; }
        job.onError && job.onError(e);
      }
      finally {
        if (job.exclusive) this.exclusiveActive.delete(job.exclusive);
        slot.busy = false; slot.job = null;
        const i = this.slots.indexOf(slot);
        if (i >= this.size) { if (slot.worker) try { slot.worker.destroy(); } catch (e) {} this.slots.splice(i, 1); }
        this.onChange && this.onChange(); this.pump();
      }
    }
  }

  /* ---------------- Tekst: linie i segmenty ---------------- */
  const repairText = TextFix.fix;
  function buildSegments(items) {
    const its = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const txt = repairText(it.str); if (!txt.trim()) continue;
      const [a, b, c, d, e, f] = it.transform;
      if (Math.abs(b) > 0.2 * Math.abs(a) + 0.01) continue;       // pomijamy tekst obrócony
      const fs = Math.hypot(c, d) || it.height || 1;
      its.push({ s: txt, x: e, y: f, w: it.width || fs * txt.length * 0.5, fs });
    }
    its.sort((p, q) => q.y - p.y || p.x - q.x);
    const lines = [];
    for (const it of its) {
      const L = lines.length ? lines[lines.length - 1] : null;
      if (L && Math.abs(L.y - it.y) < 0.45 * Math.max(L.fs, it.fs)) { L.items.push(it); L.fs = Math.max(L.fs, it.fs); }
      else lines.push({ y: it.y, fs: it.fs, items: [it] });
    }
    const segs = [];
    for (const L of lines) {
      L.items.sort((p, q) => p.x - q.x);
      let cur = null;
      for (const it of L.items) {
        if (cur && it.x - cur.x1 > 1.6 * Math.max(cur.fs, it.fs)) { segs.push(cur); cur = null; }
        if (!cur) cur = { y: L.y, x0: it.x, x1: it.x + it.w, text: it.s, fsW: it.fs * it.s.length, n: it.s.length, fs: it.fs };
        else {
          const gap = it.x - cur.x1;
          const sep = gap > 0.12 * it.fs && !/\s$/.test(cur.text) && !/^\s/.test(it.s) ? " " : "";
          cur.text += sep + it.s; cur.x1 = Math.max(cur.x1, it.x + it.w);
          cur.fsW += it.fs * it.s.length; cur.n += it.s.length;
        }
      }
      if (cur) segs.push(cur);
    }
    for (const s of segs) { s.fs = s.fsW / Math.max(1, s.n); s.text = s.text.replace(/\s+/g, " ").trim(); s.w = s.x1 - s.x0; }
    return segs;
  }

  const clamp01 = v => Math.max(0, Math.min(1, v));
  const BULLET_RE = /^([•●▪■◦○\-–—*►➢✓]|\d{1,2}[.)]\s|[a-z][.)]\s)/;
  const SENT_END_RE = /[.!?…](?=\s|$)/g;

  function pageFeatures(segs, pageW, pageH) {
    const text = segs.map(s => s.text).join("\n");
    const chars = text.replace(/\s/g, "").length;
    const f = { chars, text, prose: 0, coverage: 0, bullets: 0, sizes: 0, bigHeads: 0, lines: segs.length, gaps: 0, aligns: 0 };
    if (chars < 60) return f;
    // dominujący rozmiar czcionki (tekst główny)
    const hist = new Map();
    for (const s of segs) { const k = Math.round(s.fs * 2) / 2; hist.set(k, (hist.get(k) || 0) + s.n); }
    let bodyFs = 0, bodyN = 0;
    for (const [k, n] of hist) if (n > bodyN) { bodyN = n; bodyFs = k; }
    const total = [...hist.values()].reduce((a, b) => a + b, 0);
    f.sizes = [...hist.values()].filter(n => n / total >= 0.05).length;
    const body = segs.filter(s => Math.abs(s.fs - bodyFs) <= 0.12 * bodyFs + 0.3);
    const bodyChars = body.reduce((a, s) => a + s.n, 0);
    const widths = body.map(s => s.w).sort((a, b) => a - b);
    const colW = widths.length ? widths[Math.floor(widths.length * 0.9)] : 0;
    const full = body.filter(s => s.w >= 0.82 * colW).length;
    const words = body.reduce((a, s) => a + s.text.split(" ").length, 0);
    const bodyText = body.map(s => s.text).join(" ");
    const sentences = (bodyText.match(SENT_END_RE) || []).length;
    const avgSent = sentences ? words / sentences : 99;
    const bullets = segs.filter(s => BULLET_RE.test(s.text)).length / segs.length;
    const cover = segs.reduce((a, s) => a + s.w * s.fs * 1.2, 0) / (pageW * pageH);
    const wpl = body.length ? words / body.length : 0;
    const fullRatio = body.length ? full / body.length : 0;
    const sentScore = avgSent >= 8 && avgSent <= 45 ? 1 : avgSent < 8 ? clamp01(avgSent / 8) : clamp01(1 - (avgSent - 45) / 40);
    f.coverage = cover; f.bullets = bullets; f.wpl = wpl; f.fullRatio = fullRatio;
    f.bigHeads = segs.filter(s => s.fs >= bodyFs * 1.6).length;
    // duże pionowe przerwy między blokami tekstu (miejsce na ilustracje)
    const ys = segs.map(s => s.y).sort((a, b) => b - a);
    let gapSum = 0;
    for (let i = 1; i < ys.length; i++) { const g = ys[i - 1] - ys[i]; if (g > 4 * bodyFs) gapSum += g; }
    const span = ys.length ? ys[0] - ys[ys.length - 1] : 0;
    f.gaps = span > 0 ? gapSum / pageH : 0;
    // liczba różnych lewych krawędzi tekstu głównego (kolumny, ramki, podpisy)
    const lefts = body.map(s => s.x0).sort((a, b) => a - b);
    let clusters = 0, last = -1e9, cnt = 0;
    for (const x of lefts) { if (x - last > bodyFs * 2) { if (cnt >= 3) clusters++; cnt = 0; } cnt++; last = x; }
    if (cnt >= 3) clusters++;
    f.aligns = clusters;
    if (chars < 200) { f.prose = 0; return f; }
    f.prose = clamp01(
      0.22 * clamp01((fullRatio - 0.35) / 0.4) +
      0.18 * clamp01((wpl - 4) / 6) +
      0.24 * clamp01((cover - 0.12) / 0.30) +
      0.12 * clamp01((bodyChars / chars - 0.5) / 0.35) +
      0.10 * sentScore +
      0.14 * clamp01((body.length - 12) / 22) -
      0.35 * clamp01(bullets / 0.35) -
      0.25 * clamp01((f.gaps - 0.12) / 0.25));
    return f;
  }

  /* ---------------- Język ---------------- */
  const W = s => new Set(s.split(" "));
  const PL_W = W("i w na że się nie do jest oraz jako przez dla może tylko także ale czy jak tego tym których która które być można między około ponieważ więc dlatego są był była było byli ten ta to te tej tych nad pod bez od po za przy ze gdzie kiedy jeśli jednak bardzo niż jego jej ich swoje również podczas według wobec wśród natomiast oraz który którym której zostały została został także jako tak już jeszcze tu tam co");
  const EN_W = W("the and of to in is that for on with as are this by an be or from at which we have has had were was but not can could would should will may might must than then there their these those such other some any all each into about over under between among during within without however therefore moreover thus also because since while although it its they he she who whom whose what when where");
  const DE_W = W("der die das und ist nicht mit von auf für eine ein sich auch werden wurde einer einem diese dieser wird den dem des im zu zum zur bei nach aus über oder aber wie wenn");
  const FR_W = W("le la les des et est dans pour une du ce cette sont pas par sur avec qui que au aux ou mais comme plus elle il ils nous vous");
  const IT_W = W("il lo gli della delle che non per con una sono nel nella questo questa anche come più dei degli alla");
  const ES_W = W("el los las del que y en por para con una es son como más pero sus al lo se su este esta también entre cuando sobre sin muy hay");
  const SCRIPTS = [[/[\u0400-\u04FF]/g, "cyr"], [/[\u0370-\u03FF]/g, "el"], [/[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/g, "cjk"],
                   [/[\u0600-\u06FF]/g, "ar"], [/[\u0590-\u05FF]/g, "he"]];

  function langOfText(t) {
    // pismo inne niż łacińskie (cyrylica, greka, CJK, arabskie, hebrajskie) → od razu "inny język"
    const letters = (t.match(/\p{L}/gu) || []).length;
    if (letters >= 80) {
      for (const [re, code] of SCRIPTS) { const n = (t.match(re) || []).length; if (n / letters > 0.5) return { lang: code, share: 0.95 }; }
    }
    const words = t.toLowerCase().match(/\p{L}+/gu) || [];
    if (words.length < 25) return null;
    const c = { pl: 0, en: 0, de: 0, fr: 0, it: 0, es: 0 };
    for (const w of words) {
      const wt = w.length <= 2 ? 0.5 : 1;
      if (PL_W.has(w)) c.pl += wt; if (EN_W.has(w)) c.en += wt; if (DE_W.has(w)) c.de += wt;
      if (FR_W.has(w)) c.fr += wt; if (IT_W.has(w)) c.it += wt; if (ES_W.has(w)) c.es += wt;
    }
    c.pl += ((t.match(/[ąćęłńśźż]/gi) || []).length) * 0.35;
    // Znaki typowe dla innych języków łacińskich są tylko sygnałem pomocniczym.
    // Nie odrzucamy tu niemieckiego/francuskiego (ä/ô/â), zanim policzymy słowa funkcyjne.
    const otherLatinHint = words.length >= 40 && (t.match(/[ěřůťďňľĺŕőűășț]/gi) || []).length / Math.max(1, letters) > 0.004;
    const entries = Object.entries(c).sort((a, b) => b[1] - a[1]);
    const [top, second] = entries;
    // polski/angielski tekst ciągły ma zwykle 20–35% słów funkcyjnych; kilka procent to tylko zbieżność krótkich słów
    if ((top[0] === "pl" || top[0] === "en") && top[1] / words.length < 0.10) {
      if (words.length >= 80) return { lang: "xx", share: 0.75 };
      return null;
    }
    if (top[1] / words.length < 0.05) {
      // dużo zwykłych słów, a prawie żadnych rozpoznanych słów funkcyjnych → inny język łaciński.
      if (otherLatinHint || (words.length >= 80 && Object.values(c).reduce((a, b) => a + b, 0) / words.length < 0.025)) return { lang: "xx", share: 0.8 };
      return null;
    }
    return { lang: top[0], share: top[1] / (top[1] + second[1] + 0.001) };
  }

  const LANG_NAMES = { pl: "polski", en: "angielski", de: "niemiecki", fr: "francuski", it: "włoski", es: "hiszpański",
    cyr: "cyrylica (np. rosyjski)", el: "grecki", cjk: "chiński/japoński/koreański", ar: "arabski", he: "hebrajski", xx: "inny (alfabet łaciński)" };
  const langName = code => {
    if (LANG_NAMES[code]) return LANG_NAMES[code];
    try { return new Intl.DisplayNames(["pl"], { type: "language" }).of(code) || code; } catch (e) { return code; }
  };
  function docLanguage(pages) {
    const votes = {};
    let tot = 0;
    for (const p of pages) {
      if (p.chars < 150) continue;
      // wykrywacz języka wbudowany w przeglądarkę (Chrome/Edge), gdy był dostępny; inaczej heurystyka
      const r = p.ml && p.ml[1] >= 0.5 && p.ml[0] !== "und" ? { lang: p.ml[0], share: p.ml[1] } : langOfText(p.text);
      if (!r) continue;
      const w = Math.min(p.chars, 4000) * r.share;
      votes[r.lang] = (votes[r.lang] || 0) + w; tot += w;
    }
    if (!tot) return { lang: null, conf: 0, votes };
    const [best, bw] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
    const lang = best === "pl" || best === "en" ? best : "other";
    return { lang, conf: bw / tot, votes, code: best };
  }

  /* ---------------- Identyfikatory i metadane ---------------- */
  const { isbnValid, issnValid } = TextFix;
  const DASHES = /[\u2010-\u2015\u2212\u00AD\uFE58\uFE63\uFF0D]/g;
  const REFS_HEAD = /(^|\n)\s*(references|bibliografia|bibliography|literatura|works cited|źródła|przypisy|notes)\s*(\n|$)/i;
  const DOI_RE = /\b(10\.\d{4,9}\/[^\s"<>,;]+[^\s"<>,;.)\]])/;
  const prepIds = t => String(t || "").replace(DASHES, "-").replace(/(10\.\d{4,9}\/\S*?[./_-])\n(?=\S)/g, "$1");   // DOI złamany na końcu wiersza
  const beforeRefs = t => { const i = t.search(REFS_HEAD); return i > 0 ? t.slice(0, i) : t; };
  const currentYear = () => new Date().getFullYear();
  const validYear = v => { const n = +(v || 0); return n >= 1500 && n <= currentYear() ? String(n) : ""; };
  // front = pierwsze 2 strony (DOI), biblioFront = strony 1–6 (ISBN), rest = dalsza część.
  // Dzięki temu ISBN ze strony redakcyjnej nie rozszerza strefy poszukiwań DOI do bibliografii.
  function findIds(front, rest = "", biblioFront = null) {
    const out = { isbnCandidates: [], issnCandidates: [] };
    front = beforeRefs(prepIds(front)); rest = beforeRefs(prepIds(rest));
    biblioFront = beforeRefs(prepIds(biblioFront == null ? front : biblioFront));
    const text = front + "\n" + rest;
    const labeled = /(?:\bdoi\s*:?\s*|doi\.org\/)(10\.\d{4,9}\/[^\s"<>,;]+[^\s"<>,;.)\]])/i.exec(front);
    const inFront = DOI_RE.exec(front);
    if (labeled) { out.doi = labeled[1]; out.doiFront = true; }
    else if (inFront) { out.doi = inFront[1]; out.doiFront = true; }
    else { const d = DOI_RE.exec(rest); if (d) { out.doi = d[1]; out.doiFront = false; } }

    const pushUnique = (arr, value, source, labeled = true) => {
      if (!value) return;
      const hit = arr.find(x => x.value === value);
      if (!hit) arr.push({ value, source, labeled });
      else if (source === "front" && hit.source === "rest") hit.source = "front";
    };
    const scanIsbn = (txt, source) => {
      const re = /ISBN(?:-1[03])?[:\s]*((?:97[89][-\s]?)?(?:\d[-\s]?){9}[\dXx])/gi;
      let m;
      while ((m = re.exec(txt))) pushUnique(out.isbnCandidates, isbnValid(m[1]), source, true);
      // Nieopisany ISBN-13 może występować na stronie redakcyjnej; w dalszej treści byłby zbyt ryzykowny.
      if (source === "front") {
        const bare = /\b97[89](?:[-\s]?\d){10}\b/g;
        while ((m = bare.exec(txt))) pushUnique(out.isbnCandidates, isbnValid(m[0]), source, false);
      }
    };
    scanIsbn(biblioFront, "front"); scanIsbn(rest, "rest");
    if (out.isbnCandidates.length) out.isbn = out.isbnCandidates[0].value;

    const scanIssn = (txt, source) => {
      const re = /\bE?-?ISSN[:\s]*(\d{4}-?\d{3}[\dXx])/gi;
      let m; while ((m = re.exec(txt))) pushUnique(out.issnCandidates, issnValid(m[1]), source, true);
    };
    scanIssn(front, "front"); scanIssn(rest, "rest");
    if (out.issnCandidates.length) out.issn = out.issnCandidates[0].value;

    const yearText = text
      .replace(/\bE?-?ISSN[:\s]*\d{4}-?\d{3}[\dXx]\b/gi, " ")
      .replace(/ISBN(?:-1[03])?[:\s]*(?:97[89][-\s]?)?(?:\d[-\s]?){9}[\dXx]/gi, " ")
      .replace(/\b10\.\d{4,9}\/[^\s"<>,;]+/gi, " ");
    const strong = yearText.match(/(?:©|\bcopyright\b|\(c\)|\bwydanie\b|\bpublished\b|\bpublication\b|\brok\b)[^\n]{0,80}?\b((?:1[5-9]\d{2}|20\d{2}|21\d{2}))\b/i);
    const yr = strong || yearText.match(/\b((?:1[5-9]\d{2}|20\d{2}|21\d{2}))\b/);
    const yv = yr && validYear(yr[1]);
    if (yv) { out.year = yv; out.yearSource = strong ? "kontekst publikacyjny" : "tekst"; if (strong) out.yearStrong = true; }
    return out;
  }
  const JUNK_TITLE = /^(microsoft (word|powerpoint)|untitled|bez tytułu|document\d*$|dokument\d*$|\(?anonymous\)?$|layout \d|pii:|slide \d|print$|title$|tytuł$|szablon|template|\S+\.(docx?|indd|tex|pdf|qxd|p65|rtf|odt|pptx?)\b|[a-z]:\\|\/|~\$)/i;
  const junkTitle = t => !t || JUNK_TITLE.test(String(t).trim()) || (String(t).match(/\p{L}/gu) || []).length < 3;
  const junkAuthor = a => { a = String(a || "").trim(); return !a || /^\(?(anonymous|unknown|user|admin|administrator|owner|author|autor|default|windows user|użytkownik|uzytkownik|nieznany)\)?$/i.test(a) || /[@\\/]/.test(a) || /^[\p{Ll}\d._-]+$/u.test(a); };
  const INSTITUTION = /(?<!\p{L})(uniwersytet\p{L}*|university|akademi\p{L}*|academy|politechnik\p{L}*|instytut\p{L}*|institute|wydział\p{L}*|faculty|department|katedr\p{L}*|college|szkoł\p{L}*|laborator\p{L}*|laboratory|journal|czasopism\p{L}*|kwartalnik|rocznik|zeszyty|vol\.|volume|issue|research article|original article|review article|artykuł\p{L}*|praca (magisterska|doktorska|licencjacka|dyplomowa|inżynierska)|rozprawa|thesis|dissertation|proceedings|conference|konferencj\p{L}*|wydawnictw\p{L}*|publisher|press)(?!\p{L})/iu;
  const MASTHEAD = /(?<!\p{L})(uniwersytet\p{L}*|university|akademi[ai]\p{L}*|academy|politechnik\p{L}*|instytut\p{L}*|institute|wydział\p{L}*|faculty|department|katedr\p{L}*|journal|czasopism\p{L}*|kwartalnik|rocznik|zeszyty naukowe|vol\.|volume \d|research article|original article|review article|praca (magisterska|doktorska|licencjacka|dyplomowa|inżynierska)|rozprawa doktorska)(?!\p{L})/iu;
  const PARTICLE = "(?:(?:van|von|de|der|den|da|di|du|la|le|del|della|ten|ter|zu)\\s+)*";
  const ONE_NAME = `(?:\\p{Lu}[\\p{L}.'’-]*\\.?\\s+){1,3}${PARTICLE}\\p{Lu}[\\p{L}'’-]+[*¹²³⁴⁵⁶⁷⁸⁹\\d†‡§]*`;
  const NAME_RE = new RegExp(`^${ONE_NAME}(?:\\s*(?:,|&|and|i|oraz|und|et|;)\\s*${ONE_NAME})*\\s*[*¹²,]?$`, "u");
  const NOT_TITLE = /^(spis treści|contents|table of contents|abstract|streszczenie|summary|keywords|s[łl]owa kluczowe|wstęp|introduction|rozdział \d+|chapter \d+|article|research article|original article|review|review paper|artykuł|artykuł naukowy|recenzja|praca magisterska|praca doktorska|praca licencjacka|rozprawa doktorska)$/i;
  const HEADER_LANDMARK = /^(?:abstract|streszczenie|summary|keywords|s[łl]owa kluczowe|1[.\s]+(?:introduction|wst[eę]p)|spis tre[sś]ci|table of contents)\b/i;
  const HEADER_NOISE = /^(?:downloaded from|arxiv:|hal id:|researchgate|preprint\b|doi\s*:|e?-?issn\b|isbn\b|vol\.\s*\d+|volume\s+\d+|issue\b|pp\.\s*\d+\s*[-–]\s*\d+|https?:\/\/|www\.|original article|research paper|review(?: paper| article)?|received\s*:|accepted\s*:|published\s*:|copyright\b|©|all rights reserved|open access)\b/i;
  const EMAIL_RE = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i;
  const ORCID_RE = /\b\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/i;
  // Granice Unicode: JS-owe \b traktuje litery spoza ASCII (np. ł/ń/ż) jak znaki nie-słowne.
  const ADDRESS_RE = /(?<!\p{L})(?:al\.|ul\.|aleja|street|st\.|road|rd\.|avenue|ave\.|poland|polska|usa|united states|uk|germany|deutschland|france|italy|warszawa|warsaw|krak[oó]w|wroc[łl]aw|pozna[nń]|katowice|gda[nń]sk|lodz|łódź)(?!\p{L})|(?<!\d)\d{2}-\d{3}(?!\d)/iu;
  const DEGREE_RE = /(?<!\p{L})(?:prof(?:esor)?\.?|dr\.?|hab\.?|mgr\.?|inż\.?|inz\.?|ph\.?d\.?|md|dsc)(?!\p{L})/giu;
  function cleanAuthor(t) {
    return String(t || "").replace(/^(?:by|autor(?:ka)?:?|author:?)\s+/i, "")
      .replace(DEGREE_RE, " ").replace(EMAIL_RE, " ").replace(ORCID_RE, " ")
      .replace(/[*¹²³⁴⁵⁶⁷⁸⁹†‡§]+/g, "").replace(/(\p{L})\d+(?=,|;|\s|$)/gu, "$1")
      .replace(/\s+(?:\d+(?:[,;]\d+)*)\s*$/g, "").replace(/\s+/g, " ").replace(/^[,;\s]+|[,;\s]+$/g, "").trim();
  }
  const isPerson = t => {
    const c = cleanAuthor(t), words = c.split(/\s+/).filter(Boolean), letters = c.replace(/[^\p{L}]/gu, "");
    if (letters.length > 6 && letters === letters.toUpperCase() && (words.length > 3 || /\b(?:I|W|Z|NA|DO|DLA|O|OF|THE|AND|IN|ON|FOR|WITH)\b/.test(c))) return false;
    return c.length >= 4 && c.length < 110 && !INSTITUTION.test(c) && !EMAIL_RE.test(c) && !ORCID_RE.test(c) && !ADDRESS_RE.test(c) && NAME_RE.test(c);
  };
  function headerZone(segs, limit = 20) {
    const useful = segs.filter(s => s && s.text && s.text.trim());
    const idx = useful.findIndex(s => HEADER_LANDMARK.test(s.text.trim()));
    return idx >= 0 ? useful.slice(0, idx) : useful.slice(0, limit);
  }
  function headerNoise(t) {
    t = String(t || "").trim();
    if (t.length < 4 || /^[\d\W_]+$/u.test(t)) return true;
    return HEADER_NOISE.test(t) || EMAIL_RE.test(t) || ORCID_RE.test(t);
  }
  function titleJoin(parts) {
    let out = "";
    for (const p of parts) {
      const s = String(p.text || p || "").trim();
      if (!s) continue;
      if (/-$/.test(out) && /^\p{Ll}/u.test(s)) out = out.slice(0, -1) + s;
      else out += (out ? " " : "") + s;
    }
    out = out.replace(/\s+/g, " ").trim();
    const letters = out.replace(/[^\p{L}]/gu, "");
    if (letters.length > 8 && letters === letters.toUpperCase()) {
      out = out.toLocaleLowerCase("pl").replace(/(^|[.!?]\s+)(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase("pl"));
    }
    return out;
  }
  function guessTitleAuthor(segs, opts = {}) {
    const zone = headerZone(segs, opts.ocr ? 22 : 20);
    const cleanZone = zone.filter(s => !headerNoise(s.text));
    const base = cleanZone.length ? cleanZone : zone;
    const cand = base.filter(s => s.text.length >= 3 && s.text.length <= 240 && !/^[\d\s.]+$/.test(s.text) && !NOT_TITLE.test(s.text)
      && !(MASTHEAD.test(s.text) && s.text.length < 70) && !HEADER_NOISE.test(s.text)
      && /^[\p{Lu}\d"„«“(¿¡]/u.test(s.text) && s.text.split(/\s+/).length <= (opts.ocr ? 18 : 28));
    if (!cand.length) return {};
    const hist = new Map();
    for (const s of base) { const k = Math.round(s.fs * 2) / 2; hist.set(k, (hist.get(k) || 0) + s.n); }
    let bodyFs = Infinity, bn = -1;
    for (const [k, n] of hist) if (n > bn || (n === bn && k < bodyFs)) { bn = n; bodyFs = k; }
    if (base.length < 5) bodyFs = Math.min(...base.map(s => s.fs));
    const maxFs = Math.max(...cand.map(s => s.fs));
    const ys = base.map(s => s.y), yMin = Math.min(...ys), yMax = Math.max(...ys), span = Math.max(1, yMax - yMin);
    let first = null, best = -Infinity;
    for (const s of cand) {
      const relTop = (yMax - s.y) / span;
      let sc = (s.fs / Math.max(1, bodyFs)) * 42 + Math.max(0, .75 - relTop) * 22 + Math.min(18, s.text.split(/\s+/).length);
      if (s.fs >= maxFs * .9) sc += 15;
      if (isPerson(s.text)) sc -= 38;
      if (INSTITUTION.test(s.text) && s.text.length < 90) sc -= 30;
      if (s.text.length < 12) sc -= 12;
      if (sc > best) { best = sc; first = s; }
    }
    if (!first) return {};
    const parts = [first];
    let bottom = first;
    const ordered = base.slice().sort((a, b) => b.y - a.y || a.x0 - b.x0);
    for (const s of ordered) {
      if (s === first || s.y >= bottom.y || parts.length >= 4) continue;
      const dy = bottom.y - s.y;
      if (dy > 2.2 * Math.max(maxFs, bodyFs, 8)) continue;
      if (HEADER_LANDMARK.test(s.text) || headerNoise(s.text) || isPerson(s.text) || (INSTITUTION.test(s.text) && s.text.length < 100)) break;
      const overlap = s.x0 < bottom.x1 + Math.max(10, bottom.fs) && s.x1 > bottom.x0 - Math.max(10, bottom.fs);
      const sizeOk = s.fs >= Math.max(bodyFs * .92, first.fs * (opts.ocr ? .68 : .76));
      const prev = parts[parts.length - 1].text.trim();
      if (!(/[.!?]$/.test(prev) && prev.length > 25) && overlap && sizeOk) { parts.push(s); bottom = s; }
    }
    let author = null;
    const pset = new Set(parts);
    const below = base.filter(s => s.y < bottom.y && !pset.has(s) && !headerNoise(s.text)).sort((a, b) => b.y - a.y);
    const above = base.filter(s => s.y > first.y && !pset.has(s) && !headerNoise(s.text)).sort((a, b) => a.y - b.y);
    for (const s of [...below.slice(0, 7), ...above.slice(0, 7)]) if (isPerson(s.text)) { author = cleanAuthor(s.text); break; }
    if (!author && parts.length >= 2 && isPerson(parts[0].text) && !isPerson(parts[1].text)) author = cleanAuthor(parts.shift().text);
    const title = titleJoin(parts);
    if (!title || title.length < 6 || title.length > 300) return {};
    return { title, author };
  }

  /* ---------------- Sygnały nut ---------------- */
  const NOTATION_APPS = /sibelius|finale|musescore|lilypond|dorico|capella|encore|notion|noteflight|flat\.io|guitar ?pro|harmony assistant|score ?writer|overture|musictex|abc2|musicxml|forte notation|staffpad|sheet ?music/i;
  const MUSIC_TERMS = /\b(da capo|al coda|coda|segno|allegro|allegretto|andante|andantino|adagio|moderato|presto|prestissimo|largo|larghetto|lento|vivace|grave|cantabile|dolce|legato|leggiero|espressivo|maestoso|scherzando|con moto|a tempo|tempo i|rit\.|ritard|rall\.|accel|cresc\.?|decresc|dim\.|ped\.|sempre|simile|d\.c\.|dal segno|fine|smorz|sostenuto|ten\.|ossia|8va|loco)(?=[\s.,]|$)/gi;
  const DYN_RE = /(^|\s)(ppp|pp|p|mp|mf|f|ff|fff|sf|sfz|fp|rfz)(?=\s|$)/g;
  const MUSIC_GLYPHS = /[\uE000-\uF8FF\u{1D100}-\u{1D1FF}˙∑‰Ó≈Ï∫]/gu;
  const MUSIC_NAME = /imslp|\bbwv\b|\bkv\s?\d|\bop\.?\s?\d|\bnuty\b|partytur|\bscore\b|sheet ?music|\betiud|\betude|sonat|preludi|nokturn|nocturne|mazur|\bwalc|waltz|fug[aue]\b|kanon|menuet|polonez|polonaise|scherzo|rondo|kwartet|quartet|\bpiano solo\b/i;

  function musicSignals(text, fileName) {
    const terms = new Set((text.match(MUSIC_TERMS) || []).map(s => s.toLowerCase().replace(/\.$/, "")));
    const dyn = (text.match(DYN_RE) || []).length;
    const nonSpace = text.replace(/\s/g, "").length || 1;
    const glyphs = (text.match(MUSIC_GLYPHS) || []).length / nonSpace;
    const tokens = text.split(/\s+/).filter(Boolean);
    const single = tokens.length ? tokens.filter(t => t.length === 1 && !/\d/.test(t)).length / tokens.length : 0;
    // podtekst pieśni dzielony na sylaby: „Gau- de Ma- ter”, „Ky - ri - e”.
    // Półpauza „–” jest zwykłą interpunkcją i nigdy nie jest liczona jako sylaba.
    let sylN = 0;
    if (tokens.length >= 30) for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (/^\p{L}{1,6}-$/u.test(t)) { sylN++; continue; }
      if (t === "-" && /^\p{L}{1,6}$/u.test(tokens[i - 1] || "") && /^\p{L}{1,6}$/u.test(tokens[i + 1] || "")) sylN++;
    }
    const syl = tokens.length >= 30 ? sylN / tokens.length : 0;
    return { terms: terms.size, termList: [...terms].slice(0, 5), dyn, glyphs, singleTok: single, nameHint: MUSIC_NAME.test(fileName || ""), syl: Math.round(syl * 100) / 100 };
  }

  /* ---------------- Detektor pięciolinii (obraz) ---------------- */
  function detectStaves(img, Wd, Ht) {
    const px = img.data, dark = new Uint8Array(Wd * Ht);
    for (let i = 0, j = 0; j < dark.length; i += 4, j++) dark[j] = (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) < 195 ? 1 : 0;
    const strips = [[0.14, 0.28], [0.29, 0.43], [0.44, 0.58], [0.59, 0.73], [0.74, 0.88]];
    const angles = [-2, -1.25, -0.6, 0, 0.6, 1.25, 2];
    const minSp = Ht * 0.0028, maxSp = Ht * 0.014;
    let best = 0;
    const prof = new Float32Array(Ht);
    for (const [a, b] of strips) {
      const x0 = Math.floor(a * Wd), x1 = Math.floor(b * Wd), sw = x1 - x0, xc = (x0 + x1) / 2;
      for (const ang of angles) {
        prof.fill(0);
        const t = Math.tan(ang * Math.PI / 180);
        for (let x = x0; x < x1; x++) {
          const dy = Math.round((x - xc) * t);
          for (let y = Math.max(0, -dy); y < Ht && y + dy < Ht; y++) if (dark[(y + dy) * Wd + x]) prof[y]++;
        }
        const lines = [];
        for (let y = 0; y < Ht;) {
          if (prof[y] / sw > 0.55) { const s = y; while (y < Ht && prof[y] / sw > 0.55) y++; if (y - s <= Math.max(3, Ht * 0.004)) lines.push((s + y - 1) / 2); }
          else y++;
        }
        let staves = 0;
        for (let i = 0; i + 4 < lines.length;) {
          const g = [1, 2, 3, 4].map(k => lines[i + k] - lines[i + k - 1]);
          const m = (g[0] + g[1] + g[2] + g[3]) / 4;
          if (m >= minSp && m <= maxSp && g.every(v => Math.abs(v - m) <= Math.max(1.6, m * 0.22))) { staves++; i += 5; } else i++;
        }
        if (staves > best) best = staves;
      }
    }
    return best;
  }

  async function renderPage(doc, pageNum, width) {
    const page = await doc.getPage(pageNum);
    try {
      const vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: width / vp0.width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      return canvas;
    } finally { try { page.cleanup(); } catch (e) {} }
  }

  /* ---------------- Dobór stron ---------------- */
  function samplePages(n, stage) {
    const s = new Set();
    if (stage === 1) {
      // pass bibliograficzny: strony tytułowe/redakcyjne + koniec książki (ISBN bywa na 4–6 stronie lub tylnej okładce)
      [1, 2, 3, 4, 5, 6, n - 1, n].forEach(p => p >= 1 && p <= n && s.add(p));
      if (n > 6) s.add(Math.ceil(n / 2));
      if (n > 20) { s.add(Math.round(n * 0.3)); s.add(Math.round(n * 0.75)); }
    } else {
      for (const fr of [0.12, 0.22, 0.4, 0.6, 0.68, 0.85, 0.93]) s.add(Math.max(1, Math.min(n, Math.round(n * fr))));
      [4, 5].forEach(p => p <= n && s.add(p));
    }
    return [...s].sort((a, b) => a - b);
  }

  /* ---------------- Wykrywacz języka przeglądarki (LanguageDetector API) ---------------- */
  const LangML = {
    det: null, state: "none", progress: 0,
    supported: () => typeof self.LanguageDetector !== "undefined",
    async status() {
      if (!this.supported()) return (this.state = "unsupported");
      if (this.det) return (this.state = "ready");
      try { const a = await self.LanguageDetector.availability(); this.state = a; return a; } catch (e) { return (this.state = "unavailable"); }
    },
    // bez gestu użytkownika tworzymy wykrywacz tylko, gdy model jest już pobrany
    async init(userGesture) {
      const st = await this.status();
      if (st === "ready") return true;
      if (st === "available" || (userGesture && (st === "downloadable" || st === "downloading"))) {
        try {
          this.det = await self.LanguageDetector.create({ monitor: m => m.addEventListener("downloadprogress", e => { this.progress = e.loaded; }) });
          this.state = "ready"; return true;
        } catch (e) { console.warn("Sortownik: LanguageDetector", e); this.state = "error"; }
      }
      return false;
    },
    async detect(text) {
      if (!this.det) return null;
      try { const r = await this.det.detect(text); return r && r[0] ? [r[0].detectedLanguage, Math.round(r[0].confidence * 100) / 100] : null; } catch (e) { return null; }
    }
  };
  async function mlPages(r) {
    if (!LangML.det) return;
    for (const pf of Object.values(r.pageFeat)) if (pf.chars >= 150 && !pf.ml) pf.ml = await LangML.detect(pf.text.slice(0, 2500));
  }

  /* ---------------- Formaty bez układu stron: cechy z akapitów ---------------- */
  function textFeatures(blocks, imgPerPage) {
    const text = blocks.map(b => b.t).join("\n");
    const chars = text.replace(/\s/g, "").length;
    const f = { chars, text: text.slice(0, 3000), prose: 0, coverage: 0.3, bullets: 0, sizes: 1, bigHeads: 0,
                gaps: clamp01((imgPerPage || 0) * 0.15), aligns: 0 };
    if (chars < 60 || !blocks.length) return f;
    const li = blocks.filter(b => b.k === "li" || BULLET_RE.test(b.t)).length;
    const cells = blocks.filter(b => b.k === "cell").length;
    const heads = blocks.filter(b => b.k === "h").length;
    let pc = 0, tot = 0;
    for (const b of blocks) {
      const n = b.t.length; tot += n;
      if (b.k !== "p") continue;
      const sent = (b.t.match(SENT_END_RE) || []).length;
      if (n >= 120 && sent >= 1) pc += n; else if (n >= 60 && sent >= 1) pc += n * 0.5;
    }
    f.bullets = li / blocks.length; f.bigHeads = heads; f.sizes = heads ? 2 : 1; f.aligns = Math.round(cells / 1.5);
    if (chars < 200) return f;
    f.prose = clamp01(1.1 * pc / Math.max(1, tot) - 0.35 * clamp01(f.bullets / 0.35) - 0.25 * clamp01((f.gaps - 0.12) / 0.25));
    return f;
  }
  // części tekstu (z przesunięciem w znakach) → wirtualne strony po ~2200 znaków
  function paginate(parts, r, imgPerPage) {
    for (const part of parts) {
      let page = Math.floor((part.offset || 0) / Formats.CPP) + 1, cur = [], len = 0;
      const emit = () => { if (cur.length && !r.pageFeat[page]) r.pageFeat[page] = textFeatures(cur, imgPerPage); page++; cur = []; len = 0; };
      for (const b of part.blocks) { cur.push(b); len += b.t.length; if (len >= Formats.CPP) emit(); }
      emit();
    }
  }
  // duże dokumenty tekstowe (DOCX/RTF/TXT/HTML): cechy i język z próbki (początek + 30/50/75%), nie z tysięcy stron — bez zamrażania okna
  function sampleParts(parts, totalChars) {
    if (parts.length !== 1) return parts;
    const all = parts[0].blocks, len = all.reduce((a, b) => a + b.t.length, 0);
    if (len <= 60000) return parts;
    const scale = Math.max(1, totalChars || len) / len;
    const take = (i, limit) => { const out = []; let k = 0; for (; i < all.length && k < limit; i++) { out.push(all[i]); k += all[i].t.length; } return out; };
    const out = [{ offset: 0, blocks: take(0, 33000) }];
    let cum = 0, i = 0;
    for (const fr of [0.3, 0.5, 0.75]) {
      while (i < all.length && cum < len * fr) cum += all[i++].t.length;
      out.push({ offset: Math.round(cum * scale), blocks: take(i, 11000) });
    }
    return out;
  }
  function imagePages(n, r) {
    const done = new Set(Object.keys(r.pageFeat).filter(k => r.pageFeat[k].chars >= 400).map(Number));
    const cand = n <= 2 ? [1, 2] : [Math.round(n * 0.4), Math.round(n * 0.65), 2, n];
    return [...new Set(cand)].filter(p => p >= 1 && p <= n && !done.has(p)).slice(0, 2);
  }

  async function analyzeOther(file, fileName, prev) {
    const t0 = performance.now();
    const stage = prev ? 2 : 1;
    const kind = Formats.kindOf(fileName);
    const fin = r => { const res = classify(r, fileName); res.raw = r; res.stage = stage; res.v = ENGINE_VERSION; res.ms = Math.round(performance.now() - t0) + (prev ? prev.ms : 0); return res; };
    if (kind === "rare") return fin({ pages: 0, pageFeat: {}, landscape: 0, sizesChecked: 0, meta: {}, staves: 0, format: Formats.label(fileName), fkind: kind });
    let fx = null;
    const cancel = new AbortController();
    try {
      return await withTimeout((async () => {
        fx = await Formats.read(file, fileName, { signal: cancel.signal });
        const n = fx.pages;
        const r = prev ? structuredClone(prev.raw) : { pages: n, pageFeat: {}, landscape: 0, sizesChecked: 0, meta: {}, staves: null,
          format: fx.format, fkind: kind, fstats: { images: fx.images, tables: fx.tables, chars: fx.chars, pagesFromMeta: fx.pagesFromMeta } };
        if (!prev) {
          const m = fx.meta || {};
          // tytuł/autor z metadanych pliku trafiają do tych samych pól co metadane PDF
          if (m.title && !junkTitle(m.title)) r.meta.pdfTitle = m.title;
          if (m.author && !junkAuthor(m.author)) r.meta.pdfAuthor = m.author;
          if (m.titleGuess) r.meta.titleGuess = m.titleGuess;
          r.meta.creator = m.creator || "";
          if (m.language) r.meta.docLang = m.language;
          if (m.isbn) r.meta.isbnMeta = m.isbn;
          if (m.doi) r.meta.doiMeta = m.doi;
          if (m.year) r.meta.pubYear = m.year;
        }
        if (!fx.paged) {
          if (!prev) paginate(sampleParts(fx.parts, fx.chars), r, fx.images / Math.max(1, n));
        } else if (kind === "djvu") {
          const want = samplePages(n, stage).filter(p => !r.pageFeat[p]);
          if (want.length) {
            const tx = await fx.pageText(want);
            let land = 0;
            for (const p of want) {
              const t = tx[p] || { text: "" };
              r.pageFeat[p] = textFeatures(Formats.linesToBlocks(t.text.split(/\n/)), 0);
              if (t.w > t.h * 1.1) land++;
            }
            r.landscape = (r.landscape * r.sizesChecked + land) / Math.max(1, r.sizesChecked + want.length);
            r.sizesChecked += want.length;
          }
        }
        if (stage === 2 && r.staves === null && fx.paged) {
          let st = 0;
          for (const pn of imagePages(n, r)) {
            const cv = await fx.image(pn, 850);
            st = Math.max(st, detectStaves(cv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height), cv.width, cv.height));
            cv.width = cv.height = 0;
            if (st >= 3) break;
          }
          r.staves = st;
        } else if (stage === 2 && r.staves === null) r.staves = 0;
        await mlPages(r);
        return fin(r);
      })(), JOB_TIMEOUT, () => {
        try { cancel.abort(); } catch (e) {}
        if (kind === "djvu") Formats.djvuKill("przekroczono czas analizy");
      });
    } finally { if (fx) try { fx.close(); } catch (e) {} }
  }

  /* ---------------- Analiza dokumentu ---------------- */
  function xmpValue(meta, keys) {
    if (!meta || typeof meta.get !== "function") return "";
    for (const k of keys) {
      try {
        let v = meta.get(k);
        if (Array.isArray(v)) v = v.join(", ");
        if (v && typeof v === "object") v = v.value || v.text || "";
        v = repairText(String(v || "")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (v) return v;
      } catch (e) {}
    }
    return "";
  }
  function doiFromAny(v) {
    const m = /10\.\d{4,9}\/[\w.()/:;-]+/i.exec(String(v || ""));
    return m ? m[0].replace(/[.,;:)]+$/, "") : "";
  }

  async function analyze(file, fileName, worker, prev) {
    const kind = Formats.kindOf(fileName);
    if (kind && kind !== "pdf") return analyzeOther(file, fileName, prev);
    const t0 = performance.now();
    const stage = prev ? 2 : 1;
    const task = await openDoc(file, worker);
    try {
      return await withTimeout((async () => {
        const doc = await task.promise;
        const n = doc.numPages;
        const r = prev ? structuredClone(prev.raw) : { pages: n, pageFeat: {}, landscape: 0, sizesChecked: 0, meta: {}, staves: null };
        if (!prev) {
          try {
            const md = await doc.getMetadata();
            const info = (md && md.info) || {}, xm = md && md.metadata;
            r.meta.creator = [info.Creator, info.Producer].filter(Boolean).join(" / ");
            const xTitle = xmpValue(xm, ["dc:title", "pdf:title", "prism:title"]);
            const xAuthor = xmpValue(xm, ["dc:creator", "pdf:author"]);
            const xId = xmpValue(xm, ["prism:doi", "dc:identifier", "pdfx:doi"]);
            const xLang = xmpValue(xm, ["dc:language"]);
            if (xTitle && !junkTitle(xTitle)) { r.meta.xmpTitle = xTitle; r.meta.pdfTitle = xTitle; }
            else if (info.Title && !junkTitle(repairText(info.Title))) r.meta.pdfTitle = repairText(info.Title).trim();
            if (xAuthor && !junkAuthor(xAuthor)) { r.meta.xmpAuthor = cleanAuthor(xAuthor); r.meta.pdfAuthor = cleanAuthor(xAuthor); }
            else if (info.Author && !junkAuthor(repairText(info.Author))) r.meta.pdfAuthor = cleanAuthor(repairText(info.Author));
            const xd = doiFromAny(xId); if (xd) r.meta.doiMeta = xd;
            if (xLang) r.meta.docLang = xLang.toLowerCase().slice(0, 8);
          } catch (e) {}
        }
        const pagesToRead = samplePages(n, stage).filter(p => !r.pageFeat[p]);
        let land = 0, checked = 0;
        for (const pn of pagesToRead) {
          const page = await doc.getPage(pn);
          try {
            const vp = page.getViewport({ scale: 1 });
            if (vp.width > vp.height * 1.1) land++;
            checked++;
            const tc = await page.getTextContent({ disableCombineTextItems: false });
            const segs = buildSegments(tc.items);
            const pf = pageFeatures(segs, vp.width, vp.height);
            r.pageFeat[pn] = { chars: pf.chars, prose: pf.prose, coverage: pf.coverage, bullets: pf.bullets, sizes: pf.sizes,
                               bigHeads: pf.bigHeads, gaps: pf.gaps, aligns: pf.aligns, text: pf.text.slice(0, 3000) };
            if (pn <= 2 && !r.meta.titleGuess) {
              const ta = guessTitleAuthor(segs, { ocr: /abbyy|finereader|tesseract|glyphless|ocr|omnipage|readiris|scan/i.test(r.meta.creator || "") });
              if (ta.title) { r.meta.titleGuess = ta.title; r.meta.authorGuess = ta.author || null; }
            }
          } finally { try { page.cleanup(); } catch (e) {} }
        }
        r.landscape = (r.landscape * r.sizesChecked + land) / Math.max(1, r.sizesChecked + checked);
        r.sizesChecked += checked;
        await mlPages(r);

        // etap 2: pięciolinie na obrazie dla dokumentów z małą ilością tekstu
        if (stage === 2 && r.staves === null) {
          const pf = Object.entries(r.pageFeat).map(([k, v]) => ({ p: +k, chars: v.chars }));
          const front = n > 8 ? 3 : 1;
          const sparse = pf.filter(p => p.chars < 400 && (p.p > front || n <= 2 || pf.every(q => q.chars < 400))).sort((a, b) => (a.p === 1) - (b.p === 1) || a.chars - b.chars);
          // nuty z tekstem słownym mają dużo znaków na stronie — wtedy bierzemy strony z najmniejszym udziałem tekstu ciągłego
          if (!sparse.length && prev && (prev.music && prev.music.syl >= 0.12 || (prev.type === "material" && prev.prose < 0.45)))
            sparse.push(...pf.filter(p => p.p > (n > 2 ? 1 : 0)).sort((a, b) => (r.pageFeat[a.p].prose || 0) - (r.pageFeat[b.p].prose || 0)).slice(0, 2));
          if (sparse.length) {
            const pgs = [...new Set(sparse.slice(0, 2).map(p => p.p))];
            let st = 0;
            for (const pn of pgs) {
              const cv = await renderPage(doc, pn, 850);
              const ctx = cv.getContext("2d");
              st = Math.max(st, detectStaves(ctx.getImageData(0, 0, cv.width, cv.height), cv.width, cv.height));
              cv.width = cv.height = 0;
              if (st >= 3) break;
            }
            r.staves = st;
          } else r.staves = 0;
        }
        const res = classify(r, fileName);
        res.raw = r; res.stage = stage; res.v = ENGINE_VERSION;
        res.ms = Math.round(performance.now() - t0) + (prev ? prev.ms : 0);
        return res;
      })(), JOB_TIMEOUT, () => task.destroy());
    } catch (e) {
      throw readError(task, e);
    } finally {
      try { await task.destroy(); } catch (e) {}
    }
  }

  /* ---------------- Klasyfikator punktowy ---------------- */
  const ART_KW = [[/\babstract\b/i, "abstract"], [/\bstreszczenie\b/i, "streszczenie"], [/słowa kluczowe|key ?words/i, "słowa kluczowe"],
    [/\bjournal\b|czasopism|kwartalnik|rocznik|zeszyty naukowe/i, "czasopismo"], [/\bvol\.\s*\d|\bnr\s*\d+\s*\(\d{4}\)|\bissue\b/i, "numer/wolumin"],
    [/received|accepted|przyjęto do druku|data wpływu/i, "daty recenzji"]];
  const BOOK_KW = [[/spis treści|table of contents|^contents$/im, "spis treści"], [/wydawnictw|publisher|university press|\bpress\b/i, "wydawca"],
    [/\brozdział\s+(\d|[ivx]+\b)|\bchapter\s+(\d|[ivx]+\b)/i, "rozdziały"], [/\bprzedmowa\b|\bpreface\b|\bforeword\b|\bwstęp od autora\b/i, "przedmowa"],
    [/\bwydanie\s+(i|ii|iii|\d)|\b(\d(st|nd|rd|th)|first|second) edition\b/i, "wydanie"], [/wszelkie prawa zastrzeżone|all rights reserved/i, "prawa autorskie"]];
  const MAT_KW = [[/karta pracy|worksheet|imię i nazwisko|\bname:\s*_|klasa:\s*_|_{6,}/i, "karta pracy/ćwiczenia"]];
  const FLYER = /zapraszamy|zapisy|rejestracja|program zajęć|cennik|\bbilety\b|wstęp wolny|\bagenda\b|register now|zgłoszenia przyjmujemy|więcej informacji/gi;
  const SLIDES = /\bslajd\b|\bslide \d/i;
  // umowy, pisma, faktury — tytuł dokumentu na początku pierwszej strony
  const OFFICIAL_HEAD = /^\s*(umowa|aneks|faktura|rachunek|pełnomocnictwo|wniosek|oświadczenie|zaświadczenie|decyzja|regulamin|protokół|zarządzenie|uchwała|pismo|podanie|zawiadomienie|wezwanie|invoice|contract|agreement)\b/im;
  const OFFICIAL = /§\s*\d|zawart[aey] w dniu|\bNIP\b|\bREGON\b|\bPESEL\b|Szanown[aiy] Pa|w załączeniu|niniejsz[aąey]\p{L}* (umow|pism)/giu;
  const THESIS = /praca (magisterska|doktorska|licencjacka|dyplomowa|inżynierska)|rozprawa doktorska|\bpromotor\b|pod kierunkiem|master'?s thesis|doctoral (thesis|dissertation)|\bdissertation\b|\bthesis supervisor\b/i;
  const REFS_ANY = /\b(bibliografia|references|bibliography|literatura przedmiotu|works cited)\b/i;
  const BOILER = /jstor is a not-for-profit|your use of the jstor archive|this is a digital copy of a book|digitized by google|books\.google\.|google books|biblioteka cyfrowa|polona\.pl|domena publiczna|internet archive|archive\.org/i;

  function classify(r, fileName) {
    const pfAll = Object.entries(r.pageFeat).map(([k, v]) => ({ p: +k, ...v }));
    // strony-okładki serwisów (JSTOR, Google Books, biblioteki cyfrowe) nie opisują dokumentu
    pfAll.forEach(p => { p.boiler = p.p <= 2 && BOILER.test(p.text || ""); });
    const pf = pfAll.some(p => !p.boiler) ? pfAll.filter(p => !p.boiler) : pfAll;
    const n = r.pages;
    const allText = pf.map(p => p.text).join("\n");
    const firstText = pf.filter(p => p.p <= 4).map(p => p.text).join("\n");
    const chars = pf.reduce((a, p) => a + p.chars, 0);
    const cpp = chars / Math.max(1, pf.length);
    const textPages = pf.filter(p => p.chars >= 60);
    const front = n > 8 ? 3 : 1;                                   // strony tytułowe / spis treści nie liczą się jako "puste"
    const sparsePages = pf.filter(p => p.chars < 400 && p.p > front).length;
    const sparseShare = sparsePages / Math.max(1, pf.filter(p => p.p > front).length);
    const gaps = textPages.length ? textPages.reduce((a, p) => a + (p.gaps || 0), 0) / textPages.length : 0;
    const aligns = textPages.length ? Math.max(...textPages.map(p => p.aligns || 0)) : 0;
    const proseSorted = textPages.filter(p => p.chars >= 200).map(p => p.prose).sort((a, b) => b - a);
    const topK = proseSorted.slice(0, Math.max(1, Math.ceil(proseSorted.length * 0.6)));
    const prose = topK.length ? topK.reduce((a, b) => a + b, 0) / topK.length : 0;
    const coverage = textPages.length ? textPages.reduce((a, p) => a + p.coverage, 0) / textPages.length : 0;
    const bullets = textPages.length ? textPages.reduce((a, p) => a + p.bullets, 0) / textPages.length : 0;
    const sizes = textPages.length ? Math.max(...textPages.map(p => p.sizes)) : 0;
    const heads = textPages.length ? textPages.reduce((a, p) => a + p.bigHeads, 0) / textPages.length : 0;
    const frontText = pf.filter(p => p.p <= 2).map(p => p.text).join("\n");
    const biblioFront = pf.filter(p => p.p <= 6).map(p => p.text).join("\n");
    const ids = findIds(frontText, pf.filter(p => p.p > 2).map(p => p.text).join("\n").slice(0, 24000), biblioFront);
    const metaYear = validYear(r.meta.pubYear);
    if (metaYear && !ids.yearStrong) { ids.year = metaYear; ids.yearStrong = true; ids.yearSource = "metadane dokumentu"; }
    if (r.meta.isbnMeta) {
      const v = isbnValid(r.meta.isbnMeta);
      if (v) {
        ids.isbnCandidates = ids.isbnCandidates || [];
        ids.isbnCandidates = [{ value: v, source: "meta", labeled: true }, ...ids.isbnCandidates.filter(x => x.value !== v)];
        ids.isbn = v;
      }
    }
    if (r.meta.doiMeta && (!ids.doi || !ids.doiFront)) { ids.doi = r.meta.doiMeta; ids.doiFront = true; }
    let lang = docLanguage(pf);
    const fk = r.fkind || "pdf";
    const metaLang = r.meta.docLang || null;
    if (metaLang) {
      // język z metadanych e-booka/dokumentu: gdy tekst nie rozstrzyga — albo dla dokładniejszej nazwy języka
      if (!lang.lang || lang.conf < 0.6) lang = { lang: metaLang === "pl" || metaLang === "en" ? metaLang : "other", conf: 0.75, code: metaLang, fromMeta: true };
      else if (lang.code === "xx" && metaLang !== "pl" && metaLang !== "en") lang.code = metaLang;
    }
    const mus = musicSignals(allText, fileName);
    const S = { artykul: 0, ksiazka: 0, material: 0, nuty: 0 };
    const why = [];
    const add = (k, v, reason) => { S[k] += v; if (reason) why.push({ k, v, t: reason }); };

    // --- nuty ---
    if (r.meta.creator && NOTATION_APPS.test(r.meta.creator)) add("nuty", 8, `utworzony w programie nutowym (${r.meta.creator.match(NOTATION_APPS)[0]})`);
    if (mus.glyphs > 0.06 && cpp < 2500) {
      const backed = mus.terms >= 1 || mus.dyn >= 2 || mus.singleTok > 0.45;
      add("nuty", backed ? 5 : 2.5, backed ? "czcionka z symbolami muzycznymi" : "nietypowe znaki czcionki (możliwe symbole nut)");
    }
    if (mus.singleTok > 0.45 && cpp < 1500 && cpp > 20) add("nuty", 2, "tekst z pojedynczych znaków (symbole nut)");
    if (cpp < 700 && mus.terms >= 2) add("nuty", mus.terms >= 4 ? 3.5 : 2.5, `oznaczenia wykonawcze: ${mus.termList.join(", ")}`);
    if (cpp < 700 && mus.dyn >= 3) add("nuty", 1.5, "oznaczenia dynamiki");
    const stW = sparseShare >= 0.3 || cpp < 700 || mus.syl >= 0.12 ? 1 : 0.55;   // pięciolinie + tekst dzielony na sylaby = nuty wokalne     // pojedyncza strona z przykładem nutowym w artykule waży mniej
    if (r.staves >= 3) add("nuty", 8 * stW, `pięciolinie na stronie (${r.staves})`);
    else if (r.staves === 2) add("nuty", 3.5 * stW, "pięciolinie na stronie (2)");
    if (r.staves >= 2 && sparseShare >= 0.3 && cpp >= 700) add("nuty", 2, `${Math.round(sparseShare * 100)}% stron bez tekstu ciągłego`);
    if (mus.nameHint) add("nuty", 1.5, "nazwa pliku wskazuje na utwór");
    if (mus.syl >= 0.12) add("nuty", 3, "tekst dzielony na sylaby (podtekst pieśni)");

    const hasText = cpp >= 25 && textPages.length > 0;
    if (hasText) {
      // --- tekst ciągły vs. materiały ---
      add("artykul", 5 * prose, `tekst ciągły ${Math.round(prose * 100)}%`);
      add("ksiazka", 5 * prose);
      if (cpp >= 60) add("material", 4.5 * (1 - prose), prose < 0.45 ? "tekst w blokach / krótkie linie" : null);
      if (coverage < 0.14 && cpp >= 60) add("material", 1.5, "dużo wolnego miejsca / grafiki na stronach");
      if (gaps > 0.18) add("material", Math.min(2.5, gaps * 6), "duże przerwy między blokami tekstu (ilustracje)");
      if (aligns >= 5 && prose < 0.6) add("material", 1, "tekst w wielu ramkach");
      if (bullets > 0.18) add("material", 1.5, "dużo wypunktowań");
      if (sizes >= 4 || heads >= 3) add("material", 1, "wiele rozmiarów czcionki / duże nagłówki");
      if (r.landscape > 0.6) { add("material", 3, "strony poziome (prezentacja)"); S.artykul -= 2; S.ksiazka -= 2; }
      if (prose < 0.75) for (const [re, t] of MAT_KW) if (re.test(allText)) add("material", 1.5, t);
      const fl = new Set((firstText.match(FLYER) || []).map(x => x.toLowerCase()));
      if (fl.size >= 2 && prose < 0.7) add("material", 1.5, "ulotka/ogłoszenie");
      if (SLIDES.test(firstText) && prose < 0.6) add("material", 1.5, "prezentacja");
      const offHead = OFFICIAL_HEAD.test(firstText.slice(0, 400)), off = new Set((firstText.match(OFFICIAL) || []).map(x => x.toLowerCase().slice(0, 12)));
      if (n <= 20 && (offHead || off.size >= 2)) { add("material", offHead && off.size ? 6 : 5, "umowa / pismo / dokument urzędowy"); S.artykul -= 2; S.ksiazka -= 2; }
      // --- artykuł vs. książka ---
      if (ids.doi && ids.doiFront) { if (/\/978/.test(ids.doi)) add("ksiazka", 2, "DOI książkowy"); else add("artykul", 3, "DOI"); }
      if (ids.issn) add("artykul", 2, "ISSN");
      if (ids.isbn) add("ksiazka", 3.5, "ISBN");
      let ak = 0; for (const [re, t] of ART_KW) if (re.test(frontText || firstText)) { add("artykul", 1, t); if (++ak >= 3) break; }
      if (THESIS.test(firstText)) add("ksiazka", 3, "praca dyplomowa / rozprawa");
      // dłuższy tekst bez żadnej cechy artykułu naukowego (DOI, ISSN, abstrakt, czasopismo, bibliografia) → raczej książka
      if (n >= 30 && !ak && !(ids.doi && ids.doiFront) && !ids.issn && !REFS_ANY.test(allText)) add("ksiazka", 1.5, "brak cech artykułu naukowego");
      let bk = 0; for (const [re, t] of BOOK_KW) if (re.test(allText)) { add("ksiazka", 1, t); if (++bk >= 3) break; }
      if (n <= 35) add("artykul", 2, `${fk !== "pdf" && fk !== "djvu" && !(r.fstats && r.fstats.pagesFromMeta) ? "ok. " : ""}${n} str.`); else if (n <= 60) add("artykul", 0.5);
      else if (n > 100) S.artykul -= 3; else S.artykul -= 1;
      if (fk === "book" && n >= 25) add("ksiazka", 2.5, `format e-booka (${r.format})`);
      const approx = fk !== "pdf" && fk !== "djvu" && fk !== "cbz" && !(r.fstats && r.fstats.pagesFromMeta) ? "ok. " : "";
      if (n >= 100) add("ksiazka", 3, `${approx}${n} str.`); else if (n >= 60) add("ksiazka", 2, `${approx}${n} str.`);
      else if (n >= 40) add("ksiazka", 0.5); else if (n < 20) S.ksiazka -= 3; else S.ksiazka -= 1;
      if (n <= 40) S.material += 0.5; else if (n > 100) S.material -= 1.5;
    }

    // Podtyp „rozdział w pracy zbiorowej”: nie tworzy nowej kategorii folderu, ale zapobiega traktowaniu ISBN całego tomu jako dowodu, że PDF jest pełną książką.
    const chapterCue = /(?<!\p{L})(chapter|rozdział)\s+(?:[0-9IVXLCDM]+)|(?<!\p{L})(edited\s+by|pod\s+redakcj[ąa]|red\.)|(?:^|\n)\s*(?:in|w)\s*:/imu.test(frontText);
    const chapterHint = !!ids.isbn && n <= 80 && !THESIS.test(firstText) && (chapterCue || !!ids.issn || (!!ids.doi && !/\/978/.test(ids.doi)));
    if (chapterHint) { S.artykul += 2.5; S.ksiazka -= 1.5; why.push({ k: "artykul", v: 2.5, t: "rozdział w pracy zbiorowej (ISBN tomu)" }); }

    const ranked = Object.entries(S).sort((a, b) => b[1] - a[1]);
    let [type, best] = ranked[0];
    const margin = best - ranked[1][1];
    let conf = 1 - Math.exp(-margin / 2.2);
    let category, reason = null;

    // skan z cyfrową stroną tytułową: tekst tylko na 1. stronie, dalsze strony bez warstwy tekstowej
    const later = pfAll.filter(p => n > 2 ? p.p > 1 : true);
    const scanCover = !r.ocr && (fk === "pdf" || fk === "djvu") && n >= 3 && later.length >= 2 && later.filter(p => p.chars < 60).length / later.length >= 0.6;
    if ((!hasText || scanCover) && S.nuty < 4) {
      category = "do_sprawdzenia"; conf = 1; type = "skan";
      reason = scanCover && hasText ? `skan — tekst jest tylko na pierwszej stronie${pfAll.some(p => p.boiler) ? " (okładka serwisu)" : ""}, dalsze strony bez warstwy tekstowej`
        : r.staves === null ? "prawie brak tekstu — skan bez OCR? (trwa dokładna analiza)"
        : fk === "cbz" ? "same obrazy (komiks/album) — nie wykryto nut" : "skan bez tekstu (brak OCR) — nie wykryto nut";
      if (fk === "rare") { type = "nieobsl"; reason = `format ${r.format} — rozpoznany tylko po rozszerzeniu (otwórz w Calibre)`; }
    } else if (type === "nuty") {
      category = "nuty";
    } else if (type === "material") {
      category = "materialy";
    } else {
      if (!lang.lang) { category = "do_sprawdzenia"; reason = "nie rozpoznano języka"; conf = Math.min(conf, 0.3); }
      else if (lang.lang === "other") { category = "inne"; conf = Math.min(conf, lang.conf); reason = `język: ${langName(lang.code)}`; }
      else {
        category = `${lang.lang}_${type === "artykul" ? "artykuly" : "ksiazki"}`;
        conf = Math.min(conf, lang.conf < 0.6 ? lang.conf : 1 - (1 - lang.conf) / 2);
        if (lang.conf < 0.7) reason = "tekst w dwóch językach";
      }
    }
    why.sort((a, b) => (b.k === type) - (a.k === type) || b.v - a.v);
    const snippet = (pf.find(p => p.chars > 300 && p.prose > 0.3) || pf.find(p => p.chars > 0) || { text: "" }).text.slice(0, 600);
    return {
      category, type, subtype: chapterHint ? "chapter" : null, conf: Math.max(0, Math.min(1, conf)), reason, sparsePages, gaps, format: r.format || "PDF", fkind: fk, langFromMeta: !!lang.fromMeta,
      pagesApprox: !["pdf", "djvu", "cbz", "rare"].includes(fk) && !(r.fstats && r.fstats.pagesFromMeta),
      lang: lang.lang, langCode: lang.code || null, langConf: lang.conf,
      pages: n, cpp: Math.round(cpp), prose, coverage, landscape: r.landscape, staves: r.staves,
      scores: S, why: why.filter(w => w.v > 0).slice(0, 7),
      ids, meta: { ...r.meta, ...ids }, doiFront: !!ids.doiFront, snippet, music: mus
    };
  }

  function needsDeep(res) {
    if (res.stage >= 2) return false;
    const fk = res.fkind || (res.raw && res.raw.fkind);
    if (fk === "rare") return false;
    if (fk && fk !== "pdf" && fk !== "djvu" && fk !== "cbz") return false;      // formaty tekstowe: całość przeczytana w etapie 1
    if (res.conf >= 0.9 && (res.type === "nuty" || (res.type === "material" && res.landscape > 0.6))) return false;
    if (res.type === "skan" || res.cpp < 700) return true;       // możliwe nuty / skan
    if ((res.music && res.music.syl >= 0.12) || (res.type === "material" && res.prose < 0.45 && res.fkind !== "cbz")) return true;   // nuty z tekstem słownym
    if (res.sparsePages > 0 && res.type !== "material") return true;   // np. nuty z przedmową
    return res.conf < 0.6;
  }

  /* ---------------- OCR skanów (Tesseract.js w module Ocr) ---------------- */
  const OCR_WIDTH = 1700;                                 // ~200 dpi dla A4
  function needsOcr(res) {
    if (!res || res.ocr || res.stage < 2) return false;
    const fk = res.fkind || "pdf";
    if (fk !== "pdf" && fk !== "djvu") return false;
    if (res.staves >= 2 || res.type === "nuty") return false;          // nuty — tekst nie jest potrzebny
    return res.type === "skan" || res.cpp < 60;
  }
  function ocrPageList(n) {
    if (n <= 4) return Array.from({ length: n }, (_, i) => i + 1);
    return [...new Set([1, 2, Math.max(3, Math.round(n * 0.4)), Math.max(4, Math.round(n * 0.7))])].filter(p => p <= n).slice(0, 4);
  }
  // obrazy stron do OCR (PDF przez pdf.js w wątku puli, DJVU przez wątek DjVu.js)
  async function renderForOcr(file, fileName, worker, n, pageList = null) {
    const kind = Formats.kindOf(fileName) || "pdf";
    const pages = (Array.isArray(pageList) && pageList.length ? pageList : ocrPageList(n)).filter(p => p >= 1 && p <= n), out = [];
    if (kind === "djvu") {
      const fx = await Formats.read(file, fileName);
      try { for (const p of pages) out.push({ p, cv: await fx.image(p, OCR_WIDTH) }); } finally { fx.close(); }
      return out;
    }
    const task = await openDoc(file, worker, { fonts: true });
    try {
      const doc = await task.promise;
      for (const p of pages) out.push({ p, cv: await renderPage(doc, p, OCR_WIDTH) });
      return out;
    } catch (e) { throw readError(task, e); }
    finally { try { await task.destroy(); } catch (e) {} }
  }
  // wynik OCR → te same cechy co warstwa tekstu PDF (linie, rozmiary, położenie), potem ten sam klasyfikator
  function ocrSegments(o, H) {
    const items = [];
    for (const l of o.lines) {
      const fs = Math.max(4, (l.y1 - l.y0) * 0.8);
      for (const w of l.words) items.push({ str: w.t + " ", transform: [fs, 0, 0, fs, w.x0, H - l.y1], width: w.x1 - w.x0, height: fs });
    }
    return buildSegments(items);
  }
  function titleAuthorFromOcr(o, H) {
    const segs = ocrSegments(o, H);
    const ta = guessTitleAuthor(segs, { ocr: true });
    return { title: ta.title || "", author: ta.author || "", conf: Math.round(o.conf || 0), text: String(o.text || "").slice(0, 5000) };
  }
  async function applyOcr(prev, pages, fileName) {
    const t0 = performance.now();
    // surowe dane z poprzedniej analizy; po przeładowaniu (wynik z pamięci) — odtworzone z wyniku
    const r = prev.raw ? structuredClone(prev.raw) : { pages: prev.pages, pageFeat: {}, landscape: prev.landscape || 0, sizesChecked: 1,
      meta: { creator: (prev.meta && prev.meta.creator) || "", pdfTitle: prev.meta && prev.meta.pdfTitle, pdfAuthor: prev.meta && prev.meta.pdfAuthor },
      staves: prev.staves, format: prev.format, fkind: prev.fkind };
    r.pageFeat = {}; r.ocr = { pages: pages.length, conf: 0 };
    delete r.meta.titleGuess; delete r.meta.authorGuess;
    let confSum = 0;
    for (const { p, o, W, H } of pages) {
      const segs = ocrSegments(o, H);
      const pf = pageFeatures(segs, W, H);
      r.pageFeat[p] = { chars: pf.chars, prose: pf.prose, coverage: pf.coverage, bullets: pf.bullets, sizes: pf.sizes,
                        bigHeads: pf.bigHeads, gaps: pf.gaps, aligns: pf.aligns, text: pf.text.slice(0, 3000) };
      if (p <= 2 && !r.meta.titleGuess) { const ta = guessTitleAuthor(segs, { ocr: true }); if (ta.title) { r.meta.titleGuess = ta.title; r.meta.authorGuess = ta.author || null; } }
      confSum += o.conf || 0;
    }
    r.ocr.conf = Math.round(confSum / Math.max(1, pages.length));
    await mlPages(r);
    const res = classify(r, fileName);
    res.ocr = true; res.ocrConf = r.ocr.conf;
    if (res.type !== "skan") {
      res.reason = (res.reason ? res.reason + " · " : "") + `tekst rozpoznany przez OCR (pewność ${r.ocr.conf}%)`;
      if (r.ocr.conf < 60) res.conf = Math.min(res.conf, 0.55);
    } else res.reason = "skan — OCR nie rozpoznał tekstu";
    res.raw = r; res.stage = 2; res.v = ENGINE_VERSION;
    res.ms = (prev.ms || 0) + Math.round(performance.now() - t0);
    return res;
  }

  async function thumbnail(file, worker, width = 300, title = null) {
    const kind = Formats.kindOf(file.name);
    if (kind && kind !== "pdf") {
      const cv = await Formats.cover(file, file.name, width * (window.devicePixelRatio || 1), title);
      const url = cv.toDataURL("image/jpeg", 0.8); cv.width = cv.height = 0; return url;
    }
    const task = await openDoc(file, worker, { fonts: true });
    try {
      const doc = await task.promise;
      const cv = await renderPage(doc, 1, width * (window.devicePixelRatio || 1));
      const url = cv.toDataURL("image/jpeg", 0.8);
      cv.width = cv.height = 0;                      // zwolnienie pamięci bitmapy
      return url;
    } catch (e) { throw readError(task, e); }
    finally { try { await task.destroy(); } catch (e) {} }
  }

  /* Podgląd pełnoekranowy: osobny wątek, dokument otwarty przez cały czas oglądania */
  let viewerWorker = null;
  async function openViewer(file) {
    const kind = Formats.kindOf(file.name);
    if (kind && kind !== "pdf") return Formats.viewer(file, file.name);
    if (!viewerWorker) viewerWorker = newWorker();
    const task = await openDoc(file, viewerWorker, { fonts: true });
    let doc;
    try { doc = await task.promise; } catch (e) { try { task.destroy(); } catch (x) {} throw readError(task, e); }
    return {
      pages: doc.numPages,
      async size(n) { const pg = await doc.getPage(n); const vp = pg.getViewport({ scale: 1 }); return { w: vp.width, h: vp.height }; },
      render: (n, width) => renderPage(doc, n, width),
      close() { try { task.destroy(); } catch (e) {} }
    };
  }

  return { init, get pdfVersion() { return pdfjsLib ? pdfjsLib.version : null; }, Pool, analyze, needsDeep, needsOcr, renderForOcr, titleAuthorFromOcr, applyOcr, thumbnail, openViewer, classify, detectStaves, ENGINE_VERSION, LangML, langName, isPerson, cleanAuthor, headerNoise,
           isHeaderLandmark: t => HEADER_LANDMARK.test(String(t || "").trim()),
           _test: { buildSegments, pageFeatures, langOfText, findIds, isbnValid, guessTitleAuthor, textFeatures, docLanguage, isPerson, cleanAuthor } };
})();
