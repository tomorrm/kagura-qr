import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const source=await readFile(new URL('../src/decode-worker.js',import.meta.url),'utf8');

async function runDecode({wasmResults=[],wasmError=false,legacy='fallback'}) {
  const messages=[];
  const imports=[];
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
        self.jsQR=()=>({data:legacy});
      } else throw new Error('Unexpected dependency: '+path);
    }
  };
  runInNewContext(source,sandbox);
  await self.onmessage({data:{
    id:7,rgba:new Uint8ClampedArray(4).buffer,width:1,height:1,regions:[],multi:false
  }});
  return {messages,imports};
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
