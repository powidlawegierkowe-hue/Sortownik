// Sortownik adapter, modified 2026-12-28. Combined work GPL-3.0-only.
import DjVuDocument from '../djvu/library/src/DjVuDocument.js';
const docs = new Map();
function scaled(page, width, color) {
  const img = page.getImageData(true), step = Math.max(1, Math.ceil(img.width / width));
  const w = Math.floor(img.width / step), h = Math.floor(img.height / step);
  const data = new Uint8ClampedArray(w*h*4);
  for (let y=0;y<h;y++) for(let x=0;x<w;x++){
    let r=0,g=0,b=0;
    for(let dy=0;dy<step;dy++) for(let dx=0;dx<step;dx++){
      const i=((y*step+dy)*img.width+x*step+dx)*4;
      r+=img.data[i];g+=img.data[i+1];b+=img.data[i+2];
    }
    const p=(y*w+x)*4, count=step*step;
    if(color){data[p]=r/count;data[p+1]=g/count;data[p+2]=b/count;}
    else data[p]=data[p+1]=data[p+2]=(.3*r+.59*g+.11*b)/count;
    data[p+3]=255;
  }
  return {w,h,data};
}
self.onmessage=async({data:f})=>{
  try {
    let r=null, transfer=[];
    if(f.op==='open'){
      const d=new DjVuDocument(f.buffer);docs.set(f.doc,d);
      let sizes=[];try{sizes=d.getPagesSizes().slice(0,2000).map(s=>({w:s.width,h:s.height}));}catch{}
      r={pages:d.getPagesQuantity(),sizes};
    }else if(f.op==='text'){
      const d=docs.get(f.doc);r={};
      for(const n of f.pages){const p=await d.getPage(n);r[n]={text:p.getText()||'',w:p.getWidth(),h:p.getHeight()};}
    }else if(f.op==='image'){
      const p=await docs.get(f.doc).getPage(f.page);r=scaled(p,f.width||850,!!f.color);transfer=[r.data.buffer];
    }else if(f.op==='close'){docs.delete(f.doc);r=true;}
    else throw new Error('Unknown operation');
    self.postMessage({id:f.id,ok:true,r},transfer);
  }catch(e){self.postMessage({id:f.id,ok:false,err:String(e&&(e.message||e.code||e))});}
};
