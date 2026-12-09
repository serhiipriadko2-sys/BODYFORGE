// BF-704: live fourth probe. The enclosing gate supplies its independently
// pinned artifact verification callback (e.g. prepareFullRollbackPins).
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {loadCutoverRollbackBaseline} from './cutover-rollback-baseline.mjs';
import {verifyV3CutoverOutput,validateV3Pins,V3_PROBE_SOURCE_PINS as sourcePins} from './release-v3-evidence.mjs';
import {requirePreviewOrigin} from './owned-chrome.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw Error(code)};
const canonical=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
function verifySource(){
 for(const [rel,pin] of Object.entries(sourcePins)){
  const file=path.join(root,rel),s=fs.lstatSync(file);
  need(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size>0&&s.size<=1048576&&canonical(fs.realpathSync.native(file))===canonical(file),'V3_SOURCE_BOUNDARY');
  const bytes=fs.readFileSync(file),text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  need(sha(text.replaceAll('\r\n','\n'))===pin,'V3_PROBE_SOURCE_DRIFT');
 }
}
function baselineCheck(baselineRoot,pins){
 const b=loadCutoverRollbackBaseline(baselineRoot);
 need(b.commit===pins.baselineCommit&&b.manifestSha256===pins.baselineManifestSha256&&
 b.indexSha256===pins.oldIndexSha256&&b.sha256===pins.oldEntrySha256,'V3_BASELINE_DRIFT');
}
async function previewCheck(origin,pins){
 await requirePreviewOrigin(origin,pins.modernEntrySha256);
 const r=await fetch(origin+'/',{redirect:'error',signal:AbortSignal.timeout(10000)});
 need(r.status===200&&sha(Buffer.from(await r.arrayBuffer()))===pins.modernIndexSha256,'V3_PREVIEW_DRIFT');
}
async function execute(origin,baselineRoot,pins){
 // No inherited BODYFORGE_QA flags, credentials or application VITE settings.
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|USERPROFILE|LOCALAPPDATA|APPDATA|HOME|HOMEDRIVE|HOMEPATH|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|SYSTEMDRIVE|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|CHROME_PATH)$/i.test(k)));
 Object.assign(env,{BODYFORGE_QA_ORIGIN:origin,BODYFORGE_QA_CUTOVER_BASELINE_ROOT:baselineRoot,
 BODYFORGE_QA_EXPECT_INDEX_SHA256:pins.modernIndexSha256,BODYFORGE_QA_EXPECT_ENTRY_SHA256:pins.modernEntrySha256});
 const child=spawn(process.execPath,['qa/legacy-cutover-e2e.mjs'],{cwd:root,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 const out=[],err=[];let total=0,overflow=false,timedOut=false;
 function receive(list,b){total+=b.length;if(total<=1048576)list.push(b);else overflow=true}
 child.stdout.on('data',b=>receive(out,b));child.stderr.on('data',b=>receive(err,b));
 // Timeout is failure, never inferred cleanup. No retries or process-tree kill.
 const timer=setTimeout(()=>{timedOut=true;child.kill()},240000);timer.unref();
 let result;
 try{result=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}))})}
 finally{clearTimeout(timer)}
 need(!timedOut&&!overflow&&!result.signal&&result.code===0,'V3_CHILD_FAILED_OR_CLEANUP_UNVERIFIED');
 return {stdout:Buffer.concat(out),stderr:Buffer.concat(err),exit:result.code};
}
export async function runV3CutoverGate({baselineRoot,prepare}){
 need(canonical(process.cwd())===canonical(root)&&canonical(fs.realpathSync.native(root))===canonical(root),'V3_WRONG_WORKTREE');
 need(typeof baselineRoot==='string'&&path.isAbsolute(baselineRoot)&&canonical(baselineRoot)!==canonical(root),'V3_BASELINE_PATH');
 need(typeof prepare==='function','V3_ARTIFACT_VERIFIER_REQUIRED');
 verifySource();
 // The same independently supplied stage and distribution pins must be
 // reverified by the caller before and after the live browser invocation.
 const before=await prepare();
 validateV3Pins(before?.pins);
 const proof=structuredClone(before),pins=proof.pins;
 baselineCheck(baselineRoot,pins);
 let server,receipt,output;
 try{
  const {preview}=await import('vite');
  server=await preview({root,configFile:false,publicDir:false,logLevel:'silent',preview:{host:'127.0.0.1',port:0,strictPort:true,open:false}});
  const addr=server.httpServer.address();need(addr&&typeof addr!=='string'&&addr.address==='127.0.0.1','V3_PREVIEW_BOUNDARY');
  const origin='http://127.0.0.1:'+addr.port;
  await previewCheck(origin,pins);
  output=await execute(origin,baselineRoot,pins);
  receipt=verifyV3CutoverOutput({...output,pins});
  await previewCheck(origin,pins);
 }finally{if(server)await server.close()}
 verifySource();
 baselineCheck(baselineRoot,pins);
 need(isDeepStrictEqual(await prepare(),proof),'V3_ARTIFACT_DRIFT');
 return {receipt:{...receipt,probeSourcePins:{...sourcePins},artifactPrecheck:true,artifactPostcheck:true,previewClosed:true},
  stdout:output.stdout,stderr:output.stderr};
}
