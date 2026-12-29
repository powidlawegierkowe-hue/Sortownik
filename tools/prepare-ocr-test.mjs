// Download only the exact registry tarballs into a temporary test directory.
// npm tarball SHA-512 is checked against the provenance manifest; the app tests
// also verify the individual asset SHA-384 (including the SRI fetch).
import {readFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
const root=resolve(process.argv[2]||'.ocr-test');
mkdirSync(root,{recursive:true});
const records=JSON.parse(readFileSync('vendor-source/npm-artifacts.json','utf8'));
const ids={'tesseract.js@7.0.0':'tess','tesseract.js-core@7.0.0':'core','@tesseract.js-data/eng@1.0.0':'eng','@tesseract.js-data/pol@1.0.0':'pol'};
for(const [id,dest] of Object.entries(ids)){
  const a=records.find(r=>r.id===id);
  if(!a)throw new Error('No recorded integrity: '+id);
  execFileSync('npm',['pack','--ignore-scripts','--pack-destination',root,id],{stdio:'inherit'});
  const archive=join(root,a.filename);
  const digest='sha512-'+createHash('sha512').update(readFileSync(archive)).digest('base64');
  if(digest!==a.integrity)throw new Error('Integrity mismatch '+id);
  const dir=join(root,dest);mkdirSync(dir,{recursive:true});
  // npm-generated archives, already matched to reviewed SHA-512
  execFileSync('tar',['-xzf',archive,'-C',dir],{stdio:'inherit'});
}
console.log(root);
