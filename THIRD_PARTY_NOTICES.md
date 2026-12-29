# Third-party notices / Licencje bibliotek

Original Sortownik code: MIT ([LICENSE-MIT](LICENSE-MIT)). Complete integrated product: GPL-3.0-only ([LICENSE](LICENSE)). Third-party components retain their own respective licenses and copyrights. See [license scope](LICENSE_SCOPE.md) and [corresponding-source instructions](vendor-source/README.md). / Kod własny MIT, kompletna dystrybucja GPLv3, licencje składowych bez zmian.

| Component | Version | License | Notice / local source |
|---|---|---|---|
| PDF.js legacy | 6.3.289 | Apache-2.0 | [pdfjs](vendor-source/pdfjs/) |
| OpenJPEG and Mozilla wrapper | pinned C source/wrapper | BSD-2-Clause | LICENSE_OPENJPEG, LICENSE_PDFJS_OPENJPEG |
| JBIG2/PDFium and Mozilla wrapper | pinned C++ source/wrapper | BSD-3-Clause, Apache-2.0 | LICENSE_JBIG2, LICENSE_PDFJS_JBIG2 |
| qcms JS glue (qcms WASM not embedded) | pinned wrapper | MIT, Apache-2.0 | LICENSE_QCMS, LICENSE_PDFJS_QCMS, source map |
| core-js | 3.50.0 | MIT | [license](vendor-source/licenses/core-js.txt), PDF source maps |
| Brotli JS | exact source blob | MIT | [license](vendor-source/licenses/brotli.txt), PDF source map |
| Foliate | 1.0.1 | MIT | [foliate](vendor-source/foliate/) |
| zip.js / JZlib-zlib-derived inflate | 2.7.57 | BSD-3-Clause and retained notices | [zip](vendor-source/zip/) |
| fflate | 0.8.3 | MIT | [fflate](vendor-source/fflate/) |
| DjVu.js library | 0.5.4 | GPL-2.0-or-later | [upstream licensing and sources](vendor-source/djvu/) |
| Tesseract.js | 7.0.0 | Apache-2.0 | [tesseract](vendor-source/tesseract/) |
| Webpack generated runtime | 5.109.2 / 5.98.0 | MIT | [license](vendor-source/licenses/webpack-5.109.2.txt), source maps |
| esbuild generated helpers | 0.27.0 | MIT | [license](vendor-source/licenses/esbuild.txt) |
| regenerator-runtime | 0.13.11 | MIT | [license](vendor-source/licenses/regenerator.txt), source map |
| Tesseract.js-core and language models PL/EN (downloaded only, not bundled) | 7.0.0 / 1.0.0 | Apache-2.0 (core, upstream models); MIT package metadata (PL/EN) | [core license](vendor-source/licenses/tesseract-core.txt), pinned SHA-384 and source URLs |

Development only: esbuild MIT, Playwright / Playwright Core Apache-2.0, optional fsevents MIT; see package-lock.json. No tool runtime is embedded in the final HTML.

Full license texts and source links are also available via the existing Licencje dialog. All upstream notices are retained in the corresponding source or the license directory. PDF.js worker adaptation and e-book and DjVu worker rebuild are documented in vendor-source/README.md. No claim is made that every decoder has been built from C/Rust or that an npm audit certifies all vendored or native code.

The Apache Software Foundation documents Apache-2.0 compatibility with GPLv3 (not GPLv2-only): https://apache.org/licenses/GPL-compatibility.html. GPLv3 corresponding source requirements: https://www.gnu.org/licenses/gpl-3.0.html#section6.
