// Synthetic data only. No documents from real users. Chromium over loopback.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const file=path.resolve(process.argv[2]||'dist-test/sortownik.html');
(async()=>{
  const {zipSync,strToU8}=await import('../../vendor-source/fflate/browser.js');
  const dj=await esbuild.build({stdin:{contents:`import IWImageWriter from './vendor-source/djvu/library/src/iw44/IWImageWriter.js';
  globalThis.makeFixture=()=>{const width=64,height=64,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){let k=(y*width+x)*4;data[k]=data[k+1]=data[k+2]=x<32?32:240;data[k+3]=255;}
  return new IWImageWriter(60,0,1).createOnePageDocument({width,height,data}).buffer;};`,resolveDir:process.cwd()},bundle:true,format:'iife',platform:'browser',write:false,alias:{'pngjs/browser':path.resolve('vendor-source/wrappers/png-stub.js')}});
  global.self=global;eval(dj.outputFiles[0].text);
  const zipped=o=>Array.from(zipSync(Object.fromEntries(Object.entries(o).map(([k,v])=>[k,strToU8(v)]))));
  const epub=zipped({
    'mimetype':'application/epub+zip',
    'META-INF/container.xml':'<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'book.opf':'<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:synthetic</dc:identifier><dc:title>Sortownik Test EPUB</dc:title><dc:language>en</dc:language><dc:creator>Test Author</dc:creator><meta property="dcterms:modified">2026-12-28T00:00:00Z</meta></metadata><manifest><item id="c" href="chapter.xhtml" media-type="application/xhtml+xml"/><item id="n" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest><spine><itemref idref="c"/></spine></package>',
    'chapter.xhtml':'<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Test</title></head><body><p>Synthetic Sortownik EPUB text.</p></body></html>',
    'nav.xhtml':'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Navigation</title></head><body><nav epub:type="toc"><ol><li><a href="chapter.xhtml">Test</a></li></ol></nav></body></html>'
  });
  const docx=zipped({'word/document.xml':'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Synthetic Sortownik DOCX text.</w:t></w:r></w:p></w:body></w:document>'});
  const browser=await chromium.launch(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{});
  try {
    const page=await browser.newPage();
    const errors=[], external=[];
    page.on('pageerror', e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await page.addInitScript(()=>{window.__autoConfirm=false;});
    const ocrRoot=process.env.OCR_FIXTURES_DIR;
    const ocrFiles={
      'tesseract.js@7.0.0/dist/worker.min.js':'tess/package/dist/worker.min.js',
      'tesseract.js-core@7.0.0/tesseract-core-simd-lstm.wasm.js':'core/package/tesseract-core-simd-lstm.wasm.js',
      'tesseract.js-core@7.0.0/tesseract-core-lstm.wasm.js':'core/package/tesseract-core-lstm.wasm.js',
      '@tesseract.js-data/pol@1.0.0/4.0.0_best_int/pol.traineddata.gz':'pol/package/4.0.0_best_int/pol.traineddata.gz',
      '@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz':'eng/package/4.0.0_best_int/eng.traineddata.gz'
    };
    await page.route('**/*',r=>{
      const u=r.request().url();
      if(u.startsWith('http://localhost:5999/'))return r.fulfill({path:file,contentType:'text/html; charset=utf-8'});
      if(ocrRoot&&u.startsWith('https://cdn.jsdelivr.net/npm/')){
        const f=ocrFiles[u.slice('https://cdn.jsdelivr.net/npm/'.length)];
        if(f)return r.fulfill({path:path.join(ocrRoot,f),headers:{'access-control-allow-origin':'*'},contentType:'application/octet-stream'});
      }
      external.push(u);return r.abort();
    });
    await page.goto('http://localhost:5999/');
    await page.waitForFunction(()=>window.__booted);
    await page.keyboard.press('Escape');
    const result=await page.evaluate(async({epub,docx,djvu})=>{
      const r=await window.__app.selfTest(true);
      const files=[
        [epub,'test.epub','Synthetic Sortownik EPUB text'],
        [docx,'test.docx','Synthetic Sortownik DOCX text']
      ];
      for(const [bytes,name,expected] of files){
        const f=new File([new Uint8Array(bytes)],name);
        const info=await Formats.read(f,name);
        const text=info.parts.flatMap(p=>p.blocks.map(b=>b.t)).join(' ');
        if(!text.includes(expected))throw new Error(name+': '+text);
        info.close();r.push([true,name,text]);
      }
      const f=new File([new Uint8Array(djvu)],'test.djvu');
      const info=await Formats.read(f,f.name);
      const image=await info.djvu.image(1,64,true);
      if(info.pages!==1||image.w!==64||image.h!==64||image.data.length!==64*64*4||image.data[0]===image.data[(63)*4])throw new Error('DjVu page decode incorrect');
      await info.close();r.push([true,'DjVu real page render','64×64 RGBA']);
      return r;
    },{epub,docx,djvu:Array.from(new Uint8Array(makeFixture()))});
    for(const [ok,n,v] of result){console.log(ok?'PASS':'FAIL',n,v);assert.ok(ok,n+': '+v);}
    if(ocrRoot){
      const o=await page.evaluate(async()=>{
        const cv=document.createElement('canvas');cv.width=900;cv.height=150;
        const c=cv.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,900,150);c.fillStyle='#000';c.font='48px sans-serif';c.fillText('SORTOWNIK TEST 123',35,95);
        const r=await Ocr.recognize(cv,{lang:'eng',psm:7});
        c.fillStyle='#fff';c.fillRect(0,0,900,150);c.fillStyle='#000';c.fillText('MUZYKA I DŹWIĘK',35,95);
        const pl=await Ocr.recognize(cv,{lang:'pol',psm:7});await Ocr.stop();return {en:r.text,pl:pl.text};
      });
      assert.match(o.en,/SORTOWNIK\s+TEST\s+123/i);assert.match(o.pl,/MUZYKA\s+I\s+DŹWIĘK/i);
      console.log('PASS OCR EN/PL pinned resources, local CDN simulation:',o.en.trim(),'/',o.pl.trim());
    }else console.log('SKIP OCR: set OCR_FIXTURES_DIR');
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
