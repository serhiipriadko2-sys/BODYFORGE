import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertPinnedCheckout } from './pinned-checkout.mjs';

const original = 'export const fixture = 1;\n';
const changed = 'export const fixture = 2;\n';
const inputs = ['src','package.json'];
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'bf-pinned-checkout-'));
  t.after(() => rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:200}));
  // Isolate from the caller's Git settings and hooks. Only synthetic data.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  env.GIT_CONFIG_NOSYSTEM = '1';
  const emptyConfig = join(root,'empty-git-config');
  writeFileSync(emptyConfig,'');
  env.GIT_CONFIG_GLOBAL = emptyConfig;
  const git = (...args) => execFileSync('git',args,{
    cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],
  }).trim();
  git('init','-q');
  git('config','user.name','BODYFORGE QA');
  git('config','user.email','qa@example.invalid');
  git('config','commit.gpgsign','false');
  git('config','core.autocrlf','false');
  git('config','core.fsmonitor','false');
  mkdirSync(join(root,'src'));
  writeFileSync(join(root,'src','fixture.ts'),original);
  writeFileSync(join(root,'package.json'),'{}\n');
  writeFileSync(join(root,'.gitignore'),'src/ignored.ts\ncache/\nempty-git-config\n');
  git('add','.');git('commit','-qm','synthetic baseline');
  const head=git('rev-parse','HEAD');
  const verify=(expected=head,where=root,settings=env,scope=inputs) =>
    assertPinnedCheckout(where,expected,scope,settings);
  const oldPass=()=>git('rev-parse','HEAD')===head&&!git('status','--porcelain','--untracked-files=normal');
  return {root,git,head,env,verify,oldPass};
}

test('accepts a pinned clean checkout and ignored scratch outside release inputs',t=>{
  const {root,verify}=fixture(t);
  verify();
  mkdirSync(join(root,'cache'));writeFileSync(join(root,'cache','scratch'),'synthetic');
  verify();
});
test('rejects wrong or malformed revision and wrong repository root',t=>{
  const {root,verify,head}=fixture(t);
  assert.throws(()=>verify('0'.repeat(40)),/PINNED_COMMIT_MISMATCH/);
  assert.throws(()=>verify('HEAD'),/PINNED_COMMIT_INVALID/);
  assert.throws(()=>verify(head,join(root,'src')),/PINNED_CHECKOUT_ROOT_INVALID/);
});
for (const [flag,tag] of [['--assume-unchanged','h'],['--skip-worktree','S']]) {
  test('rejects '+flag+' even if Git status hides modified tracked bytes, without repairing index',t=>{
    const {root,git,verify,oldPass}=fixture(t);
    const file=join(root,'src','fixture.ts');
    git('update-index',flag,'src/fixture.ts');
    writeFileSync(file,changed);
    assert.equal(oldPass(),true,'previous gate accepts this case');
    const before=git('ls-files','-v','src/fixture.ts');
    assert.equal(before,tag+' src/fixture.ts');
    assert.throws(verify,/PINNED_INDEX_FLAGS_UNSUPPORTED/);
    assert.equal(readFileSync(file,'utf8'),changed);
    assert.equal(git('ls-files','-v','src/fixture.ts'),before);
  });
}
test('rejects clean-looking ignored source but does not touch it',t=>{
  const {root,verify,oldPass}=fixture(t);
  const file=join(root,'src','ignored.ts');
  writeFileSync(file,changed);
  assert.equal(oldPass(),true,'previous gate accepts this case');
  assert.throws(verify,/PINNED_IGNORED_INPUT/);
  assert.equal(readFileSync(file,'utf8'),changed);
});
test('rejects ordinary tracked edits, untracked source and staged edits',t=>{
  const {root,git,verify}=fixture(t);
  const file=join(root,'src','fixture.ts');
  writeFileSync(file,changed);
  assert.throws(verify,/PINNED_CHECKOUT_DIRTY/);
  git('add','src/fixture.ts');
  assert.throws(verify,/PINNED_CHECKOUT_DIRTY/);
  writeFileSync(file,original);git('add','src/fixture.ts');
  writeFileSync(join(root,'src','new.ts'),changed);
  assert.throws(verify,/PINNED_CHECKOUT_DIRTY/);
});
test('rejects repository, index and command configuration overrides without revealing values',t=>{
  const {root,head,env,verify}=fixture(t);
  for(const key of ['GIT_DIR','git_work_tree','GIT_INDEX_FILE','GIT_CONFIG_COUNT','GIT_CONFIG_KEY_0','GIT_OBJECT_DIRECTORY']){
    assert.throws(()=>verify(head,root,{...env,[key]:'private-canary'}),
      error=>error.message==='PINNED_GIT_ENV_OVERRIDE');
  }
});
test('rejects unsafe or empty release input scope',t=>{
  const {root,head,env,verify}=fixture(t);
  for(const scope of [[],['../outside'],['src/../other'],['src\\file'],[':(glob)*']]){
    assert.throws(()=>verify(head,root,env,scope),/PINNED_INPUT_SCOPE_INVALID/);
  }
});
