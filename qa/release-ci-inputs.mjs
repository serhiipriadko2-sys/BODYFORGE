// BF-704: reconstruct independently pinned rollback inputs. Local QA only.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {BoundaryError,verifyPinnedDistribution,verifyPublic} from './release-artifact-core.mjs';
import {MODEL_DIR,MODEL_FILENAME,readVerifiedModel} from './offline-pose-model.mjs';
import {MODEL_REQUIREMENT} from './offline-pose-pack.mjs';

export const BASELINE_REVISION='6dd8a5f347b47b27447e3a9a257e3e65528a57bb';
export const BASELINE_MANIFEST_SHA256='7f240fa6202857b492a5aa2e531c99c21c6504c1c3600b20b345c22d38a28b74';
export const BASELINE_MANIFEST_PATH='.bodyforge-qa/bf704-rehearsal/release-manifest.json';
export const FIXTURE_PATH='.bodyforge-qa/bf703-repro-20261127-r2/mobile/screenshots/bf-qa-mobile-forge.png';
export const FIXTURE_BYTES=195637;
export const FIXTURE_SHA256='c8afd6a636f47349acb985c24dac5ccce3149519faeb69861477c8f4ecc75b0e';
const RUNTIME='v24.18.1';
const LOCK_BLOB='2d0950c81470f058c5b8146d5c17c2412dae29dd';
const POLICY_BLOB='1c3ce6658648239b620535d7270c7bbd37524749';
const sha=b=>createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw new BoundaryError(code)};
const same=(a,b)=>process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b);
const exists=p=>{try{fs.lstatSync(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
function directory(p){
 const full=path.resolve(p),st=fs.lstatSync(full);
 need(st.isDirectory()&&!st.isSymbolicLink()&&same(fs.realpathSync.native(full),full),'CI_INPUT_DIRECTORY_BOUNDARY');
 return full;
}
function readExact(p,max=1048576){
 const full=path.resolve(p),st=fs.lstatSync(full,{bigint:true});
 const id=s=>[s.dev,s.ino,s.mode,s.nlink,s.size,s.mtimeNs,s.ctimeNs].join(':');
 need(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1n&&st.size>0n&&st.size<=BigInt(max)&&same(fs.realpathSync.native(full),full),'CI_INPUT_FILE_BOUNDARY');
 const fd=fs.openSync(full,fs.constants.O_RDONLY|(process.platform==='win32'?0:(fs.constants.O_NOFOLLOW??0)));
 try{
  need(id(fs.fstatSync(fd,{bigint:true}))===id(st),'CI_INPUT_FILE_CHANGED');
  const data=Buffer.alloc(Number(st.size));let n=0;
  while(n<data.length){const got=fs.readSync(fd,data,n,data.length-n,null);need(got>0,'CI_INPUT_FILE_CHANGED');n+=got;}
  need(fs.readSync(fd,Buffer.alloc(1),0,1,null)===0&&id(fs.fstatSync(fd,{bigint:true}))===id(st)&&id(fs.lstatSync(full,{bigint:true}))===id(st),'CI_INPUT_FILE_CHANGED');
  return data;
 }finally{fs.closeSync(fd);}
}
function parse(bytes){
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
 catch{throw new BoundaryError('CI_INPUT_JSON_INVALID');}
}
function fields(x,keys){return x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));}
function git(root,...args){return execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:10000}).trim();}
function baselineIdentity(root){
 need(git(root,'rev-parse','HEAD')===BASELINE_REVISION&&git(root,'status','--porcelain','--untracked-files=normal')===''&&
  git(root,'rev-parse','HEAD:package-lock.json')===LOCK_BLOB&&git(root,'rev-parse','HEAD:qa/public-artifact-allowlist.json')===POLICY_BLOB,
  'CI_BASELINE_SOURCE_DRIFT');
}
function writeNew(p,bytes){
 directory(path.dirname(p));
 fs.writeFileSync(p,bytes,{flag:'wx'});
 need(readExact(p,bytes.length).equals(bytes),'CI_INPUT_READBACK_FAILED');
}
function makeParent(root,relative){
 let p=root;
 for(const n of relative.split('/')){
  p=path.join(p,n);if(!exists(p))fs.mkdirSync(p);directory(p);
 }
}
export function encodeBaselineManifest(distribution,policy,dist){
 need(fields(distribution,['files','count','bytes','publicCount','generatedCount'])&&
  Number.isSafeInteger(distribution.publicCount)&&Number.isSafeInteger(distribution.generatedCount)&&
  distribution.publicCount===policy.files.length&&distribution.generatedCount>0&&distribution.count===distribution.publicCount+distribution.generatedCount,
  'CI_BASELINE_DISTRIBUTION_INVALID');
 const verified=verifyPinnedDistribution(dist,policy,distribution.files);
 need(distribution.count===verified.count&&distribution.bytes===verified.bytes,'CI_BASELINE_DISTRIBUTION_INVALID');
 const m={schemaVersion:1,scope:'local-baseline-rehearsal-not-deployment',...verified,sha256:sha(JSON.stringify(verified.files))};
 return Buffer.from(JSON.stringify(m,null,2)+'\n');
}
export function requireManifestPin(bytes,pin){
 need(Buffer.isBuffer(bytes)&&typeof pin==='string'&&/^[a-f0-9]{64}$/.test(pin)&&sha(bytes)===pin,'CI_BASELINE_MANIFEST_DRIFT');
 return bytes;
}
export function verifyBaseline(root,policy){
 root=directory(root);baselineIdentity(root);
 const raw=requireManifestPin(readExact(path.join(root,BASELINE_MANIFEST_PATH)),BASELINE_MANIFEST_SHA256);
 const m=parse(raw),verified=verifyPinnedDistribution(path.join(root,'dist'),policy,m.files);
 need(m.count===verified.count&&m.bytes===verified.bytes&&m.sha256===sha(JSON.stringify(verified.files)),'CI_BASELINE_MANIFEST_INVALID');
 baselineIdentity(root);
 return {status:'BF704_BASELINE_BYTES_VERIFIED_NOT_ROLLBACK_APPROVAL',revision:BASELINE_REVISION,manifestSha256:BASELINE_MANIFEST_SHA256,count:verified.count,bytes:verified.bytes,fieldDevice:'not-run',rollbackEligible:false};
}
export function prepareBaseline(root,policy){
 root=directory(root);baselineIdentity(root);
 need(process.version===RUNTIME,'CI_BASELINE_RUNTIME_DRIFT');
 need(!exists(path.join(root,'dist'))&&!exists(path.join(root,'.bodyforge-qa/bf704-rehearsal')),'CI_BASELINE_OUTPUT_EXISTS');
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^BODYFORGE_QA_/i.test(k)));
 const result=parse(execFileSync(process.execPath,['qa/release-artifact-boundary.mjs','--build'],{cwd:root,env,stdio:['ignore','pipe','pipe'],maxBuffer:1048576,timeout:240000}));
 need(fields(result,['status','public','distribution','limitations'])&&result.status==='TESTED_LOCAL_ARTIFACT_BOUNDARY','CI_BASELINE_BUILD_INVALID');
 need(JSON.stringify(result.public)===JSON.stringify(verifyPublic(path.join(root,'public'),policy)),'CI_BASELINE_PUBLIC_DRIFT');
 const bytes=requireManifestPin(encodeBaselineManifest(result.distribution,policy,path.join(root,'dist')),BASELINE_MANIFEST_SHA256);
 baselineIdentity(root);
 git(root,'check-ignore','--quiet',BASELINE_MANIFEST_PATH);
 makeParent(root,'.bodyforge-qa/bf704-rehearsal');
 writeNew(path.join(root,BASELINE_MANIFEST_PATH),bytes);
 return verifyBaseline(root,policy);
}
export function validateFixture(bytes){
 need(Buffer.isBuffer(bytes)&&bytes.length===FIXTURE_BYTES&&sha(bytes)===FIXTURE_SHA256,'CI_TRAINING_FIXTURE_DRIFT');
 return bytes;
}
async function fixtureInputs(root){
 root=directory(root);
 const image=validateFixture(readExact(path.join(root,FIXTURE_PATH)));
 const model=await readVerifiedModel(path.join(root,MODEL_DIR));
 return {image,model,proof:{status:'BF704_FIXTURE_BYTES_VERIFIED_LOCAL_ONLY',files:[
  {path:FIXTURE_PATH,bytes:image.length,sha256:sha(image)},
  {path:MODEL_DIR+'/'+MODEL_FILENAME,bytes:model.length,sha256:MODEL_REQUIREMENT.sha256}
 ],count:2,bytes:image.length+model.length,distributionApproval:false}};
}
const receiptPath='fixture-input-receipt.json';
const packPaths=[FIXTURE_PATH,MODEL_DIR+'/'+MODEL_FILENAME,receiptPath].sort();
function assertPackTree(root){
 const files=[];
 const visit=(dir,prefix='')=>{
  directory(dir);
  for(const name of fs.readdirSync(dir).sort()){
   const relative=prefix+name,full=path.join(dir,name);
   need(packPaths.includes(relative)||packPaths.some(p=>p.startsWith(relative+'/')),'CI_FIXTURE_UNEXPECTED_ENTRY');
   const st=fs.lstatSync(full);
   if(st.isDirectory()&&!st.isSymbolicLink())visit(full,relative+'/');
   else{need(packPaths.includes(relative)&&st.isFile()&&!st.isSymbolicLink()&&st.nlink===1,'CI_FIXTURE_FILE_BOUNDARY');files.push(relative);}
  }
 };
 visit(root);need(JSON.stringify(files.sort())===JSON.stringify(packPaths),'CI_FIXTURE_INCOMPLETE_PACK');
}
export async function verifyFixture(root){
 root=directory(root);assertPackTree(root);
 const {proof}=await fixtureInputs(root);
 const raw=Buffer.from(JSON.stringify(proof,null,2)+'\n');
 need(readExact(path.join(root,receiptPath)).equals(raw),'CI_FIXTURE_RECEIPT_DRIFT');
 assertPackTree(root);
 return {...proof,receiptBytes:raw.length,receiptSha256:sha(raw)};
}
export async function prepareFixture(source,target){
 source=directory(source);target=path.resolve(target);directory(path.dirname(target));
 need(!exists(target),'CI_FIXTURE_OUTPUT_EXISTS');
 const rel=path.relative(source,target);
 need(rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel),'CI_FIXTURE_OUTPUT_OVERLAP');
 const {image,model,proof}=await fixtureInputs(source);
 fs.mkdirSync(target);directory(target);
 makeParent(target,path.posix.dirname(FIXTURE_PATH));
 makeParent(target,MODEL_DIR);
 writeNew(path.join(target,FIXTURE_PATH),image);
 writeNew(path.join(target,MODEL_DIR,MODEL_FILENAME),model);
 need(JSON.stringify((await fixtureInputs(source)).proof)===JSON.stringify(proof),'CI_FIXTURE_SOURCE_DRIFT');
 writeNew(path.join(target,receiptPath),Buffer.from(JSON.stringify(proof,null,2)+'\n'));
 return verifyFixture(target);
}
const invoked=process.argv[1]&&same(process.argv[1],fileURLToPath(import.meta.url));
if(invoked){
 try{
  const args=process.argv.slice(2);
  // A new candidate can have a different inventory; the historical one is
  // read only after verifying its clean revision and pinned policy blob.
  let policy;
  if(args.length===2&&['--prepare-baseline','--verify-baseline'].includes(args[0])){
    const baseline=directory(args[1]);
    baselineIdentity(baseline);
    policy=parse(readExact(path.join(baseline,'qa/public-artifact-allowlist.json')));
  }
  let result;
  if(args.length===2&&args[0]==='--prepare-baseline')result=prepareBaseline(args[1],policy);
  else if(args.length===2&&args[0]==='--verify-baseline')result=verifyBaseline(args[1],policy);
  else if(args.length===2&&args[0]==='--verify-fixture')result=await verifyFixture(args[1]);
  else if(args.length===3&&args[0]==='--prepare-fixture')result=await prepareFixture(args[1],args[2]);
  else throw new BoundaryError('CI_INPUT_USAGE');
  console.log(JSON.stringify(result,null,2));
 }catch(e){console.error('BODYFORGE_CI_INPUT_FAIL',e instanceof BoundaryError?e.code:'IO_OR_BUILD_ERROR');process.exitCode=12;}
}
