import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_LINE, annotationLines, failureLines, sanitizeLine } from './qa-failure-lines.mjs';

test('sanitizes control characters, collapses whitespace and caps length', () => {
  assert.equal(sanitizeLine('  a\u0000b\t\tc  '), 'a b c');
  assert.equal(sanitizeLine('x'.repeat(MAX_LINE + 50)).length, MAX_LINE);
  assert.ok(sanitizeLine('x'.repeat(MAX_LINE + 50)).endsWith('…'));
  assert.equal(sanitizeLine(null), '');
});

test('keeps only failure reasons and never a credential or a URL', () => {
  const output = [
    'PASS click .mobile-nav',
    'BODYFORGE_UI_POLISH_VERIFY_FAIL Error: FAIL No page horizontal overflow: 320 forge',
    '    at check (file:///qa/interface-polish-e2e.mjs:35:1)',
    'BODYFORGE_NET_FAIL https://example.invalid/upload',
    'BODYFORGE_AUTH token=abc123',
    'Error: TIMEOUT tab forge',
    'PASS outro',
  ].join('\n');
  assert.deepEqual(failureLines(output), [
    'BODYFORGE_UI_POLISH_VERIFY_FAIL Error: FAIL No page horizontal overflow: 320 forge',
    'Error: TIMEOUT tab forge',
  ]);
});

test('treats a non-zero gate exit as a failure reason even without a marker', () => {
  assert.deepEqual(failureLines('BODYFORGE_QA_EXIT synthetic-pwa 1'), ['BODYFORGE_QA_EXIT synthetic-pwa 1']);
  assert.deepEqual(failureLines('BODYFORGE_QA_EXIT synthetic-pwa 0'), []);
});

test('bounds the number of reasons and de-duplicates them', () => {
  const many = Array.from({ length: 20 }, (_, index) => 'Error: FAIL case ' + (index % 5)).join('\n');
  assert.deepEqual(failureLines(many), [
    'Error: FAIL case 0', 'Error: FAIL case 1', 'Error: FAIL case 2', 'Error: FAIL case 3', 'Error: FAIL case 4',
  ]);
});

test('formats annotations with a bounded title and an explicit fallback', () => {
  assert.deepEqual(annotationLines('synthetic-pwa', [], 'exit 1 without a marked failure line'),
    ['::error title=synthetic-pwa::exit 1 without a marked failure line']);
  assert.deepEqual(annotationLines('gate:name', ['Error: FAIL 5% done']), ['::error title=gate name::Error: FAIL 5%25 done']);
  assert.deepEqual(annotationLines('x'.repeat(200), []), []);
});
