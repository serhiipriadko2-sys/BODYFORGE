// Separate local-only build and exact-byte HTTP surface. Never serves the
// ordinary app, source files, service workers or private QA receipts.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {verifyPublic} from './release-artifact-boundary.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const PILOT_HTML='qa/transactional-pilot.html',CUTOVER_HTML='qa/legacy-cutover.html';
const safeGenerated=(name,html)=>name===html||/^assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.(?:js|css)$/.test(name);
const knownType={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary','.hdr':'application/octet-stream',
  '.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8'};
const sort=(a,b)=>a.path<b.path?-1:a.path>b.path?1:0;
const canonical=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
function exactPath(rootDir,relative){
  const filename=path.join(rootDir,...relative.split('/'));
  if(canonical(fs.realpathSync.native(filename))!==canonical(filename))throw Error('Noncanonical artifact path');
  const st=fs.lstatSync(filename);
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size<=0||st.size>64*1024*1024)
    throw Error('Unexpected artifact file');
  return filename;
}
function checkedEntries(directory,expected){
  const byName=new Map(),folded=new Set(),dirs=new Set();
  for(const entry of expected){
    if(folded.has(entry.path.toLowerCase()))throw Error('Duplicate artifact name');
    folded.add(entry.path.toLowerCase());byName.set(entry.path,entry);
    const parent=path.posix.dirname(entry.path);
    if(parent!=='.')dirs.add(parent);
  }
  const found=new Set();
  const walk=(relative='')=>{
    const dir=path.join(directory,...relative.split('/'));
    const stat=fs.lstatSync(dir);
    if(!stat.isDirectory()||stat.isSymbolicLink()||canonical(fs.realpathSync.native(dir))!==canonical(dir))throw Error('Unexpected artifact directory');
    for(const n of fs.readdirSync(dir)){
      const name=relative?relative+'/'+n:n;
      if(dirs.has(name)){walk(name);continue}
      const item=byName.get(name);
      if(!item)throw Error('Unexpected artifact entry');
      const bytes=fs.readFileSync(exactPath(directory,name));
      if(bytes.length!==item.bytes||sha(bytes)!==item.sha256)throw Error('Artifact content mismatch');
      found.add(name);
    }
  };
  walk();
  if(found.size!==expected.length)throw Error('Missing artifact entries');
}
const builtArtifacts=new WeakSet();
export const buildTransactionalPilot=()=>buildCandidate('pilot');
export const buildLegacyCutover=()=>buildCandidate('cutover');
async function buildCandidate(kind){
  const htmlPath=kind==='cutover'?CUTOVER_HTML:PILOT_HTML;
  const route=kind==='cutover'?'/cutover':'/pilot';
  const qaRoot=path.join(root,'.bodyforge-qa');
  if(!fs.existsSync(qaRoot))fs.mkdirSync(qaRoot);
  if(fs.lstatSync(qaRoot).isSymbolicLink()||canonical(fs.realpathSync.native(qaRoot))!==canonical(qaRoot))throw Error('Unexpected QA root');
  const outDir=fs.mkdtempSync(path.join(qaRoot,'compiled-'+kind+'-'));
  const publicDir=path.join(root,'public');
  const policy=JSON.parse(fs.readFileSync(path.join(root,'qa/public-artifact-allowlist.json'),'utf8'));
  const before=verifyPublic(publicDir,policy);
  if(Object.keys(process.env).some(n=>/^VITE_|^BF_PILOT_UNUSED_ENV_/i.test(n)))throw Error('Unexpected public build environment');
  const {build}=await import('vite');
  const react=(await import('@vitejs/plugin-react')).default;
  const result=await build({root,configFile:false,envDir:false,envPrefix:'BF_PILOT_UNUSED_ENV_',
    publicDir,define:kind==='cutover'?{__BODYFORGE_CUTOVER_BUILD__:'true'}:{__BODYFORGE_PILOT_BUILD__:'true'},plugins:[react()],logLevel:'warn',clearScreen:false,
    build:{outDir,emptyOutDir:false,copyPublicDir:false,sourcemap:false,rolldownOptions:{input:path.join(root,htmlPath)}}});
  const bundles=Array.isArray(result)?result:[result];
  const files=[];
  for(const bundle of bundles){
    if(!Array.isArray(bundle.output))throw Error('Unexpected pilot build output');
    for(const item of bundle.output){
      const name=item.fileName;
      if(!safeGenerated(name,htmlPath))throw Error('Unexpected generated artifact path');
      const bytes=item.type==='chunk'?Buffer.from(item.code,'utf8'):Buffer.from(item.source);
      if(!bytes.length)throw Error('Empty generated artifact');
      files.push({path:name,bytes:bytes.length,sha256:sha(bytes)});
    }
  }
  if(files.filter(f=>f.path===htmlPath).length!==1)throw Error('Pilot shell missing');
  // Do not package the ordinary manifest, whose start_url points to '/'.
  for(const item of before.files){
    if(item.path==='manifest.webmanifest')continue;
    const source=exactPath(publicDir,item.path);
    const bytes=fs.readFileSync(source);
    if(bytes.length!==item.bytes||sha(bytes)!==item.sha256)throw Error('Public input changed');
    const destination=path.join(outDir,...item.path.split('/'));
    fs.mkdirSync(path.dirname(destination),{recursive:true});
    fs.writeFileSync(destination,bytes,{flag:'wx'});
    files.push({...item});
  }
  if(JSON.stringify(before)!==JSON.stringify(verifyPublic(publicDir,policy)))throw Error('Public tree changed');
  files.sort(sort);
  const bytes=files.reduce((n,f)=>n+f.bytes,0);
  if(files.length>512||bytes>256*1024*1024)throw Error('Artifact limit');
  checkedEntries(outDir,files);
  const html=fs.readFileSync(path.join(outDir,htmlPath),'utf8');
  if(!html.includes('BODYFORGE')||html.includes('rel="manifest"')||html.includes('/src/main.tsx'))throw Error('Unexpected pilot shell');
  const entry=html.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/);
  if(!entry||!files.some(f=>'/'+f.path===entry[1]))throw Error('Pilot entry missing');
  const artifact=Object.freeze({directory:outDir,files:Object.freeze(files.map(f=>Object.freeze(f))),bytes,
    sha256:sha(JSON.stringify(files)),entry:entry[1],htmlPath,route});
  builtArtifacts.add(artifact);
  return artifact;
}
export async function serveTransactionalPilot(artifact,port=0){
  if(!builtArtifacts.has(artifact)||!Number.isInteger(port)||port<0||port>65535)throw Error('Unverified artifact or port');
  checkedEntries(artifact.directory,artifact.files);
  const manifest=new Map(artifact.files.filter(f=>f.path!==artifact.htmlPath).map(f=>['/'+f.path,f]));
  const html=artifact.files.find(f=>f.path===artifact.htmlPath);
  const server=http.createServer((req,res)=>{
    const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
      // BF-603: the pinned pose runtime is same-origin; only the model is remote.
      'Content-Security-Policy':"frame-ancestors 'none'; base-uri 'none'; object-src 'none'; connect-src 'self' https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
      'Referrer-Policy':'no-referrer'};
    const bound=server.address();
    if(!bound||typeof bound==='string'||req.headers.host!=='127.0.0.1:'+bound.port){
      res.writeHead(421,headers);res.end('Wrong origin');return;
    }
    const item=req.url===artifact.route?html:manifest.get(req.url);
    if(!item||!['GET','HEAD'].includes(req.method)){
      res.writeHead(404,headers);res.end('Not found');return;
    }
    try{
      const data=fs.readFileSync(exactPath(artifact.directory,item.path));
      if(data.length!==item.bytes||sha(data)!==item.sha256)throw Error('Artifact drift');
      res.writeHead(200,{...headers,'Content-Type':knownType[path.extname(item.path)]||'application/octet-stream','Content-Length':data.length});
      res.end(req.method==='HEAD'?undefined:data);
    }catch{res.writeHead(503,headers);res.end('Artifact verification failed')}
  });
  server.requestTimeout=10000;
  server.headersTimeout=5000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve()})});
  const bound=server.address();
  if(!bound||typeof bound==='string'||bound.address!=='127.0.0.1')throw Error('Pilot binding mismatch');
  return {origin:'http://127.0.0.1:'+bound.port,url:'http://127.0.0.1:'+bound.port+artifact.route,
    close:()=>new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections()})};
}
if(process.argv[1]&&canonical(process.argv[1])===canonical(fileURLToPath(import.meta.url))){
  try{
    if(process.argv.length!==3||process.argv[2]!=='--build-only')throw Error('Usage: node qa/transactional-pilot-build.mjs --build-only');
    const artifact=await buildTransactionalPilot();
    console.log('BODYFORGE_PILOT_BUILD_PASS',JSON.stringify({directory:artifact.directory,files:artifact.files.length,bytes:artifact.bytes,sha256:artifact.sha256,entry:artifact.entry}));
  }catch(error){console.error('BODYFORGE_PILOT_BUILD_FAIL',String(error));process.exitCode=1}
}
