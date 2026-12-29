/* ============================================================
   Formats — czytniki formatów innych niż PDF (v3.4)
   EPUB/KEPUB, MOBI/AZW/AZW3/PRC, FB2/FBZ (foliate-js), CBZ, DJVU (DjVu.js w wątku),
   DOCX, ODT, RTF, TXT/TXTZ, HTML/HTMLZ. Wynik: bloki tekstu + metadane + obrazy stron.
   ============================================================ */
const Formats = (() => {
  "use strict";
  const EXT = {
    pdf: "pdf",
    epub: "book", kepub: "book", mobi: "book", azw: "book", azw3: "book", prc: "book", fb2: "book", fbz: "book",
    cbz: "cbz", djvu: "djvu", djv: "djvu",
    docx: "docx", odt: "odt", rtf: "rtf", txt: "txt", txtz: "txtz",
    html: "html", htm: "html", xhtml: "html", htmlz: "htmlz",
    // rozpoznawane tylko po rozszerzeniu (Calibre) — bez analizy treści
    cbr: "rare", cb7: "rare", cbc: "rare", chm: "rare", lit: "rare", lrf: "rare", pdb: "rare", pml: "rare",
    rb: "rare", snb: "rare", tcr: "rare", azw4: "rare"
  };
  const SCAN_RE = new RegExp("\\.(" + Object.keys(EXT).join("|") + ")$", "i");
  const extOf = name => { const m = /\.([a-z0-9]+)$/i.exec(name || ""); return m ? m[1].toLowerCase() : ""; };
  const nameExt = name => /\.fb2\.zip$/i.test(name) ? "fbz" : /\.kepub\.epub$/i.test(name) ? "kepub" : extOf(name);
  const kindOf = name => EXT[nameExt(name)] || null;
  const label = name => { const e = nameExt(name); return e === "htm" ? "HTML" : e === "djv" ? "DJVU" : e.toUpperCase(); };
  const CPP = 2200;                                    // znaków na „stronę” w formatach bez układu stron
  const yieldUI = () => new Promise(r => setTimeout(r, 0));
  const abortCheck = signal => {
    if (signal && signal.aborted) throw new DOMException("analiza została przerwana", "AbortError");
  };
  const norm = TextFix.norm;

  /* ---------- metadane ---------- */
  const str = v => v == null ? null : typeof v === "string" ? norm(v) || null
    : Array.isArray(v) ? (v.map(str).filter(Boolean).join(", ") || null)
    : typeof v === "object" ? (v.name != null ? str(v.name) : (Object.values(v).map(str).filter(Boolean)[0] || null)) : String(v);
  const langCode = v => { const s = str(Array.isArray(v) ? v[0] : v); return s ? s.toLowerCase().split(/[-_]/)[0].slice(0, 3) : null; };
  const firstIsbn = vals => {
    for (const v of vals.flat().filter(Boolean)) {
      const s = typeof v === "string" ? v : (v.value || "");
      const m = /(?:isbn[:\s]*)?((?:97[89][\s-]?)?\d[\d\s-]{7,15}[\dXx])/i.exec(s);
      if (m && (/isbn/i.test(s) || /^97[89]/.test(m[1].replace(/\D/g, "")))) return m[1];
    }
    return null;
  };
  const firstDoi = vals => { for (const v of vals.flat().filter(Boolean)) { const m = /10\.\d{4,9}\/\S+/.exec(typeof v === "string" ? v : (v.value || "")); if (m) return m[0]; } return null; };

  /* ---------- bloki tekstu z DOM ---------- */
  const BLOCK_SEL = "p,h1,h2,h3,h4,h5,h6,li,dt,dd,td,th,blockquote,pre,caption,figcaption,div,section,article";
  const KIND = { H1: "h", H2: "h", H3: "h", H4: "h", H5: "h", H6: "h", LI: "li", DT: "li", DD: "li", TD: "cell", TH: "cell" };
  async function domBlocks(root, limit = Infinity, signal = null) {
    const out = [];
    let total = 0, seen = 0;
    abortCheck(signal);
    if (!root) return { blocks: out, images: 0, tables: 0, chars: 0 };
    root.querySelectorAll("script,style,nav,head,noscript,template").forEach(e => e.remove());
    const all = root.querySelectorAll(BLOCK_SEL);
    for (const el of all) {
      if (++seen % 500 === 0) { abortCheck(signal); await yieldUI(); }
      if (el.querySelector(BLOCK_SEL)) {
        // kontener: weź tylko jego bezpośredni tekst (np. <div>tekst<br>tekst<div>…</div></div>)
        const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue).join(" ");
        if (norm(own).length > 40) { const t = norm(own); total += t.length; if (total <= limit) out.push({ t, k: "p" }); }
        continue;
      }
      const t = norm(el.textContent);
      if (!t) continue;
      total += t.length;
      if (total <= limit) out.push({ t, k: KIND[el.tagName.toUpperCase()] || "p" });
    }
    if (!out.length) {
      const t = (root.textContent || "").split(/\n\s*\n|\r\n\s*\r\n/).map(norm).filter(Boolean);
      for (const x of t) { total += x.length; if (total <= limit) out.push({ t: x, k: "p" }); }
    }
    abortCheck(signal);
    const images = root.querySelectorAll("img,svg,image,object").length;
    const tables = root.querySelectorAll("table").length;
    return { blocks: out, images, tables, chars: total };
  }

  /* wiersze → akapity (TXT bez pustych linii, warstwa tekstu DJVU) */
  function linesToBlocks(lines) {
    lines = lines.map(l => l.replace(/\s+$/, ""));
    const lens = lines.map(l => l.trim().length).filter(n => n > 0).sort((a, b) => a - b);
    const typical = lens.length ? lens[Math.floor(lens.length * 0.75)] : 0;
    const out = [];
    let cur = "";
    const flush = () => { const t = norm(cur); if (t) out.push({ t, k: /^([•●▪■◦○\-–—*►➢✓]|\d{1,2}[.)]\s)/.test(t) ? "li" : "p" }); cur = ""; };
    for (const raw of lines) {
      const l = raw.trim();
      if (!l) { flush(); continue; }
      if (/^([•●▪■◦○\-–—*►➢✓]\s|\d{1,2}[.)]\s)/.test(l) && cur) flush();
      cur = cur ? (cur.endsWith("-") ? cur.slice(0, -1) + l : cur + " " + l) : l;
      if (l.length < typical * 0.6 || typical < 25) flush();
    }
    flush();
    return out;
  }

  function splitParagraphs(text) {
    text = text.replace(/\r\n?/g, "\n");
    const blank = (text.match(/\n[ \t]*\n/g) || []).length;
    const lines = text.split("\n");
    if (blank >= lines.length / 12) {
      return text.split(/\n[ \t]*\n+/).map(p => {
        const ls = p.split("\n");
        const t = norm(ls.join(" "));
        return t ? { t, k: /^([•●▪■◦○\-–—*►➢✓]|\d{1,2}[.)]\s)/.test(t) ? "li" : (ls.length === 1 && t.length < 70 && !/[.!?…:]$/.test(t)) ? "h" : "p" } : null;
      }).filter(Boolean);
    }
    return linesToBlocks(lines);
  }

  /* ---------- dekodowanie tekstu (TXT/RTF) ---------- */
  // wykrycie kodowania: BOM → UTF-8 (także z pojedynczym błędnym bajtem) → polskie strony kodowe → Windows-1252
  const PL_LETTERS = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, ODD_1250 = /[¹³¿æêñ¥œŸ¯Œ]/g;
  function detectEncoding(b) {
    if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return "utf-8";
    if (b[0] === 0xFF && b[1] === 0xFE) return "utf-16le";
    if (b[0] === 0xFE && b[1] === 0xFF) return "utf-16be";
    try { new TextDecoder("utf-8", { fatal: true }).decode(b); return "utf-8"; } catch (e) {}
    const u = new TextDecoder("utf-8").decode(b);
    const bad = (u.match(/\uFFFD/g) || []).length, multi = (u.match(/[^\x00-\x7F]/g) || []).length;
    if (bad <= 3 + u.length * 0.001 && multi - bad > bad * 5) return "utf-8";           // pojedyncze błędne bajty (np. wklejona półpauza z Worda)
    let best = "windows-1252", score = 0;
    const letters = Math.max(1, (u.match(/\p{L}/gu) || []).length);
    for (const enc of ["windows-1250", "iso-8859-2"]) {
      const t = new TextDecoder(enc).decode(b);
      const sc = (t.match(PL_LETTERS) || []).length - 2 * (t.match(ODD_1250) || []).length;
      if (sc > score && sc / letters > 0.002) { score = sc; best = enc; }
    }
    return best;
  }
  function decodeText(buf, enc) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    enc = enc || detectEncoding(b);
    const off = enc === "utf-8" && b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF ? 3 : (enc === "utf-16le" || enc === "utf-16be") && (b[0] === 0xFF || b[0] === 0xFE) ? 2 : 0;
    return new TextDecoder(enc).decode(b.subarray(off));
  }

  /* ---------- RTF ---------- */
  const RTF_SKIP = new Set(["fonttbl", "colortbl", "stylesheet", "listtable", "listoverridetable", "revtbl", "rsidtbl", "generator", "xmlnstbl",
    "themedata", "colorschememapping", "latentstyles", "datastore", "header", "footer", "headerl", "headerr", "footerl", "footerr", "pict", "object", "fldinst", "filetbl", "info"]);
  const CHARSET_CP = { 238: 1250, 204: 1251, 161: 1253, 162: 1254, 177: 1255, 178: 1256, 186: 1257, 163: 1258 };
  async function parseRtf(src, signal = null) {
    abortCheck(signal);
    const cpm = /\\ansicpg(\d+)/.exec(src.slice(0, 4000));
    let dec;
    try { dec = new TextDecoder(cpm ? "windows-" + cpm[1] : "windows-1252"); } catch (e) { dec = new TextDecoder("windows-1252"); }
    // strona kodowa zależna od czcionki (\\fN … \\fcharset238 — np. WordPad na angielskim Windows z polskim tekstem)
    const fontDec = new Map();
    const ft = /\{\\fonttbl([\s\S]{0,20000}?)\}\s*[{\\]/.exec(src.slice(0, 40000));
    if (ft) for (const m of ft[1].matchAll(/\\f(\d+)[^;{}]*?\\fcharset(\d+)/g)) { const cp = CHARSET_CP[+m[2]]; if (cp) try { fontDec.set(+m[1], new TextDecoder("windows-" + cp)); } catch (e) {} }
    const defFont = (/\\deff(\d+)/.exec(src.slice(0, 2000)) || [])[1];
    const decFor = f => fontDec.get(f) || dec;
    const out = [], meta = {};
    let buf = "", bytes = [], images = 0, rows = 0, lists = 0;
    const stack = [];
    let st = { skip: false, uc: 1, dest: null, info: null, font: defFont != null ? +defFont : null };
    let pendingSkip = 0;
    const flushBytes = () => { if (bytes.length) { buf += decFor(st.font).decode(new Uint8Array(bytes)); bytes = []; } };
    const emit = s => { if (st.info) { st.info.v += s; return; } if (!st.skip) buf += s; };
    const para = kind => { flushBytes(); const t = norm(buf); if (t) out.push({ t, k: kind || "p" }); buf = ""; };
    for (let i = 0; i < src.length; i++) {
      if (i && (i % 131072) === 0) { abortCheck(signal); await yieldUI(); }
      const c = src[i];
      if (c === "{") { flushBytes(); stack.push(st); st = { ...st, dest: null }; continue; }
      if (c === "}") {
        flushBytes();
        if (st.info && stack.length && stack[stack.length - 1].info !== st.info) { meta[st.info.k] = norm(st.info.v); }
        st = stack.pop() || st; continue;
      }
      if (c === "\\") {
        const n = src[i + 1];
        if (n === "'") {
          const h = parseInt(src.substr(i + 2, 2), 16); i += 3;
          if (pendingSkip > 0) { pendingSkip--; continue; }
          if (st.info) st.info.v += decFor(st.font).decode(new Uint8Array([h])); else if (!st.skip) bytes.push(h);
          continue;
        }
        if (n === "\\" || n === "{" || n === "}") { flushBytes(); emit(n); i++; continue; }
        if (n === "~") { flushBytes(); emit(" "); i++; continue; }
        if (n === "-" || n === "_") { i++; continue; }
        if (n === "*") { st.skip = true; i++; continue; }
        if (n === "\n" || n === "\r") { para(); i++; continue; }
        const m = /^([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(src.slice(i + 1, i + 45));
        if (!m) { i++; continue; }
        i += m[0].length;
        const w = m[1], arg = m[2] != null ? +m[2] : null;
        flushBytes();
        if (RTF_SKIP.has(w)) {
          if (w === "pict") images++;
          if (w === "info") { st.skip = true; st.infoGroup = true; continue; }
          st.skip = true; continue;
        }
        if (st.infoGroup && (w === "title" || w === "author" || w === "subject")) { st.info = { k: w, v: "" }; continue; }
        if (w === "par" || w === "sect" || w === "page") { para(st.inList ? "li" : "p"); continue; }
        if (w === "f" && arg != null) { st.font = arg; continue; }
        if (w === "shptxt") { st.skip = false; continue; }                  // tekst w kształcie / polu tekstowym
        if (w === "footnote") { st.skip = true; continue; }                 // przypisy nie wchodzą w tekst ciągły
        if (w === "line") { emit(" "); continue; }
        if (w === "tab") { emit(" "); continue; }
        if (w === "cell") { para("cell"); continue; }
        if (w === "row") { rows++; continue; }
        if (w === "pard") { st.inList = false; continue; }
        if (w === "ls" || w === "ilvl" || w === "pnlvlblt" || w === "listtext") { st.inList = true; if (w === "ls") lists++; if (w === "listtext") st.skip = true; continue; }
        if (w === "uc") { st.uc = arg || 0; continue; }
        if (w === "u") { let code = arg < 0 ? arg + 65536 : arg; emit(String.fromCharCode(code)); pendingSkip = st.uc; continue; }
        if (w === "emdash") { emit("—"); continue; } if (w === "endash") { emit("–"); continue; }
        if (w === "lquote" || w === "rquote") { emit("'"); continue; } if (w === "ldblquote" || w === "rdblquote") { emit('"'); continue; }
        if (w === "bullet") { emit("• "); continue; }
        continue;
      }
      if (c === "\r" || c === "\n") continue;
      if (pendingSkip > 0) { pendingSkip--; continue; }
      if (st.info) { st.info.v += c; continue; }
      if (!st.skip) { flushBytes(); buf += c; }
    }
    para();
    abortCheck(signal);
    return { blocks: out, images, tables: rows ? Math.max(1, Math.round(rows / 6)) : 0, meta };
  }

  /* ---------- ZIP ---------- */
  const zip = file => Vendor.zipLoader(file);
  const xml = s => new DOMParser().parseFromString(s, "application/xml");
  const byLocal = (doc, local) => [...doc.getElementsByTagName("*")].filter(e => e.localName === local);
  const firstLocal = (doc, ...names) => { for (const n of names) { const e = byLocal(doc, n)[0]; if (e && norm(e.textContent)) return norm(e.textContent); } return null; };
  async function opfMeta(z) {
    const opf = z.entries.find(e => /\.opf$/i.test(e.filename));
    if (!opf) return {};
    const d = xml(await z.loadText(opf.filename));
    const ids = byLocal(d, "identifier").map(e => (e.getAttribute("opf:scheme") || e.getAttribute("scheme") || "") + ":" + e.textContent);
    return { title: firstLocal(d, "title"), author: firstLocal(d, "creator"), language: langCode(firstLocal(d, "language")), isbn: firstIsbn(ids) };
  }

  /* ---------- obrazy (miniatury, CBZ) ---------- */
  async function blobToCanvas(blob, width) {
    const bmp = await createImageBitmap(blob);
    try {
      const sc = Math.min(1, width / bmp.width);
      const cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(bmp.width * sc)); cv.height = Math.max(1, Math.round(bmp.height * sc));
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
      return cv;
    } finally { try { bmp.close && bmp.close(); } catch (e) {} }
  }
  const IMG_RE = /\.(jpe?g|png|gif|webp|bmp|avif)$/i;
  const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", avif: "image/avif" };
  const mimeOf = n => MIME[extOf(n)] || "application/octet-stream";

  /* ---------- DJVU (wątek) ---------- */
  let djvuWorker = null, djvuWorkerUrl = null, djvuSeq = 0, djvuDocSeq = 0;
  const djvuWait = new Map();
  function djvuCall(msg, transfer) {
    if (!djvuWorker) {
      const src = document.getElementById("djvu-worker-src").textContent;
      djvuWorkerUrl = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      djvuWorker = new Worker(djvuWorkerUrl);
      djvuWorker.onmessage = ({ data }) => { const w = djvuWait.get(data.id); if (!w) return; djvuWait.delete(data.id); data.ok ? w.res(data.r) : w.rej(new Error(data.err || "błąd DjVu")); };
      djvuWorker.onerror = e => djvuKill("wątek DjVu: " + (e.message || "błąd"));
    }
    const id = ++djvuSeq;
    return new Promise((res, rej) => { djvuWait.set(id, { res, rej }); djvuWorker.postMessage({ ...msg, id }, transfer || []); });
  }
  // Serializację zadań DJVU prowadzi główna pula przez `exclusive: "djvu"`.
  function djvuKill(msg) {
    if (djvuWorker) try { djvuWorker.terminate(); } catch (e) {}
    for (const w of djvuWait.values()) w.rej(new Error(msg || "przerwano"));
    djvuWait.clear(); djvuWorker = null;
    if (djvuWorkerUrl) { try { URL.revokeObjectURL(djvuWorkerUrl); } catch (e) {} djvuWorkerUrl = null; }
  }
  async function openDjvu(file) {
    const doc = ++djvuDocSeq;
    const buffer = await file.arrayBuffer();
    const info = await djvuCall({ op: "open", doc, buffer }, [buffer]);
    return {
      pages: info.pages, sizes: info.sizes,
      text: pages => djvuCall({ op: "text", doc, pages }),
      image: (page, width, color) => djvuCall({ op: "image", doc, page, width, color }),
      close: () => djvuCall({ op: "close", doc }).catch(() => {})
    };
  }
  function imgToCanvas(im) {
    const cv = document.createElement("canvas"); cv.width = im.w; cv.height = im.h;
    cv.getContext("2d").putImageData(new ImageData(im.data, im.w, im.h), 0, 0); return cv;
  }

  /* ============ główna funkcja: otwórz i wyciągnij próbkę ============ */
  // Wynik: { format, kind, paged, pages, pagesFromMeta, meta, images, tables, chars,
  //          parts:[{offset|page, blocks}], pageImages?(stage) , close() }
  const clip = (blocks, limit) => { const out = []; let n = 0; for (const b of blocks) { if (n >= limit) break; out.push(b); n += b.t.length; } return out; };

  async function readBook(file, name, signal = null) {
    abortCheck(signal);
    const book = await openBook(file, name);
    try {
    const md = book.metadata || {};
    const exth = book.mobi && book.mobi.headers && book.mobi.headers.exth;
    const meta = {
      title: str(md.title), author: str(md.author || md.creator), language: langCode(md.language),
      isbn: firstIsbn([md.identifier, md.altIdentifier || [], exth && exth.isbn ? "isbn:" + exth.isbn : null]),
      doi: firstDoi([md.identifier, md.altIdentifier || []]), publisher: str(md.publisher),
      year: (/\b(1[5-9]\d\d|20\d\d)\b/.exec(String((exth && exth.date) || md.published || "")) || [])[1] || ""
    };
    const secs = (book.sections || []).filter(s => s.linear !== "no" && s.createDocument);
    const sizes = secs.map(s => Math.max(0, s.size || 0));
    const totalSize = sizes.reduce((a, b) => a + b, 0) || 1;
    const cum = []; sizes.reduce((a, b, i) => (cum[i] = a, a + b), 0);
    // wybór sekcji: początek (do ~7000 znaków) + 30/50/75% objętości
    const pick = new Set();
    const at = fr => { const target = totalSize * fr; let i = cum.findIndex((c, k) => c + sizes[k] > target); return i < 0 ? secs.length - 1 : i; };
    const parts = [];
    let sampledChars = 0, sampledBytes = 0, images = 0, tables = 0, frontChars = 0;
    for (let i = 0; i < secs.length && (frontChars < 7000 && i < 8); i++) {
      pick.add(i);
      const d = await secs[i].createDocument(); const r = await domBlocks(d.body || d.documentElement, Infinity, signal);
      parts.push({ sec: i, blocks: clip(r.blocks, 7000) }); frontChars += r.chars; sampledChars += r.chars; sampledBytes += sizes[i]; images += r.images; tables += r.tables;
      abortCheck(signal); await yieldUI();
    }
    if (secs.length > pick.size) for (const fr of [0.3, 0.5, 0.75]) {
      const i = at(fr); if (pick.has(i)) continue; pick.add(i);
      const d = await secs[i].createDocument(); const r = await domBlocks(d.body || d.documentElement, Infinity, signal);
      parts.push({ sec: i, blocks: clip(r.blocks, 5000) }); sampledChars += r.chars; sampledBytes += sizes[i]; images += r.images; tables += r.tables;
      abortCheck(signal); await yieldUI();
    }
    const ratio = sampledBytes ? sampledChars / sampledBytes : 0.6;
    const chars = Math.round(totalSize * Math.min(1.2, Math.max(0.05, ratio)));
    for (const p of parts) p.offset = Math.round(cum[p.sec] * ratio);
    return {
      meta, parts, chars, images: Math.round(images * totalSize / Math.max(1, sampledBytes)), tables,
      cover: async w => { const b = book.getCover && await book.getCover(); return b ? blobToCanvas(b, w) : null; },
      close: () => { try { book.destroy && book.destroy(); } catch (e) {} }
    };
    } catch (e) { try { book.destroy && book.destroy(); } catch (x) {} throw e; }
  }

  async function readDocx(file, signal = null) {
    abortCheck(signal);
    const z = await zip(file);
    const main = await z.loadText("word/document.xml");
    if (!main) throw new Error("brak treści dokumentu Word (word/document.xml)");
    if (main.length > 6e6) return readDocxHuge(z, main, signal);
    const d = xml(main);
    const body = byLocal(d, "body")[0];
    const blocks = []; let images = 0, tables = 0;
    const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    // tekst akapitu: tabulatory i złamania wiersza jako spacje; zapasowa wersja ramek (mc:Fallback) pomijana, żeby tekst się nie dublował
    const pText = p => {
      let out = "";
      const walkT = el => { for (const c of el.children) {
        const n = c.localName;
        if (n === "Fallback") continue;
        if (n === "t") out += c.textContent;
        else if (n === "tab" || n === "br" || n === "cr" || n === "noBreakHyphen") out += n === "noBreakHyphen" ? "-" : " ";
        else if (n === "txbxContent") { out += " "; walkT(c); out += " "; }
        else walkT(c);
      } };
      walkT(p); return out;
    };
    // style: identyfikatory bywają zlokalizowane i bez polskich liter („Nagwek1”, „Tytu”) — liczy się nazwa i poziom konspektu
    const styles = new Map();
    const sx = await z.loadText("word/styles.xml");
    if (sx) for (const st of byLocal(xml(sx), "style")) {
      const id = st.getAttributeNS(W, "styleId") || st.getAttribute("w:styleId") || "";
      const nm = st.getElementsByTagNameNS(W, "name")[0], ol = st.getElementsByTagNameNS(W, "outlineLvl")[0];
      styles.set(id, { name: nm ? (nm.getAttributeNS(W, "val") || nm.getAttribute("w:val") || "") : "", outline: !!ol });
    }
    const kindOfStyle = id => {
      if (!id) return null;
      const s = styles.get(id), name = s ? s.name : "";
      if (/^(title|tytuł|tytul)$/i.test(name) || /^(title|tytu)/i.test(id)) return "title";
      if ((s && s.outline) || /^(heading|nagłówek|naglowek)/i.test(name) || /^(heading|nag(ł|l)?(ó|o)?wek|nagwek)/i.test(id)) return "h";
      if (/list/i.test(name) || /list/i.test(id)) return "li";
      return null;
    };
    let titleGuess = null;
    let walkSeen = 0;
    const walk = async el => {
      for (const c of el.children) {
        if (++walkSeen % 350 === 0) { abortCheck(signal); await yieldUI(); }
        if (c.localName === "p") {
          const t = norm(pText(c));
          const ps = c.getElementsByTagNameNS(W, "pStyle")[0];
          const style = ps ? (ps.getAttributeNS(W, "val") || ps.getAttribute("w:val") || "") : "";
          images += c.getElementsByTagNameNS(W, "drawing").length + c.getElementsByTagNameNS(W, "pict").length;
          if (!t) continue;
          const sk = kindOfStyle(style);
          if (sk === "title" && !titleGuess && t.length < 250) titleGuess = t;
          const k = sk === "title" || sk === "h" ? "h" : c.getElementsByTagNameNS(W, "numPr").length || sk === "li" ? "li" : "p";
          blocks.push({ t, k });
        } else if (c.localName === "tbl") {
          tables++;
          for (const tc of c.getElementsByTagNameNS(W, "tc")) { const t = norm(pText(tc)); if (t) blocks.push({ t, k: "cell" }); }
          images += c.getElementsByTagNameNS(W, "drawing").length;
        } else if (c.localName === "sdt" || c.localName === "sdtContent" || c.localName === "customXml") await walk(c);
      }
    };
    if (body) await walk(body);
    abortCheck(signal);
    const meta = {};
    const core = await z.loadText("docProps/core.xml");
    if (core) { const c = xml(core); meta.title = firstLocal(c, "title"); meta.author = firstLocal(c, "creator"); meta.language = langCode(firstLocal(c, "language")); }
    // tytuł z treści (styl Tytuł albo pierwszy nagłówek na początku) — metadane Worda często pochodzą z szablonu
    if (!titleGuess) { const h = blocks.slice(0, 6).find(b => b.k === "h" && b.t.length < 250 && !/^(\d+[.)]?\s*)?(wstęp|wprowadzenie|introduction|spis treści|contents|rozdział \d+|chapter \d+)$/i.test(b.t)); if (h) titleGuess = h.t; }
    if (titleGuess) meta.titleGuess = titleGuess;
    const app = await z.loadText("docProps/app.xml");
    let pages = null;
    if (app) { const a = xml(app); const p = parseInt(firstLocal(a, "Pages"), 10); if (p > 0) pages = p; meta.creator = firstLocal(a, "Application"); }
    const thumbName = z.entries.map(e => e.filename).find(n => /^docProps\/thumbnail\.(jpe?g|png|wmf|emf)$/i.test(n) && !/wmf|emf/i.test(n));
    return { meta, blocks, images, tables, pages, cover: thumbName ? async w => blobToCanvas(await z.loadBlob(thumbName, mimeOf(thumbName)), w) : null };
  }

  // bardzo duży DOCX: szybkie wycinki XML (początek + 30/50/75%) bez budowania całego drzewa DOM
  const XML_ENT = s => s.replace(/&(amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, (m, n, d, h) => d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[n.toLowerCase()]);
  function docxSlice(x) {
    x = x.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "");
    const blocks = []; let images = (x.match(/<w:drawing\b/g) || []).length, tables = (x.match(/<w:tbl>/g) || []).length;
    for (const piece of x.split("</w:p>")) {
      let t = "";
      for (const m of piece.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\/>/g)) t += m[1] != null ? m[1] : " ";
      t = norm(XML_ENT(t));
      if (!t) continue;
      const st = (/<w:pStyle w:val="([^"]+)"/.exec(piece) || [])[1] || "";
      blocks.push({ t, k: /^(heading|nag|tytu|title)/i.test(st) ? "h" : /<w:numPr>/.test(piece) ? "li" : "p" });
    }
    return { blocks, images, tables };
  }
  async function readDocxHuge(z, main, signal = null) {
    abortCheck(signal);
    const L = main.length, HEAD = 2.5e6, MID = 6e5;
    const at = i => { const k = main.indexOf("<w:p ", i), k2 = main.indexOf("<w:p>", i); return Math.min(k < 0 ? L : k, k2 < 0 ? L : k2); };
    const head = docxSlice(main.slice(0, HEAD));
    const headChars = head.blocks.reduce((a, b) => a + b.t.length, 0);
    const estChars = Math.round(headChars * L / HEAD);
    const parts = [{ offset: 0, blocks: head.blocks }];
    let images = head.images, tables = head.tables;
    for (const fr of [0.3, 0.5, 0.75]) {
      abortCheck(signal); await yieldUI();
      const sl = docxSlice(main.slice(at(Math.floor(L * fr)), Math.floor(L * fr) + MID));
      parts.push({ offset: Math.round(estChars * fr), blocks: sl.blocks }); images += sl.images; tables += sl.tables;
    }
    const meta = {};
    const core = await z.loadText("docProps/core.xml");
    if (core) { const c = xml(core); meta.title = firstLocal(c, "title"); meta.author = firstLocal(c, "creator"); meta.language = langCode(firstLocal(c, "language")); }
    const h = head.blocks.slice(0, 6).find(b => b.k === "h" && b.t.length < 250); if (h) meta.titleGuess = h.t;
    return { meta, blocks: head.blocks, parts, estChars, images: Math.round(images * L / (HEAD + 3 * MID)), tables, pages: null, cover: null };
  }

  async function readOdt(file, signal = null) {
    abortCheck(signal);
    const z = await zip(file);
    const content = await z.loadText("content.xml");
    if (!content) throw new Error("brak treści dokumentu (content.xml)");
    const d = xml(content);
    const textRoot = byLocal(d, "text").find(e => e.parentNode && e.parentNode.localName === "body");
    const blocks = []; let images = 0, tables = 0, walkSeen = 0;
    const walk = async (el, inList) => {
      for (const c of el.children) {
        if (++walkSeen % 350 === 0) { abortCheck(signal); await yieldUI(); }
        const n = c.localName;
        if (n === "p" || n === "h") {
          images += byLocal(c, "frame").length;
          const t = norm(c.textContent);
          const sn = c.getAttribute("text:style-name") || "";
          if (t) blocks.push({ t, k: n === "h" || /^(title|tytu)/i.test(sn) ? "h" : inList ? "li" : "p" });
        } else if (n === "list" || n === "list-item" || n === "list-header") await walk(c, true);
        else if (n === "table") { tables++; for (const cell of byLocal(c, "table-cell")) { const t = norm(cell.textContent); if (t) blocks.push({ t, k: "cell" }); } }
        else if (n === "frame") images++;
        else if (n === "section" || n === "text") await walk(c, inList);
      }
    };
    if (textRoot) await walk(textRoot, false);
    abortCheck(signal);
    const meta = {}; let pages = null;
    { const h = blocks.slice(0, 6).find(b => b.k === "h" && b.t.length < 250 && !/^(\d+[.)]?\s*)?(wstęp|wprowadzenie|introduction|spis treści|contents|rozdział \d+|chapter \d+)$/i.test(b.t)); if (h) meta.titleGuess = h.t; }
    const m = await z.loadText("meta.xml");
    if (m) {
      const x = xml(m);
      meta.title = firstLocal(x, "title"); meta.author = firstLocal(x, "creator", "initial-creator"); meta.language = langCode(firstLocal(x, "language"));
      meta.creator = firstLocal(x, "generator");
      const st = byLocal(x, "document-statistic")[0];
      const pc = st && parseInt(st.getAttribute("meta:page-count") || st.getAttributeNS("urn:oasis:names:tc:opendocument:xmlns:meta:1.0", "page-count"), 10);
      if (pc > 0) pages = pc;
    }
    const thumb = z.entries.find(e => /^Thumbnails\/thumbnail\.png$/i.test(e.filename));
    return { meta, blocks, images, tables, pages, cover: thumb ? async w => blobToCanvas(await z.loadBlob(thumb.filename, "image/png"), w) : null };
  }

  const HEAD_BYTES = 3 * 1024 * 1024;
  async function sampleText(file) {
    // duże pliki tekstowe: początek + trzy wycinki ze środka
    if (file.size <= HEAD_BYTES) return [{ offset: 0, text: decodeText(await file.arrayBuffer()) }];
    const head = new Uint8Array(await file.slice(0, 400000).arrayBuffer());
    const enc = detectEncoding(head.subarray(0, head.length - 4));      // koniec wycinka może rozciąć znak
    const out = [{ offset: 0, text: decodeText(head, enc) }];
    for (const fr of [0.3, 0.5, 0.75]) {
      const s = Math.floor(file.size * fr);
      let b = new Uint8Array(await file.slice(s, s + 60000).arrayBuffer());
      if (enc === "utf-8") { let k = 0; while (k < 4 && (b[k] & 0xC0) === 0x80) k++; b = b.subarray(k); }   // początek w środku znaku UTF-8
      let t = decodeText(b, enc);
      t = t.slice(t.indexOf("\n") + 1);                   // od pełnej linii
      out.push({ offset: s, text: t });
    }
    return out;
  }

  function htmlDoc(text) {
    const d = new DOMParser().parseFromString(text, "text/html");
    const q = sel => { const e = d.querySelector(sel); return e ? norm(e.getAttribute("content") || e.textContent) : null; };
    const meta = {
      title: q('meta[name="citation_title"]') || q('meta[name="dc.title" i]') || q('meta[property="og:title"]') || q("title"),
      author: q('meta[name="citation_author"]') || q('meta[name="author"]') || q('meta[name="dc.creator" i]'),
      language: langCode(q('meta[name="citation_language"]') || d.documentElement.getAttribute("lang") || q('meta[http-equiv="content-language" i]')),
      doi: firstDoi([q('meta[name="citation_doi"]') || q('meta[name="dc.identifier" i]') || ""]),
      isbn: firstIsbn([q('meta[name="citation_isbn"]') ? "isbn:" + q('meta[name="citation_isbn"]') : null]),
      creator: q('meta[name="generator"]')
    };
    return { d, meta };
  }
  async function decodeHtml(file) {
    const buf = await file.slice(0, HEAD_BYTES).arrayBuffer();
    const head = new TextDecoder("latin1").decode(new Uint8Array(buf).subarray(0, 3000));
    const cs = /charset=["']?([\w-]+)/i.exec(head);
    if (cs && !/utf-?8/i.test(cs[1])) { try { return new TextDecoder(cs[1]).decode(buf); } catch (e) {} }
    return decodeText(buf);
  }

  async function read(file, name, opts = {}) {
    const signal = opts.signal || null;
    abortCheck(signal);
    const kind = kindOf(name);
    const format = label(name);
    const base = { kind, format, paged: false, pages: 0, pagesFromMeta: false, meta: {}, images: 0, tables: 0, chars: 0, parts: [], cover: null, close() {} };
    if (kind === "book") {
      const b = await readBook(file, name, signal); abortCheck(signal);
      return { ...base, ...b, pages: Math.max(1, Math.ceil(b.chars / CPP)) };
    }
    if (kind === "docx" || kind === "odt") {
      const r = kind === "docx" ? await readDocx(file, signal) : await readOdt(file, signal); abortCheck(signal);
      const chars = r.estChars || r.blocks.reduce((a, b) => a + b.t.length, 0);
      const vp = Math.max(1, Math.ceil(chars / CPP));
      // liczba stron z metadanych bywa nieaktualna — przyjmij ją, jeśli jest w rozsądnej zgodzie z ilością tekstu
      const usable = r.pages && r.pages <= vp * 3 + 2 && r.pages >= vp / 3;
      return { ...base, meta: r.meta, parts: r.parts || [{ offset: 0, blocks: r.blocks }], chars, images: r.images, tables: r.tables,
               pages: usable ? r.pages : vp, pagesFromMeta: !!usable, cover: r.cover };
    }
    if (kind === "rtf") {
      const LIM = 8 * 1024 * 1024;                       // dłuższe pliki: próbka z początku, długość szacowana
      const src = new TextDecoder("latin1").decode(await file.slice(0, LIM).arrayBuffer());
      if (!/^\s*\{\\rtf/.test(src)) throw new Error("to nie jest plik RTF");
      const r = await parseRtf(src, signal);
      const chars = Math.round(r.blocks.reduce((a, b) => a + b.t.length, 0) * (file.size > LIM ? file.size / LIM : 1));
      return { ...base, meta: { title: r.meta.title || null, author: r.meta.author || null }, parts: [{ offset: 0, blocks: r.blocks }], chars,
               images: r.images, tables: r.tables, pages: Math.max(1, Math.ceil(chars / CPP)) };
    }
    if (kind === "txt") {
      const sampled = await sampleText(file); abortCheck(signal); await yieldUI();
      const parts = sampled.map(s => ({ offset: s.offset, blocks: splitParagraphs(s.text) })); abortCheck(signal);
      const chars = file.size <= HEAD_BYTES ? parts[0].blocks.reduce((a, b) => a + b.t.length, 0) : file.size;
      return { ...base, parts, chars, pages: Math.max(1, Math.ceil(chars / CPP)) };
    }
    if (kind === "txtz" || kind === "htmlz") {
      const z = await zip(file); abortCheck(signal);
      const meta = await opfMeta(z); abortCheck(signal);
      const isHtml = kind === "htmlz";
      const e = z.entries.find(x => isHtml ? /(^|\/)index\.x?html?$/i.test(x.filename) : /(^|\/)index\.txt$/i.test(x.filename))
             || z.entries.find(x => isHtml ? /\.x?html?$/i.test(x.filename) : /\.(txt|md|text)$/i.test(x.filename));
      if (!e) throw new Error("w archiwum nie ma pliku z tekstem");
      const buf = await (await z.loadBlob(e.filename)).arrayBuffer();
      let blocks, images = 0, tables = 0, hm = {};
      if (isHtml) { const h = htmlDoc(decodeText(buf)); hm = h.meta; const r = await domBlocks(h.d.body, Infinity, signal); blocks = r.blocks; images = r.images; tables = r.tables; }
      else blocks = splitParagraphs(decodeText(buf));
      const chars = blocks.reduce((a, b) => a + b.t.length, 0);
      const cov = z.entries.find(x => /(^|\/)cover\.(jpe?g|png)$/i.test(x.filename));
      return { ...base, meta: { ...hm, ...Object.fromEntries(Object.entries(meta).filter(([, v]) => v)) }, parts: [{ offset: 0, blocks }], chars, images, tables,
               pages: Math.max(1, Math.ceil(chars / CPP)), cover: cov ? async w => blobToCanvas(await z.loadBlob(cov.filename, mimeOf(cov.filename)), w) : null };
    }
    if (kind === "html") {
      const h = htmlDoc(await decodeHtml(file)); abortCheck(signal); await yieldUI();
      const r = await domBlocks(h.d.body, Infinity, signal);
      const chars = r.chars;
      return { ...base, meta: h.meta, parts: [{ offset: 0, blocks: r.blocks }], chars, images: r.images, tables: r.tables, pages: Math.max(1, Math.ceil(chars / CPP)) };
    }
    if (kind === "cbz") {
      const z = await zip(file);
      const imgs = z.entries.filter(e => IMG_RE.test(e.filename) && !e.directory && !/(^|\/)__MACOSX\//.test(e.filename))
        .map(e => e.filename).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const ci = z.entries.find(e => /(^|\/)ComicInfo\.xml$/i.test(e.filename));
      const meta = {};
      if (ci) { const x = xml(await z.loadText(ci.filename)); meta.title = firstLocal(x, "Title", "Series"); meta.author = firstLocal(x, "Writer", "Penciller"); meta.language = langCode(firstLocal(x, "LanguageISO")); }
      return { ...base, paged: true, pages: imgs.length, meta, images: imgs.length,
               image: async (i, width) => blobToCanvas(await z.loadBlob(imgs[i - 1], mimeOf(imgs[i - 1])), width),
               cover: imgs.length ? async w => blobToCanvas(await z.loadBlob(imgs[0], mimeOf(imgs[0])), w) : null,
               close: () => { try { z.close(); } catch (e) {} } };
    }
    if (kind === "djvu") {
      const dj = await openDjvu(file);
      return { ...base, paged: true, pages: dj.pages, djvu: dj,
               pageText: async pages => dj.text(pages),
               image: async (i, width, color) => imgToCanvas(await dj.image(i, width, color)),
               cover: async w => imgToCanvas(await dj.image(1, w, true)),
               close: () => dj.close() };
    }
    throw new Error("nieobsługiwany format");
  }

  /* ---------- otwarcie e-booka (wspólne dla analizy, okładki i podglądu) ---------- */
  async function openBook(file, name) {
    const ext = nameExt(name);
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const zipped = head[0] === 0x50 && head[1] === 0x4B;
    const f = new File([file], name.replace(/\.kepub$/i, ".epub").replace(/\.fbz$/i, ".fb2.zip"), { type: file.type });
    if (zipped && (ext === "fbz" || ext === "fb2")) {
      const z = await zip(f);
      const e = z.entries.find(x => /\.fb2$/i.test(x.filename)) || z.entries[0];
      return Vendor.makeFB2(await z.loadBlob(e.filename));
    }
    if (zipped) return new Vendor.EPUB(await zip(f)).init();
    if (await Vendor.isMOBI(f)) return new Vendor.MOBI({ unzlib: Vendor.unzlibSync }).open(f);
    if (ext === "fb2" || /<FictionBook/i.test(await file.slice(0, 2000).text())) return Vendor.makeFB2(f);
    throw new Error(ext === "azw" || ext === "azw3" || ext === "prc" || ext === "mobi" ? "nieobsługiwany wariant pliku Kindle (możliwe DRM)" : "nie rozpoznano formatu e-booka");
  }

  /* ---------- miniatura: okładka / pierwsza strona / karta zastępcza ---------- */
  function placeholder(name, width, title) {
    const w = Math.round(width), h = Math.round(width * 1.35);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const c = cv.getContext("2d");
    c.fillStyle = "#f3f1ec"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#6b6a66"; c.font = `600 ${Math.round(w / 6)}px system-ui, sans-serif`; c.textAlign = "center";
    c.fillText(label(name), w / 2, h * 0.42);
    if (title) {
      c.font = `${Math.round(w / 16)}px system-ui, sans-serif`; c.fillStyle = "#35342f";
      const words = title.split(/\s+/); let line = "", y = h * 0.58, lines = 0;
      for (const wd of words) { const t = line ? line + " " + wd : wd; if (c.measureText(t).width > w * 0.84 && line) { c.fillText(line, w / 2, y); y += w / 12; line = wd; if (++lines >= 4) { line = "…"; break; } } else line = t; }
      if (line) c.fillText(line, w / 2, y);
    }
    return cv;
  }
  async function cover(file, name, width, knownTitle) {
    const kind = kindOf(name);
    let cv = null, title = knownTitle || null;
    try {
      if (kind === "book") {
        let b = null;
        try {
          b = await openBook(file, name);
          title = str((b.metadata || {}).title);
          const blob = b.getCover && await b.getCover();
          if (blob) cv = await blobToCanvas(blob, width);
        } finally { if (b) try { b.destroy && b.destroy(); } catch (e) {} }
      } else if (kind === "docx" || kind === "odt" || kind === "txtz" || kind === "htmlz") {
        // tylko spis archiwum i ewentualna miniatura — bez czytania całej treści
        let z = null;
        try {
          z = await zip(file);
          const n = z.entries.map(e => e.filename).find(f => /^(docProps\/thumbnail\.(jpe?g|png)|Thumbnails\/thumbnail\.png|(.*\/)?cover\.(jpe?g|png))$/i.test(f));
          if (n) cv = await blobToCanvas(await z.loadBlob(n, mimeOf(n)), width);
        } finally { if (z) try { z.close(); } catch (e) {} }
      } else if (kind === "cbz" || kind === "djvu") {
        const fx = await read(file, name);
        title = fx.meta && fx.meta.title;
        try { if (fx.cover) cv = await fx.cover(width); } finally { fx.close(); }
      }
    } catch (e) { if (kind === "cbz" || kind === "djvu") throw e; }
    return cv || placeholder(name, width, title);
  }

  /* ---------- podgląd: tekst od początku (formaty bez stron) albo obrazy stron ---------- */
  async function viewer(file, name) {
    const kind = kindOf(name);
    if (kind === "rare") throw new Error(`podgląd formatu ${label(name)} jest niedostępny — otwórz plik w Calibre`);
    if (kind === "cbz" || kind === "djvu") {
      const fx = await read(file, name);
      const cache = new Map();
      const get = async (n, w) => {
        const k = n + ":" + w; if (cache.has(k)) return cache.get(k);
        const cv = await fx.image(n, w, true); cache.clear(); cache.set(k, cv); return cv;
      };
      return {
        pages: fx.pages,
        async size(n) { if (fx.djvu && fx.djvu.sizes && fx.djvu.sizes[n - 1]) { const s = fx.djvu.sizes[n - 1]; return { w: s.w, h: s.h }; } const cv = await get(n, 1400); return { w: cv.width, h: cv.height }; },
        async render(n, width) {
          const src = await get(n, fx.djvu ? Math.max(200, width) : 1400);
          const out = document.createElement("canvas");
          const sc = Math.min(1, width / src.width); out.width = Math.round(src.width * sc); out.height = Math.round(src.height * sc);
          out.getContext("2d").drawImage(src, 0, 0, out.width, out.height); return out;
        },
        close() { cache.clear(); fx.close(); }
      };
    }
    const LIMIT = 90000;
    let blocks = [], meta = {}, coverFn = null, more = false;
    if (kind === "book") {
      const b = await openBook(file, name);
      try {
        meta = { title: str((b.metadata || {}).title), author: str((b.metadata || {}).author) };
        let n = 0;
        for (const sec of (b.sections || []).filter(s => s.linear !== "no" && s.createDocument)) {
          if (n >= LIMIT) { more = true; break; }
          const d = await sec.createDocument(); const r = await domBlocks(d.body || d.documentElement);
          for (const x of r.blocks) { if (n >= LIMIT) { more = true; break; } blocks.push(x); n += x.t.length; }
          await yieldUI();
        }
        const blob = b.getCover && await Promise.resolve(b.getCover()).catch(() => null);
        if (blob) coverFn = w => blobToCanvas(blob, w);
      } finally { try { b.destroy && b.destroy(); } catch (e) {} }
    } else {
      const fx = await read(file, name);
      try {
        meta = fx.meta || {}; coverFn = null;
        let n = 0;
        for (const x of fx.parts[0] ? fx.parts[0].blocks : []) { if (n >= LIMIT) { more = true; break; } blocks.push(x); n += x.t.length; }
        if (fx.parts.length > 1 || (fx.chars > n + 100)) more = true;
      } finally { fx.close(); }
    }
    const pages = []; let cur = [], len = 0;
    for (const x of blocks) { cur.push(x); len += x.t.length; if (len >= 4000) { pages.push(cur); cur = []; len = 0; } }
    if (cur.length || !pages.length) pages.push(cur);
    return { kind: "text", pages: pages.length, meta, more, format: label(name), page: n => pages[n - 1] || [], cover: coverFn, close() {} };
  }

  const djvuPing = () => djvuCall({ op: "close", doc: 0 });
  return { SCAN_RE, kindOf, label, read, cover, viewer, djvuPing, djvuKill, linesToBlocks, splitParagraphs, parseRtf, decodeText, CPP };
})();
