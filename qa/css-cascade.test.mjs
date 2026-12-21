import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CssError, declarations, collectTokens, effectiveDeclarations, mediaAppliesAt, mergeSelectors,
  parseCss, referencedTokens, resolveValue,
} from './css-cascade.mjs';

const css = (text, file = 'fixture.css') => parseCss(text, file);

test('parses flat rules, nested at-rules and records the condition text', () => {
  const rules = css([
    ':root { --ink: #fff; }',
    '@media (max-width: 740px) { .a { color: red; } }',
    '@supports (display: grid) { @media (min-width: 320px) { .b { color: blue; } } }',
  ].join('\n'));
  assert.deepEqual(rules.map(rule => [rule.condition, rule.selectors.join('|')]), [
    ['', ':root'],
    ['@media (max-width: 740px)', '.a'],
    ['@supports (display: grid) @media (min-width: 320px)', '.b'],
  ]);
});

test('keeps comments out, splits selector lists and fails closed on unbalanced braces', () => {
  const rules = css('/* note { } */ .a, .b ,  .c { color: #000; }');
  assert.deepEqual(rules[0].selectors, ['.a', '.b', '.c']);
  assert.throws(() => css('.broken { color: #000;'), { code: 'CSS_UNBALANCED' });
  assert.ok(new CssError('X') instanceof Error);
});

test('declarations are last-one-wins per property and ignore noise', () => {
  const map = declarations('color: #111; COLOR: #222; broken; :#333; padding: 0');
  assert.equal(map.get('color'), '#222');
  assert.equal(map.get('padding'), '0');
  assert.equal(map.size, 2);
});

test('custom properties remember their scopes and report theme variants', () => {
  const rules = css(':root { --ink: #fff; --gap: 4px; }\n[data-theme="dark"] { --ink: #000; }');
  const { tokens, themes, conflicts } = collectTokens(rules);
  assert.equal(tokens.get('--gap'), '4px');
  assert.deepEqual([...themes], ['--ink']);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(referencedTokens('1px solid var(--a) var( --b )'), ['--a', '--b']);
});

test('resolves var chains and their fallbacks, and refuses unknown tokens', () => {
  const tokens = new Map([['--a', 'var(--b)'], ['--b', '#123456']]);
  assert.equal(resolveValue('var(--a)', tokens), '#123456');
  assert.equal(resolveValue('var(--missing, #abcdef)', tokens), '#abcdef');
  assert.equal(resolveValue('var(--missing)', tokens), null);
  assert.throws(() => resolveValue('var(--loop)', new Map([['--loop', 'var(--loop)']])), { code: 'VAR_DEPTH' });
});

test('merges selectors across files but keeps media conditions separate', () => {
  const rules = [
    ...css('.x { color: #111; }', 'a.css'),
    ...css('.x { color: #222; }', 'b.css'),
    ...css('@media (max-width: 740px) { .x { color: #333; } }', 'b.css'),
  ];
  const merged = mergeSelectors(rules);
  const base = merged.find(entry => !entry.condition);
  const narrow = merged.find(entry => entry.condition);
  assert.equal(base.declared.get('color'), '#222');
  assert.equal(base.file, 'b.css');
  assert.equal(narrow.declared.get('color'), '#333');
});

test('answers media queries for widths, refuses features it cannot evaluate', () => {
  assert.equal(mediaAppliesAt('', 390), true);
  assert.equal(mediaAppliesAt('@media (max-width: 740px)', 390), true);
  assert.equal(mediaAppliesAt('@media (max-width: 740px)', 900), false);
  assert.equal(mediaAppliesAt('@media (min-width: 320px) and (max-width: 740px)', 390), true);
  assert.equal(mediaAppliesAt('@media (prefers-reduced-motion: reduce)', 390), null);
  assert.equal(mediaAppliesAt('@media print', 390), null);
  assert.equal(mediaAppliesAt('@supports (display: grid)', 390), null);
  // A comma list applies when any clause applies.
  assert.equal(mediaAppliesAt('@media (max-width: 320px), (min-width: 1200px)', 1440), true);
});

test('effective declarations apply narrower overrides in cascade order', () => {
  const entries = mergeSelectors([
    ...css('.t { min-height: 40px; }', 'a.css'),
    ...css('@media (max-width: 740px) { .t { min-height: 44px; } }', 'b.css'),
  ]);
  assert.equal(effectiveDeclarations(entries, 1440).declared.get('min-height'), '40px');
  assert.equal(effectiveDeclarations(entries, 390).declared.get('min-height'), '44px');
  const unknown = effectiveDeclarations(mergeSelectors(css('@media (prefers-contrast: more) { .t { min-height: 48px; } }')), 390);
  assert.deepEqual(unknown.unknownConditions, ['@media (prefers-contrast: more)']);
});
