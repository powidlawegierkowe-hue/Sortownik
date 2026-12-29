/* ============================================================
   TextFix — wspólne naprawy tekstu i identyfikatorów (Formats, Naming, Engine)
   Jedna implementacja zamiast trzech kopii: błędne UTF-8 (mojibake), ligatury,
   normalizacja białych znaków, sumy kontrolne ISBN/ISSN.
   ============================================================ */
const TextFix = (() => {
  "use strict";
  // znaki Windows-1252 z zakresu 0x80–0x9F (przy odwracaniu podwójnego kodowania UTF-8)
  const CP1252 = new Map([[0x20AC,0x80],[0x201A,0x82],[0x0192,0x83],[0x201E,0x84],[0x2026,0x85],[0x2020,0x86],[0x2021,0x87],[0x02C6,0x88],[0x2030,0x89],[0x0160,0x8A],[0x2039,0x8B],[0x0152,0x8C],[0x017D,0x8E],[0x2018,0x91],[0x2019,0x92],[0x201C,0x93],[0x201D,0x94],[0x2022,0x95],[0x2013,0x96],[0x2014,0x97],[0x02DC,0x98],[0x2122,0x99],[0x0161,0x9A],[0x203A,0x9B],[0x0153,0x9C],[0x017E,0x9E],[0x0178,0x9F]]);
  // najczęstsze polskie litery po błędnym dekodowaniu (także w tekście mieszanym, którego nie da się odwrócić w całości)
  const MOJI_PL = new Map([["Ä…","ą"],["Ä‡","ć"],["Ä™","ę"],["Å‚","ł"],["Å„","ń"],["Ã³","ó"],["Å›","ś"],["Åº","ź"],["Å¼","ż"],["Ä„","Ą"],["Ä†","Ć"],["Ä˜","Ę"],["Å\u0081","Ł"],["Åƒ","Ń"],["Ã“","Ó"],["Åš","Ś"],["Å¹","Ź"],["Å»","Ż"],["Ä\u0085","ą"],["Ä\u0087","ć"],["Ä\u0099","ę"],["Å\u0082","ł"],["Å\u0084","ń"],["Å\u009b","ś"],["Ä\u0084","Ą"],["Ä\u0086","Ć"],["Ä\u0098","Ę"],["Å\u0083","Ń"],["Å\u009a","Ś"]]);
  const PL_RE = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, BAD_RE = /[ÃÄÅÂ�]/g;
  const count = (s, re) => (s.match(re) || []).length;

  function repairUtf8Mojibake(v) {
    const src = String(v || "");
    if (!/[ÃÄÅÂ]/.test(src)) return src;
    const bytes = [];
    for (const ch of src) {
      const cp = ch.codePointAt(0);
      if (cp <= 255) bytes.push(cp);
      else if (CP1252.has(cp)) bytes.push(CP1252.get(cp));
      else return src;
    }
    try {
      const out = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
      return count(out, BAD_RE) < count(src, BAD_RE) || (count(out, BAD_RE) === 0 && count(out, PL_RE) > count(src, PL_RE)) ? out : src;
    } catch (e) { return src; }
  }
  const LIGATURES = [[/ﬁ/g, "fi"], [/ﬂ/g, "fl"], [/ﬀ/g, "ff"], [/ﬃ/g, "ffi"], [/ﬄ/g, "ffl"]];
  function fix(v) {
    let x = String(v || "");
    for (const [bad, good] of MOJI_PL) x = x.split(bad).join(good);
    for (const [re, good] of LIGATURES) x = x.replace(re, good);
    return repairUtf8Mojibake(x).normalize("NFC");
  }
  const norm = s => fix(s).replace(/[­​]/g, "").replace(/\s+/g, " ").trim();

  function isbnValid(raw) {
    const d = String(raw || "").replace(/[^0-9Xx]/g, "").toUpperCase();
    if (d.length === 10) { let s = 0; for (let i = 0; i < 10; i++) s += (d[i] === "X" ? 10 : +d[i]) * (10 - i); return s % 11 === 0 ? d : null; }
    if (d.length === 13 && /^97[89]/.test(d)) { let s = 0; for (let i = 0; i < 13; i++) s += +d[i] * (i % 2 ? 3 : 1); return s % 10 === 0 ? d : null; }
    return null;
  }
  function issnValid(raw) {
    const d = String(raw || "").replace(/[^0-9Xx]/g, "").toUpperCase();
    if (d.length !== 8) return null;
    let s = 0; for (let i = 0; i < 7; i++) s += +d[i] * (8 - i);
    const c = (11 - s % 11) % 11, cc = c === 10 ? "X" : String(c);
    return cc === d[7] ? d.slice(0, 4) + "-" + d.slice(4) : null;
  }
  return Object.freeze({ fix, norm, repairUtf8Mojibake, isbnValid, issnValid });
})();
