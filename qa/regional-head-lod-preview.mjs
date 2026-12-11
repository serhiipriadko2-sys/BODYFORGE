// Isolated loopback review of the locally generated V44 index-only candidate.
// Does not activate the experimental scan in the game or publish source assets.
import {createServer} from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {pins,readPin,sha,generate} from './regional-head-lod.mjs';

export async function createHeadReview(source,{port=5260}={}){
  const {data,receipt,dir}=await generate(source);
  const local=new Map();
  function add(url,bytes,type){assert(!local.has(url));local.set(url,{bytes:Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes),type});}
  const assets=[
    ['/v43-eye-caps.json','eyes','application/json'],
    ['/v43-eye-textures.rgba','eyeTextures','application/octet-stream'],
    ['/v42-head-body.bin','body','application/octet-stream'],
    ['/v41b-neck.json','bridge','application/json'],
    ['/v41b-pigment.bin','pigment','application/octet-stream'],
    ['/v40-head.glb','head','model/gltf-binary'],
    ['/v40-rig.bin','rig','application/octet-stream'],
  ];
  for(const [route,key,type] of assets)add(route,readPin(source,pins[key]),type);
  add('/v44-lod.u16',data,'application/octet-stream');
  let script=readPin(source,pins.preview).toString('utf8');
  function replace(a,b){assert.equal(script.split(a).length,2,'Preview source anchor drift');script=script.replace(a,b);}
  replace("    let active='base',saved=[];",[
    "    // V44 changes only the index buffer. V41b bridge and V43 eye IDs",
    "    // still reference the complete original geometry/attributes.",
    "    const fullIndex=g.index;",
    "    const lodBytes=await readPinned('/v44-lod.u16',"+receipt.indexBytes+",'"+receipt.indexSha256+"');",
    "    const lodArray=new Uint16Array(lodBytes);",
    "    assert(lodArray.length==="+receipt.optimizedTriangles*3+"&&lodArray.every(i=>i<count),'V44 indices');",
    "    const lodIndex=new THREE.BufferAttribute(lodArray,1);",
    "    let active='base',saved=[];",
  ].join('\n'));
  replace("const ui={version:'eyes',view:'body',orbit:0,levels:emptyZoneLevels(),pose:{...pose0},build:'solid'};",
    "const ui={version:'eyes',view:'body',orbit:0,levels:emptyZoneLevels(),pose:{...pose0},build:'solid',lod:true};");
  replace("      renderer.render(scene,camera);\n      assert(gl.getError()===gl.NO_ERROR,'preview render');",[
    "      const reduced=ui.version==='eyes'&&ui.lod;",
    "      const nextIndex=reduced?lodIndex:fullIndex;",
    "      if(g.index!==nextIndex)g.setIndex(nextIndex);",
    "      renderer.render(scene,camera);",
    "      assert(gl.getError()===gl.NO_ERROR,'preview render');",
    "      el('lod').setAttribute('aria-pressed',String(ui.lod));",
    "      el('lod').classList.toggle('active',reduced);",
    "      el('lod').textContent=ui.lod?'V44 LOD: on':'V44 LOD: off';",
    "      document.documentElement.dataset.headLod=JSON.stringify({enabled:reduced,headVisible:head.visible,headTriangles:g.index.count/3,sceneTriangles:renderer.info.render.triangles,vertices:g.attributes.position.count,fullTriangles:fullIndex.count/3,optimizedTriangles:lodIndex.count/3});",
  ].join('\n'));
  replace("    el('orbit').oninput=()=>",[
    "    el('lod').onclick=()=>{ui.lod=!ui.lod;render();};",
    "    el('orbit').oninput=()=>"
  ].join('\n'));
  // Keep the original localized UI and attribution in the immutable input.
  let html=readPin(source,pins.html).toString('utf8');
  function replaceHtml(a,b){assert.equal(html.split(a).length,2,'Preview HTML anchor drift');html=html.replace(a,b);}
  replaceHtml('<h1>BODYFORGE / V43</h1>','<h1>BODYFORGE / V44 LOD</h1>');
  replaceHtml('<button id="full"', '<button id="lod" class="active" aria-pressed="true" disabled>V44 LOD: on</button><button id="full"');
  replaceHtml('/v43-review.js','/v44-review.js');
  replaceHtml('<span id="status"', '<small>Local diagnostic, not game integration. Scan: Body scan by Artec 3D (archive CC BY 3.0; page CC BY 4.0; distribution review pending).</small><span id="status"');
  add('/v44-review',html,'text/html; charset=utf-8');
  add('/v44-review.js',script,'text/javascript; charset=utf-8');
  fs.writeFileSync(path.join(dir,'preview.mjs'),script,{flag:'wx'});
  fs.writeFileSync(path.join(dir,'PREVIEW.html'),html,{flag:'wx'});
  const generated={index:receipt.indexSha256,script:sha(Buffer.from(script)),html:sha(Buffer.from(html))};
  const guard={
    name:'bodyforge-v44-local-review',
    enforce:'pre',
    apply:'serve',
    configureServer(server){
      server.middlewares.use((req,res,next)=>{
        const route=(req.url??'').split('?')[0],asset=local.get(route);
        if(!asset)return next();
        res.setHeader('Cache-Control','no-store');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Cross-Origin-Resource-Policy','same-origin');
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
        const host=req.headers.host??'',actual=server.httpServer?.address();
        if(req.url!==route||req.method!=='GET'||!actual||typeof actual==='string'||
          !['127.0.0.1','::ffff:127.0.0.1','::1'].includes(req.socket.remoteAddress)||
          !['127.0.0.1:'+actual.port,'localhost:'+actual.port].includes(host)||
          req.headers.forwarded||req.headers['x-forwarded-for']||req.headers['x-forwarded-host']||
          (req.headers.origin&&req.headers.origin!=='http://'+host)||
          ['cross-site','same-site'].includes(String(req.headers['sec-fetch-site']))){
          res.statusCode=403;res.end('Forbidden');return;
        }
        res.setHeader('Content-Type',asset.type);res.setHeader('Content-Length',String(asset.bytes.length));res.end(asset.bytes);
      });
    }
  };
  const root=process.cwd();
  const server=await createServer({root,configFile:path.join(root,'vite.config.ts'),mode:'regional',plugins:[guard],
    logLevel:'silent',server:{host:'127.0.0.1',port,strictPort:true,cors:false,hmr:false}});
  try{
    await server.listen();
    const actual=server.httpServer.address();assert(actual&&typeof actual!=='string'&&actual.address==='127.0.0.1');
    const origin='http://127.0.0.1:'+actual.port;
    const manifest={origin,generated,paths:[...local.keys()],scope:'loopback local review'};
    fs.writeFileSync(path.join(dir,'preview-receipt.json'),JSON.stringify(manifest,null,2),{flag:'wx'});
    console.log('BF_HEAD_REVIEW_READY',JSON.stringify({url:origin+'/v44-review',dir,generated}));
    return {server,origin,dir,receipt,generated};
  }catch(error){await server.close();throw error;}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  assert(process.argv.length===4&&process.argv[2]==='--source-root','Usage: node qa/regional-head-lod-preview.mjs --source-root <local .bodyforge-qa>');
  const {server}=await createHeadReview(process.argv[3]);
  for(const sig of ['SIGINT','SIGTERM'])process.once(sig,async()=>{await server.close();process.exit(0)});
}
