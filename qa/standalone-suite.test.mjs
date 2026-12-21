// BF-702: execute the CI recipe against disposable suites, not a copied file list.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const workflow = fs.readFileSync(new URL('../.github/workflows/bodyforge-verification.yml', import.meta.url), 'utf8');
function recipe() {
  const steps = workflow.split(/(?=^ {6}- name: )/m);
  const selected = steps.filter(s => s.startsWith('      - name: Verify all standalone QA tests\n') ||
    s.startsWith('      - name: Verify all standalone QA tests\r\n'));
  assert.equal(selected.length, 1, 'one mandatory standalone QA step must exist');
  const lines = selected[0].trimEnd().split(/\r?\n/);
  assert.equal(lines.length, 2, 'the gate cannot be conditional or continue on error');
  const match = lines[1].match(/^        run: node (qa\/run-loopback-qa\.mjs) (--test) (--test-concurrency=1) "(qa\/\*\*\/\*\.test\.mjs)" "(android\/tests\/\*\*\/\*\.test\.mjs)"$/);
  assert.ok(match, 'use the loopback wrapper and serial Node discovery with quoted, repository-scoped globs');
  const install = workflow.indexOf('        run: npm ci');
  const suite = workflow.indexOf(selected[0]);
  const release = workflow.indexOf('        run: node qa/run-loopback-qa.mjs qa/release-gates.mjs --commit "$env:GITHUB_SHA"');
  assert.ok(install >= 0 && install < suite && suite < release, 'install, standalone suites, then unchanged release gate');
  assert.doesNotMatch(steps[0], /^ {4}(?:if|continue-on-error):/m, 'the verification job must not bypass failures');
  return match.slice(1);
}

function runFixture(t, files) {
  const args = recipe();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bf standalone suite '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
  for (const [relative, source] of Object.entries(files)) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, source, { flag: 'wx' });
  }
  // Execute the actual checked-in CI wrapper in the disposable fixture.
  const wrapper = path.join(root, args[0]);
  fs.mkdirSync(path.dirname(wrapper), { recursive: true });
  fs.copyFileSync(new URL('./run-loopback-qa.mjs', import.meta.url), wrapper, fs.constants.COPYFILE_EXCL);
  // The wrapper's own module dependencies must travel with it.
  for (const dependency of ['qa-failure-lines.mjs']) {
    fs.copyFileSync(new URL('./' + dependency, import.meta.url), path.join(root, 'qa', dependency), fs.constants.COPYFILE_EXCL);
  }
  // A nested test subprocess must run as an independent Node test runner.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:NODE_TEST_CONTEXT|NODE_OPTIONS|NODE_V8_COVERAGE)$/i.test(key)));
  const result = spawnSync(process.execPath, args, {
    cwd: root, env, encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024,
  });
  assert.equal(result.error, undefined, 'runner transport must succeed');
  assert.equal(result.signal, null, 'runner must finish normally');
  return { code: result.status, output: result.stdout + result.stderr };
}
const passing = name => `import test from 'node:test'; test(${JSON.stringify(name)}, () => {});\n`;
const failing = `import test from 'node:test'; test('sentinel failure', () => { throw Error('BF702_EXPECTED_FAILURE'); });\n`;

test('CI requires all standalone suites before the pinned release checks', () => { recipe(); });

test('discovers new and nested QA/native suites without executing application or scratch fixtures', t => {
  const fixtures = {
    'qa/new-top.test.mjs': passing('qa top sentinel'),
    'qa/new-folder/new-nested.test.mjs': passing('qa nested sentinel'),
    'android/tests/new-top.test.mjs': passing('native top sentinel'),
    'android/tests/new-folder/new-nested.test.mjs': passing('native nested sentinel'),
    'qa/not-a-suite.mjs': 'throw Error("non-test helper must not run");',
    'src/out-of-scope.test.mjs': 'throw Error("application suite must not run here");',
    '.bodyforge-qa/out-of-scope.test.mjs': 'throw Error("scratch suite must not run");',
  };
  const result = runFixture(t, fixtures);
  assert.equal(result.code, 0, result.output);
  for (const label of ['qa top sentinel', 'qa nested sentinel', 'native top sentinel', 'native nested sentinel'])
    assert.ok(result.output.includes(label), 'missing suite: ' + label);
  assert.match(result.output, /(?:#|\u2139) tests 4\b/);
});

for (const failingPath of ['qa/new-regression.test.mjs', 'qa/nested/new-regression.test.mjs',
  'android/tests/new-regression.test.mjs', 'android/tests/nested/new-regression.test.mjs']) {
  test('a previously unlisted failure blocks CI: ' + failingPath, t => {
    const result = runFixture(t, {
      'qa/control.test.mjs': passing('qa control'),
      'android/tests/control.test.mjs': passing('native control'),
      [failingPath]: failing,
    });
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /BF702_EXPECTED_FAILURE/);
    assert.ok(result.output.includes('qa control') && result.output.includes('native control'));
  });
}
