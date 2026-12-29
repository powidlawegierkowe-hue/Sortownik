import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const packageInfo = JSON.parse(read('package.json'));
test('production build: deterministic, versioned, no automation hooks, verified CSP', () => {
  const d = mkdtempSync(join(tmpdir(), 'sortownik-build-'));
  try {
    const a = join(d, 'a.html'), b = join(d, 'b.html');
    for (const f of [a, b]) execFileSync(process.execPath, [new URL('tools/build.mjs',root).pathname, '--out='+f], {stdio:'pipe'});
    const h = readFileSync(a,'utf8');
    assert.equal(h,readFileSync(b,'utf8'));
    assert.ok(h.includes('v'+packageInfo.version.replace(/\.0$/,'')));
    assert.doesNotMatch(h,/window\.__autoConfirm|window\.__app\s*=|TEST-ONLY-BEGIN/);
    const csp = h.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
    const script = csp.match(/script-src ([^;]+)/)[1];
    assert.ok(!script.includes("'unsafe-inline'"));
    assert.ok(!script.includes("'unsafe-eval'"));
    for (const m of h.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
      if (/\btype\s*=\s*["'](?:text\/plain|application\/json)["']/i.test(m[0].slice(0,m[0].indexOf('>')))) continue;
      assert.ok(script.includes("'sha256-"+createHash('sha256').update(m[1].replace(/\r\n?/g,"\n")).digest('base64')+"'"));
      new vm.Script(m[1]);
    }
    assert.ok(h.includes('GPL-2.0-or-later'));
    assert.match(h,/Copyright \(c\) 2026 powidlawegierkowe-hue/);
  } finally { rmSync(d,{recursive:true,force:true}); }
});
test('test hooks only in explicit test build', () => {
  const d=mkdtempSync(join(tmpdir(),'sortownik-test-'));
  try {
    const file=join(d,'test.html');
    execFileSync(process.execPath,[new URL('tools/build.mjs',root).pathname,'--test','--out='+file],{stdio:'pipe'});
    const h=readFileSync(file,'utf8');
    assert.match(h,/window\.__autoConfirm/);
    assert.match(h,/window\.__app\s*=/);
  } finally { rmSync(d,{recursive:true,force:true}); }
});
const ctx=vm.createContext({console, Blob, Uint8Array, Uint32Array, DOMException, setTimeout, clearTimeout});
for(const f of ['04-duplicates.js','12-fileops.js']) vm.runInContext(read('src/js/app/'+f),ctx);
vm.runInContext('const stemExt = splitExt;',ctx);
const api=vm.runInContext('({sameContent,endsPrint,copyVerified,resolveName,csvCell})',ctx);
const blob = v => new Blob([v]);
function mockDir(initial={}, corrupt=false) {
  const files=new Map(Object.entries(initial).map(([k,v])=>[k,blob(v)]));
  return { files, async getFileHandle(n,{create=false}={}) {
    if(!files.has(n)) { if(!create) throw new DOMException('missing','NotFoundError'); files.set(n,blob('')); }
    return { async getFile(){return files.get(n);}, async createWritable(){
      const chunks=[]; return new WritableStream({write(c){chunks.push(c)},close(){let b=new Blob(chunks); if(corrupt)b=blob('wrong bytes');files.set(n,b);}});
    }};
  },async removeEntry(n){ files.delete(n); }};
}
test('byte equality rejects non-sampled difference and checks tail byte', async()=>{
  const a=new Uint8Array(1024*1024),b=a.slice();b[200000]=1;
  assert.equal(await api.endsPrint(blob(a)),await api.endsPrint(blob(b)));
  assert.equal(await api.sameContent(blob(a),blob(b)),false);
  assert.equal(await api.sameContent(blob('abcdefg'),blob('abcdefh')),false);
  assert.equal(await api.sameContent(blob('abcdefg'),blob('abcdefg')),true);
  assert.equal(await api.sameContent(blob(''),blob('')),true);
});
test('copyVerified preserves pre-existing file and verifies renamed output',async()=>{
  const dir=mockDir({'a.txt':'existing'});
  const c=await api.copyVerified(blob('source'),dir,'a.txt',{full:true});
  assert.equal(c.name,'a (2).txt');
  assert.equal(await dir.files.get('a.txt').text(),'existing');
  assert.equal(await dir.files.get(c.name).text(),'source');
});
test('copyVerified rejects corrupt output; removes candidate, preserves original',async()=>{
  const dir=mockDir({'a.txt':'existing'},true);
  await assert.rejects(api.copyVerified(blob('source'),dir,'a.txt',{full:true}));
  assert.deepEqual([...dir.files.keys()],['a.txt']);
  assert.equal(await dir.files.get('a.txt').text(),'existing');
});
test('name resolution skips only byte-identical destination',async()=>{
  const dir=mockDir({'a.txt':'same'});
  assert.equal((await api.resolveName(dir,{name:'a.txt'},blob('same'))).skip,true);
  assert.equal((await api.resolveName(dir,{name:'a.txt'},blob('diff'))).name,'a (2).txt');
});
test('CSV prevents formula interpretation even after whitespace and quotes CR',()=>{
  for (const v of ['=1+1','  =1+1','\tcmd','+1','-1','@x','\uFEFF=x']) assert.ok(api.csvCell(v).startsWith("'"));
  assert.equal(api.csvCell('a\rb'),'"a\rb"');
  assert.equal(api.csvCell('x;"y"'),'"x;""y"""');
});
test('distribution gate remains fail-closed until publication requirements are recorded',()=>{
  const g=JSON.parse(read('release-status.json'));
  assert.ok(Array.isArray(g.requirements) && g.requirements.length >= 5);
  assert.ok(g.requirements.every(r=>typeof r.id==='string' && typeof r.verified==='boolean' && typeof r.evidence==='string'));
});
