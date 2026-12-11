import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecoveryDiagnostics} from './release-gate-diagnostics.mjs';
const nav='BF_BACKUP_NAVIGATION v1 seen ok finished seen';
const fail='BF_BACKUP_HELP_DIAGNOSTIC fresh cdp-transport 0';
const timeout='BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Page.navigate';
function collect({enabled=true,stdout=[],stderr=[nav,timeout,fail]}={}){
 const d=createRecoveryDiagnostics({capturePilotTransport:true,captureBackupHelpNavigation:enabled});
 for(const [channel,lines] of [['stdout',stdout],['stderr',stderr]]){
  const s=d.stream(channel);for(const line of lines){const bytes=line+'\r\n';for(let i=0;i<bytes.length;i+=9)s.push(bytes.slice(i,i+9))}s.end();
 }
 return d.snapshot();
}
test('first navigation timeout retains a correlated bounded observation and independent failure',()=>{
 const d=collect();
 assert.deepEqual(d.backupHelpFailure,{stage:'fresh',code:'cdp-transport',checks:0,navigation:{request:'seen',response:'ok',terminal:'finished',commit:'seen'}});
 assert.deepEqual(d.pilotTransportFailure,{code:'QA_CDP_TIMEOUT',method:'Page.navigate'});
});
test('optional observations are never authority and cannot erase the original failure',()=>{
 for(const sample of [
  {enabled:false},{stdout:[nav],stderr:[timeout,fail]},
  {stderr:[nav+' private',timeout,fail]},{stderr:[nav,nav,timeout,fail]},
  {stderr:[nav+'x'.repeat(400),nav,timeout,fail]},
  {stderr:['BF_BACKUP_NAVIGATION v1 unseen ok finished seen',timeout,fail]},
  {stderr:[nav,'BF_PILOT_TRANSPORT QA_CDP_TIMEOUT Runtime.evaluate',fail]},
  {stderr:[nav,'BF_PILOT_TRANSPORT QA_CDP_PROTOCOL Page.navigate',fail]},
  {stderr:[nav,timeout,'BF_BACKUP_HELP_DIAGNOSTIC fresh cdp-transport 1']},
  {stderr:[nav,timeout,'BF_BACKUP_HELP_DIAGNOSTIC browser cdp-transport 0']}
 ]){
  const d=collect(sample);assert.ok(d.backupHelpFailure);assert.equal(d.backupHelpFailure.navigation,undefined);
 }
 assert.equal(collect({stderr:[nav]}).backupHelpFailure,undefined);
});

import {observeInitialBackupNavigation,formatBackupNavigationEvidence,parseBackupNavigationEvidence} from './backup-help-navigation.mjs';
import {connectBackupHelpCdp} from './backup-help-cdp.mjs';
const url='http://127.0.0.1:49152/';
const request={type:'Document',requestId:'private-id',loaderId:'private-loader',frameId:'private-frame',request:{url,method:'GET',headers:{secret:'PRIVATE'}}};
const response={type:'Document',requestId:request.requestId,loaderId:request.loaderId,frameId:request.frameId,response:{url,status:200,headers:{secret:'PRIVATE'}}};
const commit={frame:{id:request.frameId,loaderId:request.loaderId,url}};
const unseen={request:'unseen',response:'unseen',terminal:'unseen',commit:'unseen'};
function fixture(){
 const listeners=new Map(),observation=observeInitialBackupNavigation(listeners,url);
 return {listeners,observation,emit:(name,event)=>listeners.get(name)?.(event)};
}
test('correlates exact document events and removes only its own listeners',()=>{
 const f=fixture();f.emit('Network.requestWillBeSent',{...request,type:'Script'});
 f.emit('Network.responseReceived',response);f.emit('Page.frameNavigated',commit);
 f.emit('Network.requestWillBeSent',request);
 f.emit('Network.responseReceived',{...response,requestId:'other-id'});
 f.emit('Network.loadingFinished',{requestId:'other-id'});
 f.emit('Page.frameNavigated',{frame:{...commit.frame,parentId:'parent'}});
 f.emit('Network.responseReceived',response);
 f.emit('Network.loadingFinished',{requestId:request.requestId});
 f.emit('Page.frameNavigated',commit);
 const old=f.listeners.get('Network.loadingFailed'),external=()=>{};
 f.listeners.set('Network.loadingFailed',external);
 const state=f.observation.stop();old({requestId:request.requestId});
 assert.deepEqual(state,{request:'seen',response:'ok',terminal:'finished',commit:'seen'});
 assert.equal(Object.isFrozen(state),true);assert.deepEqual([...f.listeners.values()],[external]);
 const marker=formatBackupNavigationEvidence(state);
 assert.equal(marker,nav);assert.equal(JSON.stringify(state).includes('private'),false);
 assert.deepEqual(parseBackupNavigationEvidence(marker),state);
 assert.equal(formatBackupNavigationEvidence({...state,private:'canary'}),null);
 assert.deepEqual(f.observation.stop(),state);
});
test('distinguishes no events, pending document, HTTP failure and ambiguous redirects',()=>{
 const a=fixture();assert.deepEqual(a.observation.stop(),unseen);
 const b=fixture();b.emit('Network.requestWillBeSent',request);
 assert.deepEqual(b.observation.stop(),{...unseen,request:'seen'});
 const c=fixture();c.emit('Network.requestWillBeSent',request);
 c.emit('Network.responseReceived',{...response,response:{url,status:503}});
 c.emit('Network.loadingFailed',{requestId:request.requestId,errorText:'PRIVATE'});
 assert.deepEqual(c.observation.stop(),{...unseen,request:'seen',response:'other',terminal:'failed'});
 for(const events of [
  [['Network.requestWillBeSent',{...request,requestId:'replacement'}]],
  [['Network.requestWillBeSent',{...request,redirectResponse:{status:302}}]],
  [['Network.requestWillBeSent',{...request,request:{url:'https://example.invalid/',method:'GET'}}]],
  [['Network.responseReceived',{...response,loaderId:'replacement'}]],
  [['Network.loadingFinished',{requestId:request.requestId}],['Network.loadingFailed',{requestId:request.requestId}]]
 ]){
  const f=fixture();f.emit('Network.requestWillBeSent',request);for(const [name,event] of events)f.emit(name,event);
  assert.deepEqual(f.observation.stop(),{...unseen,request:'ambiguous'});
 }
 const listeners=new Map([['Network.requestWillBeSent',()=>{}]]);
 assert.equal(observeInitialBackupNavigation(listeners,url),null);
 assert.equal(listeners.size,1);
 assert.equal(observeInitialBackupNavigation(new Map(),'https://example.invalid/'),null);
 assert.equal(observeInitialBackupNavigation(new Map(),'http://127.0.0.1:99999/'),null);
});
test('a timed-out navigation freezes the passive observations without further CDP commands',async()=>{
 class Socket{
  readyState=1;sent=[];handlers=new Map();
  addEventListener(name,fn){const list=this.handlers.get(name)||[];list.push(fn);this.handlers.set(name,list)}
  send(raw){this.sent.push(JSON.parse(raw))}
  event(method,params){for(const fn of this.handlers.get('message')||[])fn({data:JSON.stringify({method,params})})}
 }
 const socket=new Socket(),session=await connectBackupHelpCdp(socket,{openTimeoutMs:30,commandTimeoutMs:60});
 const observation=observeInitialBackupNavigation(session.listeners,url);
 const p=assert.rejects(session.request('Page.navigate',{url}),{code:'QA_CDP_TIMEOUT',method:'Page.navigate'});
 socket.event('Network.requestWillBeSent',request);socket.event('Network.responseReceived',response);
 await p;
 socket.event('Network.loadingFinished',{requestId:request.requestId});socket.event('Page.frameNavigated',commit);
 assert.deepEqual(observation.stop(),{...unseen,request:'seen',response:'ok'});
 await assert.rejects(session.request('Runtime.evaluate'),{code:'QA_CDP_TIMEOUT',method:'Page.navigate'});
 assert.equal(socket.sent.length,1);
});
