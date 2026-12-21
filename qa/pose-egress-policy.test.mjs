import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {POSE_CONNECT_META,POSE_CONNECT_POLICY,DOCUMENT_RESOURCE_DIRECTIVES,verifyPoseConnectHtml,verifyPoseConnectSources} from './pose-egress-policy.mjs';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const app=fs.readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
const assets=fs.readFileSync(new URL('../src/lib/poseRuntimeAssets.ts',import.meta.url),'utf8');
test('authored policy is exact and matches application and pinned SDK assets',()=>assert.equal(verifyPoseConnectSources(html,app,assets),true));
test('production serialization preserves policy',()=>assert.equal(verifyPoseConnectHtml(html.replace(POSE_CONNECT_META,POSE_CONNECT_META.replace(/\s*\/>$/,'>'))),true));
test('broader destinations, telemetry and altered pinned URLs fail closed',()=>{
  for(const bad of ["connect-src *","connect-src 'self' https:",POSE_CONNECT_POLICY+' https://odml.pa.googleapis.com',
    // Re-allowlisting the retired pose CDN must fail closed after BF-603.
    POSE_CONNECT_POLICY.replace("connect-src 'self' ","connect-src 'self' https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm/ "),
    POSE_CONNECT_POLICY.replace("connect-src 'self'","connect-src 'self' https:"),
    POSE_CONNECT_POLICY.replace('/float16/1/','/float16/latest/')]){
    assert.throws(()=>verifyPoseConnectHtml(html.replace(POSE_CONNECT_POLICY,bad)),/allowlist/);
  }
});
test('missing, duplicate, misplaced or late policy rejected',()=>{
  assert.throws(()=>verifyPoseConnectHtml(html.replace(POSE_CONNECT_META,'')),/exactly one/);
  assert.throws(()=>verifyPoseConnectHtml(html.replace(POSE_CONNECT_META,POSE_CONNECT_META+POSE_CONNECT_META)),/exactly one/);
  assert.throws(()=>verifyPoseConnectHtml(html.replace(POSE_CONNECT_META,'').replace('<body>','<body>'+POSE_CONNECT_META)),/head/);
  assert.throws(()=>verifyPoseConnectHtml(html.replace(POSE_CONNECT_META,'<script src="/other.js"></script>'+POSE_CONNECT_META)),/precedes/);
});
test('application asset URL drift rejected',()=>{
  assert.throws(()=>verifyPoseConnectSources(html,app.replace('/float16/1/','/float16/2/'),assets),/changed/);
  assert.throws(()=>verifyPoseConnectSources(html,app.replace('const WASM_URL','const OTHER_URL'),assets),/unique/);
  assert.throws(()=>verifyPoseConnectSources(html,app.replace('const WASM_URL = POSE_WASM_BASE;',"const WASM_URL = 'https://cdn.example.invalid/wasm';"),assets),/pinned runtime base|policy/);
  assert.throws(()=>verifyPoseConnectSources(html,app,assets.replace("'/mediapipe'","'/vendor/wasm'")),/policy review/);
  assert.throws(()=>verifyPoseConnectSources(html,app,assets.replace("export const POSE_WASM_BASE = '/mediapipe';","")),/unique/);
});

test('online model pin equals the exact offline model requirement',async()=>{
  const {POSE_MODEL_PIN}=await import('../src/lib/poseModelIntegrity.ts');
  const {MODEL_REQUIREMENT}=await import('./offline-pose-pack.mjs');
  assert.deepEqual(POSE_MODEL_PIN,{url:MODEL_REQUIREMENT.url,bytes:MODEL_REQUIREMENT.bytes,sha256:MODEL_REQUIREMENT.sha256});
});

test('all document resource restrictions must remain exact',()=>{
  assert.equal(DOCUMENT_RESOURCE_DIRECTIVES.length,8);
  for(const directive of DOCUMENT_RESOURCE_DIRECTIVES){
    const name=directive.split(' ')[0];
    assert.throws(()=>verifyPoseConnectHtml(html.replace('; '+directive,'')),/allowlist/);
    assert.throws(()=>verifyPoseConnectHtml(html.replace(directive,name+' *')),/allowlist/);
  }
});
