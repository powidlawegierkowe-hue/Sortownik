#!/usr/bin/env node
// Skleja źródła z src/ w jeden plik dist/sortownik.html (bez zależności — wystarczy Node 18+).
//   node tools/build.mjs            → dist/sortownik.html
//   node tools/build.mjs --out=X    → wskazany plik
// Znaczniki w szablonie (cała zawartość bloku <script>/<style>):
//   /*@inline ścieżka*/   — treść pliku z src/
//   /*@app katalog*/      — pliki *.js z katalogu (kolejność alfabetyczna) w jednym IIFE z "use strict"
// Tokeny @VERSION@ w szablonie i kodzie są zastępowane numerem z package.json.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "src");
const arg = name => (process.argv.find(a => a.startsWith(`--${name}=`)) || "").split("=").slice(1).join("=");
const OUT = resolve(ROOT, arg("out") || "dist/sortownik.html");
const TEST = process.argv.includes("--test");
const VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version.replace(/\.0$/, "");

const read = rel => readFileSync(join(SRC, rel), "utf8");
function guard(text, rel) {
  // zawartość wstawiana do <script> nie może zamknąć bloku przedwcześnie
  if (/<\/script/i.test(text) || /<\/style/i.test(text)) throw new Error(`${rel}: zawiera „</script>” lub „</style>” — rozbij napis, np. "<\\/script>"`);
  return text;
}
function appBundle(dir) {
  const files = readdirSync(join(SRC, dir)).filter(f => f.endsWith(".js")).sort();
  if (!files.length) throw new Error(`${dir}: brak plików .js`);
  const body = files.map(f => guard(read(join(dir, f)), join(dir, f))).join("");
  return `(() => {\n"use strict";\n${body}})();\n`;
}

let html = read("sortownik.template.html");
html = html.replace(/\/\*@inline ([^*]+)\*\//g, (_, rel) => guard(read(rel.trim()), rel.trim()));
html = html.replace(/\/\*@app ([^*]+)\*\//g, (_, dir) => appBundle(dir.trim()));
html = html.split("@VERSION@").join(VERSION);
if (!TEST) html = html.replace(/\/\* TEST-ONLY-BEGIN \*\/[\s\S]*?\/\* TEST-ONLY-END \*\//g, "");
else html = html.replace(/\/\* TEST-ONLY-(?:BEGIN|END) \*\//g, "");
if (/TEST-ONLY-(?:BEGIN|END)/.test(html)) throw new Error("unmatched test-only marker");
// Hash all executable inline scripts; blob workers and WebAssembly retain their existing policy.
// HTML parsing normalizes CRLF to LF before CSP verification.
const hashes = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .filter(m => !/\btype\s*=\s*["'](?:text\/plain|application\/json)["']/i.test(m[0].slice(0, m[0].indexOf(">"))))
  .map(m => "'sha256-" + createHash("sha256").update(m[1].replace(/\r\n?/g, "\n")).digest("base64") + "'");
if (!hashes.length) throw new Error("missing inline script hashes");
html = html.replace("script-src 'unsafe-inline' blob:", "script-src " + hashes.join(" ") + " blob:");
if (!TEST && /window\.__autoConfirm|window\.__app\s*=/.test(html)) throw new Error("test hook escaped into production");
if (/\/\*@(inline|app) /.test(html)) throw new Error("pozostał nierozwinięty znacznik");

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, html, "utf8");
const sha = createHash("sha256").update(html).digest("hex").slice(0, 16);
console.log(`Sortownik ${VERSION} → ${OUT} (${(Buffer.byteLength(html) / 1048576).toFixed(2)} MB, sha256 ${sha}…)`);
