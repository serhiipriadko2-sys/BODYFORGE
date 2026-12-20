// Start the QA Node process with the numeric loopback exclusion in place.
// Node's proxy policy is initialized at startup; changing process.env later
// does not reliably reconfigure an existing dispatcher. Never disable a proxy
// or add external hosts to its exclusions.
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import path from 'node:path';

const loopback='127.0.0.1';
function addLoopback(value){
  const entries=value.split(',').map(x=>x.trim());
  if(entries.includes(loopback)||entries.includes('*'))return value;
  return value.trim()?value+','+loopback:loopback;
}

export function withQaLoopbackProxyExclusion(source,platform=process.platform){
  const env={...source};
  if(platform==='win32'){
    // Windows environment names are case-insensitive. Node's spawn sorts
    // duplicate case variants, so emit exactly one key; ambiguity fails closed.
    const keys=Object.keys(env).filter(key=>/^no_proxy$/i.test(key));
    const values=[...new Set(keys.map(key=>env[key]??''))];
    if(values.length>1)throw Error('Ambiguous Windows proxy exclusion variables');
    for(const key of keys)delete env[key];
    env.NO_PROXY=addLoopback(values[0]??'');
  }else{
    // Node uses the nonempty lowercase setting first, then uppercase.
    // Preserve each nonempty original list and its existing precedence.
    if(Object.hasOwn(env,'no_proxy'))env.no_proxy=addLoopback(env.no_proxy||env.NO_PROXY||'');
    if(Object.hasOwn(env,'NO_PROXY'))env.NO_PROXY=addLoopback(env.NO_PROXY||'');
    if(!Object.hasOwn(env,'no_proxy')&&!Object.hasOwn(env,'NO_PROXY'))env.NO_PROXY=loopback;
  }
  return env;
}

/** Failing test names from TAP (`not ok`) or spec (`✖`) output. */
export function failingTestLines(output, limit=20){
  const lines=[];
  for(const raw of String(output??'').split(/\r?\n/)){
    const tap=/^\s*not ok \d+ - (.+?)\s*(?:#.*)?$/.exec(raw);
    const spec=/^\s*✖\s+(.+?)\s*(?:\(\d.*ms\))?$/.exec(raw);
    const name=tap?.[1]??spec?.[1];
    if(name)lines.push(name.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,180));
    if(lines.length>=limit)break;
  }
  return [...new Set(lines)];
}

/**
 * CI logs are not always readable by the agent driving a change, but check-run
 * annotations are. When the runner reports a failure, re-emit the failing test
 * names as `::error::` annotations so the failure is diagnosable from the
 * repository API alone. Never emit the child's full log: only test names.
 */
function annotateFailures(output,status){
  if(!status)return;
  for(const name of failingTestLines(output)){
    process.stdout.write('::error title=QA test failure::'+name.replace(/%/g,'%25')+'\n');
  }
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{
    const args=process.argv.slice(2);
    if(!args.length)throw Error('Missing QA Node arguments');
    const original=process.env.no_proxy||process.env.NO_PROXY||'';
    const present=original.split(',').some(x=>[loopback,'*'].includes(x.trim()));
    const proxyConfigured=Boolean(process.env.http_proxy||process.env.HTTP_PROXY||process.env.https_proxy||process.env.HTTPS_PROXY);
    const env=withQaLoopbackProxyExclusion(process.env);
    // Fixed markers only: never print proxy URLs, credentials or exclusions.
    console.error('BF702_QA_LOOPBACK_ENV proxy-configured='+Number(proxyConfigured)+' exclusion-present='+Number(present));
    // GitHub Actions runs are non-interactive: capture the child so a failing
    // test name can become an annotation. Interactive local runs keep streaming.
    const capture=(process.env.GITHUB_ACTIONS||'').toLowerCase()==='true';
    const result=capture
      ?spawnSync(process.execPath,args,{env,windowsHide:true,encoding:'utf8',maxBuffer:64*1024*1024})
      :spawnSync(process.execPath,args,{env,stdio:'inherit',windowsHide:true});
    if(result.error)throw result.error;
    if(capture){
      if(result.stdout)process.stdout.write(result.stdout);
      if(result.stderr)process.stderr.write(result.stderr);
      annotateFailures(result.stdout,result.status);
    }
    process.exitCode=result.status??1;
  }catch{
    console.error('BF702_QA_LOOPBACK_ENV_FAIL');
    process.exitCode=2;
  }
}
