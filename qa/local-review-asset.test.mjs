import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPinnedReviewAsset } from './local-review-asset.ts';
import { localAvatarHeadReview } from './local-avatar-head-review.ts';
import { localAvatarGroomReview } from './local-avatar-groom-review.ts';
import { localAvatarFoundationReview } from './local-avatar-foundation-review.ts';

const payload = Buffer.from('synthetic BODYFORGE review asset');
const digest = createHash('sha256').update(payload).digest('hex');
const name = '.bodyforge-qa/review/pinned.bin';
const dirLink = process.platform === 'win32' ? 'junction' : 'dir';

function fixture(t) {
  const sandbox = mkdtempSync(join(tmpdir(), 'bodyforge-review-boundary-'));
  t.after(() => rmSync(sandbox, { recursive: true, force: true }));
  const root = join(sandbox, 'project');
  const review = join(root, '.bodyforge-qa', 'review');
  const outside = join(sandbox, 'outside');
  mkdirSync(review, { recursive: true });
  mkdirSync(outside);
  writeFileSync(join(review, 'pinned.bin'), payload);
  writeFileSync(join(outside, 'pinned.bin'), payload);
  return { root, review, outside };
}

test('reads exact canonical pinned bytes', t => {
  const { root } = fixture(t);
  assert.deepEqual(readPinnedReviewAsset(root, name, payload.length, digest), payload);
});

test('rejects changed hash, size, missing bytes and excessive declared size', t => {
  const { root } = fixture(t);
  assert.throws(() => readPinnedReviewAsset(root, name, payload.length, '0'.repeat(64)));
  assert.throws(() => readPinnedReviewAsset(root, name, payload.length + 1, digest));
  assert.throws(() => readPinnedReviewAsset(root, '.bodyforge-qa/review/missing.bin', payload.length, digest));
  assert.throws(() => readPinnedReviewAsset(root, name, 16 * 1024 * 1024 + 1, digest));
});

test('rejects traversal and non-review paths before reading', t => {
  const { root } = fixture(t);
  for (const candidate of [
    '../outside/pinned.bin', '.bodyforge-qa/../../outside/pinned.bin',
    '.bodyforge-qa/review/../review/pinned.bin', 'public/pinned.bin',
    '.bodyforge-qa/review/pinned.bin:stream', '.bodyforge-qa/review/pinned.bin.',
  ]) assert.throws(() => readPinnedReviewAsset(root, candidate, payload.length, digest));
});

test('rejects an external parent junction even if bytes match the pin', t => {
  const { root, outside } = fixture(t);
  symlinkSync(outside, join(root, '.bodyforge-qa', 'alias'), dirLink);
  assert.throws(() => readPinnedReviewAsset(root, '.bodyforge-qa/alias/pinned.bin', payload.length, digest));
});

test('rejects internal directory aliases even if bytes match the pin', t => {
  const { root, review } = fixture(t);
  symlinkSync(review, join(root, '.bodyforge-qa', 'alias'), dirLink);
  assert.throws(() => readPinnedReviewAsset(root, '.bodyforge-qa/alias/pinned.bin', payload.length, digest));
});

test('rejects hard-linked files even if bytes match the pin', t => {
  const { root, review, outside } = fixture(t);
  linkSync(join(outside, 'pinned.bin'), join(review, 'hardlink.bin'));
  assert.throws(() => readPinnedReviewAsset(root, '.bodyforge-qa/review/hardlink.bin', payload.length, digest));
});

const reviewRoutes = [
  ['head', localAvatarHeadReview, '/_bodyforge/review/head-volume-v4.json'],
  ['groom', localAvatarGroomReview, '/_bodyforge/review/groom-v3.glb'],
  ['foundation', localAvatarFoundationReview, '/_bodyforge/review/foundation-v3.glb'],
];

function invoke(plugin, root, route, overrides = {}) {
  let middleware;
  plugin().configureServer({
    config: { root },
    middlewares: { use(handler) { middleware = handler; } },
  });
  const headers = {};
  const request = {
    url: route, method: 'GET', headers: { host: '127.0.0.1:5173' },
    socket: { remoteAddress: '127.0.0.1' }, ...overrides,
  };
  const response = {
    statusCode: 200, body: undefined,
    setHeader(key, value) { headers[key.toLowerCase()] = value; },
    end(body) { this.body = body; },
  };
  let next = 0;
  middleware(request, response, () => next++);
  return { status: response.statusCode, body: response.body, headers, next };
}

for (const [label, plugin, route] of reviewRoutes) {
  test(label + ' review route rejects untrusted requests and missing pinned assets', t => {
    const { root } = fixture(t);
    const denied = [
      { socket: { remoteAddress: '192.0.2.1' } },
      { headers: { host: 'example.invalid' } },
      { headers: { host: '127.0.0.1:5173', 'x-forwarded-for': '192.0.2.1' } },
      { headers: { host: '127.0.0.1:5173', origin: 'https://example.invalid' } },
      { method: 'POST' },
      { url: route + '?raw' },
    ];
    for (const overrides of denied) {
      const result = invoke(plugin, root, route, overrides);
      assert.equal(result.status, 403);
      assert.equal(result.body, 'Forbidden');
      assert.equal(result.headers['cache-control'], 'no-store');
      assert.equal(result.next, 0);
    }
    const missing = invoke(plugin, root, route);
    assert.equal(missing.status, 404);
    assert.equal(missing.body, 'Review unavailable');
    assert.equal(missing.headers['cache-control'], 'no-store');
    assert.equal(missing.headers['x-content-type-options'], 'nosniff');
    assert.equal(missing.next, 0);
    assert.equal(invoke(plugin, root, '/unrelated').next, 1);
  });
}
