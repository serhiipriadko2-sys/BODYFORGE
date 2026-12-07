import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {recoveredUiShell} from './recovered-ui-shell.mjs';
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bf-recovered-shell-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const files={'index.html':'<html>compiled</html>','assets/index-test.js':'export const compiled=true'};
 const rows=Object.entries(files).map(([name,value])=>{
   const f=path.join(dir,name);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,value);
   return {path:name,bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex')};
 });
 return {dir,rows,files};
}
function request(plugin,url='/',dest='document',method='GET'){
 let middleware,body,passed=false;
 const headers={},res={statusCode:200,setHeader:(k,v)=>headers[k]=v,end:b=>body=b};
 plugin.configureServer({middlewares:{use:m=>middleware=m}});
 middleware({url,method,headers:{'sec-fetch-dest':dest}},res,()=>{passed=true});
 return {body:body?.toString(),status:res.statusCode,headers,passed};
}
test('only enabled exact browser navigation receives the pinned production shell',t=>{
 const {dir,rows,files}=fixture(t);let enabled=false;
 const plugin=recoveredUiShell(dir,rows,()=>enabled);
 assert.equal(request(plugin).passed,true);enabled=true;
 for(const [url,dest,method] of [['/',''],['/?other=1'],['/index.html',''],['/','document','POST'],
  ['/src/main.tsx'],['/assets/../index.html'],['/%69ndex.html']])
   assert.equal(request(plugin,url,dest,method).passed,true);
 assert.equal(request(plugin).body,files['index.html']);
 assert.equal(request(plugin).headers['content-type'],'text/html; charset=utf-8');
 assert.equal(request(plugin,'/assets/index-test.js','script').body,files['assets/index-test.js']);
 assert.equal(request(plugin,'/assets/index-test.js','script','HEAD').body,undefined);
 enabled=false;assert.equal(request(plugin).passed,true);
});
test('refuses malformed inventory and changed artifact bytes without dev fallback',t=>{
 const {dir,rows}=fixture(t);
 for(const bad of [{...rows[0],path:'../private'},{...rows[0],path:'INDEX.HTML'},
  {...rows[0],path:'assets\\escape'},{...rows[0],sha256:'bad'},{...rows[0],bytes:0}])
   assert.throws(()=>recoveredUiShell(dir,[...rows,bad],()=>true));
 const plugin=recoveredUiShell(dir,rows,()=>true);
 fs.writeFileSync(path.join(dir,'index.html'),'<html>modified</html>');
 const r=request(plugin);assert.equal(r.status,409);assert.equal(r.passed,false);
 fs.unlinkSync(path.join(dir,'assets/index-test.js'));
 assert.equal(request(plugin,'/assets/index-test.js','script').status,409);
});
