#!/usr/bin/env node
// Szybka kontrola źródeł bez przeglądarki: składnia każdego modułu, poprawność JSON,
// brak kolizji nazw między plikami interfejsu (wspólny zakres IIFE) i składnia całego pakietu.
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const SRC = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "src");
const errors = [];
const parse = (code, name) => { try { new vm.Script(code, { filename: name }); } catch (e) { errors.push(`${name}: ${e.message}`); } };

for (const f of readdirSync(join(SRC, "js")).filter(f => f.endsWith(".js"))) parse(readFileSync(join(SRC, "js", f), "utf8"), "js/" + f);
const appDir = join(SRC, "js/app"), appFiles = readdirSync(appDir).filter(f => f.endsWith(".js")).sort();
const declared = new Map();
for (const f of appFiles) {
  const code = readFileSync(join(appDir, f), "utf8");
  parse(code, "js/app/" + f);
  // deklaracje najwyższego poziomu (bez wcięcia) — ta sama nazwa w dwóch plikach to błąd w pakiecie
  for (const m of code.matchAll(/^(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) {
    if (declared.has(m[1]) && declared.get(m[1]) !== f) errors.push(`js/app/${f}: „${m[1]}” jest już zadeklarowane w ${declared.get(m[1])}`);
    declared.set(m[1], f);
  }
}
parse(`(() => {"use strict";\n${appFiles.map(f => readFileSync(join(appDir, f), "utf8")).join("")}})();`, "js/app (pakiet)");
for (const f of readdirSync(join(SRC, "vendor")).filter(f => f.endsWith(".json"))) {
  try { JSON.parse(readFileSync(join(SRC, "vendor", f), "utf8")); } catch (e) { errors.push(`vendor/${f}: ${e.message}`); }
}
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log(`OK: ${appFiles.length} plików interfejsu, ${declared.size} deklaracji, moduły i JSON poprawne.`);
