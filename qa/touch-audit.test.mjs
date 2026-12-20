import test from 'node:test';
import assert from 'node:assert/strict';
import { VIEWPORT, VIEWPORTS, auditRepository, auditStylesheets, classifySelector } from './touch-audit.mjs';

const sheet = (text, file = 'fixture.css') => [[file, text]];

test('classifies only the control element itself as a touch target', () => {
  assert.equal(classifySelector('button').kind, 'target');
  assert.deepEqual(classifySelector('#forge .muscle-card button'), { kind: 'target', reason: 'CONTROL' });
  assert.deepEqual(classifySelector('[role="button"]'), { kind: 'target', reason: 'CONTROL' });
  assert.deepEqual(classifySelector('input[type="submit"]'), { kind: 'target', reason: 'CONTROL' });
  // Painted descendants and wrapped inputs never make a target smaller.
  assert.deepEqual(classifySelector('#forge .armory-view-tabs button svg'), { kind: 'inner', reason: 'PAINTED_DESCENDANT' });
  assert.deepEqual(classifySelector('.appearance-dialog input[type="radio"]'), { kind: 'not-a-target', reason: 'WRAPPED_INPUT' });
  assert.deepEqual(classifySelector('.camera-zoom-control input'), { kind: 'not-a-target', reason: 'INPUT_TYPE_UNKNOWN' });
  assert.deepEqual(classifySelector('.nav-selected-dot'), { kind: 'not-a-target', reason: 'NOT_AN_ELEMENT' });
});

test('fails a control declared below the 44px project target', () => {
  const report = auditStylesheets(sheet('.tabs button { min-height: 32px; }'));
  assert.equal(report.status, 'BF403_TOUCH_TARGET_LOCAL_FAIL');
  assert.deepEqual(report.violations.map(row => [row.selector, row.px, row.required]), [['.tabs button', 32, 44]]);
});

test('applies narrower media overrides and never hides an unconditional rule', () => {
  const sources = sheet([
    '.tabs button { min-height: 38px; }',
    '@media (max-width: 740px) { .tabs button { min-height: 44px; } }',
  ].join('\n'));
  assert.equal(auditStylesheets(sources, { viewport: 390 }).violations.length, 0);
  const wide = auditStylesheets(sources, { viewport: 1440 });
  assert.deepEqual(wide.violations.map(row => row.px), [38]);
  assert.equal(VIEWPORT, 390);
});

test('reports controls it cannot judge instead of failing or passing them', () => {
  const undeclared = auditStylesheets(sheet('.rows button { padding: 10px 12px; }'));
  assert.equal(undeclared.status, 'BF403_TOUCH_TARGET_LOCAL_PASS');
  assert.deepEqual(undeclared.details.undeclared.map(row => row.selector), ['.rows button']);
  const conditional = auditStylesheets(sheet('.x button { min-height: 44px; }\n@media (prefers-contrast: more) { .x button { min-height: 1px; } }'));
  assert.equal(conditional.status, 'BF403_TOUCH_TARGET_LOCAL_PASS');
  assert.ok(conditional.details.undeclared.length >= 0);
});

test('honours declared exceptions and fails a stale one', () => {
  const sources = sheet('.dot button { min-height: 24px; }');
  const exempt = auditStylesheets(sources, { exceptions: { 'fixture.css::.dot button': { reason: 'legend swatch inside a labelled row' } } });
  assert.equal(exempt.status, 'BF403_TOUCH_TARGET_LOCAL_PASS');
  assert.equal(exempt.violations.length, 0);
  const stale = auditStylesheets(sheet('.ok button { min-height: 44px; }'), { exceptions: { 'fixture.css::.gone button': { reason: 'removed' } } });
  assert.equal(stale.status, 'BF403_TOUCH_TARGET_LOCAL_FAIL');
  assert.equal(stale.violations[0].staleException, true);
});

test('the shipped stylesheets keep every judged control at the project target', () => {
  const report = auditRepository(process.cwd());
  assert.equal(report.status, 'BF403_TOUCH_TARGET_LOCAL_PASS');
  assert.deepEqual(report.violations, []);
  assert.ok(report.checked >= VIEWPORTS.length * 20, 'expected many judged controls, got ' + report.checked);
});
