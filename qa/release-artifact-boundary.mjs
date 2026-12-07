// Backward-compatible command and exports. The Vite plugin imports the pure core,
// never this entry point, because config bundling preserves source import.meta.url.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BoundaryError, buildAndVerify, verifyPublic } from './release-artifact-core.mjs';
export * from './release-artifact-core.mjs';

const invoked=process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url);
if(invoked){
  try{
    if(process.argv.length!==3||!['--public','--build'].includes(process.argv[2]))throw new BoundaryError('USAGE_NODE_QA_RELEASE_ARTIFACT_BOUNDARY_MJS_PUBLIC_OR_BUILD');
    const policy=JSON.parse(fs.readFileSync(new URL('./public-artifact-allowlist.json',import.meta.url),'utf8'));
    const result=process.argv[2]==='--public'
      ? {status:'PUBLIC_BYTE_BASELINE_MATCH',public:verifyPublic(path.resolve('public'),policy)}
      : await buildAndVerify(process.cwd(),policy);
    console.log(JSON.stringify(result,null,2));
  }catch(error){
    // Native errors may carry private paths; do not dump stacks or environment.
    console.error('BODYFORGE_ARTIFACT_BOUNDARY_FAIL',error instanceof BoundaryError?error.message:'IO_OR_BUILD_ERROR');
    process.exitCode=12;
  }
}
