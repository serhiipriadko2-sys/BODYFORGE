import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {expectedShellKeys,expectedTrainingCount,allPinsServedByWorker} from './rollback-probe-inventory.mjs';
import {offlineManifestForFiles,POSE_RUNTIME_PINS,OFFLINE_WORKER_FILE} from './offline-worker-build.mjs';
import {MODEL_REQUIREMENT} from './offline-pose-pack.mjs';

const files = [
  {path:'index.html',bytes:1,sha256:'a'.repeat(64)},
  {path:'manifest.webmanifest',bytes:1,sha256:'b'.repeat(64)},
  {path:'assets/index-Abcd_123.js',bytes:1,sha256:'c'.repeat(64)},
  ...POSE_RUNTIME_PINS.map(p=>({path:p.key.slice(1),bytes:p.bytes,sha256:p.sha256})),
];
const workerPath='/'+OFFLINE_WORKER_FILE;
const keys = [...files.map(f=>'/'+f.path),workerPath];
const pins = [...POSE_RUNTIME_PINS, {key:MODEL_REQUIREMENT.url}];

test('shell excludes runtime; training inventory counts local pins only once',()=>{
  const shell=offlineManifestForFiles(files,'shell');
  const training=offlineManifestForFiles(files,'training');
  assert.deepEqual(expectedShellKeys(keys,workerPath,POSE_RUNTIME_PINS),shell.entries.map(e=>e.key).sort());
  assert.equal(expectedTrainingCount(keys,workerPath,pins),training.entries.length);
  assert.equal(training.entries.length,files.length+1);
  assert.equal(expectedTrainingCount(keys,workerPath,pins.slice(0,-1)),files.length);
  assert.equal(expectedTrainingCount(keys,workerPath,[...pins,pins[0]]),training.entries.length);
});

test('browser response URLs must contain all local and remote pins',()=>{
  const origin='http://127.0.0.1:12345';
  const responses=new Set(pins.map(p=>new URL(p.key,origin).href));
  assert.equal(allPinsServedByWorker(pins,responses,origin),true);
  responses.delete(new URL(pins[0].key,origin).href);
  assert.equal(allPinsServedByWorker(pins,responses,origin),false);
  responses.add(pins[0].key); // relative paths do not match CDP's absolute URLs
  assert.equal(allPinsServedByWorker(pins,responses,origin),false);
});

test('actual training-probe seed label matches the strict transcript verifier',()=>{
  const producer=fs.readFileSync(new URL('./historical-rollback-compatibility-e2e.mjs',import.meta.url),'utf8');
  const verifier=fs.readFileSync(new URL('./release-rollback-gate-core.mjs',import.meta.url),'utf8');
  const label=producer.match(/check\(seeded\.count===7&&!seeded\.committed,'([^']+)'\)/)?.[1];
  assert.ok(label);
  assert.ok(verifier.includes(JSON.stringify(label)));
});
