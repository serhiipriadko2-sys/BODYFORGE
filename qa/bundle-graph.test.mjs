import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { inspectBundleGraph, verifyBundleGraphBudget } from './bundle-graph.mjs';

const entryName = 'index-aaaaaaaa.js', avatarName = 'Avatar3D-bbbbbbbb.js';
const pose = 'vision_bundle-cccccccc.js', shared = 'shared-dddddddd.js';
const helper = 'helper-eeeeeeee.js', preload = 'preload-ffffffff.js';
const avatarOnly = 'three-gggggggg.js';
const entry = `import './${helper}'; export const avatar=()=>import('./${avatarName}');`;
const html = extra => `<script type="module" crossorigin src="/assets/${entryName}"></script>${extra ?? ''}`;
function fixture(overrides = {}, extra = '') {
  const texts = {
    [entryName]: entry,
    [helper]: `export {x} from './${shared}'; export const pose=()=>import('./${pose}');`,
    [shared]: `import './${helper}'; export const x=1;`,
    [preload]: `import './${shared}'; export const y=2;`,
    [avatarName]: `import './${entryName}'; import './${avatarOnly}';`,
    [avatarOnly]: 'export const material=42;',
    [pose]: 'export const pose=42;',
    ...overrides,
  };
  return { html: html(extra), entryName, avatarName, lazyNames: [pose],
    chunks: new Map(Object.entries(texts).map(([name, text]) => [name, Buffer.from(text)])) };
}
const total = (f, files, gzip = false) => files.reduce((n, name) => n +
  (gzip ? gzipSync(f.chunks.get(name)).length : f.chunks.get(name).length), 0);

test('counts the transitive entry and preload graph once, including cycles and reexports', () => {
  const f = fixture({}, `<link href='/assets/${preload}' rel='MODULEPRELOAD' crossorigin>`);
  const result = inspectBundleGraph(f);
  assert.deepEqual(result.initial.files, [entryName, helper, preload, shared].sort());
  assert.equal(result.initial.bytes, total(f, result.initial.files));
  assert.equal(result.initial.gzipBytes, total(f, result.initial.files, true));
  assert.deepEqual(result.avatarAdditional.files, [avatarName, avatarOnly].sort());
  assert.equal(result.avatarAdditional.bytes, total(f, result.avatarAdditional.files));
  assert.equal(result.avatarAdditional.gzipBytes, total(f, result.avatarAdditional.files, true));
});
test('rejects a lazy module entering through a transitive static reexport', () => {
  const f = fixture({ [shared]: `export {pose} from './${pose}'; export const x=1;` });
  assert.throws(() => inspectBundleGraph(f), /Lazy feature in initial static\/preload closure/);
});
test('rejects the avatar arriving via preload or through another preload dependency', () => {
  for (const extra of [
    `<link rel="modulepreload" href="/assets/${avatarName}">`,
    `<link href="/assets/${avatarName}" as="script" rel="preload">`,
    `<link rel="modulepreload" href="/assets/${preload}">`,
  ]) {
    const f = fixture({ [preload]: `import './${avatarName}';` }, extra);
    assert.throws(() => inspectBundleGraph(f), /Lazy feature in initial static\/preload closure/);
  }
});
// HTML decodes character references in all three attribute quoting modes.
// The generated-shell gate deliberately refuses nonliteral resource attributes.
for (const [label, attributes] of [
  ['decimal rel', 'rel="modulepre&#108;oad"'],
  ['hex rel', "rel='modulepre&#x6c;oad'"],
  ['unquoted rel', 'rel=modulepre&#108;oad'],
  ['named separator', 'rel="stylesheet&Tab;modulepreload"'],
  ['encoded preload destination', 'rel="preload" as="scr&#105;pt"'],
]) {
  test('resource attributes fail closed for '+label, () => {
    const f=fixture({}, '<link '+attributes+' href="/assets/'+avatarName+'">');
    assert.throws(()=>inspectBundleGraph(f),/Unsupported generated resource attribute/);
  });
}
test('unsupported preload destinations cannot conceal early JavaScript fetches',()=>{
  for (const [destination, href] of [
    ['fetch', '/assets/'+avatarName],
    ['FETCH', '/assets/'+pose],
    ['fetch', '/assets/'+avatarName+'?v=1'],
    ['image', '/assets/'+avatarName],
  ]) {
    const f=fixture({}, '<link rel="preload" as="'+destination+'" crossorigin href="'+href+'">');
    assert.throws(()=>inspectBundleGraph(f));
  }
});
test('literal script preload remains part of the measured initial graph',()=>{
  const f=fixture({}, '<link rel="preload" as="SCRIPT" href="/assets/'+preload+'">');
  assert.deepEqual(inspectBundleGraph(f).initial.files,[entryName,helper,preload,shared].sort());
});
test('ordinary non-preload shell resource links remain supported',()=>{
  const f=fixture({}, '<link rel="stylesheet" href="/assets/index.css"><link rel="icon" href="/favicon.svg">');
  assert.deepEqual(inspectBundleGraph(f).initial.files,[entryName,helper,shared].sort());
});
test('ordinary entity references in nonresource text remain supported',()=>{
  const f=fixture({}, '<meta name="description" content="Training &amp; recovery"><title>Training &amp; recovery</title>');
  assert.equal(inspectBundleGraph(f).initial.files.includes(avatarName),false);
});
test('a chunk name in a string or comment is not an on-demand import', () => {
  const f = fixture({ [entryName]: `import './${helper}'; export const marker="./${avatarName}"; /* import('./${avatarName}') */` });
  assert.throws(() => inspectBundleGraph(f), /Missing literal on-demand import/);
});
test('a commented preload is not an initial fetch', () => {
  const f = fixture({}, `<!-- <link rel="modulepreload" href="/assets/${avatarName}"> -->`);
  assert.equal(inspectBundleGraph(f).initial.files.includes(avatarName), false);
});
test('missing chunks, path traversal, external static imports, and invalid JS fail closed', () => {
  for (const text of [
    "import './missing.js';",
    "import '../outside.js';",
    "import 'https://example.invalid/x.js';",
    "export const = ;",
  ]) {
    assert.throws(() => inspectBundleGraph(fixture({ [shared]: text })),
      /Missing emitted JS chunk|Unexpected JS chunk reference|Cannot parse emitted JavaScript/);
  }
});
test('rejects unexpected script roots, duplicate attributes and remote preloads', () => {
  for (const extra of [
    '<script type="module">import("elsewhere")</script>',
    `<link rel="modulepreload" href="/assets/${preload}" href="/assets/${shared}">`,
    '<link rel="modulepreload" href="https://example.invalid/x.js">',
  ]) assert.throws(() => inspectBundleGraph(fixture({}, extra)));
});
test('splitting a payload cannot bypass the aggregate raw or gzip budget', () => {
  const f = fixture({ [helper]: `export {x} from './${shared}'; export const pose=()=>import('./${pose}'); export const pad='${'a'.repeat(160)}';` });
  const result = inspectBundleGraph(f);
  const budget = { initialBytes: result.initial.bytes, initialGzipBytes: result.initial.gzipBytes,
    avatarAdditionalBytes: result.avatarAdditional.bytes, avatarAdditionalGzipBytes: result.avatarAdditional.gzipBytes };
  assert.deepEqual(verifyBundleGraphBudget(result, budget), budget);
  assert.ok([...result.initial.files].every(name => f.chunks.get(name).length < result.initial.bytes - 1));
  assert.throws(() => verifyBundleGraphBudget(result, { ...budget, initialBytes: budget.initialBytes - 1 }), /initialBytes/);
  assert.throws(() => verifyBundleGraphBudget(result, { ...budget, initialGzipBytes: budget.initialGzipBytes - 1 }), /initialGzipBytes/);
  assert.throws(() => verifyBundleGraphBudget(result, { ...budget, avatarAdditionalBytes: budget.avatarAdditionalBytes - 1 }), /avatarAdditionalBytes/);
  assert.throws(() => verifyBundleGraphBudget(result, { ...budget, avatarAdditionalGzipBytes: budget.avatarAdditionalGzipBytes - 1 }), /avatarAdditionalGzipBytes/);
});

test('malformed comment cannot conceal active generated markup', () => {
  const active = '<link rel="modulepreload" href="/assets/' + avatarName + '">';
  for (const extra of ['<!-->' + active + '-->', '<!--->' + active + '-->',
    '<!-- text --!>' + active + '-->', '<!-- <!-- nested -->', '<!-- unclosed']) {
    assert.throws(() => inspectBundleGraph(fixture({}, extra)));
  }
});
test('comment boundaries cannot synthesize a generated script tag', () => {
  const f = fixture();
  f.html = '<scr<!-- gap -->ipt type="module" src="/assets/' + entryName + '"></script>';
  assert.throws(() => inspectBundleGraph(f));
});
test('a comment marker inside a quoted attribute cannot conceal a real preload', () => {
  const extra = '<meta content="<!-- marker"><link rel="modulepreload" href="/assets/' + avatarName + '"><!-- ordinary -->';
  assert.throws(() => inspectBundleGraph(fixture({}, extra)), /Lazy feature in initial static\/preload closure/);
});
test('ordinary comments and quoted comment markers retain valid generated roots', () => {
  const f = fixture({}, '<meta content="<!-- marker -->"><!----><!-- ignored <link rel="modulepreload" href="/assets/' + avatarName + '"> -->');
  assert.equal(inspectBundleGraph(f).initial.files.includes(avatarName), false);
});

test('unsupported HTML contexts and inline script contents fail closed', () => {
  for (const extra of ['<textarea>ignored</textarea>', '<template></template>',
    '<svg></svg>', '<script type="module" src="/assets/' + entryName + '">unexpected</script>']) {
    assert.throws(() => inspectBundleGraph(fixture({}, extra)));
  }
});
