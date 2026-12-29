import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";
const { Engine } = load("textfix", "formats", "engine");
const T = Engine._test;

test("identyfikatory: kilka ISBN, pierwszeństwo pierwszych stron, ISSN", () => {
  const x = T.findIds("ISBN 978-0-306-40615-7\nISSN 2049-3630", "Bibliografia ISBN 978-1-4028-9462-6");
  assert.equal(x.isbnCandidates.length, 2);
  assert.equal(x.isbnCandidates[0].source, "front");
  assert.equal(x.issn, "2049-3630");
});
test("DOI po bibliografii nie jest DOI dokumentu", () => {
  const x = T.findIds("Tytuł artykułu\nTreść", "References\n[1] doi:10.1000/xyz123");
  assert.ok(!x.doiFront);
});
test("tytuł i autor przed abstraktem", () => {
  const seg = (text, y, fs, x0 = 80, x1 = 500) => ({ text, y, fs, x0, x1, n: text.length, w: x1 - x0 });
  const r = T.guessTitleAuthor([seg("Witold Pieńkowski", 790, 12, 80, 210), seg("Uniwersytet Śląski", 755, 11, 80, 240),
    seg("SPOJRZENIE NA WARTOŚCI W MUZYCE", 610, 25, 100, 520), seg("Abstract", 470, 11, 80, 150), seg("Jan Kowalski", 440, 11, 80, 180)], {});
  assert.match(r.title, /^Spojrzenie na wartości w muzyce$/);
  assert.equal(r.author, "Witold Pieńkowski");
});
test("język tekstu", () => {
  const pl = "To jest polski tekst, który opisuje badania nad muzyką i jej wpływem na naukę. Autorzy przedstawiają wyniki, które są ważne dla nauczycieli oraz uczniów w szkołach. ".repeat(3);
  const en = "This is an English text that describes research on music and its influence on learning. The authors present results which are important for the teachers and the students. ".repeat(3);
  assert.equal(T.langOfText(pl).lang, "pl");
  assert.equal(T.langOfText(en).lang, "en");
});
test("osoba vs instytucja", () => {
  assert.ok(Engine.isPerson("Witold Pieńkowski"));
  assert.ok(!Engine.isPerson("Uniwersytet Śląski"));
  assert.equal(Engine.cleanAuthor("dr hab. Witold Pieńkowski1*"), "Witold Pieńkowski");
});
