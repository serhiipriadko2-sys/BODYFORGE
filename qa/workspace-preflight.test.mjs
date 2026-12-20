import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { parseStatusV2, preflightFindings } from './workspace-preflight.mjs';

const head = 'a'.repeat(40);
const status = (over = {}) => ({ branch: 'main', oid: head, upstream: 'origin/main', ahead: 0, behind: 0,
  staged: 0, unstaged: 0, untracked: 0, conflicted: 0, detached: false, ...over });
const run = (over = {}) => preflightFindings({ status: status(), trackedFiles: ['src/App.tsx'],
  trackedSizes: {}, lockfileDirty: false, head, originMain: head, ...over });

test('parses a clean branch record without inventing state', () => {
  const parsed = parseStatusV2([
    '# branch.oid ' + head, '# branch.head main', '# branch.upstream origin/main', '# branch.ab +0 -0', '',
  ].join('\n'));
  assert.deepEqual(parsed, { branch: 'main', oid: head, upstream: 'origin/main', ahead: 0, behind: 0,
    staged: 0, unstaged: 0, untracked: 0, conflicted: 0, detached: false });
  assert.equal(run({ status: parsed }).verdict, 'clean');
});

test('counts staged, unstaged, untracked and conflicted entries exactly', () => {
  const parsed = parseStatusV2([
    '# branch.oid ' + head, '# branch.head feature', '# branch.ab +2 -3',
    '1 M. N... 100644 100644 100644 aaaa bbbb src/a.ts',
    '1 .M N... 100644 100644 100644 aaaa bbbb src/b.ts',
    '1 MM N... 100644 100644 100644 aaaa bbbb src/c.ts',
    '2 R. N... 100644 100644 100644 aaaa bbbb R100 src/new.ts\tsrc/old.ts',
    'u UU N... 100644 100644 100644 100644 aaaa bbbb cccc src/conflict.ts',
    '? notes.txt',
    '! dist/',
  ].join('\n'));
  assert.equal(parsed.staged, 3); // M., MM, R.
  assert.equal(parsed.unstaged, 2); // .M, MM
  assert.equal(parsed.conflicted, 1);
  assert.equal(parsed.untracked, 1);
  assert.equal(parsed.ahead, 2);
  assert.equal(parsed.behind, 3);
  assert.equal(parsed.branch, 'feature');
  assert.equal(parsed.upstream, null);
  const report = run({ status: parsed });
  assert.equal(report.verdict, 'blocked');
  assert.ok(report.blocked.some(entry => entry.code === 'UNRESOLVED_CONFLICT'));
  assert.ok(report.findings.some(entry => entry.code === 'NO_UPSTREAM'));
  assert.ok(report.findings.some(entry => entry.code === 'BEHIND_UPSTREAM'));
  assert.ok(report.findings.some(entry => entry.code === 'AHEAD_OF_UPSTREAM'));
  assert.ok(report.findings.some(entry => entry.code === 'WORKTREE_DIRTY'));
});

test('reports dirtiness separately from a blocked private leak', () => {
  assert.equal(run().verdict, 'clean');
  assert.equal(run({ status: status({ unstaged: 1 }) }).verdict, 'dirty');
  const leak = run({ trackedFiles: ['src/App.tsx', '.iskra/00_IDENTITY.md', '.bodyforge-qa/run/log.txt', '.env.local'] });
  assert.equal(leak.verdict, 'blocked');
  assert.deepEqual(leak.blocked.map(entry => entry.path).sort(),
    ['.bodyforge-qa/run/log.txt', '.env.local', '.iskra/00_IDENTITY.md']);
  assert.equal(leak.blockedCount, 3);
  assert.equal(leak.blockedTruncated, false);
  // Committed audit evidence under docs/audits is intentional, not a leak.
  assert.equal(run({ trackedFiles: ['docs/audits/BF_001/RECEIPT.md'] }).verdict, 'clean');
  // A large leak is capped so the report stays readable.
  const many = run({ trackedFiles: Array.from({ length: 30 }, (_, i) => '.codex/file-' + i) });
  assert.equal(many.blockedCount, 30);
  assert.equal(many.blocked.length, 20);
  assert.equal(many.blockedTruncated, true);
  // An untracked local-only tree is normal and must not block the owner.
  assert.equal(run({ status: status({ untracked: 4 }) }).verdict, 'dirty');
});

test('flags a detached head, a moved origin/main, a dirty lockfile and oversized tracked files', () => {
  const detached = run({ status: status({ detached: true, branch: null }) });
  assert.ok(detached.findings.some(entry => entry.code === 'DETACHED_HEAD'));
  const drift = run({ status: status({ branch: 'main' }), originMain: 'b'.repeat(40) });
  assert.ok(drift.findings.some(entry => entry.code === 'NOT_AT_ORIGIN_MAIN'));
  // A topic branch is not drift.
  const topic = run({ status: status({ branch: 'feat/example' }), originMain: 'b'.repeat(40) });
  assert.ok(!topic.findings.some(entry => entry.code === 'NOT_AT_ORIGIN_MAIN'));
  // A shallow CI checkout has no origin/main ref at all.
  for (const missing of [null, undefined]) {
    const bare = run({ originMain: missing });
    assert.equal(bare.verdict, 'clean');
    assert.ok(bare.findings.some(entry => entry.code === 'NO_ORIGIN_MAIN_REF'));
    assert.ok(!bare.findings.some(entry => entry.code === 'NOT_AT_ORIGIN_MAIN'));
  }
  const lock = run({ lockfileDirty: true });
  assert.ok(lock.findings.some(entry => entry.code === 'LOCKFILE_DIRTY'));
  const large = run({ trackedSizes: { 'public/assets/huge.glb': 21 * 1024 * 1024 } });
  assert.ok(large.findings.some(entry => entry.code === 'LARGE_TRACKED_FILE'));
  assert.equal(large.verdict, 'clean');
});

test('rejects unknown porcelain, a bad head and a non-list of tracked files', () => {
  assert.throws(() => parseStatusV2('??'), { code: 'STATUS_FORMAT' });
  assert.throws(() => parseStatusV2('# branch.ab 1 2'), { code: 'STATUS_FORMAT' });
  assert.throws(() => parseStatusV2('1 XX N... 100644 100644 100644 a b c'), { code: 'STATUS_FORMAT' });
  assert.throws(() => parseStatusV2(null), { code: 'STATUS_FORMAT' });
  assert.throws(() => run({ head: 'nope' }), { code: 'HEAD_INVALID' });
  assert.throws(() => run({ trackedFiles: 'src/App.tsx' }), { code: 'TRACKED_LIST_INVALID' });
});

test('the CLI reports this checkout without touching the revision or the index', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const gitHead = () => spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  const before = gitHead();
  const indexBefore = snapshot(root);
  const output = execOut(root, ['qa/workspace-preflight.mjs']);
  const report = JSON.parse(output);
  assert.equal(report.schema, 1);
  assert.equal(report.head, before);
  assert.match(report.head, /^[0-9a-f]{40,64}$/);
  assert.ok(['clean', 'dirty', 'blocked'].includes(report.verdict));
  assert.ok(Array.isArray(report.findings));
  assert.ok(Array.isArray(report.blocked));
  assert.equal(gitHead(), before);
  // Only the working tree and the index may change; the tool must not create
  // refs, commits, stashes or new files at the repository root.
  assert.deepEqual(snapshot(root), indexBefore);
});

test('CLI reports indexed blob sizes even without origin/main', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-preflight-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  git('init');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(root, 'small.txt'), 'small');
  git('add', 'small.txt');
  git('commit', '-m', 'fixture');
  const large = path.join(root, 'large file.bin');
  fs.writeFileSync(large, Buffer.alloc(21 * 1024 * 1024));
  git('add', 'large file.bin');
  fs.writeFileSync(large, 'working tree differs from index');
  const result = spawnSync(process.execPath, [path.resolve(import.meta.dirname, 'workspace-preflight.mjs')], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 3, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.ok(report.findings.some(f => f.code === 'NO_ORIGIN_MAIN_REF'));
  assert.ok(report.findings.some(f => f.code === 'LARGE_TRACKED_FILE' && f.path === 'large file.bin' && f.bytes === 21 * 1024 * 1024));
});

/** Names and byte counts of tracked files under .git that hold repository state. */
function snapshot(root) {
  const gitDir = path.join(root, '.git');
  if (!fs.statSync(gitDir).isDirectory()) return [];
  const rows = [];
  for (const entry of fs.readdirSync(gitDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!/^(?:HEAD|ORIG_HEAD|index|packed-refs|FETCH_HEAD)$/.test(entry.name)) continue;
    const stats = fs.statSync(path.join(gitDir, entry.name));
    rows.push([entry.name, stats.size, stats.mtimeMs > 0]);
  }
  return rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

function execOut(cwd, args) {
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
  if (![0, 2, 3].includes(result.status)) {
    throw new Error('preflight exit ' + result.status + ': ' + String(result.stderr).slice(0, 200));
  }
  return result.stdout;
}
