/* ============================================================
   Calibration — dobór progu pewności reguł na podstawie Twoich decyzji
   Wejście: wpisy statystyki trafności { pred, final, conf, source }.
   Dla każdego kandydata progu t liczymy trafność propozycji z pewnością ≥ t
   (tyle plików trafiłoby prosto do kategorii) i jej ostrożną dolną granicę
   (przedział Wilsona, jednostronnie 95%). Proponowany próg to najniższy t,
   przy którym dolna granica trafności osiąga cel — najwięcej plików bez ręcznej
   kontroli przy zachowaniu jakości. Mało danych = brak propozycji, nie zgadywanie.
   ============================================================ */
const Calibration = (() => {
  "use strict";
  const DEFAULTS = Object.freeze({ target: 0.9, min: 0.3, max: 0.95, step: 0.05, minSupport: 20, minTotal: 30, z: 1.645 });
  const TARGETS = Object.freeze([0.85, 0.9, 0.95]);

  // dolna granica przedziału Wilsona dla proporcji ok/n
  function wilsonLower(ok, n, z = DEFAULTS.z) {
    if (!n) return 0;
    const p = ok / n, z2 = z * z;
    return Math.max(0, (p + z2 / (2 * n) - z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / (1 + z2 / n));
  }
  // decyzje nadające się do oceny progu: pojedyncze (zbiorcze zatwierdzenia zawyżałyby wynik),
  // z propozycją kategorii (nie „Do sprawdzenia”, które nie zależy od progu)
  const usableRows = rows => (rows || []).filter(r => r && r.pred && r.final && r.source !== "bulk"
    && r.pred !== "do_sprawdzenia" && r.pred !== "duplikaty" && Number.isFinite(+r.conf));

  function evaluate(rows, opts = {}) {
    const o = { ...DEFAULTS, ...opts };
    const use = usableRows(rows);
    const candidates = [];
    for (let k = 0, t = o.min; t <= o.max + 1e-9; k++, t = o.min + k * o.step) {
      const tt = Math.round(t * 100) / 100;
      const above = use.filter(r => +r.conf >= tt - 1e-9);
      const ok = above.filter(r => r.pred === r.final).length, n = above.length;
      candidates.push({ t: tt, n, ok, acc: n ? ok / n : 0, lower: wilsonLower(ok, n, o.z), coverage: use.length ? n / use.length : 0 });
    }
    const result = { total: (rows || []).length, usable: use.length, target: o.target, candidates, recommended: null, reason: "" };
    if (use.length < o.minTotal) {
      result.reason = `za mało pojedynczych decyzji: ${use.length} z potrzebnych ${o.minTotal}`;
      return result;
    }
    const hit = candidates.find(c => c.n >= o.minSupport && c.lower >= o.target);
    if (hit) {
      result.recommended = hit.t;
      result.reason = `trafność powyżej progu ${Math.round(hit.acc * 100)}% (ostrożnie ≥ ${Math.round(hit.lower * 100)}%) na ${hit.n} decyzjach`;
    } else {
      const best = candidates.filter(c => c.n >= o.minSupport).sort((a, b) => b.lower - a.lower)[0];
      result.reason = best
        ? `żaden próg nie daje ostrożnej trafności ≥ ${Math.round(o.target * 100)}% (najlepiej ${Math.round(best.lower * 100)}% przy ${Math.round(best.t * 100)}%) — potrzeba więcej decyzji albo niższego celu`
        : `za mało decyzji przy wysokiej pewności (potrzeba co najmniej ${o.minSupport} przy jednym progu)`;
    }
    return result;
  }
  // czy zmiana progu jest warta wprowadzenia (unika drgań o ułamek kroku)
  const worthChanging = (current, recommended, step = DEFAULTS.step) =>
    recommended != null && Math.abs(recommended - current) >= step - 1e-9;

  return Object.freeze({ evaluate, wilsonLower, usableRows, worthChanging, DEFAULTS, TARGETS });
})();
