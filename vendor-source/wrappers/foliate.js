// Sortownik adapter; MIT original code. Rebuilt 2026-12-28.
import {configure,ZipReader,BlobReader,TextWriter,BlobWriter} from '../zip/lib/zip-no-worker-inflate.js';
export {EPUB} from '../foliate/epub.js';
export {MOBI,isMOBI} from '../foliate/mobi.js';
export {makeFB2} from '../foliate/fb2.js';
export {unzlibSync} from '../fflate/browser.js';
configure({useWebWorkers:false});
export async function zipLoader(file){
  const reader=new ZipReader(new BlobReader(file)), entries=await reader.getEntries();
  const map=new Map(entries.map(e=>[e.filename,e]));
  const load=f=>(name,...args)=>map.has(name)?f(map.get(name),...args):null;
  return {entries,loadText:load(e=>e.getData(new TextWriter())),
    loadBlob:load((e,type)=>e.getData(new BlobWriter(type))),
    getSize:name=>map.get(name)?.uncompressedSize??0,getComment:async()=>null,close:()=>reader.close()};
}
