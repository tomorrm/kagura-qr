/* Classic worker; qr pixels never leave the device. jsQR is bundled locally. */
'use strict';
let decoder;
let wasmReady;
async function readFrame(data,width,height,multi) {
  if(typeof WebAssembly!=='object')return null;
  if(!wasmReady){
    importScripts('../vendor/zxing-reader.js');
    wasmReady=self.ZXingWASM.prepareZXingModule({
      overrides:{locateFile:()=>new URL('../vendor/zxing_reader.wasm',self.location.href).href},
      fireImmediately:true
    });
  }
  await wasmReady;
  const results=await self.ZXingWASM.readBarcodes({data,width,height},{
    formats:['QRCode'],tryHarder:true,tryInvert:true,
    maxNumberOfSymbols:multi?16:1,textMode:'Plain'
  });
  return [...new Set(results.filter(result=>result.isValid&&
    typeof result.text==='string'&&result.text.length>0).map(result=>result.text))];
}
function readQR(pixels, width, height) {
  const code = decoder(pixels, width, height, {inversionAttempts:'attemptBoth'});
  return typeof code?.data === 'string' && code.data.length ? code.data : null;
}
function cropRGBA(pixels, fullWidth, region) {
  const {x,y,width,height}=region;
  const out=new Uint8ClampedArray(width*height*4);
  for(let row=0;row<height;row++) {
    const from=((y+row)*fullWidth+x)*4;
    out.set(pixels.subarray(from,from+width*4), row*width*4);
  }
  return out;
}
self.onmessage = async event => {
  const {id, rgba, width, height, regions=[], multi}=event.data || {};
  try {
    if(!Number.isSafeInteger(id) || !Number.isInteger(width) || !Number.isInteger(height) ||
        width<1 || height<1 || width*height>2600**2 ||
        !(rgba instanceof ArrayBuffer) || rgba.byteLength!==width*height*4 ||
        !Array.isArray(regions) || regions.length>12 ||
        (multi!==undefined&&typeof multi!=='boolean')) throw Error('Invalid worker input');
    for(const region of regions){
      const {x,y,width:w,height:h}=region || {};
      if(![x,y,w,h].every(Number.isInteger) || x<0 || y<0 || w<1 || h<1 || x+w>width || y+h>height)
        throw Error('Invalid region');
    }
    const data=new Uint8ClampedArray(rgba);
    const isMulti=multi??regions.length>0;
    const limit=isMulti?16:1;
    let matches=null;
    try {matches=await readFrame(data,width,height,isMulti);}
    catch {matches=null;}
    const found=new Set((matches??[]).slice(0,limit));
    if(found.size>=limit){self.postMessage({id,matches:[...found]});return;}
    // Single-code scans use at most one extra full-frame decode. For multi-code
    // scans, bound total legacy pixel work, including overlapping tiles.
    let remaining=Math.min(12_000_000,3*width*height);
    const addMatch=value=>{if(value&&found.size<limit)found.add(value);};
    try {
      if(!decoder) {
        importScripts('../vendor/jsQR.js');
        if(typeof self.jsQR !== 'function') throw Error('Local decoder unavailable');
        decoder=self.jsQR;
      }
      if(!found.size || !regions.length){
        remaining-=width*height;
        addMatch(readQR(data,width,height));
      }
      if(isMulti){
        for(const region of regions) {
          if(found.size>=limit)break;
          const {width:w,height:h}=region;
          if(w*h>remaining)continue;
          remaining-=w*h;
          addMatch(readQR(cropRGBA(data,width,region),w,h));
        }
      }
    }catch(error){
      // A secondary backend failure must not discard already decoded symbols.
      if(!found.size)throw error;
    }
    self.postMessage({id, matches:[...found]});
  } catch {
    self.postMessage({id, error:'Local QR decoder failed'});
  }
};
