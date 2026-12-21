// Exact connection and document-resource CSP; not a complete script/security certificate.
import assert from 'node:assert/strict';
import {MODEL_REQUIREMENT} from './offline-pose-pack.mjs';
// BF-603: the pose runtime is same-origin, so the document connection policy
// no longer allowlists a third-party CDN. Only the pinned model stays remote.
export const WASM_URL='/mediapipe';
export const POSE_CONNECT_POLICY="connect-src 'self' "+MODEL_REQUIREMENT.url;
export const DOCUMENT_RESOURCE_DIRECTIVES=Object.freeze(["base-uri 'none'","object-src 'none'","frame-src 'none'","form-action 'none'","img-src 'self' data: blob:","font-src 'self'","media-src 'self' blob:","manifest-src 'self'"]);
export const POSE_DOCUMENT_POLICY=[POSE_CONNECT_POLICY,...DOCUMENT_RESOURCE_DIRECTIVES].join('; ');
export const POSE_CONNECT_META='<meta http-equiv="Content-Security-Policy" content="'+POSE_DOCUMENT_POLICY+'" />';
export function verifyPoseConnectHtml(html){
  assert.equal(typeof html,'string');
  const metas=[...html.matchAll(/<meta\b[^>]*>/gi)].filter(m=>/\bhttp-equiv\s*=\s*["']Content-Security-Policy["']/i.test(m[0]));
  assert.equal(metas.length,1,'exactly one connection policy');
  const normalize=s=>s.replace(/\s*\/?>$/,'>');
  assert.equal(normalize(metas[0][0]),normalize(POSE_CONNECT_META),'connection allowlist differs');
  const head=html.search(/<head\b[^>]*>/i),end=html.search(/<\/head\s*>/i);
  assert.ok(head>=0&&metas[0].index>head&&metas[0].index<end,'policy must be in head');
  assert.ok(!/<(?:script|link|img|iframe|object|embed|style)\b/i.test(html.slice(0,metas[0].index)),'policy precedes resources');
  return true;
}
export function verifyPoseConnectSources(html,app,assetsSource){
  verifyPoseConnectHtml(html);
  const literal=(name,url)=>{
    const matches=[...app.matchAll(new RegExp("\\bconst "+name+"\\s*=\\s*['\"]([^'\"]+)['\"]","g"))];
    assert.equal(matches.length,1,name+' must be unique');
    assert.equal(matches[0][1],url,name+' changed without policy review');
  };
  literal('MODEL_URL',MODEL_REQUIREMENT.url);
  // The runtime path is imported, not retyped: the app and the policy read it
  // from one frozen module, and the app must not hardcode any other URL.
  const wasm=[...app.matchAll(/\bconst WASM_URL\s*=\s*([^;]+);/g)];
  assert.equal(wasm.length,1,'WASM_URL must be unique');
  assert.equal(wasm[0][1].trim(),'POSE_WASM_BASE','WASM_URL must use the pinned runtime base');
  assert.ok(!/https?:\/\//.test(wasm[0][1]),'pose runtime must not be a remote URL');
  const assets=[...assetsSource.matchAll(/\bPOSE_WASM_BASE\s*=\s*['\"]([^'\"]+)['\"]/g)];
  assert.equal(assets.length,1,'POSE_WASM_BASE must be unique');
  assert.equal(assets[0][1],WASM_URL,'pose runtime base changed without policy review');
  assert.match(WASM_URL,/^\/[a-z0-9/-]+$/,'pose runtime base must be a same-origin path');
  return true;
}
