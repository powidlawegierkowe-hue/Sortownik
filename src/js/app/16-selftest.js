/* ---------------- Autotest ---------------- */
function tinyPdf(text) {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>", null,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const content = `BT /F1 12 Tf 72 770 Td (${text}) Tj ET`;
  objs[3] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  let out = "%PDF-1.4\n"; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, "0") + " 00000 n \n").join("") +
    `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return new File([out], "autotest.pdf", { type: "application/pdf" });
}
async function selfTest(silent) {
  const R = [];
  const t = async (name, fn) => { try { const v = await fn(); R.push([true, name, v || "ok"]); } catch (e) { R.push([false, name, e.message || String(e)]); } };
  await t("Przeglądarka: wybór folderów", () => { if (!window.showDirectoryPicker) throw new Error("brak — użyj Edge lub Chrome"); return "dostępny"; });
  await t("Pamięć przeglądarki (IndexedDB)", async () => {
    if (!DB.ok) throw new Error("niedostępna — ustawienia nie będą zachowane");
    const k = "__selftest"; if (!(await DB.put("kv", k, 42))) throw new Error("zapis nieudany");
    if ((await DB.get("kv", k)) !== 42) throw new Error("odczyt nieudany"); await DB.del("kv", k); return `schemat v${DB_SCHEMA}`;
  });
  await t("Silnik PDF i wątki robocze", () => new Promise((res, rej) => {
    const f = tinyPdf("Autotest Sortownika. To jest zdanie testowe, ktore sprawdza odczyt tekstu z pliku PDF.");
    pool.push({ it: null, run: async w => { const r = await Engine.analyze(f, f.name, w, null); if (!r.snippet.includes("Autotest")) throw new Error("nie odczytano tekstu"); res(`pdf.js ${Engine.pdfVersion}, ${r.ms} ms`); }, onError: rej }, "urgent");
  }));
  await t("Formaty e-booków i dokumentów", async () => {
    if (typeof Vendor === "undefined" || !Vendor.EPUB || !Vendor.MOBI) throw new Error("brak biblioteki foliate-js");
    const f = new File([`<html lang="pl"><body><p>Autotest Sortownika. To jest zdanie testowe, które sprawdza odczyt tekstu z pliku HTML.</p></body></html>`], "autotest.html", { type: "text/html" });
    const r = await Engine.analyze(f, f.name, null, null);
    if (!r.snippet.includes("Autotest")) throw new Error("nie odczytano tekstu HTML");
    await Formats.djvuPing();
    return "EPUB, MOBI, FB2, CBZ, DJVU, DOCX, ODT, RTF, TXT, HTML";
  });
  await t("OCR skanów", async () => {
    if (typeof Tesseract === "undefined") throw new Error("brak biblioteki Tesseract.js");
    if (!S.settings.ocr) return "wyłączony";
    await Ocr.init();
    const cv = document.createElement("canvas"); cv.width = 900; cv.height = 140;
    const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, 900, 140); c.fillStyle = "#000"; c.font = "48px serif"; c.fillText("Autotest Sortownika", 40, 90);
    const o = await Ocr.recognize(cv);
    const txt = o.lines.map(l => l.words.map(w => w.t).join(" ")).join(" ");
    if (!/Autotest/i.test(txt)) throw new Error("nie rozpoznano tekstu testowego („" + txt.slice(0, 40) + "”)");
    return `Tesseract.js ${Ocr.VER}, pewność ${Math.round(o.conf)}%`;
  });
  await t("Wykrywacz języka", async () => { await Engine.LangML.status(); if (Engine.LangML.state === "ready") { const d = await Engine.LangML.detect("To jest zdanie napisane po polsku, żeby sprawdzić wykrywanie języka."); return `przeglądarki (${d ? d[0] : "?"})`; } return "heurystyka — " + mlStatusText(); });
  await t("Uprawnienia: folder docelowy", async () => { if (!S.out) return "nie wybrano"; const p = await S.out.handle.queryPermission({ mode: "readwrite" }); if (p !== "granted") throw new Error("wymaga ponownej zgody (kliknij folder docelowy)"); return "zapis dozwolony"; });
  for (const s of S.sources) await t(`Uprawnienia: źródło „${s.name}”`, async () => { const p = await s.handle.queryPermission({ mode: "read" }); if (p !== "granted") throw new Error("wymaga ponownej zgody"); return "odczyt dozwolony"; });
  await t("Parser nazw plików", () => {
    const a = Naming.filenameEvidence("Smith_2023_Motor-learning-in-pianists.pdf");
    const b = Naming.filenameEvidence("2405.12832v1.pdf");
    const c = Naming.filenameEvidence("1-s2.0-S0096300325005466-main.pdf");
    const d = Naming.filenameEvidence("ISBN_9780306406157.pdf");
    const e = Naming.filenameEvidence("doi_10.1234_abc-def.pdf");
    const f = Naming.filenameEvidence("ISSN_2049-3630_Artykul.pdf");
    if (a.author !== "Smith" || a.year !== "2023" || !/Motor-learning/i.test(a.title)) throw new Error("nie rozpoznano układu autor–rok–tytuł");
    if (b.arxiv !== "2405.12832v1") throw new Error("nie rozpoznano arXiv");
    if (c.pii !== "S0096300325005466") throw new Error("nie rozpoznano PII");
    if (d.isbn !== "9780306406157") throw new Error("nie rozpoznano ISBN");
    if (e.doi !== "10.1234/abc-def") throw new Error("nie rozpoznano DOI z podkreślnikiem");
    if (f.issn !== "2049-3630" || f.year) throw new Error("nie rozpoznano ISSN albo pomylono go z rokiem");
    return "DOI, ISBN, ISSN, PII, arXiv, autor/rok/tytuł";
  });
  await t("Polskie znaki — Unicode i błędne UTF-8", () => {
    const a = Naming.propose({ meta: { titleGuess: "Spojrzenie na wartoÅ›ci w muzyce fortepianowej", authorGuess: "Witold PieÅ„kowski" }, type: "ksiazka", fkind: "pdf", conf: .8 }, "test.pdf", null, "{autor} - {tytuł}");
    if (!a || !a.name.includes("Pieńkowski") || !a.name.includes("wartości")) throw new Error(a && a.name || "brak propozycji");
    const b = Naming.propose({ meta: { titleGuess: "ZAŻÓŁĆ GĘŚLĄ JAŹŃ", authorGuess: "ŁUKASZ ŻÓŁĆ" }, type: "ksiazka", fkind: "pdf", conf: .8 }, "test.pdf", null, "{autor} - {tytuł}");
    if (!b || !/[ąćęłńóśźż]/i.test(b.name) || /ZAŻÓŁĆ GĘŚLĄ JAŹŃ/.test(b.name)) throw new Error(b && b.name || "błędny sentence case");
    return a.name;
  });
  await t("OCR tytułu/autora — nagłówek i autor", () => {
    const fake = [{ p: 1, H: 1000, o: { lines: [
      { y0: 60, y1: 92, conf: 95, words: [{ t: "dr", x0: 0, x1: 25 }, { t: "hab.", x0: 30, x1: 65 }, { t: "Witold", x0: 72, x1: 130 }, { t: "Pieńkowski1*", x0: 138, x1: 245 }] },
      { y0: 210, y1: 270, conf: 94, words: [{ t: "MUZYKA", x0: 0, x1: 105 }, { t: "I", x0: 115, x1: 125 }, { t: "WYOBRAŹNIA", x0: 135, x1: 300 }] },
      { y0: 275, y1: 330, conf: 93, words: [{ t: "W", x0: 0, x1: 20 }, { t: "EDUKACJI", x0: 30, x1: 130 }] },
      { y0: 390, y1: 420, conf: 92, words: [{ t: "Abstract", x0: 0, x1: 100 }] },
      { y0: 440, y1: 470, conf: 91, words: [{ t: "Anna", x0: 0, x1: 50 }, { t: "Nowak", x0: 60, x1: 125 }] },
      { y0: 700, y1: 720, conf: 88, words: [{ t: "ISBN", x0: 0, x1: 50 }, { t: "978-0-00-000000-0", x0: 60, x1: 220 }] }
    ], rawLines: ["dr hab. Witold Pieńkowski1*", "MUZYKA I WYOBRAŹNIA", "W EDUKACJI", "Abstract", "Anna Nowak"] } }];
    const c = ocrNameCandidates(fake);
    if (!c.some(x => /Pieńkowski/.test(x.text))) throw new Error("nie zachowano autora z początku strony");
    if (c.some(x => /Anna Nowak/.test(x.text))) throw new Error("kotwica Abstract nie odcięła dalszego tekstu");
    if (c.some(x => /^ISBN/i.test(x.text))) throw new Error("nie odfiltrowano numeru ISBN");
    if (likelyPersonName("dr hab. Witold Pieńkowski1*") < .6) throw new Error("stopień/przypis uniemożliwił rozpoznanie autora");
    if (likelyPersonName("Uniwersytet Śląski") > 0) throw new Error("afiliacja została uznana za autora");
    const merged = mergeOcrTitleLines(["MUZYKA I WYOBRAŹNIA", "W EDUKACJI"]);
    if (!/^Muzyka i wyobraźnia w edukacji$/.test(merged)) throw new Error("nie scalono/znormalizowano tytułu wielowierszowego: " + merged);
    return `${c.length} kandydatów; kotwica, czyszczenie autora i scalanie tytułu działają`;
  });
  await t("PDF: heurystyka tytułu przed abstraktem", () => {
    const seg = (text, y, fs, x0=80, x1=500) => ({ text, y, fs, x0, x1, n: text.length, w: x1-x0 });
    const x = Engine._test.guessTitleAuthor([
      seg("Witold Pieńkowski", 790, 12, 80, 210),
      seg("Uniwersytet Śląski", 755, 11, 80, 240),
      seg("SPOJRZENIE NA WARTOŚCI W MUZYCE", 610, 25, 100, 520),
      seg("FORTEPIANOWEJ Z PERSPEKTYWY DOŚWIADCZEŃ", 574, 23, 100, 560),
      seg("Abstract", 470, 11, 80, 150),
      seg("Jan Kowalski", 440, 11, 80, 180)
    ], {});
    if (!x.title || !/Spojrzenie/i.test(x.title)) throw new Error("nie znaleziono tytułu");
    if (x.author !== "Witold Pieńkowski") throw new Error("błędny autor: " + (x.author || "brak"));
    if (/Kowalski/.test(x.title + " " + (x.author || ""))) throw new Error("tekst po Abstract wpłynął na wynik");
    return `${x.author} — ${x.title}`;
  });
  await t("Wiele ISBN i ISSN w dokumencie", () => {
    const x = Engine._test.findIds("ISBN 978-0-306-40615-7\nISSN 2049-3630", "Bibliografia ISBN 978-1-4028-9462-6");
    if (!x.isbnCandidates || x.isbnCandidates.length < 2) throw new Error("nie zebrano wielu ISBN");
    if (x.isbnCandidates[0].source !== "front") throw new Error("ISBN z pierwszych stron nie ma pierwszeństwa");
    if (!x.issnCandidates || x.issnCandidates[0].value !== "2049-3630") throw new Error("nie zebrano ISSN");
    return `${x.isbnCandidates.length} ISBN, ${x.issnCandidates.length} ISSN`;
  });
  await t("Historia operacji", async () => { const n = ((await DB.all("journal")) || []).length; return `${S.batches.length} ${pl(S.batches.length, "partia", "partie", "partii")} do cofnięcia, ${n} wpisów`; });
  if (silent) return R;
  dialog("Autotest", `Sortownik ${APP_VERSION} · silnik v${Engine.ENGINE_VERSION} · pdf.js ${Engine.pdfVersion}`,
    `<table class="sum-table">${R.map(([ok, n, v]) => `<tr><td>${ok ? "✅" : "❌"} ${esc(n)}</td><td class="p" style="text-align:right">${esc(v)}</td></tr>`).join("")}</table>`, "OK", null);
  return R;
}

