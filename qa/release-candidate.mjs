// BF-704: local staging and verification only. The operator supplies a
// separately pinned digest; neither command authenticates or approves CI.
import fs from 'node:fs';
import path from 'node:path';
import {BoundaryError,stagePinnedRelease,verifyStagedRelease} from './release-artifact-core.mjs';

function readSmallFile(filename){
  const full=path.resolve(filename);
  const before=fs.lstatSync(full,{bigint:true});
  const canonical=p=>process.platform==='win32'?p.toLowerCase():p;
  const identity=s=>[s.dev,s.ino,s.mode,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':');
  if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1n||before.size<=0n||before.size>1048576n||
    canonical(fs.realpathSync.native(full))!==canonical(full))throw new BoundaryError('PINNED_FILE_INVALID');
  const fd=fs.openSync(full,fs.constants.O_RDONLY|(process.platform==='win32'?0:(fs.constants.O_NOFOLLOW??0)));
  try{
    if(identity(fs.fstatSync(fd,{bigint:true}))!==identity(before))throw new BoundaryError('PINNED_FILE_CHANGED');
    const data=Buffer.alloc(Number(before.size));
    let offset=0;
    while(offset<data.length){
      const size=fs.readSync(fd,data,offset,data.length-offset,null);
      if(!size)throw new BoundaryError('PINNED_FILE_CHANGED');
      offset+=size;
    }
    if(fs.readSync(fd,Buffer.alloc(1),0,1,null)!==0||
      identity(fs.fstatSync(fd,{bigint:true}))!==identity(before)||
      identity(fs.lstatSync(full,{bigint:true}))!==identity(before))throw new BoundaryError('PINNED_FILE_CHANGED');
    return data;
  }finally{fs.closeSync(fd);}
}
try{
  const args=process.argv.slice(2);
  const policy=JSON.parse(fs.readFileSync(new URL('./public-artifact-allowlist.json',import.meta.url),'utf8'));
  let result;
  if(args.length===5&&args[0]==='--stage'){
    const [,source,target,receipt,pin]=args;
    result=stagePinnedRelease(path.resolve(source),path.resolve(target),policy,readSmallFile(receipt),pin);
  }else if(args.length===3&&args[0]==='--verify'){
    const [,target,pin]=args;
    result=verifyStagedRelease(path.resolve(target),policy,readSmallFile(path.join(target,'release-manifest.json')),pin);
  }else throw new BoundaryError('USAGE_NODE_QA_RELEASE_CANDIDATE_MJS_STAGE_OR_VERIFY');
  const {files,...summary}=result;
  console.log(JSON.stringify(summary,null,2));
}catch(error){
  console.error('BODYFORGE_RELEASE_STAGE_FAIL',error instanceof BoundaryError?error.message:'IO_ERROR');
  process.exitCode=12;
}
