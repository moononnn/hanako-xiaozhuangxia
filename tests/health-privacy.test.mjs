import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import register from '../routes/api.js';
test('健康接口丢弃旧采样文字、坐标和data属性，只留有界状态字段',async()=>{
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'island-health-'));
 try{
  const routes=new Map();register({get:(p,f)=>routes.set('GET '+p,f),post:(p,f)=>routes.set('POST '+p,f),options(){}},{dataDir});
  const input={at:1,items:[{x:'PRIVATE_SAMPLE',r:[1,2,3,4],ds:'private-data'}],diagnostics:[{at:2,level:'info',message:'loaded',extra:'PRIVATE_SAMPLE'}]};
  await routes.get('POST /api/dom')({req:{header:()=>undefined,text:async()=>JSON.stringify(input)}});
  const result=await routes.get('GET /api/dom')({json:value=>value});
  assert.equal(result.count,1);assert.deepEqual(Object.keys(result.dumps[0].payload).sort(),['at','diagnostics']);assert.equal(JSON.stringify(result).includes('PRIVATE_SAMPLE'),false);assert.equal(JSON.stringify(result).includes('private-data'),false);assert.equal(result.dumps[0].payload.diagnostics[0].message,'loaded');
 }finally{fs.rmSync(dataDir,{recursive:true,force:true});}
});
