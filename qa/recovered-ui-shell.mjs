// QA-only bridge. The caller enables it for a single owned browser gate.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml',
  '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp',
  '.ico':'image/x-icon','.woff2':'font/woff2','.woff':'font/woff',
  '.wasm':'application/wasm','.glb':'model/gltf-binary'};
const sha=b=>createHash('sha256').update(b).digest('hex');
export function recoveredUiShell(dist,files,enabled){
  const root=fs.realpathSync.native(dist),assets=new Map(),folded=new Set();
  for(const row of files){
    if(typeof row.path!=='string'||!row.path||path.isAbsolute(row.path)||row.path.includes('\\')||
      row.path.split('/').some(x=>!x||x==='.'||x==='..')||/[?#%]/.test(row.path)||
      !Number.isSafeInteger(row.bytes)||row.bytes<1||!/^[a-f0-9]{64}$/.test(row.sha256)||
      folded.has(row.path.toLowerCase()))throw Error('invalid compiled recovery inventory');
    folded.add(row.path.toLowerCase());assets.set('/'+row.path,Object.freeze({...row}));
  }
  if(!assets.has('/index.html')||![...assets.keys()].some(x=>/^\/assets\/index-[\w-]+\.js$/.test(x)))
    throw Error('compiled recovery entry missing');
  function middleware(req,res,next){
    if(!enabled()||!['GET','HEAD'].includes(req.method))return next();
    const raw=req.url;
    if(typeof raw!=='string'||!raw.startsWith('/')||raw.includes('\\'))return next();
    const clean=raw.split('?')[0];
    if(clean.split('/').some(x=>x==='.'||x==='..')||clean.includes('%'))return next();
    if((clean==='/'||clean==='/index.html')&&(req.headers['sec-fetch-dest']!=='document'||raw!==clean))return next();
    const key=clean==='/'?'/index.html':clean,item=assets.get(key);
    if(!item)return next();
    try{
      const f=path.join(root,item.path),stat=fs.lstatSync(f);
      if(!stat.isFile()||stat.nlink!==1||fs.realpathSync.native(f)!==f||stat.size!==item.bytes)throw Error('artifact type or size');
      const b=fs.readFileSync(f);if(sha(b)!==item.sha256)throw Error('artifact digest');
      res.setHeader('content-type',mime[path.extname(item.path)]||'application/octet-stream');
      res.setHeader('cache-control','no-store');res.setHeader('content-length',b.length);
      res.end(req.method==='HEAD'?undefined:b);
    }catch{res.statusCode=409;res.end('Compiled recovery artifact changed')}
  }
  return {name:'bodyforge-pinned-recovered-ui-shell',configureServer(server){server.middlewares.use(middleware)}};
}
