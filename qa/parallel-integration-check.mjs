// BF-702: inspect parallel Git changes without checking out or updating a ref.
// Standalone preflight, not a release gate or a substitute for CI.
// Usage: node qa/parallel-integration-check.mjs <base SHA> <head SHA> <head SHA> [...]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const oid = /^[0-9a-f]{40}$/;
const MAX_HEADS = 8, MAX_PATHS = 10000, MAX_OUTPUT = 8 * 1024 * 1024;
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const decoder = new TextDecoder('utf-8', { fatal: true });

export class IntegrationCheckError extends Error {
  constructor(code) { super(code); this.name = 'IntegrationCheckError'; this.code = code; }
}
const requireThat = (ok,code) => { if (!ok) throw new IntegrationCheckError(code); };

function validateInput(base, heads) {
  requireThat(typeof base === 'string' && oid.test(base), 'BASE_SHA_REQUIRED');
  requireThat(Array.isArray(heads) && heads.length >= 2 && heads.length <= MAX_HEADS,
    'HEAD_COUNT_INVALID');
  requireThat(heads.every(h => typeof h === 'string' && oid.test(h)), 'HEAD_SHA_REQUIRED');
  requireThat(new Set([base,...heads]).size === heads.length+1, 'DUPLICATE_COMMIT');
}

function isolatedEnv(config) {
  // Do not honor inherited Git index, repository, object or config overrides.
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => !/^GIT_/i.test(key)));
  return { ...env, GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:config,
    GIT_OPTIONAL_LOCKS:'0', GIT_NO_REPLACE_OBJECTS:'1', GIT_NO_LAZY_FETCH:'1',
    GIT_TERMINAL_PROMPT:'0', GIT_AUTHOR_NAME:'BODYFORGE QA',
    GIT_AUTHOR_EMAIL:'qa@example.invalid', GIT_COMMITTER_NAME:'BODYFORGE QA',
    GIT_COMMITTER_EMAIL:'qa@example.invalid',
    GIT_AUTHOR_DATE:'2000-01-01T00:00:00Z', GIT_COMMITTER_DATE:'2000-01-01T00:00:00Z' };
}

// `--no-lazy-fetch` (git >= 2.42) and `--no-replace-objects` are mandatory for
// a trustworthy read. Older git is refused with its own code instead of being
// reported as a repository conflict or a generic command failure.
function gitSupported() {
  const probe = spawnSync('git', ['--no-replace-objects','--no-lazy-fetch','--version'], {
    stdio: ['ignore','ignore','ignore'], windowsHide: true, timeout: 30000 });
  return probe.status === 0 && !probe.error;
}

function git(cwd, env, args, allowed = [0]) {
  requireThat(gitSupported(), 'GIT_VERSION_UNSUPPORTED');
  const result = spawnSync('git', ['--no-replace-objects','--no-lazy-fetch',
    '--no-optional-locks','-C',cwd,...args], {
    env, stdio:['ignore','pipe','pipe'], windowsHide:true, timeout:30000, maxBuffer:MAX_OUTPUT
  });
  requireThat(!result.error && result.signal === null && Number.isInteger(result.status),
    'GIT_TRANSPORT_FAILED');
  requireThat(allowed.includes(result.status), 'GIT_COMMAND_FAILED');
  return { status: result.status, stdout: result.stdout };
}

function text(output) {
  try { return decoder.decode(output); }
  catch { throw new IntegrationCheckError('GIT_OUTPUT_ENCODING'); }
}

function exactOid(output) {
  const value = text(output).trim();
  requireThat(oid.test(value),'GIT_OBJECT_ID_INVALID');
  return value;
}

function safePath(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 2048 &&
    !/[\u0000-\u001f\u007f\\]/.test(value) &&
    value.split('/').every(part => part && part !== '.' && part !== '..');
}

function nulFields(output) {
  if (!output.length) return [];
  const value = text(output);
  requireThat(value.endsWith('\0'), 'GIT_NUL_OUTPUT_INVALID');
  return value.slice(0,-1).split('\0');
}

function pathsFromFields(fields) {
  requireThat(fields.length <= MAX_PATHS && fields.every(safePath), 'GIT_PATHS_INVALID');
  requireThat(new Set(fields).size === fields.length, 'GIT_DUPLICATE_PATH');
  return fields.slice().sort(compare);
}

// A conservative case-fold check for Windows workspaces, including directories.
// This is not a full filesystem portability or security audit.
function caseCollisions(paths) {
  const groups = new Map();
  for (const p of paths) {
    const parts = p.split('/');
    for (let i=1;i<=parts.length;i++) {
      const prefix = parts.slice(0,i).join('/');
      const key = prefix.toLowerCase();
      const names = groups.get(key) ?? new Set();
      names.add(prefix); groups.set(key,names);
    }
  }
  return [...groups.values()].filter(names=>names.size>1)
    .map(names=>[...names].sort(compare)).sort((a,b)=>compare(a[0],b[0]));
}

function overlaps(changes) {
  const map = new Map();
  for (const change of changes) for (const p of change.paths) {
    const owners = map.get(p) ?? [];
    owners.push(change.head); map.set(p,owners);
  }
  return [...map].filter(([,owners])=>owners.length>1)
    .map(([path,heads])=>({path,heads})).sort((a,b)=>compare(a.path,b.path));
}

function merge(run,left,right) {
  const result = run(['merge-tree','--write-tree','--name-only','-z','--no-messages',
    left,right],[0,1]);
  const fields = nulFields(result.stdout);
  const tree = fields.shift();
  requireThat(typeof tree === 'string' && oid.test(tree),'MERGE_OUTPUT_INVALID');
  // --no-messages excludes prose. Some Git releases include a final empty
  // separator when reporting conflicts. Never interpret conflict bytes as a
  // clean tree merely because the unmerged path list is empty.
  if (fields.at(-1)==='') fields.pop();
  if (result.status===0) {
    requireThat(fields.length===0,'MERGE_OUTPUT_INVALID');
    return { status:'clean',tree,conflicts:[] };
  }
  return { status:'conflict',tree:null,conflicts:pathsFromFields(fields) };
}

/** base and heads are full, already fetched SHA-1 commit IDs, in desired order.
 * The scratch bare repo has its own config and object directory. Its alternate
 * object store is read-only to Git; original refs/index/worktree are not used
 * for merge operations. No fetch, checkout, push or live CI is performed.
 */
export function checkParallelIntegration(root,base,heads) {
  validateInput(base,heads);
  const cwd = path.resolve(root);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(),'bf-parallel-'));
  try {
    const config = path.join(scratch,'empty-config');
    fs.writeFileSync(config,'',{flag:'wx'});
    const env = isolatedEnv(config);
    const source = (args,allowed) => git(cwd,env,args,allowed);
    requireThat(text(source(['rev-parse','--show-object-format=storage']).stdout).trim()==='sha1',
      'UNSUPPORTED_OBJECT_FORMAT');
    requireThat(text(source(['rev-parse','--is-shallow-repository']).stdout).trim()==='false',
      'SHALLOW_HISTORY');
    const objects = text(source(['rev-parse','--path-format=absolute','--git-path','objects']).stdout)
      .replace(/\r?\n$/,'');
    requireThat(path.isAbsolute(objects) && !/[\r\n\0]/.test(objects) &&
      fs.statSync(objects).isDirectory(),'OBJECT_DIRECTORY_INVALID');
    const repo = path.join(scratch,'repo.git');
    fs.mkdirSync(repo);
    git(repo,env,['init','--bare','--object-format=sha1','--template=','--quiet']);
    // Slash-normalize only on Windows; a backslash in a POSIX path is literal.
    const alternate = process.platform==='win32' ? objects.replaceAll('\\','/') : objects;
    fs.writeFileSync(path.join(repo,'objects','info','alternates'),alternate+'\n',{flag:'wx'});
    const run = (args,allowed) => git(repo,env,args,allowed);
    for (const commit of [base,...heads]) {
      const found = run(['cat-file','-t',commit],[0,128]);
      requireThat(found.status===0 && text(found.stdout).trim()==='commit','COMMIT_UNAVAILABLE');
    }
    const changes = heads.map(head=>{
      const ancestry = run(['merge-base','--is-ancestor',base,head],[0,1]);
      requireThat(ancestry.status===0,'BASE_NOT_ANCESTOR');
      const diff = run(['diff','--name-only','-z','--no-renames','--no-ext-diff',
        '--no-textconv',base,head,'--']);
      return {head,paths:pathsFromFields(nulFields(diff.stdout))};
    });
    const pairs = [];
    for (let i=0;i<heads.length;i++) for (let j=i+1;j<heads.length;j++) {
      pairs.push({left:heads[i],right:heads[j],...merge(run,heads[i],heads[j])});
    }
    let previous=base, tree=null;
    const steps=[];
    for (const head of heads) {
      const next=merge(run,previous,head);
      steps.push({head,...next});
      if(next.status==='conflict'){tree=null;break;}
      tree=next.tree;
      previous=exactOid(run(['commit-tree',tree,'-p',previous,'-p',head,
        '--no-gpg-sign','-m','BODYFORGE isolated merge preflight']).stdout);
    }
    const allPaths = tree===null ? [] :
      pathsFromFields(nulFields(run(['ls-tree','-r','--name-only','-z',tree]).stdout));
    const collisions = caseCollisions(allPaths);
    const conflict = pairs.some(p=>p.status==='conflict') ||
      steps.some(s=>s.status==='conflict');
    return { schemaVersion:1, scope:'isolated-git-default-merge-only',
      base,heads:[...heads],status:conflict?'conflict':collisions.length?'path-collision':'clean-unverified',
      changes,overlaps:overlaps(changes),pairs,
      cumulative:{steps,tree,caseCollisions:collisions},
      tests:'not-run',ci:'not-checked' };
  } finally {
    fs.rmSync(scratch,{recursive:true,force:true,maxRetries:3,retryDelay:100});
  }
}

function main(args) {
  if (args.length===1 && args[0]==='--help') {
    console.log('Usage: node qa/parallel-integration-check.mjs <base SHA> <2-8 head SHAs>');
    console.log('Only local immutable commits; ordered cumulative merge. No CI or release verdict.');
    return 0;
  }
  try {
    const result = checkParallelIntegration(process.cwd(),args[0],args.slice(1));
    console.log(JSON.stringify(result,null,2));
    return result.status==='clean-unverified'?0:2;
  } catch (error) {
    const code = error instanceof IntegrationCheckError?error.code:'INTEGRATION_CHECK_FAILED';
    console.error(JSON.stringify({schemaVersion:1,status:'blocked',code,tests:'not-run',ci:'not-checked'}));
    return 1;
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode=main(process.argv.slice(2));
}
