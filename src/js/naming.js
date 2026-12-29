/* ============================================================
   Naming — propozycje nazw plików (v4) + opcjonalne wyszukiwanie danych w internecie
   Źródła online (bez klucza i bez e-maila): Crossref (DOI, wyszukiwanie artykułów),
   Open Library (ISBN, wyszukiwanie książek), Google Books (ISBN — zapasowo).
   Wysyłane są wyłącznie identyfikatory (DOI/ISBN) albo tytuł i nazwisko autora.
   ============================================================ */
const Naming = (() => {
  "use strict";
  const RESERVED = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\s*\..*)?$/i;   // także „CON.cokolwiek” — w Windows to wciąż urządzenie
  const MAX = 150;                                            // długość nazwy bez rozszerzenia (Windows: ścieżka ≤ 260)
  const fixText = TextFix.fix, norm = TextFix.norm;
  const PARTICLES = new Set(["van", "von", "der", "den", "de", "da", "di", "du", "la", "le", "del", "della", "ten", "ter", "zu", "af", "al", "el"]);

  /* ---------- autorzy ---------- */
  const SUR = "\u0002";                                     // znacznik: wartość jest już nazwiskiem (np. pole „family” z Crossref)
  const FIRST = "\u0001";                                   // znacznik: „Imię Nazwisko” po odwróceniu „Nazwisko, Imię”
  const HONORIFIC = /(^|\s)(prof\.?(\s+(dr|zw\.?|nadzw\.?|[A-ZŁŚŻ]{2,5}))?|dr\.?|hab\.?|mgr\.?|inż\.?|lic\.?|ks\.?|o\.|red\.?|ed\.?|eds\.?|oprac\.?|tłum\.?|ph\.?\s?d\.?|md|msc|m\.a\.|b\.a\.|jr\.?|sr\.?|ii|iii|iv)(?=\s|,|$)/gi;
  const INITIALS = /^((\p{Lu}\.?-?\s?){1,4})$/u;
  const fixCaps = w => w.length > 1 && w === w.toUpperCase() && /\p{L}/u.test(w) ? w.toLocaleLowerCase("pl-PL").replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase("pl-PL")) : w;
  function splitAuthors(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v.map(x => typeof x === "string" ? x : x && (x.family ? fixCaps(norm(x.family)) + SUR : x.name || x.literal || "")).map(x => x.endsWith(SUR) ? x : norm(x)).filter(Boolean);
    let s = norm(v).replace(/\s*[\d*¹²³⁴⁵⁶⁷⁸⁹†‡§]+(?=,|$|\s)/g, "").replace(HONORIFIC, " ").replace(/\s+,/g, ",").replace(/\s+/g, " ").trim();
    // „Kowalska, Anna; Nowak, Jan” / „Anna Kowalska, Jan Nowak” / „A. Kowalska and J. Nowak” / „Kowalski, J., Nowak, A.”
    const bySemi = s.split(/\s*;\s*|\s+(?:and|i|oraz|&|und|et)\s+/i).filter(Boolean);
    const out = [];
    for (const part of bySemi) {
      const c = part.split(/\s*,\s*/).filter(Boolean);
      const words = x => x.split(" ").length;
      if (c.length >= 4 && c.length % 2 === 0 && c.every((x, i) => i % 2 ? INITIALS.test(x) : !INITIALS.test(x))) {   // naprzemiennie nazwisko, inicjały
        for (let i = 0; i < c.length; i += 2) out.push(c[i] + SUR);
      } else if (c.length === 2 && (INITIALS.test(c[1]) || words(c[0]) === 1 || (words(c[0]) === 2 && words(c[1]) === 1))) {
        out.push(c[0] + SUR);                                   // „Nazwisko, Imię”, „Tolkien, J. R. R.”, „García Márquez, Gabriel”
      } else out.push(...c);
    }
    return out.map(x => x.endsWith(SUR) ? x : norm(x)).filter(x => x && x.replace(SUR, "").length > 1);
  }
  function surname(full) {
    if (full.endsWith(SUR)) return fixCaps(full.slice(0, -1).trim());
    if (full.endsWith(FIRST)) full = full.slice(0, -1);
    const w = full.replace(/\(.*?\)/g, "").split(" ").filter(Boolean);
    if (!w.length) return "";
    let i = w.length - 1;
    // „Kowalska A.” / „Kowalska AB” → nazwisko na początku
    if (w.length >= 2 && /^(\p{Lu}\.?){1,3}$/u.test(w[i]) && !/^(\p{Lu}\.?){1,3}$/u.test(w[0])) return fixCaps(w[0]);
    let s = w[i];
    while (i > 0 && PARTICLES.has(w[i - 1].toLowerCase())) s = w[--i] + " " + s;
    return fixCaps(s);
  }
  function authorsShort(v, max = 2) {
    const raw = Array.isArray(v) ? v.map(x => typeof x === "string" ? x : x && (x.name || x.literal || [x.given, x.family].filter(Boolean).join(" ")) || "").join("; ") : String(v || "");
    const editor = /(?<!\p{L})(?:red\.?|redaktor(?:zy|ka)?|pod\s+redakcj[ąa]|ed\.?|eds\.?|edited\s+by)(?!\p{L})/iu.test(raw);
    const cleaned = raw.replace(/(?<!\p{L})(?:red\.?|redaktor(?:zy|ka)?|pod\s+redakcj[ąa]|ed\.?|eds\.?|edited\s+by)(?!\p{L})/giu, " ");
    const source = Array.isArray(v) && !editor ? v : cleaned;
    const list = splitAuthors(source).map(surname).filter(s => s && s.length > 1 && !/^(et|al\.?|i|in\.?)$/i.test(s));
    const uniq = [...new Set(list)];
    if (!uniq.length) return "";
    let out = uniq.length > max ? uniq[0] + " i in." : uniq.join(", ");
    if (editor) out += " (red.)";
    return out;
  }

  /* ---------- tytuł ---------- */
  function cleanTitle(t) {
    t = norm(t).replace(/[“”„"«»]/g, "").replace(/\s*[*¹²³†]+$/, "");
    // TYTUŁ WIELKIMI LITERAMI → zwykła pisownia
    const letters = t.replace(/[^\p{L}]/gu, "");
    if (letters.length > 6 && letters === letters.toUpperCase()) {
      // Inicjały zostają wielkie. Liczby rzymskie zachowujemy tylko w kontekście typu „tom II”,
      // aby polski spójnik „I” nie zamieniał się w cyfrę rzymską.
      const parts = t.split(/(\s+)/);
      t = parts.map((w, i) => {
        const bare = w.replace(/[.,:;]$/, "");
        const prev = parts.slice(0, i).reverse().find(x => /\S/.test(x)) || "";
        const romanContext = /^[IVXLCDM]{2,6}$/i.test(bare) || (/^[IVXLCDM]$/i.test(bare) && /^(tom|t\.|część|cz\.|volume|vol\.?|book|księga|rozdział|chapter)$/i.test(prev.replace(/[.:]$/, "")));
        return romanContext ? w.toUpperCase() : /^(\p{Lu}\.){1,3}$/u.test(w) ? w : w.toLocaleLowerCase("pl-PL");
      }).join("").replace(/(^|[.:?!]\s+)(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase("pl-PL"));
    }
    if (t.length > 110) { const c = t.search(/[:.–—]\s/); if (c >= 25) t = t.slice(0, c); }
    return t.trim();
  }

  const CYR_MAP = {
    "А":"A","а":"a","Б":"B","б":"b","В":"V","в":"v","Г":"G","г":"g","Ґ":"G","ґ":"g","Д":"D","д":"d","Е":"E","е":"e","Ё":"Yo","ё":"yo","Є":"Ye","є":"ie","Ж":"Zh","ж":"zh","З":"Z","з":"z","И":"I","и":"i","І":"I","і":"i","Ї":"Yi","ї":"i","Й":"Y","й":"y","К":"K","к":"k","Л":"L","л":"l","М":"M","м":"m","Н":"N","н":"n","О":"O","о":"o","П":"P","п":"p","Р":"R","р":"r","С":"S","с":"s","Т":"T","т":"t","У":"U","у":"u","Ф":"F","ф":"f","Х":"Kh","х":"kh","Ц":"Ts","ц":"ts","Ч":"Ch","ч":"ch","Ш":"Sh","ш":"sh","Щ":"Shch","щ":"shch","Ъ":"","ъ":"","Ы":"Y","ы":"y","Ь":"","ь":"","Э":"E","э":"e","Ю":"Yu","ю":"yu","Я":"Ya","я":"ya","Ў":"U","ў":"u"
  };
  const translitCyr = s => String(s || "").replace(/[Ѐ-ӿ]/g, ch => CYR_MAP[ch] ?? ch);
  const latinize = s => /[Ѐ-ӿ]/.test(String(s || "")) ? translitCyr(s) : String(s || "");

  /* ---------- nazwa zgodna z Windows ---------- */
  function sanitize(name) {
    let x = norm(name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, m => m === ":" ? " -" : m === "/" || m === "\\" || m === "|" ? "-" : m === '"' ? "'" : "")
      .replace(/\s+/g, " ").replace(/^[\s.-]+/, "").trim();
    if (x.length > MAX) { x = x.slice(0, MAX); const sp = x.lastIndexOf(" "); if (sp > MAX * 0.7) x = x.slice(0, sp); }
    x = x.replace(/[. ]+$/, "");
    if (RESERVED.test(x)) x = x.replace(/^([^\s.]+)/, "$1_");            // „Con. Proceedings” → „Con_. Proceedings”
    return x;
  }

  /* ---------- szablon ---------- */
  const DEFAULT_TEMPLATE = "{autor} - {tytuł} ({rok})";
  function build(template, d) {
    const val = { autor: latinize(fixText(d.author || "")), "tytuł": latinize(fixText(d.title || "")), tytul: latinize(fixText(d.title || "")), rok: d.year || "", isbn: d.isbn || "", doi: (d.doi || "").replace(/\//g, "_") };
    let s = (template || DEFAULT_TEMPLATE).replace(/\{([^}]+)\}/g, (m, k) => { k = k.toLowerCase(); return k in val ? val[k] : m; });
    // puste pola: „()”, „[]”, podwójne i wiszące separatory
    s = s.replace(/\(\s*\)|\[\s*\]/g, "").replace(/\s+([-–—,;])\s+(?=[-–—,;]|$)/g, " ").replace(/^\s*[-–—,;]\s*/, "").replace(/\s*[-–—,;]\s*$/, "");
    return sanitize(s);
  }

  /* ---------- podobieństwo tytułów (współczynnik Dice na bigramach) ---------- */
  const key = s => norm(s).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
  function similar(a, b) {
    a = key(a); b = key(b);
    if (!a || !b) return 0;
    if (a === b) return 1;
    const bg = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
    const A = bg(a), B = bg(b); let inter = 0, n = 0;
    for (const [g, c] of A) { n += c; if (B.has(g)) inter += Math.min(c, B.get(g)); }
    for (const c of B.values()) n += c;
    return n ? 2 * inter / n : 0;
  }

  /* ---------- wskazówki z nazwy pliku ---------- */
  const FILE_EXT_RE = /(\.kepub\.epub|\.fb2\.zip|\.[a-z0-9]{1,8})$/i;
  const TECH_GROUP = /^(?:pdf|ebook|e-book|digital|scan(?:ned)?|skan|ocr|compressed|kompresja|download(?:ed)?|pobrane|copy|kopia|final|draft|wersja|version|rev(?:ision)?\.?\s*\d*|v\d+|proof|preprint|accepted manuscript|author manuscript|full ?text|\d+(?:[.,]\d+)?\s*(?:kb|mb|gb))$/i;
  const { isbnValid, issnValid } = TextFix;
  const trimId = s => String(s || "").replace(/[.,;:)}\]]+$/, "");
  function filenameEvidence(fileName) {
    let base = String(fileName || "").split(/[\\/]/).pop() || "";
    base = base.replace(FILE_EXT_RE, "");
    try { base = decodeURIComponent(base); } catch (e) {}
    base = norm(base).replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, "-");
    const out = { raw: base, doi: "", isbn: "", issn: "", arxiv: "", pii: "", year: "", author: "", title: "", structured: false };

    let m = /(?:\bdoi\s*[:._-]?\s*|doi\.org[\\/])?(10\.\d{4,9}\/[^\s"<>]+?)(?=$|[\s)\]}])/i.exec(base);
    if (!m) m = /(?:^|\bdoi[._ -]*)(10\.\d{4,9})[_](\S+)/i.exec(base);
    if (!m && /^10\.\d{4,9}_/i.test(base)) m = /^(10\.\d{4,9})[_](\S+)/i.exec(base);
    if (m) out.doi = trimId(m[2] ? m[1] + "/" + m[2] : m[1]);

    const isbnLabeled = /\bISBN(?:-1[03])?[_:\s-]*((?:97[89][\s._-]?)?(?:\d[\s._-]?){9}[\dXx])/i.exec(base);
    if (isbnLabeled) out.isbn = isbnValid(isbnLabeled[1]) || "";
    if (!out.isbn) {
      const many = base.match(/97[89](?:[\s._-]?\d){10}/g) || [];
      for (const x of many) { const v = isbnValid(x); if (v) { out.isbn = v; break; } }
    }
    const issnLabeled = /\bE?-?ISSN[_:\s-]*(\d{4}[\s._-]?\d{3}[\dXx])/i.exec(base);
    if (issnLabeled) out.issn = issnValid(issnLabeled[1]) || "";

    const ax = /(?:^|\b)(?:arxiv[\s._:-]*)?(\d{4}\.\d{4,5})(v\d+)?(?:\b|$)/i.exec(base);
    if (ax) out.arxiv = ax[1] + (ax[2] || "");
    const pm = /(?:1-s2\.0-)?\b(S[0-9X]{15,18})\b/i.exec(base);
    if (pm) out.pii = pm[1].toUpperCase();
    let yearBase = base;
    if (out.issn) yearBase = yearBase.replace(new RegExp(out.issn.replace("-", "[\\s._-]?"), "i"), " ");
    if (out.isbn) yearBase = yearBase.replace(new RegExp(out.isbn.split("").join("[\\s._-]?"), "i"), " ");
    if (out.doi) yearBase = yearBase.replace(new RegExp(out.doi.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("/", "[/_]"), "i"), " ");
    const currentYear = new Date().getFullYear();
    const ym = /(?:^|[^0-9])((?:1[5-9]\d{2}|20\d{2}|21\d{2}))(?!\d)/.exec(yearBase);
    if (ym && +ym[1] <= currentYear) out.year = ym[1];

    // Najpierw próbujemy rozpoznać układ Autor_Rok_Tytuł / Autor - Rok - Tytuł.
    const structured = base.replace(/_/g, " | ").replace(/\s+[–—-]\s+/g, " | ").split(/\s*\|\s*/).map(norm).filter(Boolean);
    const yi = structured.findIndex(x => /^(?:1[5-9]\d{2}|20\d{2}|21\d{2})$/.test(x) && +x <= currentYear);
    const looksAuthor = s => !!s && s.length <= 70 && s.split(/\s+/).length <= 5 && /\p{L}/u.test(s) && !/\b(?:journal|review|article|book|volume|vol\.?|issue|chapter|part|tom|rozdział)\b/i.test(s);
    if (yi > 0 && yi < structured.length - 1 && looksAuthor(structured.slice(0, yi).join(" "))) {
      out.author = structured.slice(0, yi).join(" ");
      out.title = structured.slice(yi + 1).join(" - ");
      out.structured = true;
    } else if (yi === structured.length - 1 && structured.length >= 3 && looksAuthor(structured[0])) {
      out.author = structured[0]; out.title = structured.slice(1, -1).join(" - "); out.structured = true;
    }

    let clean = base;
    if (out.doi) clean = clean.replace(new RegExp(out.doi.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("/", "[/_]"), "i"), " ");
    if (out.arxiv) clean = clean.replace(new RegExp(out.arxiv.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " ");
    if (out.pii) clean = clean.replace(new RegExp(`(?:1-s2\\.0-)?${out.pii}`, "i"), " ");
    if (out.isbn) clean = clean.replace(/\bISBN(?:-1[03])?[_:\s-]*/ig, " ").replace(new RegExp(out.isbn.split("").join("[\\s._-]?"), "i"), " ");
    if (out.issn) clean = clean.replace(/\bE?-?ISSN[_:\s-]*/ig, " ").replace(new RegExp(out.issn.replace("-", "[\\s._-]?"), "i"), " ");
    clean = clean.replace(/\[([^\]]+)\]/g, (z, x) => TECH_GROUP.test(norm(x)) ? " " : z)
      .replace(/\(([^)]+)\)/g, (z, x) => TECH_GROUP.test(norm(x)) ? " " : z)
      .replace(/(?:^|[\s._-])v\d+(?=$|[\s._-])/gi, " ")
      .replace(/\s*\(\d{1,2}\)\s*$/g, " ")
      .replace(/(?:^|[\s._-])(?:final|draft|scan(?:ned)?|skan|ocr|compressed|download(?:ed)?|kopia|copy)(?=$|[\s._-])/gi, " ")
      .replace(/(?:^|[\s._-])main\s*$/i, " ");
    if (out.year) clean = clean.replace(new RegExp(`(^|[^0-9])${out.year}(?![0-9])`), "$1 ");
    clean = clean.replace(/[_.]+/g, " ").replace(/\s+[–—-]\s+/g, " - ").replace(/\s+/g, " ").trim();
    if (!out.title && clean.length >= 12 && (clean.match(/\p{L}{3,}/gu) || []).length >= 2) out.title = clean;
    if (out.title) out.title = cleanTitle(out.title.replace(/[_.]+/g, " ").replace(/\s+/g, " "));
    if (out.author) out.author = norm(out.author.replace(/[_.]+/g, " "));
    return out;
  }

  /* ---------- propozycja ---------- */
  // quality: high = silny identyfikator / wiarygodne metadane; mid = dobre dane opisowe; low = sugestia wymagająca kontroli
  const QUALITY = { high: 3, mid: 2, low: 1 };
  const ID_MATCH = new Set(["doi", "pii"]);
  function sourceText(net) {
    if (!net) return "";
    const bits = [net.via, net.evidence];
    if (Number.isFinite(net.score)) bits.push(Math.round(net.score * 100) + "%");
    return bits.filter(Boolean).join(" · ");
  }
  function propose(res, fileName, net, template) {
    if (!res) return null;
    const m = res.meta || {}, fe = filenameEvidence(fileName);
    const fk = res.fkind || "pdf";
    const ebook = fk === "book" || fk === "txtz" || fk === "htmlz";
    let d = null, src = "", quality = "low", conflict = false;
    if (net && net.title && !netMatches(net, res, fileName)) { conflict = true; net = null; }
    if (net && net.title) {
      d = { title: net.title, author: authorsShort(net.authors), year: net.year };
      src = sourceText(net);
      const strongId = ID_MATCH.has(net.matchKind) || (net.matchKind === "isbn" && net.identifierValidated && net.score >= 0.90);
      quality = strongId ? "high" : (net.score >= 0.92 ? "mid" : "low");
    } else {
      const guessT = m.ocrTitleGuess || m.titleGuess, metaT = m.pdfTitle;
      const guessA = m.ocrAuthorGuess || m.authorGuess, metaA = m.pdfAuthor;
      if (ebook && metaT) {
        d = { title: metaT, author: authorsShort(metaA || guessA), year: m.pubYear || "" };
        src = (m.xmpTitle || m.xmpAuthor) ? "metadane XMP" : "metadane pliku"; quality = d.author ? "high" : "mid";
      } else if (metaT && guessT && similar(metaT, guessT) >= 0.7) {
        d = { title: guessT.length >= metaT.length * 0.8 ? guessT : metaT, author: authorsShort(guessA || metaA), year: m.yearStrong ? m.year : "" };
        src = "metadane i pierwsza strona"; quality = "high";
      } else if (guessT) {
        d = { title: guessT, author: authorsShort(guessA || metaA || fe.author), year: m.yearStrong ? m.year : (fe.year || "") };
        src = m.ocrTitleGuess ? "OCR pierwszej strony (ręcznie)" : (fk === "docx" || fk === "odt" ? "tytuł z treści dokumentu" : "pierwsza strona (odgadnięte)"); quality = d.author ? "mid" : "low";
      } else if (metaT && fk !== "cbz" && fk !== "djvu") {
        d = { title: metaT, author: authorsShort(metaA || fe.author), year: m.yearStrong ? m.year : (fe.year || "") };
        src = (m.xmpTitle || m.xmpAuthor) ? "metadane XMP" : "metadane pliku"; quality = d.author ? "mid" : "low";
      } else if (fe.title) {
        d = { title: fe.title, author: authorsShort(fe.author), year: fe.year || "" };
        src = fe.structured ? "nazwa pliku (autor / rok / tytuł)" : "nazwa pliku (odgadnięte)";
        quality = fe.structured && d.author ? "mid" : "low";
      }
    }
    if (!d || !d.title) return null;
    d.title = cleanTitle(d.title);
    if (d.title.length < 3 || /^(untitled|bez tytułu|document|dokument|microsoft word)/i.test(d.title)) return null;
    d.isbn = (net && net.isbn) || m.isbn || fe.isbn || "";
    d.doi = (net && net.doi) || m.doi || fe.doi || "";
    const name = build(template, d);
    if (!name) return null;
    if (res.ocr && !(net && net.title)) { src += " — tekst z OCR"; if (quality === "high") quality = "mid"; }
    if (conflict) { src += " — dane z internetu nie pasują do dokumentu, pominięte"; if (quality === "high") quality = "mid"; }
    return { name, src, quality, data: d, conflict };
  }

  /* ============ wyszukiwanie w internecie ============ */
  const queue = [];
  let busy = false;
  const rates = new Map();
  const RATE = {
    crossrefSingle: 220,          // public pool: pojedynczy rekord do 5/s
    crossrefList: 1050,          // zapytania/listy: najwyżej ok. 1/s
    openLibrary: 350,
    googleBooks: 300,
    dataCite: 450,
    openAlex: 400
  };
  function rateState(bucket) { if (!rates.has(bucket)) rates.set(bucket, { last: 0, backoff: 0 }); return rates.get(bucket); }
  async function slot(bucket, gap) {
    const s = rateState(bucket), wait = Math.max(0, s.last + gap + s.backoff - Date.now());
    if (wait) await new Promise(r => setTimeout(r, wait));
    s.last = Date.now();
  }
  async function getJSON(url, bucket, gap = RATE[bucket] || 400) {
    const st = rateState(bucket); await slot(bucket, gap);
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10000);
    try {
      const r = await fetch(url, { signal: ctl.signal, headers: { Accept: "application/json" }, referrerPolicy: "no-referrer", credentials: "omit" });
      if (r.status === 429 || r.status === 503) { st.backoff = Math.min(12000, st.backoff * 2 || 1200); throw new Error("serwer prosi o wolniejsze zapytania (" + r.status + ")"); }
      if (r.ok) st.backoff = 0;
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  const decodeEnt = s => String(s || "").replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt|quot|apos|#39|#x([0-9a-f]+)|#(\d+));/gi, (m, n, hx, dc) => hx ? String.fromCodePoint(parseInt(hx, 16)) : dc ? String.fromCodePoint(+dc) : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" })[n.toLowerCase()]);
  const yearOf = s => { const m = /\b(1[5-9]\d\d|20\d\d|21\d\d)\b/.exec(String(s || "")); return m && +m[1] <= new Date().getFullYear() ? m[1] : ""; };
  const crossrefItem = w => w && {
    title: norm(decodeEnt((w.title || [])[0] + (w.subtitle && w.subtitle[0] && (w.title || [])[0] && (w.title[0] + w.subtitle[0]).length < 110 ? ": " + w.subtitle[0] : ""))),
    authors: (w.author || []).map(a => ({ family: decodeEnt(a.family || a.name || ""), given: decodeEnt(a.given || "") })).filter(a => a.family),
    year: String(((w.issued || w["published-print"] || w["published-online"] || {})["date-parts"] || [[""]])[0][0] || ""),
    doi: w.DOI || "", container: norm((w["container-title"] || [])[0] || ""), altIds: w["alternative-id"] || []
  };
  const dataCiteItem = j => {
    const a = j && j.data && j.data.attributes; if (!a) return null;
    const title = norm(decodeEnt(((a.titles || [])[0] || {}).title || ""));
    return title ? { title, authors: (a.creators || []).map(x => x.name || [x.givenName, x.familyName].filter(Boolean).join(" ")).filter(Boolean), year: String(a.publicationYear || ""), doi: a.doi || (j.data && j.data.id) || "", container: norm(a.publisher || "") } : null;
  };
  const openAlexItem = w => {
    if (!w) return null; const doi = String(w.doi || (w.ids && w.ids.doi) || "").replace(/^https?:\/\/doi\.org\//i, "");
    const title = norm(w.display_name || w.title || "");
    return title ? { title, authors: (w.authorships || []).map(x => x.author && x.author.display_name).filter(Boolean), year: String(w.publication_year || ""), doi, container: norm(w.primary_location && w.primary_location.source && w.primary_location.source.display_name || "") } : null;
  };
  const googleItem = v => {
    const x = v && v.volumeInfo; if (!x || !x.title) return null;
    return { title: norm(x.title + (x.subtitle && (x.title + x.subtitle).length < 110 ? ": " + x.subtitle : "")), authors: x.authors || [], year: yearOf(x.publishedDate), isbn: ((x.industryIdentifiers || []).find(z => /^ISBN_13$/.test(z.type)) || {}).identifier || "" };
  };
  async function firstAvailable(fns) {
    let err = null;
    for (const fn of fns) { try { const r = await fn(); if (r && r.title) return r; } catch (e) { err = e; } }
    if (err) throw err; return null;
  }
  async function byDoi(doi) {
    return firstAvailable([
      async () => { const j = await getJSON("https://api.crossref.org/works/" + encodeURIComponent(doi), "crossrefSingle"); return j && j.message ? { ...crossrefItem(j.message), via: "Crossref", matchKind: "doi", score: 1 } : null; },
      async () => { const j = await getJSON("https://api.datacite.org/dois/" + encodeURIComponent(doi), "dataCite"); const w = dataCiteItem(j); return w ? { ...w, via: "DataCite", matchKind: "doi", score: 1 } : null; },
      async () => { const d = encodeURIComponent(doi).replace(/%2F/gi, "/"); const j = await getJSON(`https://api.openalex.org/works/doi:${d}`, "openAlex"); const w = openAlexItem(j); return w ? { ...w, via: "OpenAlex", matchKind: "doi", score: 1 } : null; }
    ]);
  }
  async function byIsbn(isbn) {
    return firstAvailable([
      async () => { const j = await getJSON(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`, "openLibrary"); const b = j && j["ISBN:" + isbn]; return b && b.title ? { title: norm(decodeEnt(b.title) + (b.subtitle && (b.title + b.subtitle).length < 100 ? ": " + b.subtitle : "")), authors: (b.authors || []).map(a => a.name), year: yearOf(b.publish_date), isbn, via: "Open Library", matchKind: "isbn", score: 1 } : null; },
      async () => { const g = await getJSON(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&maxResults=1`, "googleBooks"); const w = googleItem(g && g.items && g.items[0]); return w ? { ...w, isbn, via: "Google Books", matchKind: "isbn", score: 1 } : null; }
    ]);
  }
  async function byPii(pii) {
    const j = await getJSON(`https://api.crossref.org/works?filter=alternative-id:${encodeURIComponent(pii)}&rows=3&select=DOI,title,subtitle,author,issued,container-title,alternative-id`, "crossrefList");
    const items = (j && j.message && j.message.items || []).map(crossrefItem);
    const p = key(pii); const w = items.find(x => (x.altIds || []).some(a => key(a) === p)) || items[0];
    return w && w.title ? { ...w, via: "Crossref", matchKind: "pii", pii, score: 1 } : null;
  }
  async function byIssn(issn, title, author, year) {
    if (!issn || !title) return null;
    const sur = author ? surname(splitAuthors(author)[0] || "") : "";
    const q = { title, author, year };
    const j = await getJSON(`https://api.crossref.org/works?filter=issn:${encodeURIComponent(issn)}&query.bibliographic=${encodeURIComponent(title + (sur ? " " + sur : ""))}&rows=7&select=DOI,title,subtitle,author,issued,container-title,ISSN`, "crossrefList");
    const items = (j && j.message && j.message.items || []).map(crossrefItem).map(x => ({ ...x, via: "Crossref" }));
    const best = ranked(q, items);
    return best ? { ...best, via: "Crossref", matchKind: "issn-title", issn } : null;
  }

  const GENERIC = /^(book reviews?|reviews?|editorial|introduction|preface|foreword|wstęp|wprowadzenie|przedmowa|recenzj\p{L}*|varia|kronika|sprawozdani\p{L}*|contents|spis treści|abstracts?)$/iu;
  const surnamesOf = v => [...new Set(splitAuthors(v).map(surname).map(key).filter(Boolean))];
  function scoreCandidate(q, c) {
    const head = String(c.title || "").split(":")[0];
    const titleScore = Math.max(similar(q.title, c.title), similar(q.title, head));
    const qs = surnamesOf(q.author), cs = surnamesOf(c.authors);
    let authorScore = null;
    if (qs.length && cs.length) authorScore = Math.max(...qs.map(a => Math.max(...cs.map(b => similar(a, b)))));
    let yearScore = null;
    if (q.year && c.year) { const d = Math.abs(+q.year - +c.year); yearScore = d === 0 ? 1 : d === 1 ? 0.55 : 0; }
    let sum = titleScore * 0.65, w = 0.65;
    if (authorScore != null) { sum += authorScore * 0.25; w += 0.25; }
    if (yearScore != null) { sum += yearScore * 0.10; w += 0.10; }
    let score = sum / w;
    if (authorScore != null && authorScore < 0.4) score *= 0.72;
    return { score, titleScore, authorScore, yearScore };
  }
  function ranked(q, candidates) {
    const all = candidates.filter(x => x && x.title).map(x => ({ ...x, ...scoreCandidate(q, x) })).sort((a, b) => b.score - a.score);
    if (!all.length) return null;
    const top = all[0], hasAuthor = !!surnamesOf(q.author).length;
    const minTitle = hasAuthor ? 0.78 : 0.88, minScore = hasAuthor ? 0.82 : 0.90;
    if (top.titleScore < minTitle || top.score < minScore || (hasAuthor && top.authorScore != null && top.authorScore < 0.45)) return null;
    const second = all[1];
    const ambiguous = top.score < 0.92 || (second && top.score - second.score < 0.05);
    const alternatives = ambiguous ? all.slice(1, 4).filter(x => x.score >= Math.max(0.78, top.score - 0.12)).map(({ alternatives, ...x }) => x) : [];
    return { ...top, matchKind: q.author ? (q.year ? "title-author-year" : "title-author") : (q.year ? "title-year" : "title"), alternatives };
  }
  async function byTitle(title, author, year, isBook) {
    const sur = author ? surname(splitAuthors(author)[0] || "") : "";
    const significant = (title.match(/\p{L}{4,}/gu) || []).length;
    if (GENERIC.test(title.trim()) || (!sur && significant < 4)) return null;
    const q = { title, author, year };
    let err = null;
    if (isBook) {
      let c = [];
      try {
        const ol = await getJSON(`https://openlibrary.org/search.json?title=${encodeURIComponent(title)}${sur ? "&author=" + encodeURIComponent(sur) : ""}&limit=5&fields=title,subtitle,author_name,first_publish_year,isbn`, "openLibrary");
        c = (ol && ol.docs || []).map(d => ({ title: norm(d.title + (d.subtitle && (d.title + d.subtitle).length < 110 ? ": " + d.subtitle : "")), authors: d.author_name || [], year: String(d.first_publish_year || ""), isbn: (d.isbn || [])[0] || "", via: "Open Library" }));
      } catch (e) { err = e; }
      let best = ranked(q, c); if (best && best.score >= 0.94 && !best.alternatives.length) return best;
      let gc = [];
      try {
        const gb = await getJSON(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent("intitle:" + title + (sur ? " inauthor:" + sur : ""))}&maxResults=5`, "googleBooks");
        gc = (gb && gb.items || []).map(googleItem).filter(Boolean).map(x => ({ ...x, via: "Google Books" }));
      } catch (e) { err = err || e; }
      best = ranked(q, c.concat(gc));
      if (best) return best;
      if (err) throw err;
      return null;
    }
    let cc = [];
    try {
      const cr = await getJSON(`https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(title + (sur ? " " + sur : ""))}&rows=5&select=DOI,title,subtitle,author,issued,container-title`, "crossrefList");
      cc = (cr && cr.message && cr.message.items || []).map(crossrefItem).map(x => ({ ...x, via: "Crossref" }));
    } catch (e) { err = e; }
    let best = ranked(q, cc); if (best && best.score >= 0.94 && !best.alternatives.length) return best;
    // OpenAlex search jest płatnym/budżetowanym fallbackiem; nie zużywamy go, gdy Crossref dał kandydatów.
    let oc = [];
    if (!cc.length) {
      try {
        const oa = await getJSON(`https://api.openalex.org/works?search=${encodeURIComponent(title)}&per-page=5`, "openAlex");
        oc = (oa && oa.results || []).map(openAlexItem).filter(Boolean).map(x => ({ ...x, via: "OpenAlex" }));
      } catch (e) { err = err || e; }
    }
    best = ranked(q, cc.concat(oc));
    if (best) return best;
    if (err) throw err;
    return null;
  }
  function localEvidence(res, fileName = "") {
    const m = res.meta || {}, fe = filenameEvidence(fileName);
    return {
      title: m.ocrTitleGuess || m.titleGuess || m.pdfTitle || fe.title || "",
      author: m.ocrAuthorGuess || m.authorGuess || m.pdfAuthor || fe.author || "",
      year: (m.yearStrong ? m.year : "") || fe.year || ""
    };
  }
  function validateIsbnResult(net, res, fileName, trust) {
    if (!net || !net.title) return null;
    const q = localEvidence(res, fileName), m = res.meta || {};
    if (!q.title) {
      if (trust >= 0.80) return { ...net, score: trust, identifierValidated: true };
      return null; // ISBN z przypadkowej dalszej strony bez tytułu lokalnego nie może sam zmienić nazwy
    }
    const sc = scoreCandidate(q, net);
    const strongLocal = !!m.ocrTitleGuess || (!!m.pdfTitle && !!m.titleGuess && similar(m.pdfTitle, m.titleGuess) >= 0.65);
    // ISBN z nazwy, metadanych lub pierwszych stron jest zwykle mocniejszy niż pojedyncze błędne odgadnięcie tytułu.
    // Odrzucamy go tylko wtedy, gdy dwa niezależne lokalne sygnały / ręczny OCR jasno wskazują na inny dokument.
    if (trust >= 0.80) {
      if (strongLocal && sc.titleScore < 0.55) return null;
      return { ...net, ...sc, score: Math.max(trust, sc.score), identifierValidated: true };
    }
    // ISBN znaleziony dopiero w dalszej treści może pochodzić z bibliografii — tu wymagamy mocnej zgodności.
    if (sc.titleScore < 0.75 || sc.score < 0.72 || (sc.authorScore != null && sc.authorScore < 0.35 && sc.titleScore < 0.88)) return null;
    return { ...net, ...sc, score: Math.max(0.78, sc.score), identifierValidated: true };
  }
  function isbnEvidence(res, fileName = "") {
    const m = res.meta || {}, fe = filenameEvidence(fileName), out = [];
    const add = (value, source, trust) => {
      if (!value) return;
      const old = out.find(x => x.value === value);
      if (!old) out.push({ value, source, trust }); else if (trust > old.trust) Object.assign(old, { source, trust });
    };
    add(fe.isbn, "ISBN z nazwy pliku", 0.99);
    add(isbnValid(m.isbnMeta || ""), "ISBN z metadanych pliku", 0.98);
    for (const x of m.isbnCandidates || []) add(x.value, x.source === "meta" ? "ISBN z metadanych pliku" : x.source === "front" ? "ISBN z pierwszych stron" : "ISBN z dalszej treści", x.source === "meta" ? 0.98 : x.source === "front" ? 0.90 : 0.35);
    if (!out.length && m.isbn) add(m.isbn, "ISBN z dokumentu", 0.75);
    return out.sort((a, b) => b.trust - a.trust);
  }
  function issnEvidence(res, fileName = "") {
    const m = res.meta || {}, fe = filenameEvidence(fileName), out = [];
    const add = (value, source, trust) => { if (value && !out.some(x => x.value === value)) out.push({ value, source, trust }); };
    add(fe.issn, "ISSN z nazwy pliku", 0.95);
    for (const x of m.issnCandidates || []) add(x.value, x.source === "front" ? "ISSN z pierwszych stron" : "ISSN z dalszej treści", x.source === "front" ? 0.80 : 0.35);
    if (!out.length && m.issn) add(m.issn, "ISSN z dokumentu", 0.65);
    return out.sort((a, b) => b.trust - a.trust);
  }
  function netMatches(net, res, fileName = "") {
    if (!net || !net.title) return false;
    if (ID_MATCH.has(net.matchKind)) return true;
    if (net.matchKind === "isbn") return !!net.identifierValidated;
    const q = localEvidence(res, fileName), locals = [q.title, (res.meta || {}).pdfTitle, filenameEvidence(fileName).title].filter(Boolean);
    const t0 = net.title.split(":")[0];
    if (locals.some(l => similar(t0, l) >= 0.62 || similar(net.title, l) >= 0.62)) return true;
    const hay = key(res.snippet || "") + " " + key(locals.join(" "));
    if (key(t0).length >= 12 && hay.includes(key(t0))) return true;
    return Number.isFinite(net.score) && net.score >= 0.92 && !locals.length;
  }
  function canLookup(res, fileName = "") {
    if (!res) return false; const m = res.meta || {}, fe = filenameEvidence(fileName), q = localEvidence(res, fileName);
    if ((m.doi && res.doiFront !== false) || isbnEvidence(res, fileName).length || fe.doi || fe.pii) return true;
    if (issnEvidence(res, fileName).length && q.title && q.title.length >= 12) return true;
    if (res.type !== "artykul" && res.type !== "ksiazka") return false;
    return !!(q.title && q.title.length >= 12);
  }
  const NEG_TTL = 30 * 24 * 3600 * 1000;
  async function lookup(res, fileName, cache) {
    const m = res.meta || {}, fe = filenameEvidence(fileName), tries = [], qLocal = localEvidence(res, fileName);
    const add = (k, evidence, fn, validate = null) => tries.push([k, evidence, fn, validate]);
    if (m.doi && res.doiFront !== false) add("doi:" + m.doi.toLowerCase(), "DOI z treści", () => byDoi(m.doi));
    if (fe.doi && (!m.doi || key(fe.doi) !== key(m.doi))) add("doi:" + fe.doi.toLowerCase(), "DOI z nazwy pliku", () => byDoi(fe.doi));

    for (const x of isbnEvidence(res, fileName)) {
      add("isbn:" + x.value, x.source, () => byIsbn(x.value), r => validateIsbnResult(r, res, fileName, x.trust));
    }
    if (fe.pii) add("pii:" + fe.pii.toLowerCase(), "PII z nazwy pliku", () => byPii(fe.pii));

    // ISSN identyfikuje czasopismo/serię, nie konkretny dokument — używamy go tylko razem z tytułem.
    if (qLocal.title && qLocal.title.length >= 12) {
      for (const x of issnEvidence(res, fileName).filter(x => x.trust >= 0.60)) {
        add("issn:" + x.value + "|" + key(qLocal.title).slice(0, 100) + "|" + key(qLocal.author).slice(0, 30) + "|" + qLocal.year,
          x.source + " + tytuł", () => byIssn(x.value, cleanTitle(qLocal.title), qLocal.author, qLocal.year));
      }
    }

    if (res.type === "artykul" || res.type === "ksiazka") {
      const localT = qLocal.title, localA = qLocal.author, localY = qLocal.year;
      if (localT && localT.length >= 12) {
        const ev = `${m.ocrTitleGuess ? "tytuł z OCR" : "tytuł z dokumentu"}${localA ? " + autor" : ""}${localY ? " + rok" : ""}`;
        add("t:" + (res.type === "ksiazka" ? "b:" : "a:") + key(localT).slice(0, 120) + "|" + key(localA).slice(0, 40) + "|" + localY, ev, () => byTitle(cleanTitle(localT), localA, localY, res.type === "ksiazka"));
      }
      if (fe.title && fe.title.length >= 12 && (!localT || similar(fe.title, localT) < 0.88)) {
        const a = fe.author || localA || "", y = fe.year || localY || "";
        const ev = `tytuł z nazwy pliku${a ? " + autor" : ""}${y ? " + rok" : ""}`;
        add("t:" + (res.type === "ksiazka" ? "b:" : "a:") + key(fe.title).slice(0, 120) + "|" + key(a).slice(0, 40) + "|" + y, ev, () => byTitle(fe.title, a, y, res.type === "ksiazka"));
      }
    }

    let err = null;
    for (const [k, evidence, fn, validate] of tries) {
      const ck = "net4|" + k;
      let r = cache ? await cache.get(ck) : undefined;
      if (r && r.none && Date.now() - (r.t || 0) > NEG_TTL) r = undefined;
      if (r === undefined || r === null) {
        try { r = await fn(); if (cache) await cache.put(ck, r ? { ...r, _cacheT: Date.now() } : { none: true, t: Date.now() }); }
        catch (e) { err = e; continue; }
      }
      if (r && r.title) {
        if (validate) r = validate(r);
        if (!r) continue;
        const decorate = x => ({ ...x, evidence, sourceLabel: sourceText({ ...x, evidence }) });
        r = { ...decorate(r), alternatives: (r.alternatives || []).map(decorate) };
        if (netMatches(r, res, fileName)) return r;
      }
    }
    if (err) throw err;
    return null;
  }
  function enqueue(job) { queue.push(job); pump(); }
  async function pump() {
    if (busy) return; busy = true;
    while (queue.length) { const j = queue.shift(); try { await j(); } catch (e) { console.warn("Sortownik: wyszukiwanie online", e); } }
    busy = false;
  }
  const pending = () => queue.length + (busy ? 1 : 0);

  return { netMatches, propose, build, sanitize, authorsShort, surname, splitAuthors, cleanTitle, similar, filenameEvidence, canLookup, lookup, enqueue, pending, DEFAULT_TEMPLATE, QUALITY };
})();
