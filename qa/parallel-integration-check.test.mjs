// Real, disposable Git repositories. No network or user worktree writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { checkParallelIntegration, IntegrationCheckError } from './parallel-integration-check.mjs';

const env = { ...Object.fromEntries(Object.entries(process.env)
  .filter(([k])=>!/^GIT_/i.test(k))), GIT_CONFIG_NOSYSTEM:'1',
  GIT_AUTHOR_NAME:'QA', GIT_AUTHOR_EMAIL:'qa@example.invalid',
  GIT_COMMITTER_NAME:'QA', GIT_COMMITTER_EMAIL:'qa@example.invalid',
  GIT_AUTHOR_DATE:'2001-01-01T00:00:00Z', GIT_COMMITTER_DATE:'2001-01-01T00:00:00Z' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
// These cases need `git --no-lazy-fetch` (git >= 2.42). An older git is a
// documented environment limit, not a passing or failing repository state.
const gitProbe = spawnSync('git', ['--no-replace-objects','--no-lazy-fetch','--version'],
  { stdio: ['ignore','ignore','ignore'], windowsHide: true });
const gitTooOld = gitProbe.status === 0 ? false : true;
const nativeCase = gitTooOld ? { skip: 'git --no-lazy-fetch unavailable in this environment' } : {};
function fixture(t) {
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'bf-parallel-test-'));
  t.after(()=>fs.rmSync(parent,{recursive:true,force:true,maxRetries:3,retryDelay:100}));
  const root=path.join(parent,'repository with spaces');
  fs.mkdirSync(root);
  const config=path.join(parent,'empty-config');
  fs.writeFileSync(config,'');
  const git=(...args)=>execFileSync('git',['-C',root,...args],{
    env:{...env,GIT_CONFIG_GLOBAL:config},encoding:'utf8',stdio:['ignore','pipe','pipe'],
    timeout:30000,windowsHide:true}).trim();
  git('init','--quiet','--object-format=sha1','--template=');
  git('config','core.autocrlf','false');
  git('config','commit.gpgsign','false');
  const put=(name,data)=>{
    const dest=path.join(root,name);fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,data);
  };
  const shared=Array.from({length:24},(_,i)=>'line '+(i+1)).join('\n')+'\n';
  put('shared.txt',shared);put('readme.txt','baseline\n');git('add','--all');
  git('commit','--quiet','-m','base');const base=git('rev-parse','HEAD');
  const branch=(from,files,name)=>{
    git('checkout','--quiet','--detach',from);
    for(const [p,data] of Object.entries(files)){if(data===null)fs.unlinkSync(path.join(root,p));else put(p,data)}
    git('add','--all');git('commit','--quiet','-m',name);return git('rev-parse','HEAD');
  };
  const change=(line,value)=>shared.replace('line '+line+'\n',value+'\n');
  const check=(heads,b=base)=>checkParallelIntegration(root,b,heads);
  return {root,git,put,base,branch,check,change,parent};
}
function inventory(root) {
  const rows=[];
  function walk(dir,relative=''){
    for(const name of fs.readdirSync(dir).sort()){
      const p=path.join(dir,name),r=relative+name,s=fs.lstatSync(p);
      if(s.isDirectory())walk(p,r+'/');
      else if(s.isFile())rows.push([r,s.size,sha(fs.readFileSync(p))]);
      else rows.push([r,'other']);
    }
  }
  walk(root);return rows;
}
const rejects=(fn,code)=>assert.throws(fn,e=>e instanceof IntegrationCheckError&&e.code===code);

test('three independent heads retain a dirty, staged and untracked source tree exactly', nativeCase, t=>{
  const f=fixture(t);
  const a=f.branch(f.base,{'one.txt':'one\n'},'first');
  const b=f.branch(f.base,{'two.txt':'two\n'},'second');
  const c=f.branch(f.base,{'dir with space/three.txt':'three\n'},'third');
  const expected=f.branch(f.base,{'one.txt':'one\n','two.txt':'two\n','dir with space/three.txt':'three\n'},'independent expected tree');
  const expectedTree=f.git('rev-parse',expected+'^{tree}');
  f.put('readme.txt','staged change\n');f.git('add','readme.txt');
  f.put('readme.txt','unstaged change\n');f.put('local.txt','untracked\n');
  const before=inventory(f.root);
  const result=f.check([a,b,c]);
  assert.equal(result.status,'clean-unverified');
  assert.equal(result.pairs.length,3);assert.ok(result.pairs.every(p=>p.status==='clean'));
  assert.equal(result.cumulative.steps.length,3);
  assert.equal(result.cumulative.tree,expectedTree,'all three independent additions survive exactly');
  assert.deepEqual(result.overlaps,[]);
  assert.deepEqual(result.changes.map(x=>x.paths),[['one.txt'],['two.txt'],['dir with space/three.txt']]);
  assert.equal(result.tests,'not-run');assert.equal(result.ci,'not-checked');
  assert.deepEqual(inventory(f.root),before,'source index, refs, objects and files must not change');
  const repeated=f.check([a,b,c]);
  assert.deepEqual(repeated,result,'identical inputs produce identical report');
  assert.deepEqual(inventory(f.root),before);
});

test('same tracked file with distinct hunks is reported as an overlap, not a conflict', nativeCase, t=>{
  const f=fixture(t),a=f.branch(f.base,{'shared.txt':f.change(2,'first edit')},'first');
  const b=f.branch(f.base,{'shared.txt':f.change(22,'second edit')},'second');
  const result=f.check([a,b]);
  assert.equal(result.status,'clean-unverified');
  assert.deepEqual(result.overlaps,[{path:'shared.txt',heads:[a,b]}]);
  assert.equal(result.cumulative.tree,result.pairs[0].tree);
});

test('same hunk conflict is retained, no cumulative clean tree claimed', nativeCase, t=>{
  const f=fixture(t),a=f.branch(f.base,{'shared.txt':f.change(12,'first edit')},'first');
  const b=f.branch(f.base,{'shared.txt':f.change(12,'second edit')},'second');
  const c=f.branch(f.base,{'separate.txt':'third\n'},'third');
  const result=f.check([a,b,c]);
  assert.equal(result.status,'conflict');
  assert.equal(result.pairs[0].status,'conflict');
  assert.deepEqual(result.pairs[0].conflicts,['shared.txt']);
  assert.equal(result.pairs[0].tree,null);
  assert.equal(result.cumulative.tree,null);assert.equal(result.cumulative.steps.length,2);
  assert.deepEqual(result.cumulative.steps[1].conflicts,['shared.txt']);
  assert.ok(result.pairs.slice(1).every(p=>p.status==='clean'));
});

test('delete/modify conflicts are refused and both branch directions checked', nativeCase, t=>{
  const f=fixture(t),a=f.branch(f.base,{'shared.txt':null},'delete');
  const b=f.branch(f.base,{'shared.txt':f.change(6,'modified')},'modify');
  for(const heads of [[a,b],[b,a]]) {
    const result=f.check(heads);
    assert.equal(result.status,'conflict');
    assert.deepEqual(result.pairs[0].conflicts,['shared.txt']);
    assert.equal(result.cumulative.tree,null);
  }
});

test('case collisions across otherwise clean branches are blocked', nativeCase, t=>{
  const f=fixture(t),a=f.branch(f.base,{'Mixed/first.txt':'first\n'},'first');
  const b=f.branch(f.base,{'mixed/second.txt':'second\n'},'second');
  const result=f.check([a,b]);
  assert.equal(result.pairs[0].status,'clean');
  assert.equal(result.status,'path-collision');
  assert.deepEqual(result.cumulative.caseCollisions,[['Mixed','mixed']]);
});

test('stacked heads preserve the descendant tree in either order', nativeCase, t=>{
  const f=fixture(t),a=f.branch(f.base,{'one.txt':'first\n'},'first');
  const b=f.branch(a,{'two.txt':'second\n'},'stacked');
  const tree=f.git('rev-parse',b+'^{tree}');
  for(const heads of [[a,b],[b,a]]) {
    const result=f.check(heads);
    assert.equal(result.status,'clean-unverified');assert.equal(result.cumulative.tree,tree);
  }
});

test('rejects invalid counts, refs, duplicates, absent commits, blobs and stale bases', nativeCase, t=>{
  const f=fixture(t),a=f.branch(f.base,{'one.txt':'one\n'},'first');
  const b=f.branch(f.base,{'two.txt':'two\n'},'second');
  rejects(()=>f.check([a,b],'main'),'BASE_SHA_REQUIRED');
  rejects(()=>f.check([a]),'HEAD_COUNT_INVALID');
  rejects(()=>f.check(Array(9).fill(a)),'HEAD_COUNT_INVALID');
  rejects(()=>f.check([a,'--help']),'HEAD_SHA_REQUIRED');
  rejects(()=>f.check([a,a]),'DUPLICATE_COMMIT');
  rejects(()=>f.check([a,f.base]),'DUPLICATE_COMMIT');
  rejects(()=>f.check([a,'1'.repeat(40)]),'COMMIT_UNAVAILABLE');
  rejects(()=>f.check([a,f.git('rev-parse',a+':one.txt')]),'COMMIT_UNAVAILABLE');
  const c=f.branch(a,{'third.txt':'third\n'},'descendant');
  rejects(()=>f.check([b,c],a),'BASE_NOT_ANCESTOR');
});

test('source custom merge driver is not executed and cannot hide a real conflict', nativeCase, t=>{
  const f=fixture(t);
  // A local custom driver could resolve by accepting ours. The isolated
  // default-config check deliberately does not inherit that executable.
  f.put('.gitattributes','shared.txt merge=custom\n');
  f.git('add','.gitattributes');f.git('commit','--quiet','-m','attributes');
  const base=f.git('rev-parse','HEAD');
  f.git('config','merge.custom.driver','true');
  const a=f.branch(base,{'shared.txt':f.change(9,'first edit')},'first');
  const b=f.branch(base,{'shared.txt':f.change(9,'second edit')},'second');
  // The source repository actually auto-resolves this conflict when its
  // custom driver is used. Our isolated checker must not inherit that behavior.
  assert.match(f.git('merge-tree','--write-tree',a,b),/^[a-f0-9]{40}$/);
  assert.equal(f.check([a,b],base).status,'conflict');
});

test('CLI makes errors and conflicts distinct from clean-unverified', nativeCase, t=>{
  const f=fixture(t),a=f.branch(f.base,{'shared.txt':f.change(12,'a')},'first');
  const b=f.branch(f.base,{'shared.txt':f.change(12,'b')},'second');
  const c=f.branch(f.base,{'other.txt':'ok\n'},'other');
  const cli=fileURLToPath(new URL('./parallel-integration-check.mjs',import.meta.url));
  const run=(args,extraEnv={})=>spawnSync(process.execPath,[cli,...args],{cwd:f.root,encoding:'utf8',
    env:{...process.env,...extraEnv},windowsHide:true,timeout:60000});
  const bad=run([f.base,a,'--bad']);assert.equal(bad.status,1);
  assert.deepEqual(JSON.parse(bad.stderr),{schemaVersion:1,status:'blocked',
    code:'HEAD_SHA_REQUIRED',tests:'not-run',ci:'not-checked'});
  assert.equal(bad.stdout,'');
  const conflict=run([f.base,a,b]);assert.equal(conflict.status,2);
  assert.equal(JSON.parse(conflict.stdout).status,'conflict');
  const clean=run([f.base,a,c]);assert.equal(clean.status,0);
  assert.equal(JSON.parse(clean.stdout).status,'clean-unverified');
  const poisoned=run([f.base,a,c],{GIT_DIR:path.join(f.parent,'missing.git'),
    GIT_WORK_TREE:path.join(f.parent,'missing-worktree'),GIT_INDEX_FILE:path.join(f.parent,'missing-index')});
  assert.equal(poisoned.status,0);assert.deepEqual(JSON.parse(poisoned.stdout),JSON.parse(clean.stdout));
  assert.ok(!fs.existsSync(path.join(f.parent,'missing-index')));
});

test('shallow history is refused rather than inventing merge ancestry', nativeCase, t=>{
  const f=fixture(t),a=f.branch(f.base,{'one.txt':'one\n'},'first');
  const b=f.branch(f.base,{'two.txt':'two\n'},'second');
  // A local, disposable shallow boundary; no remote or owner repository.
  fs.writeFileSync(path.join(f.root,'.git','shallow'),b+'\n');
  rejects(()=>f.check([a,b]),'SHALLOW_HISTORY');
});
