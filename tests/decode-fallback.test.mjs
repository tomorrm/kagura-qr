import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const source=await readFile(new URL('../src/decode-worker.js',import.meta.url),'utf8');

async function runDecode({wasmResults=[],wasmError=false,legacy='fallback',legacyError=false,multi=false,regions=[],width=1,height=1}) {
  const messages=[];
  const imports=[];
  const legacyCalls=[];
  const self={postMessage: value=>messages.push(value)};
  const sandbox={
    self, WebAssembly:{}, Uint8ClampedArray, ArrayBuffer, Uint8Array, URL,
    importScripts: path=>{
      imports.push(path);
      if(path.endsWith('zxing-reader.js')){
        self.ZXingWASM={
          prepareZXingModule:async()=>{},
          readBarcodes:async()=>{
            if(wasmError)throw new Error('WASM backend unavailable');
            return wasmResults;
          }
        };
      } else if(path.endsWith('jsQR.js')) {
        self.jsQR=(pixels,w,h)=>{
          legacyCalls.push(w*h);
          if(legacyError)throw new Error('private legacy failure');
          const value=typeof legacy==='function'?legacy(pixels,w,h):legacy;
          return value?{data:value}:null;
        };
      } else throw new Error('Unexpected dependency: '+path);
    }
  };
  runInNewContext(source,sandbox);
  await self.onmessage({data:{
    id:7,rgba:new Uint8ClampedArray(width*height*4).buffer,width,height,regions,multi
  }});
  return {messages,imports,legacyCalls};
}

test('falls back to jsQR if WASM reader recognizes nothing', async()=>{
  const {messages,imports}=await runDecode({});
  assert.deepEqual(Array.from(messages[0].matches),['fallback']);
  assert.equal(imports.length,2);
});

test('falls back to jsQR if WASM reader throws', async()=>{
  const {messages,imports}=await runDecode({wasmError:true});
  assert.deepEqual(Array.from(messages[0].matches),['fallback']);
  assert.equal(imports.length,2);
});

test('does not need legacy reader when WASM recognizes code', async()=>{
  const {messages,imports}=await runDecode({wasmResults:[{isValid:true,text:'from-wasm'}]});
  assert.deepEqual(Array.from(messages[0].matches),['from-wasm']);
  assert.equal(imports.length,1);
});

test('partial multi-QR detection supplements unique results from legacy tiles',async()=>{
  const region={x:0,y:0,width:2,height:2};
  const {messages,legacyCalls}=await runDecode({wasmResults:[{isValid:true,text:'existing'}],
    multi:true,width:4,height:4,regions:[region,region],legacy:()=> 'recovered'});
  assert.deepEqual(Array.from(messages[0].matches),['existing','recovered']);
  assert.deepEqual(legacyCalls,[4,4]);
});

test('multi-QR preserves successful primary results if legacy backend fails',async()=>{
  const {messages}=await runDecode({wasmResults:[{isValid:true,text:'existing'}],multi:true,legacyError:true});
  assert.deepEqual(Array.from(messages[0].matches),['existing']);
});

test('both backends failing produces a generic error without private data',async()=>{
  const {messages}=await runDecode({wasmError:true,legacyError:true});
  assert.deepEqual({...messages[0]},{id:7,error:'Local QR decoder failed'});
});

test('single-code scans perform at most one full-frame legacy attempt',async()=>{
  const {messages,legacyCalls}=await runDecode({width:4,height:4,legacy:null,
    regions:[{x:0,y:0,width:2,height:2}],multi:false});
  assert.deepEqual(Array.from(messages[0].matches),[]);
  assert.deepEqual(legacyCalls,[16]);
});

test('multi-code legacy work is pixel-bounded and output is capped at sixteen',async()=>{
  const region={x:0,y:0,width:4,height:4};
  const {legacyCalls}=await runDecode({multi:true,width:4,height:4,
    regions:Array.from({length:12},()=>region),legacy:null});
  assert.ok(legacyCalls.reduce((sum,n)=>sum+n,0)<=48);
  const full=await runDecode({multi:true,wasmResults:Array.from({length:18},(_,i)=>({isValid:true,text:String(i)}))});
  assert.equal(full.messages[0].matches.length,16);
  assert.equal(full.legacyCalls.length,0);
});
