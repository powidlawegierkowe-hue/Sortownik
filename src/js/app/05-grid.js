/* ---------------- Tabela (wirtualna) ---------------- */
const grid = $("grid"), rowsEl = $("gridRows");
function catChip(it) {
  const eff = effectiveCat(it);
  if (!eff) return `<button class="catchip pending" data-act="cat" tabindex="-1"><i></i><span>analiza…</span><span class="car">▾</span></button>`;
  const c = S.catMap.get(eff) || S.catMap.get("do_sprawdzenia");
  const prop = eff !== it.cat ? S.catMap.get(it.cat) : null;
  return `<button class="catchip${prop ? " review" : ""}" data-act="cat" tabindex="-1" style="--c:${Text.color(c.color)}" title="${prop ? `Propozycja: ${esc(prop.label)} — pewność poniżej progu, więc trafi do „${esc(c.label)}”. Enter zatwierdza propozycję.` : ""}" aria-label="Kategoria: ${esc(c.label)}${prop ? `, propozycja ${esc(prop.label)}` : ""}. Zmień"><i></i><span>${esc(c.label)}${prop ? ` <em>(${esc(prop.label)}?)</em>` : ""}</span>${it.userSet ? '<b class="usr" title="Ustawione lub zatwierdzone przez Ciebie">✓</b>' : ""}<span class="car">▾</span></button>`;
}
function confCell(it) {
  if (it.userSet) return `<div class="confc"><div class="meter"><i style="width:100%;background:var(--ok)"></i></div><span>ręcznie</span></div>`;
  if (it.dupOf && it.cat === "duplikaty") return `<div class="confc"><div class="meter"></div><span>–</span></div>`;
  if (!it.res || it.res.category === "do_sprawdzenia") return `<div class="confc"><div class="meter"></div><span>${it.res ? "–" : ""}</span></div>`;
  const c = it.res.conf, t = S.settings.threshold;
  const col = c >= t ? "var(--ok)" : c >= t - 0.2 ? "var(--warn)" : "var(--err)";
  return `<div class="confc" title="Pewność reguł (przewaga punktowa nad drugą kategorią), nie prawdopodobieństwo"><div class="meter"><i style="width:${Math.max(4, c * 100)}%;background:${col}"></i></div><span>${Math.round(c * 100)}%</span></div>`;
}
function statusCell(it) {
  switch (it.phase) {
    case "busy": return `<span class="st"><span class="spin"></span>${S.settings.mode === "move" ? "przenoszenie" : "kopiowanie"}</span>`;
    case "queued": return `<span class="st"><span class="dotq"></span>w kolejce</span>`;
    case "analyzing": return `<span class="st"><span class="spin"></span>analiza</span>`;
    case "done": return `<span class="st${it.done.warn ? " warn" : ""}" title="${esc(it.done.text)}">↪ ${esc(it.done.short)}</span>`;
  }
  if (it.oErr) return `<span class="st err" title="${esc(it.oErr)}">✕ operacja nieudana</span>`;
  if (it.phase === "error") return `<span class="st err" title="${esc(it.aErr)}">✕ błąd analizy</span>`;
  if (it.phase === "refining") return `<span class="st" title="Wstępny wynik gotowy, trwa dokładniejsza analiza"><span class="pulse"></span>dokładniej…</span>`;
  if (it.dupOf) return `<span class="st dup" title="Identyczna zawartość jak inny plik">⧉ duplikat</span>`;
  if (isUncertain(it)) return `<span class="st warn">⚠ sprawdź</span>`;
  return `<span class="st ok">✓ gotowe</span>`;
}
function langCell(it) {
  const r = it.res;
  if (r && r.type === "skan") return `<span class="lang scan" title="Skan bez warstwy tekstowej">SKAN</span>`;
  if (r && r.langCode && r.type !== "nuty") return `<span class="lang" title="${esc(LANG_NAME[r.langCode] || Engine.langName(r.langCode))}">${esc(LANG_SHORT[r.langCode] || r.langCode.toUpperCase())}</span>`;
  return `<span class="num" style="text-align:left">–</span>`;
}
/* ---------------- Nazwy plików (v4) ---------------- */
const EXT_RE = /(\.kepub\.epub|\.fb2\.zip|\.[^.\s]{1,6})$/i;
const stemExt = n => { const m = EXT_RE.exec(n); return m && m.index > 0 ? [n.slice(0, m.index), m[1]] : [n, ""]; };
function nameProp(it) {
  const n = it.net || {};
  const rm = it.res && it.res.meta || {};
  const k = [it.res && it.res.v, it.res && it.res.stage, it.res && it.res.ocr, it.name, rm.ocrTitleGuess || "", rm.ocrAuthorGuess || "",
    n.title || "", Naming.authorsShort(n.authors), n.year || "", n.doi || "", n.isbn || "", n.matchKind || "", Number.isFinite(n.score) ? n.score.toFixed(4) : "", S.settings.nameTemplate].join("|");
  if (it._npKey !== k) { it._npKey = k; it._np = Naming.propose(it.res, it.name, it.net, S.settings.nameTemplate); }
  return it._np;
}
const nameOk = p => !!p && Naming.QUALITY[p.quality] >= Naming.QUALITY[S.settings.nameMin || "mid"];
// nazwa, pod jaką plik trafi do folderu docelowego (przed ewentualnym „(2)” przy kolizji)
function targetName(it) {
  const [, ext] = stemExt(it.name);
  if (it.nameUser != null) return it.nameUser ? it.nameUser + ext : it.name;
  if (!S.settings.rename) return it.name;
  const p = nameProp(it);
  return nameOk(p) ? p.name + ext : it.name;
}
function setUserName(it, v) {                       // null = wróć do propozycji, "" = zachowaj oryginalną nazwę
  if (v != null && v !== "") { v = Naming.sanitize(v); if (!v) v = ""; }
  it.nameUser = v;
  if (it.okey) { if (v == null) DB.del("names", it.okey); else DB.put("names", it.okey, v); }
  touched(it); dirty("detail");
}
const netCache = { get: k => DB.get("cache", k), put: (k, v) => DB.put("cache", k, v) };
function wantsLookup(it) {
  const r = it.res; if (!r || it.removed || it.phase === "done" || !Naming.canLookup(r, it.name)) return false;
  const fe = Naming.filenameEvidence(it.name), m = r.meta || {};
  if ((m.doi && r.doiFront !== false) || m.isbn || fe.doi || fe.isbn || fe.pii || m.issn || fe.issn) return !(it.net && ["doi", "isbn", "pii", "issn-title"].includes(it.net.matchKind));
  const p = nameProp(it); return !p || p.quality !== "high";
}
function requestLookup(it, force) {
  if (it.netState === "pending" || (!force && (it.netState || !S.settings.online || !wantsLookup(it)))) return;
  it.netState = "pending"; dirty("status");
  Naming.enqueue(async () => {
    try {
      if (!it.res || it.removed) { it.netState = null; return; }
      const r = await Naming.lookup(it.res, it.name, netCache);
      it.net = r; it.netState = r ? "ok" : "none"; it.netErr = null;
    } catch (e) { it.netState = "err"; it.netErr = e.message; }
    touched(it); dirty("status"); if (S.sel === it.id) dirty("detail");
  });
}
