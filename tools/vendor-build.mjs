import {build} from 'esbuild';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=new URL('../',import.meta.url), src=p=>new URL('vendor-source/'+p,root), out=p=>new URL('src/vendor/'+p,root);
const jobs=[
 ['djvu-worker.js',{alias:{'pngjs/browser':resolve('vendor-source/wrappers/png-stub.js')},banner:{js:'/*! DjVu.js library GPL-2.0-or-later; Sortownik combined distribution GPL-3.0-only. Adapter modified 2026-12-28. See vendor-source/djvu/LICENSE.md and COPYING. */'}}],
 ['foliate.js',{globalName:'Vendor',banner:{js:'/*! Foliate 1.0.1 (MIT), zip.js 2.7.57 (BSD-3-Clause), fflate 0.8.3 (MIT). See vendor-source and THIRD_PARTY_NOTICES.md. */'}}]
];
for (const [name,opts] of jobs) await build({entryPoints:[src('wrappers/'+name).pathname],outfile:out(name).pathname,format:'iife',platform:'browser',bundle:true,minify:true,legalComments:'inline',...opts});
writeFileSync(out('pdfjs.js'),readFileSync(src('pdfjs/pdf.min.mjs')));
const worker=readFileSync(src('pdfjs/pdf.worker.min.mjs'),'utf8');
if((worker.match(/import\.meta\.url/g)||[]).length!==2||!worker.includes('export{WorkerMessageHandler};'))throw new Error('Unexpected upstream PDF worker');
writeFileSync(out('pdfjs-worker.js'),worker.replaceAll('import.meta.url','self.location.href').replace('export{WorkerMessageHandler};',''));
const tess=readFileSync(src('tesseract/tesseract.min.js'),'utf8');
if(!tess.includes('//# sourceMappingURL=tesseract.min.js.map'))throw new Error('Unexpected upstream Tesseract bundle');
writeFileSync(out('tesseract.js'),'/* Tesseract.js 7.0.0 © Tesseract.js contributors, Apache-2.0 — wątek, rdzeń i dane języków pobierane przy pierwszym włączeniu OCR */\n'+tess.replace(/\/\/# sourceMappingURL=tesseract\.min\.js\.map\s*$/,''));
writeFileSync(out('pdfjs-wasm.json'),JSON.stringify(Object.fromEntries(['openjpeg.wasm','jbig2.wasm'].map(n=>[n,readFileSync(src('pdfjs/'+n)).toString('base64')]))));
