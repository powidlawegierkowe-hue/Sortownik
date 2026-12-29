import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";
const { Calibration } = load("calibration");
const rows = (n, conf, ok, extra = {}) => Array.from({ length: n }, (_, i) => ({ pred: "pl_ksiazki", final: i < ok ? "pl_ksiazki" : "pl_artykuly", conf, source: "manual", ...extra }));

test("Wilson: brak danych = 0, komplet trafień ostrożniej niż 100%", () => {
  assert.equal(Calibration.wilsonLower(0, 0), 0);
  const lb = Calibration.wilsonLower(20, 20);
  assert.ok(lb > 0.85 && lb < 0.9, String(lb));
  assert.ok(Calibration.wilsonLower(95, 100) > Calibration.wilsonLower(19, 20));
});
test("za mało decyzji → brak propozycji", () => {
  const a = Calibration.evaluate(rows(10, 0.9, 10));
  assert.equal(a.recommended, null);
  assert.match(a.reason, /za mało/);
});
test("niska pewność bywa trafna → próg w dół", () => {
  const a = Calibration.evaluate([...rows(40, 0.95, 40), ...rows(40, 0.5, 40)], { target: 0.9 });
  assert.equal(a.recommended, 0.3);
});
test("błędy przy niskiej pewności → najniższy bezpieczny próg", () => {
  const a = Calibration.evaluate([...rows(60, 0.92, 60), ...rows(40, 0.55, 20)], { target: 0.9 });
  assert.equal(a.recommended, 0.6);                 // 0.55 już obejmuje błędne decyzje
  const c = a.candidates.find(x => x.t === 0.6);
  assert.equal(c.n, 60); assert.equal(c.acc, 1);
});
test("zatwierdzenia zbiorcze i „Do sprawdzenia” nie liczą się", () => {
  const a = Calibration.evaluate([...rows(50, 0.9, 50, { source: "bulk" }), ...rows(50, 0.9, 50, { pred: "do_sprawdzenia" })]);
  assert.equal(a.usable, 0); assert.equal(a.recommended, null);
});
test("wyższy cel wymaga więcej danych", () => {
  const data = rows(30, 0.9, 30);
  assert.equal(Calibration.evaluate(data, { target: 0.85 }).recommended, 0.3);
  assert.equal(Calibration.evaluate(data, { target: 0.95 }).recommended, null);
});
test("zmiana tylko o pełny krok", () => {
  assert.equal(Calibration.worthChanging(0.6, 0.6), false);
  assert.equal(Calibration.worthChanging(0.6, 0.55), true);
  assert.equal(Calibration.worthChanging(0.6, null), false);
});
