/* ---------------- Okna dialogowe, powiadomienia ---------------- */
function trapFocus(e, root) {
  const f = [...root.querySelectorAll('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  else if (!root.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
}
// Parse as inert HTML, then rebuild only the allowed formatting with no user-controlled attributes.
function renderDialogSubtitle(target, value) {
  const tpl = document.createElement("template");
  tpl.innerHTML = String(value || "");
  const copy = (from, to) => {
    for (const n of from.childNodes) {
      if (n.nodeType === 3) { to.appendChild(document.createTextNode(n.nodeValue)); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName;
      if (tag === "b" || tag === "br" || (tag === "span" && n.getAttribute("class") === "sub")) {
        const el = document.createElement(tag);
        if (tag === "span") el.className = "sub";
        copy(n, el); to.appendChild(el);
      } else if (tag !== "script" && tag !== "style") copy(n, to);
    }
  };
  target.replaceChildren();
  copy(tpl.content, target);
}
/* dialog(tytuł, podtytuł, treść, okLabel | [przyciski], cancelLabel) → wartość wybranego przycisku (Esc = false) */
function dialog(title, sub, body, okLabel, cancelLabel = "Anuluj") {
  const buttons = Array.isArray(okLabel) ? okLabel :
    [...(cancelLabel ? [{ label: cancelLabel, value: false }] : []), { label: okLabel, value: true, primary: true }];
  return new Promise(res => {
    const ret = document.activeElement;
    $("dialog").innerHTML = `<header><h2 id="dlgTitle"></h2>${sub ? `<p id="dlgSub"></p>` : ""}</header><div class="dbody">${body || ""}</div>
      <footer>${buttons.map((b, i) => `<button class="btn${b.primary ? " primary" : ""}${b.danger ? " danger" : ""}${b.keep ? " ghost" : ""}" data-i="${i}"${b.disabled ? " disabled" : ""}${b.keep ? ' style="margin-right:auto"' : ""}>${esc(b.label)}</button>`).join("")}</footer>`;
    // Tytuł przekazywany jako tekst; podtytuł dopuszcza wyłącznie statyczne formatowanie.
    const decodeLabel = v => { const e = document.createElement("textarea"); e.innerHTML = String(v || ""); return e.value; };
    $("dlgTitle").textContent = decodeLabel(title);
    if ($("dlgSub")) renderDialogSubtitle($("dlgSub"), sub);
    $("modal").hidden = false;
    let closed = false;
    const done = v => {
      if (closed) return; closed = true;
      $("modal").hidden = true; delete $("modal").dataset.lockClose;
      $("modal").onclick = null; $("dialog").onclick = null;
      document.removeEventListener("keydown", key, true);
      if (ret && ret.focus) ret.focus({ preventScroll: true }); res(v);
    };
    const key = e => {
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); done(false); }
      else if (e.key === "Tab") { e.stopPropagation(); trapFocus(e, $("dialog")); }
    };
    document.addEventListener("keydown", key, true);
    $("dialog").onclick = e => {
      const b = e.target.closest("footer button[data-i]");
      if (!b || b.disabled || !$("dialog").contains(b)) return;
      const d = buttons[+b.dataset.i]; if (!d) return;
      if (d.keep) { d.fn && d.fn(); return; }
      done(d.value);
    };
    $("modal").onclick = e => { if (e.target === $("modal") && $("modal").dataset.lockClose !== "1") done(false); };
    setTimeout(() => { if (closed) return; const p = $("dialog").querySelector("input") || $("dialog").querySelector(`[data-i="${buttons.findIndex(b => b.focus && !b.disabled)}"]`) || $("dialog").querySelector(".primary:not([disabled])") || $("dialog").querySelector("button:not([disabled])"); p && p.focus(); }, 30);
    /* TEST-ONLY-BEGIN */
    if (window.__autoConfirm) setTimeout(() => { const p = buttons.find(b => b.primary && !b.disabled); done(p ? p.value : true); }, 0);   // hak testowy: najpierw rysuje dialog
    /* TEST-ONLY-END */
  });
}
const toastSeen = new Map();
function toastOnce(key, msg, kind) { const t = Date.now(); if (t - (toastSeen.get(key) || 0) < 4000) return; toastSeen.set(key, t); toast(msg, kind); }
function toast(msg, kind = "", ...actions) {
  actions = actions.filter(Boolean);
  const el = document.createElement("div");
  el.className = "toast " + kind;
  if (kind === "err") el.setAttribute("role", "alert");
  el.innerHTML = `<span>${esc(msg)}</span>${actions.map((a, i) => `<button data-i="${i}">${esc(a.label)}</button>`).join("")}`;
  el.onclick = e => { const b = e.target.closest("[data-i]"); if (b) { el.remove(); actions[+b.dataset.i].fn(); } };
  $("toasts").appendChild(el);
  setTimeout(() => el.remove(), actions.length ? 10000 : 5000);
}

/* ---------------- Statystyka trafności (Twoje decyzje = zbiór walidacyjny) ---------------- */
async function showAccuracy() {
  const all = await feedbackRows(), rows = all.filter(v => v.source !== "bulk");
  const advice = Calibration.evaluate(all, { target: S.settings.thresholdTarget });
  if (!rows.length) { dialog("Trafność na Twoich plikach", "", `<p>Brak pojedynczych decyzji do oceny. Statystyka liczy ręczne zatwierdzenia i zmiany pojedynczych plików; zatwierdzenia zbiorcze nie zawyżają wyniku.</p>`, "OK", null); return; }
  const label = k => (S.catMap.get(k) || { label: k }).label;
  const cats = [...new Set(rows.flatMap(r => [r.pred, r.final]))].sort((a, b) => catOrder(a) - catOrder(b));
  const M = {}; for (const r of rows) { M[r.pred] = M[r.pred] || {}; M[r.pred][r.final] = (M[r.pred][r.final] || 0) + 1; }
  const good = rows.filter(r => r.pred === r.final).length;
  const buckets = [[0.9, 1.01, "≥ 90%"], [0.7, 0.9, "70–89%"], [0.5, 0.7, "50–69%"], [0, 0.5, "< 50%"]].map(([a, b, l]) => {
    const g = rows.filter(r => r.conf >= a && r.conf < b); return { l, n: g.length, ok: g.filter(r => r.pred === r.final).length };
  });
  const per = cats.map(c => ({ c, predN: rows.filter(r => r.pred === c).length, finN: rows.filter(r => r.final === c).length, tp: rows.filter(r => r.pred === c && r.final === c).length })).filter(x => x.predN || x.finN);
  const pct = (a, b) => b ? Math.round(a / b * 100) + "%" : "–";
  const ab = l => l.split(/\s+/).map(w => w[0]).join("").toUpperCase();
  const body = `
    <p><b>${pct(good, rows.length)}</b> trafnych propozycji (${good} z ${rows.length} plików zatwierdzonych lub poprawionych przez Ciebie).</p>
    <h4 class="dh">Według pewności reguł</h4>
    <table class="sum-table">${buckets.filter(b => b.n).map(b => `<tr><td>pewność ${b.l}</td><td>${pct(b.ok, b.n)} <span class="p">(${b.ok}/${b.n})</span></td></tr>`).join("")}</table>
    <h4 class="dh">Dobór progu pewności</h4>
    ${thresholdAdviceHtml(advice)}
    ${thresholdTableHtml(advice)}
    <p class="hint">Próg decyduje, które pliki trafią prosto do kategorii, a które do „Do sprawdzenia”. „Ostrożnie” to dolna granica trafności przy 95% pewności statystycznej. ${S.settings.autoThreshold ? "Tryb automatyczny jest włączony." : "Tryb automatyczny włączysz w Ustawieniach."}</p>
    <h4 class="dh">Według kategorii</h4>
    <table class="sum-table"><tr><td class="p">kategoria</td><td class="p">precyzja · czułość</td></tr>${per.map(x => `<tr><td>${esc(label(x.c))}</td><td>${pct(x.tp, x.predN)} · ${pct(x.tp, x.finN)}</td></tr>`).join("")}</table>
    <p class="hint">Precyzja: ile propozycji tej kategorii było trafnych. Czułość: ile plików, które naprawdę do niej należą, aplikacja rozpoznała.</p>
    <h4 class="dh">Tabela pomyłek (wiersze: propozycja, kolumny: Twoja decyzja)</h4>
    <div style="overflow:auto"><table class="conf-table"><tr><th></th>${cats.map(c => `<th title="${esc(label(c))}">${esc(ab(label(c)))}</th>`).join("")}</tr>
    ${cats.map(p => `<tr><th title="${esc(label(p))}">${esc(label(p))}</th>${cats.map(f => { const v = (M[p] || {})[f] || 0; return `<td class="${v ? (p === f ? "hit" : "miss") : ""}">${v || ""}</td>`; }).join("")}</tr>`).join("")}</table></div>`;
  const csv = () => downloadText([["Propozycja", "Decyzja", "Pewność reguł", "Typ", "Strony", "Data"].join(";"), ...rows.map(r => [label(r.pred), label(r.final), Math.round(r.conf * 100) + "%", r.type || "", r.pages || "", new Date(r.t).toISOString().slice(0, 10)].map(csvCell).join(";"))].join("\r\n"), `sortownik-trafnosc-${stamp(Date.now())}.csv`);
  const canApply = Calibration.worthChanging(S.settings.threshold, advice.recommended);
  const choice = await dialog("Trafność na Twoich plikach", "Liczona na plikach zatwierdzonych lub poprawionych przez Ciebie.", body,
    [{ label: "Eksportuj dane (CSV)", value: "csv", keep: true, fn: csv },
     ...(canApply ? [{ label: `Ustaw próg ${pct0(advice.recommended)}`, value: "apply" }] : []),
     { label: "Zamknij", value: true, primary: true }]);
  if (choice === "apply") { const was = S.settings.threshold; applyThreshold(advice.recommended); toast(`Próg pewności: ${pct0(was)} → ${pct0(advice.recommended)}.`); }
}
$("accBtn").onclick = showAccuracy;

