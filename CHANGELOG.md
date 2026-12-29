# Changelog

## 5.20.0 — approved public release / zatwierdzona do wydania — 2026-12-28
- Original code MIT; combined distribution GPL-3.0-only; complete license scope and upstream notices in UI and source package.
- Rebuilt DjVu 0.5.4 worker using the verified GPL-2.0-or-later source and readable adapter. Rebuilt Foliate/zip.js/fflate from pinned sources (zip.js 2.7.57). Verified PDF.js 6.3.289 and Tesseract.js 7.0.0 against registry artifacts; recorded source maps, decoder source references and OCR asset hashes.
- Production/test builds separated; no test-only automatic confirmation or internal application API in production. Hash-based CSP for inline scripts; explicit PDF scripting opt-out, no-referrer.
- Allowlisted dialog subtitle formatting; CSV formula/CR hardening; consistency checks also for empty files.
- Corrected hidden detail panel 1px overflow at 2880×1800. No classification rule, engine version, IndexedDB scheme or UI redesign.
- PL/EN docs, dependency audits, reproducible vendor build and CI/Pages templates. Synthetic real-format tests and English/Polish OCR; physical disks and actual CDN remain manual checks. Owner approved the repository and GitHub Release on 2026-12-28. Release assets depend on successful CI; Pages remains blocked pending a separate decision.

## 5.19.0
Baseline supplied by the owner; modular source and existing local tests.
