import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditRepository, auditStylesheets, composite, contrastRatio, parseColor, requiredRatio,
} from './contrast-audit.mjs';

const sheet = (text, file = 'fixture.css') => [[file, text]];

test('parses sRGB colours in every shipped notation and refuses the rest', () => {
  assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseColor('#00000080'), { r: 0, g: 0, b: 0, a: 128 / 255 });
  assert.deepEqual(parseColor('rgb(17, 34, 51)'), { r: 17, g: 34, b: 51, a: 1 });
  assert.deepEqual(parseColor('rgba(17 34 51 / 0.5)'), { r: 17, g: 34, b: 51, a: 0.5 });
  assert.equal(parseColor('currentColor'), null);
  assert.equal(parseColor('12px'), null);
  assert.throws(() => parseColor('hsl(200 50% 50%)'), { code: 'HSL_UNSUPPORTED' });
});

test('computes WCAG ratios and composites translucent text over its surface', () => {
  const white = parseColor('#fff');
  const black = parseColor('#000');
  assert.equal(Math.round(contrastRatio(white, black) * 100) / 100, 21);
  assert.equal(Math.round(contrastRatio(white, white) * 100) / 100, 1);
  const half = composite({ r: 255, g: 255, b: 255, a: 0.5 }, { r: 0, g: 0, b: 0, a: 1 });
  assert.deepEqual(half, { r: 127.5, g: 127.5, b: 127.5, a: 1 });
});

test('applies the large-text threshold only when the size is declared', () => {
  assert.deepEqual(requiredRatio(new Map([['font-size', '16px']])), { required: 4.5, large: false, known: true });
  assert.deepEqual(requiredRatio(new Map([['font-size', '24px']])), { required: 3, large: true, known: true });
  assert.deepEqual(requiredRatio(new Map([['font-size', '19px'], ['font-weight', '700']])), { required: 3, large: true, known: true });
  assert.deepEqual(requiredRatio(new Map([['font-size', '19px'], ['font-weight', '400']])), { required: 4.5, large: false, known: true });
  assert.deepEqual(requiredRatio(new Map([['font-size', '1.2rem']])), { required: 4.5, large: false, known: false });
});

test('fails a low-contrast pair and passes a compliant one', () => {
  const fail = auditStylesheets(sheet('.muted { color: #777; background: #888; }'));
  assert.equal(fail.status, 'BF403_CONTRAST_AA_LOCAL_FAIL');
  assert.deepEqual(fail.violations.map(row => [row.selector, row.rough ?? row.ratio]), [['.muted', 1.26]]);
  const pass = auditStylesheets(sheet('.strong { color: #f2f5fa; background: #101923; }'));
  assert.equal(pass.status, 'BF403_CONTRAST_AA_LOCAL_PASS');
  assert.equal(pass.checked, 1);
});

test('resolves design tokens and refuses to judge themed tokens', () => {
  const resolved = auditStylesheets(sheet(':root { --ink: #0b0b0b; --paper: #fdfdfd; }\n.body { color: var(--ink); background: var(--paper); }'));
  assert.equal(resolved.checked, 1);
  const themed = auditStylesheets(sheet([
    ':root { --ink: #fafafa; }',
    '[data-theme="day"] { --ink: #101010; }',
    ':root { --paper: #0d1117; }',
    '.body { color: var(--ink); background: var(--paper); }',
  ].join('\n')));
  assert.equal(themed.checked, 0);
  assert.equal(themed.status, 'BF403_CONTRAST_AA_LOCAL_PASS');
  assert.deepEqual(themed.details.unverifiable.map(row => row.reason), ['THEMED_TOKEN']);
});

test('keeps gradients and translucent surfaces unverifiable instead of assuming', () => {
  const gradient = auditStylesheets(sheet('.a { color: #fff; background: linear-gradient(#000, #111); }'));
  assert.deepEqual(gradient.details.unverifiable.map(row => row.reason), ['SURFACE_NOT_A_FLAT_COLOR']);
  const translucent = auditStylesheets(sheet('.b { color: #fff; background: rgb(0 0 0 / 0.4); }'));
  assert.deepEqual(translucent.details.unverifiable.map(row => row.reason), ['SURFACE_TRANSLUCENT_OR_UNRESOLVED']);
  const inherited = auditStylesheets(sheet('.c { color: #fff; }'));
  assert.deepEqual(inherited.details.unverifiable.map(row => row.reason), ['SURFACE_NOT_DECLARED']);
  assert.equal(inherited.checked, 0);
});

test('composites alpha text, exempts inactive controls, honours and expires exceptions', () => {
  const alpha = auditStylesheets(sheet('.a { color: rgb(255 255 255 / 0.55); background: #0a1018; }'));
  assert.equal(alpha.checked, 1);
  const disabled = auditStylesheets(sheet('.q:disabled { color: #8f7a69; background: #2a231f; }'));
  assert.equal(disabled.checked, 0);
  assert.deepEqual(disabled.details.exempt.map(row => row.exemption), ['inactive-control']);
  const declared = auditStylesheets(sheet('.low { color: #777; background: #888; }'), {
    exceptions: { 'fixture.css::.low': { reason: 'owner-approved placeholder art' } },
  });
  assert.equal(declared.status, 'BF403_CONTRAST_AA_LOCAL_PASS');
  assert.deepEqual(declared.details.exempt.map(row => row.exemption), ['declared-exception']);
  const stale = auditStylesheets(sheet('.fine { color: #fff; background: #000; }'), { exceptions: { 'fixture.css::.gone': { reason: 'x' } } });
  assert.equal(stale.status, 'BF403_CONTRAST_AA_LOCAL_FAIL');
  assert.equal(stale.violations[0].staleException, true);
});

test('the shipped stylesheets pass the AA gate at HEAD', () => {
  const report = auditRepository(process.cwd());
  assert.equal(report.status, 'BF403_CONTRAST_AA_LOCAL_PASS');
  assert.ok(report.checked >= 40, 'expected the gate to actually check pairs, got ' + report.checked);
  assert.deepEqual(report.violations, []);
  // The blind spot is named, not hidden: rules whose surface or theme cannot be
  // resolved without a layout engine are reported as unverifiable.
  assert.ok(report.unverifiable > 0);
  assert.ok(report.details.unverifiable.every(row => typeof row.reason === 'string'));
});
