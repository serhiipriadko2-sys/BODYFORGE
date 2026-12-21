// Owned loopback QA only: actual compiled app/cutover bytes and a local-only
// shell manifest. Never serve a repository path, user profile or remote model.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {offlineManifestForFiles,renderOfflineWorker} from './offline-worker-build.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const canonical=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',
  webmanifest:'application/manifest+json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',hdr:'application/octet-stream',wasm:'application/wasm',
  glb:'model/gltf-binary',woff2:'font/woff2',md:'text/plain; charset=utf-8',txt:'text/plain; charset=utf-8'};
function exact(p){
  const s=fs.lstatSync(p);
  if(s.isSymbolicLink()||canonical(fs.realpathSync.native(p))!==canonical(p))throw Error('Noncanonical QA path');
  return s;
}
export async function serveOfflineCutover(artifact,previewProof,previewOrigin){
  const root=path.resolve(import.meta.dirname,'..'),dist=path.join(root,'dist'),rows=[];
  function walk(dir){
    if(!exact(dir).isDirectory())throw Error('Invalid distribution directory');
    for(const n of fs.readdirSync(dir)){
      const p=path.join(dir,n),s=exact(p);
      if(s.isDirectory())walk(p);
      else{
        if(!s.isFile()||s.nlink!==1||!s.size)throw Error('Invalid distribution file');
        const relative=path.relative(dist,p).split(path.sep).join('/');
        if(relative==='bodyforge-offline.js')continue;
        rows.push({path:relative,bytes:s.size,sha256:'0'.repeat(64)});
      }
    }
  }
  walk(dist);
  // Validate path/size policy BEFORE reading any distribution bytes.
  offlineManifestForFiles(rows,'shell');
  const files=new Map();
  function add(url,body,type){
    if(!type)throw Error('Unknown fixture content type');
    const before=files.get(url);
    if(before){if(before.type!==type||!before.body.equals(body))throw Error('Artifact path collision');return}
    files.set(url,{body,type});
  }
  for(const row of rows){
    const body=fs.readFileSync(path.join(dist,row.path));
    if(body.length!==row.bytes)throw Error('Distribution size drift');
    row.sha256=sha(body);add('/'+row.path,body,types[row.path.split('.').pop()]);
  }
  const main=files.get(previewProof.entry),html=files.get('/index.html');
  if(!main||sha(main.body)!==previewProof.sha256||!html)throw Error('Main entry mismatch');
  const response=await fetch(previewOrigin+'/',{redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok||!Buffer.from(await response.arrayBuffer()).equals(html.body))throw Error('Main HTML mismatch');
  const manifest=offlineManifestForFiles(rows,'shell');
  // Manifest uses only verified local app bytes: no pose runtime/model download.
  const worker=Buffer.from(await renderOfflineWorker(root,manifest),'utf8');
  add('/bodyforge-offline.js',worker,types.js);
  for(const row of artifact.files){
    const p=path.join(artifact.directory,...row.path.split('/')),s=exact(p);
    if(!s.isFile()||s.nlink!==1||s.size!==row.bytes)throw Error('Cutover file drift');
    const body=fs.readFileSync(p);
    if(sha(body)!==row.sha256)throw Error('Cutover hash drift');
    add(row.path===artifact.htmlPath?'/cutover':'/'+row.path,body,types[row.path.split('.').pop()]);
  }
  let online=true,workerRequests=0,offlineApplicationRequests=0;
  const server=http.createServer((req,res)=>{
    const address=server.address(),headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
    if(!address||typeof address==='string'||req.headers.host!=='127.0.0.1:'+address.port){
      res.writeHead(421,headers);res.end();return;
    }
    const route=req.url==='/'?'/index.html':req.url;
    if(route==='/bodyforge-offline.js')workerRequests++;
    if(!online){
      if(route!=='/bodyforge-offline.js')offlineApplicationRequests++;
      res.writeHead(503,headers);res.end('QA offline');return;
    }
    const item=files.get(route);
    if(!item||!['GET','HEAD'].includes(req.method)){res.writeHead(404,headers);res.end();return}
    res.writeHead(200,{...headers,'Content-Type':item.type,'Content-Length':item.body.length});
    res.end(req.method==='HEAD'?undefined:item.body);
  });
  server.requestTimeout=10000;server.headersTimeout=5000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',reject);resolve()})});
  const address=server.address(),origin='http://127.0.0.1:'+address.port;
  console.log('CUTOVER_OFFLINE_SHELL_ARTIFACT',JSON.stringify({entries:manifest.entries.length,
    bytes:manifest.entries.reduce((n,r)=>n+r.bytes,0),version:manifest.version,workerSha256:sha(worker),entry:previewProof.entry,entrySha256:previewProof.sha256}));
  return {origin,url:origin+'/cutover',manifest,online:value=>{online=value},
    workerRequests:()=>workerRequests,offlineApplicationRequests:()=>offlineApplicationRequests,
    close:()=>new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections()})};
}
