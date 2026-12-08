// Real local HTTP transport, no Chrome process or user profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { newOwnedPage } from './owned-chrome.mjs';

const browserPath='/devtools/browser/11111111-2222-3333-4444-555555555555';
async function fixture(t,mode) {
  const calls=[];
  const server=createServer((req,res)=>{
    calls.push([req.method,req.url]);
    const endpoint='ws://127.0.0.1:'+server.address().port;
    if(req.url==='/json/version'){
      if(mode==='confirm-timeout')return;
      res.setHeader('content-type','application/json');
      return res.end(JSON.stringify({webSocketDebuggerUrl:endpoint+
        (mode==='identity-mismatch'?browserPath.replace('11111111','aaaaaaaa'):browserPath)}));
    }
    if(req.url==='/json/new?about:blank'&&req.method==='PUT'){
      if(mode==='create-timeout')return;
      if(mode==='http-error'){res.writeHead(500);return res.end();}
      res.setHeader('content-type','application/json');
      return res.end(JSON.stringify({type:'page',id:'ABC123',webSocketDebuggerUrl:endpoint+
        '/devtools/page/'+(mode==='page-mismatch'?'WRONG':'ABC123')}));
    }
    res.writeHead(404);res.end();
  });
  server.listen(0,'127.0.0.1');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  await once(server,'listening');
  return {identity:{port:server.address().port,browserPath},calls};
}

for(const [mode,phase,count] of [['confirm-timeout','confirm',1],['create-timeout','create',2]]){
  test(mode+': only the exact transport timeout is typed; never retry the PUT',async t=>{
    const f=await fixture(t,mode);
    await assert.rejects(newOwnedPage(f.identity),error=>
      error.code==='QA_OWNED_TARGET_TIMEOUT'&&error.phase===phase&&
      error.cause instanceof DOMException&&error.cause.name==='TimeoutError');
    assert.equal(f.calls.length,count);
    assert.deepEqual(f.calls[0],['GET','/json/version']);
    if(count===2)assert.deepEqual(f.calls[1],['PUT','/json/new?about:blank']);
  });
}
for(const mode of ['identity-mismatch','page-mismatch','http-error']){
  test(mode+': semantic and ownership errors are not transport timeouts',async t=>{
    const f=await fixture(t,mode);
    await assert.rejects(newOwnedPage(f.identity),error=>error.code!=='QA_OWNED_TARGET_TIMEOUT');
    assert.equal(f.calls.length,mode==='identity-mismatch'?1:2);
  });
}
test('exact browser and page identities still succeed',async t=>{
  const f=await fixture(t,'ok');
  assert.equal((await newOwnedPage(f.identity)).id,'ABC123');
  assert.deepEqual(f.calls,[['GET','/json/version'],['PUT','/json/new?about:blank']]);
});
