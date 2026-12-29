# Sortownik

[Polski](README.md) · [Privacy](docs/PRIVACY.md) · [Contributing](CONTRIBUTING.md)

Sortownik is a desktop-browser tool for organizing local document collections, especially music and musicology libraries. It runs without a server or account. The application UI is currently Polish.

> **5.20.0 — approved for public release.** Release assets will be published after CI passes. GitHub Pages remains disabled. **Original code: [MIT](LICENSE-MIT). Combined distribution: [GPLv3](LICENSE).** See [license scope](LICENSE_SCOPE.md), [notices](THIRD_PARTY_NOTICES.md) and [corresponding source](vendor-source/README.md).

## Features
- Document classification, previews, manual adjustments and suggested filenames.
- Multiple source folders, including different disks; independent byte-identical duplicate detection and possible same-publication groups.
- Category-based copy/move with collision avoidance, operation journal, CSV reporting and journal-based undo.
- Reversible Sortownik trash and keeper suggestions based on source priority, names or dates.
- Optional Polish/English OCR and bibliographic lookup.

Analysed formats include PDF, DjVu, EPUB, MOBI, AZW/AZW3, FB2, CBZ, DOCX, ODT, RTF, TXT and HTML. Some uncommon formats are recognized only by extension. Classification is heuristic; review suggestions.

## Usage
1. Use a current desktop Chrome or Edge with File System Access API support.
2. Download the HTML from [Releases](https://github.com/powidlawegierkowe-hue/Sortownik/releases), or build it yourself and open `dist/sortownik.html`.
3. Start with disposable file copies; select source folders and a destination. Choose **Kopiuj** (Copy).
4. Review the classification, duplicates and operation plan before confirming.

Keep independent backups. Undo does not cover every operation; permanent delete and quick move are outside the standard undo journal. Clearing browser data also clears recovery history.

## Privacy
Documents are processed locally. Online lookup and OCR are off by default. Enabling or manually requesting lookup can disclose bibliographic identifiers, inferred titles and author surnames to external providers. OCR downloads integrity-checked resources. See [Privacy](docs/PRIVACY.md). For sensitive libraries, prefer the downloaded HTML in a dedicated browser profile. GitHub Pages deployment is pending.

## Development
Node.js 22+; CI uses Node.js 24.
```sh
npm run verify
npm ci --ignore-scripts
npm run vendor:check
npx --no-install playwright install chromium
npm run ocr:test:prepare
OCR_FIXTURES_DIR=.ocr-test npm run test:browser
```
The build and unit tests need no npm dependency installation. Browser tests use synthetic files and OPFS directories. Set OCR_FIXTURES_DIR to run actual OCR on checked registry assets (Bash syntax above; PowerShell: $env:OCR_FIXTURES_DIR=".ocr-test"). Without it OCR integration is skipped. The test-only output is in `dist-test/` and must never be published.

Source: `src/js/app/` (UI modules combined in lexical order), `src/js/` (engine, parsers, names, OCR, calibration), `src/vendor/` (bundled libraries), `vendor-source/` (corresponding source, wrappers, notices and pinned upstream links), `src/css/` and HTML template. `tools/`, `test/`, `.github/` contain build, verification and deployment. Keep generated HTML out of source changes; increment engine version only for changes to analysis results. See [Contributing](CONTRIBUTING.md).
