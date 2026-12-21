// Import-safe library: Vite config must never evaluate the artifact CLI.
// BF-701: exact public baseline and generated-build boundary.
// Standalone QA. No application import, network, deployment, or automatic policy update.
// This validates names and bytes; it does not certify licenses or secret-free contents.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const MAX_FILES=512, MAX_FILE_BYTES=64*1024*1024, MAX_TOTAL_BYTES=256*1024*1024;
const sha=value=>createHash('sha256').update(value).digest('hex');
const hex=/^[a-f0-9]{64}$/;
const rootPublic=new Set(['favicon.svg','manifest.webmanifest']);
const policyScope='public-byte-baseline-not-license-approval';
export class BoundaryError extends Error {
  constructor(code,relative){
    // Do not leak unexpected names (which may contain private information).
    super(code+(typeof relative==='string'?' entry-sha256='+sha(relative):''));
    this.name='BoundaryError';this.code=code;
  }
}
function requireThat(ok,code,name){if(!ok)throw new BoundaryError(code,name);}
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const fields=(x,keys)=>isObject(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const sort=(a,b)=>a<b?-1:a>b?1:0;
const samePath=(a,b)=>process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b);
function pathPresent(filename){
  try{fs.lstatSync(filename);return true;}
  catch(error){if(error?.code==='ENOENT')return false;throw error;}
}
function safeName(name){
  if(typeof name!=='string'||name.length===0||name.length>200)return false;
  const parts=name.split('/');
  return parts.length<=2&&parts.every(p=>/^[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*$/.test(p)&&
    !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p));
}
function publicName(name){
  if(!safeName(name))return false;
  if(rootPublic.has(name)||name==='third-party-notices.txt')return true;
  return /^assets\/[a-z0-9_-]+\.(?:png|jpg|hdr|glb)$/.test(name)||
    /^assets\/athlete-[a-z0-9_-]+-source\.md$/.test(name)||
    /^fonts\/(?:[a-z0-9_-]+\.woff2|(?:Manrope|Unbounded)-OFL\.txt|README\.md)$/.test(name)||
    /^icons\/bodyforge-[a-z0-9_-]+\.(?:png|svg)$/.test(name);
}
function generatedName(name){
  // BF-603: the pinned pose runtime is emitted into the build at this exact path.
  // Only two segments are allowed by safeName, and only these six names qualify.
  return safeName(name)&&(name==='index.html'||name==='bodyforge-offline.js'||
    /^assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.(?:js|css)$/.test(name)||
    /^mediapipe\/vision_wasm_(?:internal|module_internal|nosimd_internal)\.(?:js|wasm)$/.test(name));
}
function entriesMap(entries,allowed){
  requireThat(Array.isArray(entries)&&entries.length>0&&entries.length<=MAX_FILES,'MANIFEST_COUNT_INVALID');
  const map=new Map(),folded=new Set();let total=0;
  for(const item of entries){
    requireThat(fields(item,['path','bytes','sha256']),'MANIFEST_ENTRY_INVALID');
    const n=item.path;
    requireThat(allowed(n),'MANIFEST_PATH_FORBIDDEN',n);
    requireThat(Number.isSafeInteger(item.bytes)&&item.bytes>0&&item.bytes<=MAX_FILE_BYTES&&typeof item.sha256==='string'&&hex.test(item.sha256),'MANIFEST_BYTES_OR_HASH_INVALID',n);
    requireThat(!folded.has(n.toLowerCase()),'MANIFEST_DUPLICATE_OR_CASE_COLLISION',n);
    folded.add(n.toLowerCase());map.set(n,{path:n,bytes:item.bytes,sha256:item.sha256});
    total+=item.bytes;requireThat(total<=MAX_TOTAL_BYTES,'MANIFEST_SIZE_LIMIT');
  }
  return new Map([...map].sort(([a],[b])=>sort(a,b)));
}
export function validatePublicPolicy(policy){
  requireThat(fields(policy,['schemaVersion','scope','sourceInventorySha256','files'])&&policy.schemaVersion===1&&policy.scope===policyScope&&typeof policy.sourceInventorySha256==='string'&&hex.test(policy.sourceInventorySha256),'POLICY_INVALID');
  const expected=entriesMap(policy.files,publicName);
  for(const n of rootPublic)requireThat(expected.has(n),'PUBLIC_REQUIRED_ENTRY_MISSING',n);
  return expected;
}
function statKey(s){
  return [s.dev,s.ino,s.mode,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':');
}
function checkedStat(root,n,kind){
  const filename=n?path.join(root,...n.split('/')):root;
  const st=fs.lstatSync(filename,{bigint:true});
  requireThat(!st.isSymbolicLink(),'SYMLINK_OR_JUNCTION_FORBIDDEN',n);
  requireThat(kind==='directory'?st.isDirectory():st.isFile()&&st.nlink===1n,'UNEXPECTED_TYPE_OR_HARDLINK',n);
  requireThat(samePath(fs.realpathSync.native(filename),filename),'NONCANONICAL_PATH',n);
  return st;
}
function metadata(root,expected){
  checkedStat(root,'','directory');
  const dirs=new Set();
  for(const n of expected.keys()){
    const slash=n.lastIndexOf('/');
    if(slash!==-1)dirs.add(n.slice(0,slash));
  }
  const found=new Map(),seenDirs=new Set();
  const walk=(relative='')=>{
    const dir=relative?path.join(root,relative):root;
    for(const segment of fs.readdirSync(dir).sort(sort)){
      const n=relative?relative+'/'+segment:segment;
      requireThat(safeName(n),'FORBIDDEN_PATH',n);
      // Reject unexpected paths before stat/open or reading any file contents.
      requireThat(expected.has(n)||dirs.has(n),'UNEXPECTED_ENTRY',n);
      if(dirs.has(n)){
        checkedStat(root,n,'directory');seenDirs.add(n);walk(n);
      }else{
        const st=checkedStat(root,n,'file');
        requireThat(st.size===BigInt(expected.get(n).bytes),'SIZE_MISMATCH',n);
        found.set(n,statKey(st));
      }
    }
  };
  walk();
  for(const n of dirs)requireThat(seenDirs.has(n),'MISSING_DIRECTORY',n);
  for(const n of expected.keys())requireThat(found.has(n),'MISSING_FILE',n);
  return found;
}
function hashApprovedFile(root,item,identity,capture=false){
  const n=item.path,filename=path.join(root,...n.split('/'));
  requireThat(statKey(checkedStat(root,n,'file'))===identity,'FILE_CHANGED_BEFORE_OPEN',n);
  const flags=fs.constants.O_RDONLY|(process.platform==='win32'?0:(fs.constants.O_NOFOLLOW??0));
  const fd=fs.openSync(filename,flags);
  try{
    requireThat(statKey(fs.fstatSync(fd,{bigint:true}))===identity,'FILE_CHANGED_ON_OPEN',n);
    requireThat(statKey(checkedStat(root,n,'file'))===identity,'PATH_CHANGED_ON_OPEN',n);
    const digest=createHash('sha256'),buf=Buffer.allocUnsafe(128*1024);
    const collected=capture?Buffer.allocUnsafe(item.bytes):null;
    let remaining=item.bytes;
    while(remaining>0){
      const size=fs.readSync(fd,buf,0,Math.min(remaining,buf.length),null);
      requireThat(size>0,'TRUNCATED_READ',n);digest.update(buf.subarray(0,size));
      if(collected)buf.copy(collected,item.bytes-remaining,0,size);
      remaining-=size;
    }
    requireThat(fs.readSync(fd,buf,0,1,null)===0,'FILE_GREW_DURING_READ',n);
    requireThat(statKey(fs.fstatSync(fd,{bigint:true}))===identity,'FILE_CHANGED_DURING_READ',n);
    requireThat(digest.digest('hex')===item.sha256,'HASH_MISMATCH',n);
    return collected??undefined;
  }finally{fs.closeSync(fd);}
}
function verifyTree(directory,expected){
  const root=path.resolve(directory);
  const before=metadata(root,expected);
  // Complete the entire metadata check before hashing any approved bytes.
  for(const item of expected.values())hashApprovedFile(root,item,before.get(item.path));
  const after=metadata(root,expected);
  for(const [n,id] of before)requireThat(after.get(n)===id,'TREE_CHANGED_DURING_VERIFY',n);
  return {files:[...expected.values()],count:expected.size,bytes:[...expected.values()].reduce((s,x)=>s+x.bytes,0)};
}
export function verifyPublic(directory,policy){
  return verifyTree(directory,validatePublicPolicy(policy));
}
export function generatedEntries(result){
  const bundles=Array.isArray(result)?result:[result];
  requireThat(bundles.length>0&&bundles.every(b=>isObject(b)&&Array.isArray(b.output)),'BUILD_OUTPUT_INVALID');
  const entries=[];
  for(const bundle of bundles)for(const item of bundle.output){
    requireThat(isObject(item)&&generatedName(item.fileName),'GENERATED_PATH_FORBIDDEN',item?.fileName);
    const n=item.fileName;
    requireThat(n!=='bodyforge-offline.js'||item.type==='asset','BUILD_OUTPUT_TYPE_INVALID',n);
    let data;
    if(item.type==='chunk'&&typeof item.code==='string'&&n.endsWith('.js'))data=Buffer.from(item.code,'utf8');
    else if(item.type==='asset'&&(typeof item.source==='string'||item.source instanceof Uint8Array))data=Buffer.from(item.source);
    else throw new BoundaryError('BUILD_OUTPUT_TYPE_INVALID',n);
    entries.push({path:n,bytes:data.length,sha256:sha(data)});
  }
  const expected=entriesMap(entries,generatedName);
  requireThat(expected.has('index.html'),'BUILD_INDEX_MISSING');
  requireThat([...expected.keys()].filter(n=>/^assets\/index-[A-Za-z0-9_-]{8}\.js$/.test(n)).length===1,'BUILD_ENTRY_COUNT_INVALID');
  return [...expected.values()];
}
export function verifyDistribution(directory,policy,buildResult){
  const publicEntries=[...validatePublicPolicy(policy).values()];
  const generated=generatedEntries(buildResult);
  const expected=entriesMap([...publicEntries,...generated],n=>publicName(n)||generatedName(n));
  const verified=verifyTree(directory,expected);
  return {...verified,publicCount:publicEntries.length,generatedCount:generated.length};
}
export async function buildAndVerify(root,policy){
  const project=path.resolve(root),publicDir=path.join(project,'public'),dist=path.join(project,'dist');
  // Never reuse, empty, or delete an existing dist directory.
  requireThat(!pathPresent(dist),'OUTPUT_ALREADY_EXISTS');
  requireThat(!fs.readdirSync(project).some(n=>/^\.env(?:\.|$)/i.test(n)),'LOCAL_ENV_FILES_FORBIDDEN');
  requireThat(!Object.keys(process.env).some(n=>/^VITE_/i.test(n)),'VITE_ENV_VARIABLES_FORBIDDEN');
  const pre=verifyPublic(publicDir,policy);
  const { build }=await import('vite');
  const boundary={
    name:'bodyforge-qa-exact-artifact-boundary',apply:'build',
    configResolved(config){
      requireThat(samePath(config.root,project)&&typeof config.publicDir==='string'&&samePath(config.publicDir,publicDir)&&
        samePath(path.resolve(config.root,config.build.outDir),dist)&&config.build.emptyOutDir===false&&config.build.copyPublicDir!==false&&
        config.build.write!==false&&!config.build.watch&&!config.build.ssr,'UNEXPECTED_BUILD_CONFIG');
      requireThat(!pathPresent(dist),'OUTPUT_ALREADY_EXISTS');
      verifyPublic(publicDir,policy);
    },
  };
  const result=await build({root:project,configFile:path.join(project,'vite.config.ts'),logLevel:'silent',clearScreen:false,
    plugins:[boundary],build:{outDir:dist,emptyOutDir:false,write:true}});
  const post=verifyPublic(publicDir,policy);
  requireThat(JSON.stringify(pre)===JSON.stringify(post),'PUBLIC_TREE_CHANGED_DURING_BUILD');
  return {status:'TESTED_LOCAL_ARTIFACT_BOUNDARY',public:post,distribution:verifyDistribution(dist,policy,result),
    limitations:['Path and exact-byte verification, not content or license certification.','Run build mode on a clean disposable snapshot or clean CI checkout. No deployment.']};
}

function pinnedDistributionEntries(policy,files){
  const publicEntries=validatePublicPolicy(policy);
  const expected=entriesMap(files,n=>publicName(n)||generatedName(n));
  for(const [n,item] of publicEntries){
    const pinned=expected.get(n);
    requireThat(pinned&&pinned.bytes===item.bytes&&pinned.sha256===item.sha256,'PUBLIC_PIN_MISMATCH',n);
  }
  for(const n of expected.keys())if(publicName(n))requireThat(publicEntries.has(n),'UNAPPROVED_PUBLIC_ENTRY',n);
  requireThat(expected.has('index.html'),'BUILD_INDEX_MISSING');
  requireThat([...expected.keys()].filter(n=>/^assets\/index-[A-Za-z0-9_-]{8}\.js$/.test(n)).length===1,'BUILD_ENTRY_COUNT_INVALID');
  return expected;
}

export function verifyPinnedDistribution(directory,policy,files){
  return verifyTree(directory,pinnedDistributionEntries(policy,files));
}

// BF-704: stage previously verified bytes; this is not CI authentication,
// field qualification, deployment approval, or a request to change live state.
export function stagePinnedRelease(directory,target,policy,receiptBytes,expectedReceiptHash){
  requireThat(Buffer.isBuffer(receiptBytes)&&receiptBytes.length>0&&receiptBytes.length<=1024*1024&&
    typeof expectedReceiptHash==='string'&&hex.test(expectedReceiptHash)&&sha(receiptBytes)===expectedReceiptHash,'RECEIPT_HASH_MISMATCH');
  let r;
  try{r=JSON.parse(receiptBytes.toString('utf8'));}catch{throw new BoundaryError('RECEIPT_INVALID');}
  const keys=['schemaVersion','status','candidate','ciRevision','ciRun','ciJob','ciStatus','fieldDevice',
    'runtime','ciRuntime','lockfileSha256','files','count','bytes','deployment','rollback'];
  const positive=x=>Number.isSafeInteger(x)&&x>0;
  requireThat(fields(r,keys)&&r.schemaVersion===1&&r.status==='local-byte-match-not-release-approval'&&
    /^[a-f0-9]{40}$/.test(r.candidate)&&typeof r.candidate==='string'&&
    /^[a-f0-9]{40}$/.test(r.ciRevision)&&typeof r.ciRevision==='string'&&
    positive(r.ciRun)&&positive(r.ciJob)&&['tested-local','tested-local-with-browser-replay'].includes(r.ciStatus)&&
    r.fieldDevice==='not-run'&&r.deployment==='not-run'&&r.rollback==='not-run'&&
    typeof r.runtime==='string'&&/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(r.runtime)&&r.runtime===r.ciRuntime&&
    typeof r.lockfileSha256==='string'&&hex.test(r.lockfileSha256)&&
    Array.isArray(r.files)&&positive(r.count)&&r.count===r.files.length&&positive(r.bytes),'RECEIPT_INVALID');
  const expected=pinnedDistributionEntries(policy,r.files);
  const files=[...expected.values()];
  requireThat(files.reduce((sum,item)=>sum+item.bytes,0)===r.bytes,'RECEIPT_INVALID');

  const status='LOCAL_STAGE_VERIFIED_NOT_RELEASE_APPROVAL';
  const info={
    schemaVersion:1,status,sourceRevision:r.candidate,ciRevision:r.ciRevision,ciRun:r.ciRun,ciJob:r.ciJob,
    ciStatus:r.ciStatus,runtime:r.runtime,lockfileSha256:r.lockfileSha256,receiptSha256:expectedReceiptHash,
    distributionSha256:sha(JSON.stringify(files)),fileCount:files.length,bytes:r.bytes,
    fieldDevice:'not-run',deployment:'not-run',rollback:'not-run',
  };
  return stageReleaseTree(directory,target,expected,info,{schemaVersion:1,status,sourceRevision:r.candidate,
    ciRevision:r.ciRevision,receiptSha256:expectedReceiptHash});
}

const stageCommit=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const stageDigest=x=>typeof x==='string'&&hex.test(x);
const stageDecimal=x=>typeof x==='string'&&/^[1-9][0-9]{0,19}$/.test(x);
const stageContextKeys=['repository','runId','runAttempt','jobKey','revision','workflowRevision'];
function validStageContext(c){
 return fields(c,stageContextKeys)&&c.repository==='serhiipriadko2-sys/BODYFORGE'&&c.jobKey==='unit-build-synthetic'&&
  stageDecimal(c.runId)&&stageDecimal(c.runAttempt)&&stageCommit(c.revision)&&stageCommit(c.workflowRevision);
}
function sameStageContext(a,b){return validStageContext(a)&&validStageContext(b)&&stageContextKeys.every(k=>a[k]===b[k]);}
// Schema 2 uses the actual Actions job key and string run/attempt IDs.
// This low-level copier is not an authentication boundary. The same-job
// wrapper must independently validate the complete receipt and checkout.
function sameRunStageInputs(policy,receiptBytes,pin){
 requireThat(Buffer.isBuffer(receiptBytes)&&receiptBytes.length>0&&receiptBytes.length<=2*1024*1024&&
  stageDigest(pin)&&sha(receiptBytes)===pin,'CI_STAGE_RECEIPT_HASH_MISMATCH');
 let m;
 try{m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(receiptBytes));}
 catch{throw new BoundaryError('CI_STAGE_RECEIPT_INVALID')}
 const r=m?.verification,c=m?.ci;
 requireThat(fields(m,['schemaVersion','status','ci','lockfileSha256','workflowSha256','verificationSha256',
  'verification','workflowConclusion','provenance','fieldDevice','deployment','rollback'])&&
  m.schemaVersion===1&&m.status==='SAME_RUN_RELEASE_VERIFICATION_CAPTURED_NOT_WORKFLOW_SUCCESS'&&
  m.workflowConclusion==='not-observed'&&m.provenance==='same-job-context-not-attestation'&&m.fieldDevice==='not-run'&&
  m.deployment==='not-run'&&m.rollback==='not-run'&&stageDigest(m.lockfileSha256)&&stageDigest(m.workflowSha256)&&
  stageDigest(m.verificationSha256)&&isObject(c)&&isObject(r)&&sha(JSON.stringify(r))===m.verificationSha256&&
  r.schemaVersion===1&&r.stage==='read-back'&&['tested-local','tested-local-with-browser-replay'].includes(r.status)&&
  r.runtime==='v24.18.1'&&r.fieldDevice==='not-run'&&r.source?.kind==='commit'&&r.source.revision===c.revision&&
  r.checks?.['read-back']?.pass===true&&r.checks['read-back'].exit===0&&isObject(r.distribution),
  'CI_STAGE_RECEIPT_INVALID');
 const ciContext=Object.fromEntries(stageContextKeys.map(k=>[k,c[k]]));
 requireThat(validStageContext(ciContext),'CI_STAGE_CONTEXT_INVALID');
 const expected=pinnedDistributionEntries(policy,r.distribution.files),files=[...expected.values()];
 requireThat(r.distribution.count===files.length&&r.distribution.bytes===files.reduce((n,f)=>n+f.bytes,0),
  'CI_STAGE_RECEIPT_INVALID');
 const status='LOCAL_STAGE_VERIFIED_NOT_RELEASE_APPROVAL';
 const header={schemaVersion:2,status,sourceRevision:c.revision,ciRevision:c.revision,ciContext,receiptSha256:pin};
 const info={...header,ciStatus:r.status,runtime:r.runtime,lockfileSha256:m.lockfileSha256,
  workflowSha256:m.workflowSha256,verificationSha256:m.verificationSha256,distributionSha256:sha(JSON.stringify(files)),
  fileCount:files.length,bytes:r.distribution.bytes,workflowConclusion:'not-observed',provenance:'same-job-context-not-attestation',
  fieldDevice:'not-run',deployment:'not-run',rollback:'not-run'};
 return {expected,files,header,info};
}
export function stageSameRunRelease(directory,target,policy,receiptBytes,pin){
 const p=sameRunStageInputs(policy,receiptBytes,pin);
 return stageReleaseTree(directory,target,p.expected,p.info,p.header);
}

function stageReleaseTree(directory,target,expected,info,header){
  const files=[...expected.values()];
  const source=path.resolve(directory),output=path.resolve(target),parent=path.dirname(output);
  const inside=(a,b)=>{const rel=path.relative(a,b);return rel===''||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep));};
  requireThat(!inside(source,output)&&!inside(output,source),'STAGE_PATH_OVERLAP');
  requireThat(!pathPresent(output),'OUTPUT_ALREADY_EXISTS');
  checkedStat(parent,'','directory');
  // Refuse drift or unapproved paths before creating any output.
  verifyTree(source,expected);
  const before=metadata(source,expected);
  const infoBytes=Buffer.from(JSON.stringify(info,null,2)+'\n');
  const infoEntry={path:'build-info.json',bytes:infoBytes.length,sha256:sha(infoBytes)};
  const stageExpected=entriesMap([...files,infoEntry],n=>n==='build-info.json'||publicName(n)||generatedName(n));
  const site=path.join(output,'site');
  // Never reuse or remove a partially populated output. A failed stage has
  // no success receipt; any retry must use a new directory.
  fs.mkdirSync(output);checkedStat(output,'','directory');
  fs.mkdirSync(site);checkedStat(site,'','directory');
  const dirs=new Set(files.filter(item=>item.path.includes('/')).map(item=>item.path.split('/')[0]));
  for(const n of dirs){fs.mkdirSync(path.join(site,n));checkedStat(site,n,'directory');}
  for(const item of files){
    const data=hashApprovedFile(source,item,before.get(item.path),true);
    const dest=path.join(site,...item.path.split('/'));
    checkedStat(path.dirname(dest),'','directory');
    fs.writeFileSync(dest,data,{flag:'wx'});
  }
  checkedStat(site,'','directory');
  fs.writeFileSync(path.join(site,infoEntry.path),infoBytes,{flag:'wx'});
  const after=metadata(source,expected);
  for(const [n,id] of before)requireThat(after.get(n)===id,'TREE_CHANGED_DURING_VERIFY',n);
  verifyTree(source,expected);
  const verified=verifyTree(site,stageExpected);
  const manifest={...header,buildInfoSha256:infoEntry.sha256,...verified};
  const manifestBytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
  const manifestEntry={path:'release-manifest.json',bytes:manifestBytes.length,sha256:sha(manifestBytes)};
  checkedStat(output,'','directory');
  fs.writeFileSync(path.join(output,manifestEntry.path),manifestBytes,{flag:'wx'});
  requireThat(JSON.stringify(fs.readdirSync(output).sort(sort))===JSON.stringify(['release-manifest.json','site']),'STAGE_ROOT_DRIFT');
  hashApprovedFile(output,manifestEntry,statKey(checkedStat(output,manifestEntry.path,'file')));
  verifyTree(site,stageExpected);
  return {...manifest,manifestBytes:manifestEntry.bytes,manifestSha256:manifestEntry.sha256};
}

// Independently reverify a previously staged tree against a separately
// pinned manifest. Self-consistent metadata alone cannot authenticate CI.
export function verifyStagedRelease(directory,policy,manifestBytes,expectedManifestHash){
  requireThat(Buffer.isBuffer(manifestBytes)&&manifestBytes.length>0&&manifestBytes.length<=1024*1024&&
    typeof expectedManifestHash==='string'&&hex.test(expectedManifestHash)&&sha(manifestBytes)===expectedManifestHash,
    'STAGE_MANIFEST_HASH_MISMATCH');
  let m;
  try{m=JSON.parse(manifestBytes.toString('utf8'));}catch{throw new BoundaryError('STAGE_MANIFEST_INVALID');}
  const status='LOCAL_STAGE_VERIFIED_NOT_RELEASE_APPROVAL';
  const commit=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
  const digest=x=>typeof x==='string'&&hex.test(x);
  const positive=x=>Number.isSafeInteger(x)&&x>0;
  const v2=m?.schemaVersion===2;
  const headerKeys=['schemaVersion','status','sourceRevision','ciRevision','receiptSha256','buildInfoSha256','files','count','bytes'];
  requireThat(fields(m,v2?[...headerKeys,'ciContext']:headerKeys)&&
    (v2?validStageContext(m.ciContext)&&m.sourceRevision===m.ciRevision&&m.sourceRevision===m.ciContext.revision:m.schemaVersion===1)&&
    m.status===status&&commit(m.sourceRevision)&&commit(m.ciRevision)&&
    digest(m.receiptSha256)&&digest(m.buildInfoSha256)&&Array.isArray(m.files)&&
    positive(m.count)&&m.count===m.files.length&&positive(m.bytes),'STAGE_MANIFEST_INVALID');
  const expected=entriesMap(m.files,n=>n==='build-info.json'||publicName(n)||generatedName(n));
  const infoEntry=expected.get('build-info.json');
  requireThat(infoEntry&&infoEntry.sha256===m.buildInfoSha256&&
    [...expected.values()].reduce((sum,item)=>sum+item.bytes,0)===m.bytes,'STAGE_MANIFEST_INVALID');
  const distribution=[...pinnedDistributionEntries(policy,[...expected.values()].filter(item=>item.path!=='build-info.json')).values()];
  const output=path.resolve(directory),site=path.join(output,'site');
  checkedStat(output,'','directory');
  const rootExact=()=>requireThat(JSON.stringify(fs.readdirSync(output).sort(sort))===JSON.stringify(['release-manifest.json','site']),'STAGE_ROOT_DRIFT');
  rootExact();
  const manifestEntry={path:'release-manifest.json',bytes:manifestBytes.length,sha256:expectedManifestHash};
  const manifestIdentity=statKey(checkedStat(output,manifestEntry.path,'file'));
  hashApprovedFile(output,manifestEntry,manifestIdentity);
  const verified=verifyTree(site,expected);
  const infoBytes=hashApprovedFile(site,infoEntry,statKey(checkedStat(site,infoEntry.path,'file')),true);
  let info;
  try{info=JSON.parse(infoBytes.toString('utf8'));}catch{throw new BoundaryError('STAGE_BUILD_INFO_INVALID');}
  const infoKeys=['schemaVersion','status','sourceRevision','ciRevision','ciStatus','runtime',
    'lockfileSha256','receiptSha256','distributionSha256','fileCount','bytes','fieldDevice','deployment','rollback'];
  requireThat(fields(info,v2?[...infoKeys,'ciContext','workflowSha256','verificationSha256','workflowConclusion','provenance']:
    [...infoKeys,'ciRun','ciJob'])&&info.schemaVersion===m.schemaVersion&&
    (v2?sameStageContext(info.ciContext,m.ciContext)&&digest(info.workflowSha256)&&digest(info.verificationSha256)&&
      info.workflowConclusion==='not-observed'&&info.provenance==='same-job-context-not-attestation'&&info.runtime==='v24.18.1':
      positive(info.ciRun)&&positive(info.ciJob))&&
    info.status===status&&info.sourceRevision===m.sourceRevision&&info.ciRevision===m.ciRevision&&
    info.receiptSha256===m.receiptSha256&&
    ['tested-local','tested-local-with-browser-replay'].includes(info.ciStatus)&&
    typeof info.runtime==='string'&&/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(info.runtime)&&digest(info.lockfileSha256)&&
    info.distributionSha256===sha(JSON.stringify(distribution))&&info.fileCount===distribution.length&&
    info.bytes===m.bytes-infoEntry.bytes&&info.fieldDevice==='not-run'&&info.deployment==='not-run'&&info.rollback==='not-run',
    'STAGE_BUILD_INFO_INVALID');
  rootExact();
  hashApprovedFile(output,manifestEntry,manifestIdentity);
  verifyTree(site,expected);
  return {...m,...verified,manifestBytes:manifestEntry.bytes,manifestSha256:manifestEntry.sha256};
}

// Recompute the public metadata from the independently pinned complete receipt.
// A v1 historical stage cannot qualify as a same-attempt stage.
export function verifySameRunStagedRelease(directory,policy,manifestBytes,manifestPin,receiptBytes,receiptPin){
 const p=sameRunStageInputs(policy,receiptBytes,receiptPin);
 const m=verifyStagedRelease(directory,policy,manifestBytes,manifestPin);
 const infoBytes=Buffer.from(JSON.stringify(p.info,null,2)+'\n');
 requireThat(m.schemaVersion===2&&m.sourceRevision===p.header.sourceRevision&&m.ciRevision===p.header.ciRevision&&
  sameStageContext(m.ciContext,p.header.ciContext)&&m.receiptSha256===receiptPin&&m.buildInfoSha256===sha(infoBytes)&&
  JSON.stringify(m.files.filter(f=>f.path!=='build-info.json'))===JSON.stringify(p.files),'CI_STAGE_RECEIPT_LINKAGE_INVALID');
 return m;
}