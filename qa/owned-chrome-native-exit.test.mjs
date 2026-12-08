import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

// Compile the exact production decision logic with synthetic native methods.
// No P/Invoke, real process handle, process enumeration or termination.
test('failed native termination waits only on the already verified handle, within the bounded exit budget', {skip:process.platform!=='win32'}, ()=>{
  const source=fs.readFileSync(new URL('./owned-chrome-windows.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const methods=source.match(/  static bool IsExited\(IntPtr h,uint milliseconds=0\) \{[\s\S]*?\n\}\n'@/)?.[0]?.replace(/\n\}\n'@$/,'')?.replaceAll('Marshal.GetLastWin32Error()','LastError()');
  assert.ok(methods);
  const csharp=String.raw`using System;
using System.Text;
public static class BfSyntheticNativeExit {
  static int errorCode, exitAfter, terms, closes, reads;
  static bool killOk, mismatch, waitFailed;
  static uint waited;
  static IntPtr OpenProcess(uint a,bool i,int p){return new IntPtr(123);}
  static void Same(IntPtr h){if(h.ToInt64()!=123)throw new Exception("wrong handle");}
  static bool GetProcessTimes(IntPtr h,out long c,out long e,out long k,out long u){Same(h);c=mismatch?2000:1000;e=k=u=0;return true;}
  static bool QueryFullProcessImageName(IntPtr h,int f,StringBuilder b,ref int n){Same(h);b.Append("chrome.exe");return true;}
  static bool TerminateProcess(IntPtr h,uint c){Same(h);terms++;return killOk;}
  static int LastError(){if(terms!=1||killOk||waited!=0)throw new Exception("last error must be captured before the wait");reads++;return errorCode;}
  static uint WaitForSingleObject(IntPtr h,uint ms){
    Same(h);
    if(ms==0)return 258;
    if(terms!=1||waited!=0)throw new Exception("extra wait or missing termination");
    waited=ms;
    if(waitFailed)return 4294967295;
    return ms>=exitAfter?0u:258u;
  }
  static bool CloseHandle(IntPtr h){Same(h);closes++;return true;}
  static void Case(string name,int code,int delay,bool killed,bool wrong,bool failedWait,bool result,string expected,uint budget,int expectedTerms,int expectedReads){
    errorCode=code;exitAfter=delay;killOk=killed;mismatch=wrong;waitFailed=failedWait;
    terms=closes=reads=0;waited=0;
    bool actual=false;string error=null;
    try{actual=Reap(123,1000,"chrome.exe");}catch(InvalidOperationException e){error=e.Message;}
    if(error!=expected||(error==null&&actual!=result)||terms!=expectedTerms||reads!=expectedReads||closes!=1||waited!=budget)
      throw new Exception(name+" outcome mismatch");
  }
  public static int Run(){
    Case("access-denied-delayed-exit",5,1200,false,false,false,false,null,3000,1,1);
    Case("access-denied-still-alive",5,3001,false,false,false,false,"owned termination failed",3000,1,1);
    Case("access-denied-unknown-wait",5,1200,false,false,true,false,"owned wait state unavailable",3000,1,1);
    Case("other-error-delayed-exit",6,1200,false,false,false,false,"owned termination failed",500,1,1);
    Case("other-error-already-exiting",6,100,false,false,false,false,null,500,1,1);
    Case("termination-success",0,1200,true,false,false,true,null,3000,1,0);
    Case("creation-mismatch",5,1200,false,true,false,false,"process creation mismatch",0,0,0);
    return 7;
  }
`+methods+'\n}';
  const script="$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:BF_SYNTHETIC_CSHARP)))\n[Console]::WriteLine([BfSyntheticNativeExit]::Run())";
  const shell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const output=execFileSync(shell,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000,env:{...process.env,BF_SYNTHETIC_CSHARP:Buffer.from(csharp).toString('base64')}});
  assert.match(output,/^7\s*$/);
});
