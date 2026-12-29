import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";
const { Naming } = load("textfix", "naming");

test("wskazówki z nazwy pliku", () => {
  const a = Naming.filenameEvidence("Smith_2023_Motor-learning-in-pianists.pdf");
  assert.equal(a.author, "Smith"); assert.equal(a.year, "2023"); assert.match(a.title, /Motor-learning/i);
  assert.equal(Naming.filenameEvidence("2405.12832v1.pdf").arxiv, "2405.12832v1");
  assert.equal(Naming.filenameEvidence("1-s2.0-S0096300325005466-main.pdf").pii, "S0096300325005466");
  assert.equal(Naming.filenameEvidence("ISBN_9780306406157.pdf").isbn, "9780306406157");
  assert.equal(Naming.filenameEvidence("doi_10.1234_abc-def.pdf").doi, "10.1234/abc-def");
  const f = Naming.filenameEvidence("ISSN_2049-3630_Artykul.pdf");
  assert.equal(f.issn, "2049-3630"); assert.equal(f.year, "");
});
test("propozycja nazwy: polskie znaki i WIELKIE LITERY", () => {
  const a = Naming.propose({ meta: { titleGuess: "Spojrzenie na wartoÅ›ci w muzyce", authorGuess: "Witold PieÅ„kowski" }, type: "ksiazka", fkind: "pdf", conf: .8 }, "x.pdf", null, "{autor} - {tytuł}");
  assert.equal(a.name, "Pieńkowski - Spojrzenie na wartości w muzyce");
  const b = Naming.propose({ meta: { titleGuess: "MUZYKA I WYOBRAŹNIA TOM II", authorGuess: "ŁUKASZ ŻÓŁĆ" }, type: "ksiazka", fkind: "pdf", conf: .8 }, "x.pdf", null, "{autor} - {tytuł}");
  assert.equal(b.name, "Żółć - Muzyka i wyobraźnia tom II");
});
test("nazwy zgodne z Windows", () => {
  assert.equal(Naming.sanitize('A/B: "C"?'), "A-B - 'C'");
  assert.equal(Naming.sanitize("CON"), "CON_");
  assert.equal(Naming.sanitize("tytuł. . "), "tytuł");
  assert.equal(Naming.build("{autor} - {tytuł} ({rok})", { author: "Kowalska", title: "Rubato" }), "Kowalska - Rubato");
});
test("autorzy: skróty i redakcja", () => {
  assert.equal(Naming.authorsShort("Kowalska, Anna; Nowak, Jan"), "Kowalska, Nowak");
  assert.equal(Naming.authorsShort("A. Kowalska, J. Nowak, P. Wiśniewski"), "Kowalska i in.");
  assert.equal(Naming.authorsShort("red. Jan Nowak"), "Nowak (red.)");
});
