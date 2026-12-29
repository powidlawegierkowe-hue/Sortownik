import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";
const { TextFix } = load("textfix");

test("naprawa podwójnie zakodowanego UTF-8", () => {
  assert.equal(TextFix.fix("wartoÅ›ci"), "wartości");
  assert.equal(TextFix.fix("PieÅ„kowski"), "Pieńkowski");
  assert.equal(TextFix.fix("ZaÅ¼Ã³Å‚Ä‡"), "Zażółć");
});
test("tekst poprawny pozostaje bez zmian", () => {
  for (const s of ["Zażółć gęślą jaźń", "Ärger über Straße", "Âme", ""]) assert.equal(TextFix.fix(s), s.normalize("NFC"));
});
test("ligatury i normalizacja białych znaków", () => {
  assert.equal(TextFix.norm("  ﬁnal­ ﬂow\n\t x "), "final flow x");
});
test("ISBN i ISSN — sumy kontrolne", () => {
  assert.equal(TextFix.isbnValid("978-0-306-40615-7"), "9780306406157");
  assert.equal(TextFix.isbnValid("0-306-40615-2"), "0306406152");
  assert.equal(TextFix.isbnValid("978-0-306-40615-8"), null);
  assert.equal(TextFix.issnValid("2049 3630"), "2049-3630");
  assert.equal(TextFix.issnValid("2049-3631"), null);
});
