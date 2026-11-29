import * as THREE from 'three';
import {deflateSync} from 'node:zlib';
import {describe,expect,it} from 'vitest';
import {SCALP_PACKED_BYTES,SCALP_PLANE_SIZE,SCALP_PACKED_ID,inflateScalpExact,decodePackedScalp,createPackedScalpTexture,patchPackedScalpShader,installPackedScalpUndercoat} from './regionalFoundationScalpPacked';
const compressed=(data:Uint8Array)=>new Uint8Array(deflateSync(data)).buffer;

describe('V37 packed scalp',()=>{
  it('inflates exact bytes with native bounded decompression',async()=>{
    const bytes=Uint8Array.from({length:4096},(_,i)=>(i*31)%251);
    expect(await inflateScalpExact(compressed(bytes),bytes.length)).toEqual(bytes);
  });
  it('rejects invalid bounds, oversized output, short output and corrupt streams',async()=>{
    const z=compressed(new Uint8Array(64).fill(17));
    await expect(inflateScalpExact(z,63)).rejects.toThrow('overflow');
    await expect(inflateScalpExact(z,65)).rejects.toThrow('length mismatch');
    await expect(inflateScalpExact(z,0)).rejects.toThrow('bounds');
    await expect(inflateScalpExact(z,SCALP_PACKED_BYTES+1)).rejects.toThrow('bounds');
    await expect(inflateScalpExact(new Uint8Array([0,1,2,3]).buffer,64)).rejects.toThrow();
    await expect(decodePackedScalp(z)).rejects.toThrow('compressed length');
  });
  it('uses one R8 texture and zero-copy planar views with idempotent style updates',()=>{
    const n=SCALP_PLANE_SIZE**2,data=new Uint8Array(SCALP_PACKED_BYTES);
    data.fill(31,0,n);data.fill(127,n,2*n);data.fill(239,2*n);
    const {texture,select}=createPackedScalpTexture(data);
    try{
      expect(texture.name).toBe(SCALP_PACKED_ID);
      expect(texture.format).toBe(THREE.RedFormat);expect(texture.type).toBe(THREE.UnsignedByteType);
      expect(texture.colorSpace).toBe(THREE.NoColorSpace);expect(texture.generateMipmaps).toBe(true);
      expect(texture.minFilter).toBe(THREE.LinearMipmapLinearFilter);
      expect(texture.image.width).toBe(1024);expect(texture.image.height).toBe(1024);
      const start=texture.version;
      for(const [style,k] of [['crop',1],['buzz',0],['swept',2],['crop',1]] as const){
        select(style);const a=texture.image.data as Uint8Array;
        expect(a.buffer).toBe(data.buffer);expect(a.byteOffset).toBe(k*n);expect(a.length).toBe(n);
        expect(a[0]).toBe([31,127,239][k]);expect(a[n-1]).toBe(a[0]);
        const before=texture.version;select(style);expect(texture.version).toBe(before);
      }
      expect(texture.version).toBe(start+3);
      expect(data[0]).toBe(31);expect(data[n]).toBe(127);expect(data[2*n]).toBe(239);
    }finally{texture.dispose();}
  });
  it('rejects incorrect plane allocations and unexpected scalp scope',()=>{
    expect(()=>createPackedScalpTexture(new Uint8Array(32))).toThrow('planes');
    expect(()=>createPackedScalpTexture(new Uint8Array(SCALP_PACKED_BYTES+1).subarray(1))).toThrow('planes');
    expect(()=>installPackedScalpUndercoat(new THREE.Group(),new Uint8Array(SCALP_PACKED_BYTES))).toThrow('scope');
  });
  it('patches one shader anchor without changing alpha',()=>{
    const f='#include <map_fragment>',r=patchPackedScalpShader(f);
    expect(r).toContain('texture2D(map,vMapUv).r');expect(r).toContain('diffuseColor.rgb*=');
    expect(r).not.toContain('diffuseColor.a');expect(()=>patchPackedScalpShader(f+f)).toThrow('anchor');
    expect(()=>patchPackedScalpShader(r)).toThrow('anchor');
  });
});