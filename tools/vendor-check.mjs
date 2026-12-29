import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const names=['djvu-worker.js','foliate.js','pdfjs.js','pdfjs-worker.js','pdfjs-wasm.json','tesseract.js'];
const hash=f=>createHash('sha256').update(readFileSync(f)).digest('hex');
const before=names.map(n=>hash('src/vendor/'+n));
execFileSync(process.execPath,['tools/vendor-build.mjs'],{stdio:'inherit'});
for(let i=0;i<names.length;i++){
 if(hash('src/vendor/'+names[i])!==before[i])throw new Error('Vendor rebuild differs: '+names[i]);
}
const data=JSON.parse(readFileSync('vendor-source/djvu/source-hashes.json','utf8'));
for(const f of data.files)if(hash('vendor-source/djvu/'+f.path)!==f.sha256)throw new Error('DjVu source differs: '+f.path);
console.log('Verified reproducible embedded vendors:',names.length,'; DjVu source files:',data.files.length);
