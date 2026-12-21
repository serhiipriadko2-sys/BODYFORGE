import http from 'node:http';

const root='http://127.0.0.1:4173';
const previewHost='4173-preview.e2b.app';
function requestWithHost(path,host){
  return new Promise((resolve,reject)=>{
    const request=http.get({hostname:'127.0.0.1',port:4173,path,
      headers:{Host:host,Origin:`https://${host}`}},response=>{
      const chunks=[];
      response.on('data',chunk=>chunks.push(chunk));
      response.on('end',()=>resolve({status:response.statusCode,
        body:Buffer.concat(chunks).toString('utf8')}));
    });
    request.on('error',reject);
  });
}
(async()=>{
  const capturedAt=new Date().toISOString();
  const home=await fetch(root+'/');
  const html=await home.text();
  const entryPath=html.match(/src="([^"]+\.js)"/)?.[1]??null;
  const entry=entryPath?await fetch(new URL(entryPath,root)):null;
  const entryText=entry?await entry.text():'';
  const proxyHome=await requestWithHost('/',previewHost);
  const proxyEntry=entryPath?await requestWithHost(entryPath,previewHost):null;
  const rejectedHost=await requestWithHost('/', 'preview.invalid');
  const paths={};
  for(const p of ['/_bodyforge/review/reference-body-relief31.glb','/.bodyforge-qa/avatar/review','/.git/HEAD']){
    const r=await fetch(root+p); paths[p]={status:r.status,cacheControl:r.headers.get('cache-control')};
  }
  const result={capturedAt,origin:root,rootStatus:home.status,rootMount:html.includes('id="root"'),entryPath,entryStatus:entry?.status??null,entryBytes:new TextEncoder().encode(entryText).length,previewHost,previewHostRootStatus:proxyHome.status,previewHostEntryStatus:proxyEntry?.status??null,rejectedHostStatus:rejectedHost.status,paths};
  console.log(JSON.stringify(result,null,2));
  if(home.status!==200||!result.rootMount||entry?.status!==200||result.entryBytes!==183626||proxyHome.status!==200||proxyEntry?.status!==200||rejectedHost.status!==403||paths['/_bodyforge/review/reference-body-relief31.glb'].status!==404||paths['/.bodyforge-qa/avatar/review'].status!==403||paths['/.git/HEAD'].status!==403)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1)});
