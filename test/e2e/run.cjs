// Test end-to-end w Chromium (Playwright): prawdziwe uchwyty katalogów z OPFS.
//   node test/e2e/run.cjs dist/sortownik.html [--shots=katalog]
// Wymaga pakietu „playwright” (lokalnie albo globalnie przez NODE_PATH).
const path = require("node:path");
const { chromium } = require("playwright");
const file = path.resolve(process.argv[2] || "dist/sortownik.html");
const shots = (process.argv.find(a => a.startsWith("--shots=")) || "").slice(8);
const assert = (ok, msg) => { if (!ok) throw new Error("✗ " + msg); console.log("✓ " + msg); };

async function openApp(browser, init = () => {}) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript(init);
  // OPFS wymaga bezpiecznego kontekstu — localhost przez przechwycenie żądania
  await page.route("**/*", r => r.abort());
  await page.route("http://localhost:5999/**", r => r.fulfill({ path: file, contentType: "text/html; charset=utf-8" }));
  await page.goto("http://localhost:5999/index.html");
  await page.waitForFunction(() => window.__booted, null, { timeout: 30000 });
  return { page, errors };
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {});
  try {
    /* 1. skan → analiza → duplikaty → przeniesienie → cofnięcie → Kosz */
    const { page, errors } = await openApp(browser, () => { window.__autoConfirm = true; });
    const r = await page.evaluate(async () => {
      const A = window.__app, S = A.S, out = {};
      const root = await navigator.storage.getDirectory();
      for await (const [n] of root.entries()) await root.removeEntry(n, { recursive: true });
      const src = await root.getDirectoryHandle("zrodlo", { create: true }), sub = await src.getDirectoryHandle("pobrane", { create: true });
      const dst = await root.getDirectoryHandle("cel", { create: true });
      const put = async (d, n, x) => { const h = await d.getFileHandle(n, { create: true }); const w = await h.createWritable(); await w.write(x); await w.close(); };
      const list = async (d, pre = "") => { const o = []; for await (const [n, h] of d.entries()) o.push(...(h.kind === "directory" ? await list(h, pre + n + "/") : [pre + n])); return o.sort(); };
      const pl = "To jest polski tekst, który opisuje badania nad muzyką i jej wpływem na naukę. Autorzy przedstawiają wyniki, które są ważne dla nauczycieli oraz uczniów. ";
      const en = "This is an English text that describes research on music and its influence on learning. The authors present results which are important for teachers and students. ";
      await put(src, "Kowalski - Muzyka w edukacji (2020).txt", pl.repeat(40)); await put(sub, "kopia.txt", pl.repeat(40));
      await put(src, "Smith_2021_Music-and-learning.txt", en.repeat(40)); await put(src, "zle.pdf", "to nie jest pdf");
      await A.addSource(src); await A.setOutput(dst);
      for (let t = Date.now(); Date.now() - t < 30000;) { A.flushNow(); if (S.items.length >= 4 && S.items.every(i => !["queued", "analyzing", "refining"].includes(i.phase))) break; await new Promise(r => setTimeout(r, 200)); }
      out.cats = Object.fromEntries(S.items.map(i => [i.relPath, A.effectiveCat(i)]));
      out.dups = (await A.scanAllDuplicates()).map(c => c.map(i => i.relPath).sort());
      // środowisko testowe (OPFS w kontenerze) nie przyjmuje „ł” w nazwach katalogów — foldery kategorii w ASCII
      S.cats.forEach(c => c.folder = c.folder.normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l"));
      S.settings.mode = "move";
      for (const g of A.dupGroups()) A.resolveGroup(g, g[0].id, "skip");
      await A.executeRows(await A.preflight(A.runScope().eligible), true);
      out.moved = await list(dst);
      await A.undo();
      out.afterUndo = { dst: await list(dst), src: await list(src) };
      return out;
    });
    assert(r.cats["Kowalski - Muzyka w edukacji (2020).txt"] === "pl_artykuly", "polski tekst → Polskie artykuły");
    assert(r.cats["Smith_2021_Music-and-learning.txt"] === "en_artykuly", "angielski tekst → Angielskie artykuły");
    assert(r.cats["zle.pdf"] === "do_sprawdzenia", "uszkodzony PDF → Do sprawdzenia");
    assert(r.dups.length === 1 && r.dups[0].includes("pobrane/kopia.txt"), "duplikat bajtowy wykryty");
    assert(r.moved.includes("Angielskie artykuly/Smith - Music-and-learning (2021).txt"), "przeniesienie z nową nazwą");
    assert(r.afterUndo.dst.length === 0 && r.afterUndo.src.length === 4, "cofnięcie przywraca źródło");
    assert(!errors.length, "brak błędów konsoli: " + errors.join(" | "));
    await page.close();

    /* 2. dobór progu z decyzji: propozycja, tryb automatyczny, okna */
    const s2 = await openApp(browser, () => { window.__autoConfirm = false; });
    const t = await s2.page.evaluate(async () => {
      const A = window.__app, S = A.S;
      await A.DB.clear("feedback");
      let k = 0;
      const add = (n, conf, ok) => Promise.all(Array.from({ length: n }, (_, i) => A.DB.put("feedback", "t" + k++, { pred: "pl_ksiazki", final: i < ok ? "pl_ksiazki" : "pl_artykuly", conf, source: "manual", t: Date.now() })));
      await add(60, 0.92, 60); await add(40, 0.55, 20);
      S.settings.threshold = 0.8; S.settings.autoThreshold = true; S.settings.thresholdTarget = 0.9;
      const a = await A.autoThreshold({ quiet: true });
      return { rec: a.recommended, th: S.settings.threshold };
    });
    if (await s2.page.isVisible("#modal")) await s2.page.keyboard.press("Escape");   // okno powitalne przy pierwszym uruchomieniu
    assert(t.rec === 0.6 && t.th === 0.6, "tryb automatyczny ustawia najniższy bezpieczny próg (80% → 60%)");
    await s2.page.click("#accBtn"); await s2.page.waitForSelector(".th-table");
    const accText = await s2.page.textContent("#dialog");
    assert(/Obecny próg 60% jest zgodny z propozycją/.test(accText), "okno Trafność pokazuje propozycję progu");
    if (shots) await s2.page.locator("#dialog").screenshot({ path: path.join(shots, "trafnosc.png") });
    await s2.page.keyboard.press("Escape");
    await s2.page.click("#settingsBtn"); await s2.page.waitForFunction(() => /Propozycja/.test((document.getElementById("stThAdv") || {}).textContent || ""));
    assert(await s2.page.isDisabled("#stTh"), "suwak zablokowany w trybie automatycznym");
    if (shots) await s2.page.locator("#dialog .field").first().screenshot({ path: path.join(shots, "ustawienia-prog.png") });
    assert(!s2.errors.length, "brak błędów konsoli (próg): " + s2.errors.join(" | "));
    await s2.page.keyboard.press("Escape");
    const s3 = await openApp(browser, () => { window.__autoConfirm = false; });
    await s3.page.waitForSelector("#dlgTitle", {state:"visible"});
    await s3.page.keyboard.press("Escape");
    assert(!s3.errors.length, "brak błędów przed próbą XSS");
    await s3.page.evaluate(() => { window.dialogResult = window.__app.dialog("Test", '<b>OK</b><img src=x onerror="window.bad=true"><span class="sub" onclick="window.bad=true">tekst</span>', "", [{label:"Anuluj",value:false,focus:true},{label:"Usuń",value:true,danger:true}]); });
    await s3.page.waitForFunction(() => document.activeElement?.textContent === "Anuluj");
    assert(await s3.page.locator("#dlgSub b").textContent() === "OK", "dozwolone formatowanie podtytułu zachowane");
    assert(await s3.page.locator("#dlgSub img, #dlgSub [onclick]").count() === 0, "podtytuł nie tworzy aktywnego HTML");
    assert(await s3.page.evaluate(() => window.bad !== true), "kod w złośliwym podtytule nie został wykonany");
    await s3.page.waitForTimeout(100);
    assert(s3.errors.every(e=>e.startsWith("Executing inline event handler violates") && e.includes("The action has been blocked")), "wyłącznie oczekiwane blokady CSP podczas próby XSS");
    s3.errors.length = 0;
    await s3.page.keyboard.press("Enter");
    assert(await s3.page.evaluate(() => window.dialogResult) === false, "Enter na Anuluj nie potwierdza operacji");
    const dup = await s3.page.evaluate(async () => {
      const A=window.__app, root=await navigator.storage.getDirectory();
      const f1=await root.getDirectoryHandle("first-disk-simulated",{create:true});
      const f2=await root.getDirectoryHandle("second-disk-simulated",{create:true});
      const txt="Synthetic local test document. This document describes music and learning. ".repeat(80);
      for(const [d,n] of [[f1,"original.txt"],[f2,"copy.txt"]]){
        const h=await d.getFileHandle(n,{create:true}),w=await h.createWritable();await w.write(txt);await w.close();
      }
      await A.addSource(f1); await A.addSource(f2);
      for(let t=Date.now();Date.now()-t<30000;){
        A.flushNow();
        if(A.S.items.length===2&&A.S.items.every(i=>!["queued","analyzing","refining"].includes(i.phase)))break;
        await new Promise(r=>setTimeout(r,200));
      }
      const g=await A.scanAllDuplicates();
      return g.length===1 && g[0].length===2 && g[0][0].src.id!==g[0][1].src.id;
    });
    assert(dup, "duplikaty między dwoma niezależnymi źródłami (symulacja dysków w OPFS)");
    await s3.page.evaluate(() => {const A=window.__app;window.deleteResult=A.deleteItemsFromDisk([A.S.items[0]]);});
    await s3.page.waitForFunction(()=>document.activeElement?.textContent==="Anuluj");
    await s3.page.keyboard.press("Enter");
    assert(await s3.page.evaluate(()=>window.deleteResult)===false,"Enter nie potwierdza trwałego usunięcia");
    assert(await s3.page.evaluate(async()=>{for(const it of window.__app.S.items)await it.handle.getFile();return window.__app.S.items.length===2;}),"oba pliki pozostają dostępne po anulowaniu");
    assert(!s3.errors.length, "brak błędów konsoli (bezpieczeństwo): "+s3.errors.join(" | "));
    await s3.page.close();
    console.log("E2E: wszystko zaliczone");
  } finally { await browser.close(); }
})().catch(e => { console.error(e.message || e); process.exit(1); });
