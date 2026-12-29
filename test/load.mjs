// Wczytuje moduły z src/js do jednego kontekstu vm (jak kolejne <script> w przeglądarce).
import { readFileSync } from "node:fs";
import vm from "node:vm";
const ROOT = new URL("../src/js/", import.meta.url);
export function load(...names) {
  const ctx = vm.createContext({ TextDecoder, TextEncoder, DOMException, URL, console, setTimeout, clearTimeout, Intl, structuredClone, performance, self: {} });
  for (const n of names) vm.runInContext(readFileSync(new URL(n + ".js", ROOT), "utf8"), ctx, { filename: n + ".js" });
  return vm.runInContext(`({ ${names.map(n => ({ textfix: "TextFix", calibration: "Calibration", formats: "Formats", naming: "Naming", engine: "Engine", ocr: "Ocr" })[n]).join(", ")} })`, ctx);
}
