# BODYFORGE 3D avatar — source and license

Current runtime primary: `public/assets/bodyforge-athlete-efficient.glb`
(4,639,184 bytes; SHA-256 `df8c4e3d0d8ebfbd6a03b83e537663bda41df5d0d30259ad1b530c2a2abefa7e`).
It is a compact glTF 2.0 attribute encoding of the original detailed athlete:
no geometry, skeleton, material or texture assets were removed. The original
`bodyforge-athlete-detail.glb` (6,038,680 bytes; SHA-256
`16d3f6110d07179d71378af462a2c0ddc99d7e73207df123b3401769f18d53d6`)
remains the first runtime fallback and editable source reference.

Encoding uses normalized 16-bit joint weights and surface normals, plus 16-bit
UVs where their source range permits, with the standard `KHR_mesh_quantization`
glTF extension (supported by Three.js GLTFLoader). Source constraints and a
reproducible, refusal-on-drift converter are in `scripts/pack-athlete-glb.py`.
Independent Blender import comparison, browser fallback/appearance QA and
nine matched screenshot comparisons are documented in
`docs/audits/BODYFORGE_20261027_GLB_OPTIMIZATION_QA.md`.
Hair-card adaptation and exact CC0 source hashes are documented in
`public/assets/athlete-groom-source.md`; editable packed Blender scene:
`art/bodyforge-athlete-detail.blend`. Older derivatives are retained.

Previous refined derivative: `public/assets/bodyforge-athlete-realistic.glb`.
Authoring, eye/skin provenance and map semantics are documented in
`public/assets/athlete-realism-source.md`; editable source is
`art/bodyforge-athlete-realistic.blend`. The original assets below are retained.

Asset: `public/assets/male-base-mesh-base_male.glb` (4,498,248 bytes).

Original: [Male base mesh — Rigged A-pose](https://www.innerscene.com/tools/library/3d-parts/male-base-mesh-3d-person-rigged-a-pose-380e6d89), Innerscene, adapted from MakeHuman assets. Published as **CC0 1.0 (public domain)** on the source page, checked 2026-10-20.

- Source path: `https://www.innerscene.com/api/library/male-base-mesh-3d-person-rigged-a-pose-380e6d89/download`
- Download SHA-256: `D15A07E2B4CF1D08A3B91CB212A9A06A91438077F05A3F2A62F45351E8A71EB8`
- GLB 2.0, rigged with 163 bones, two skinned meshes, approximately 109k triangles, source height ~1.79 metres.
- In BODYFORGE, meshes are recoloured and combined with generated gym shorts, footwear and hair. Player's BODYFORGE muscle progression changes the skeleton scales; camera tracking remains independent.
- Runtime fallback: the previous procedural 3D figure remains available when the GLB cannot load or rendering fails.
- This local asset must not be confused with the user's own likeness. No phone camera images are stored in the model.

Source CC0 information: https://creativecommons.org/publicdomain/zero/1.0/

## Derived athlete — 2026-10-26

Primary asset of the 2026-10-26 revision: `public/assets/bodyforge-athlete.glb`, derived locally
from the pinned source above with Blender 5.2.0 LTS. The original remains the
legacy runtime fallback and is unchanged.

- Reproducible authoring: `scripts/author-athlete.py`; it checks the source SHA
  before creating an independent output file. Run in an isolated Blender
  `--background --factory-startup` process.
- Real skinned shirt, shorts, shoes, chest emblem and eyebrows share the
  original 163-bone rig. Source UVs and skin weights are preserved.
- Final GLB: 5,011,480 bytes; SHA-256
  `e08a53c9833b43b80924d64123681fceeeea5bf3347e4339db07d03e1e722f97`.
- 122,531 triangles, 12 skinned meshes. This is a geometry budget, not a
  claim of measured performance on a physical phone.
- Runtime also supplies separate anatomical materials, a corrected stance,
  selectable batched hair geometry, and a local skin albedo. The visible app
  appearance therefore comprises the GLB, texture and Three.js styling together.
- `public/assets/athlete-skin.jpg` is a 1024 x 1024, 130,759-byte CC0 MakeHuman
  texture derivative; exact source, license and hashes are recorded in
  `public/assets/athlete-skin-source.md`. No camera image or user likeness is used.
- A detailed reference illustration remains a quality target. The current
  character does not claim equivalent facial sculpting, strand grooming or
  photorealistic skin scattering.

## Runtime inventory — 2026-11-30

`Avatar3D.tsx` loads the body models in the order shown below. Each file is in
`public/assets/`. The procedural model in `Avatar3D.tsx` and the lightweight
avatar in `Avatar.tsx` provide the asset-independent fallback.

| Body model | Bytes | SHA-256 | Source or authoring |
| --- | ---: | --- | --- |
| `bodyforge-athlete-efficient.glb` | 4639184 | `df8c4e3d0d8ebfbd6a03b83e537663bda41df5d0d30259ad1b530c2a2abefa7e` | `scripts/pack-athlete-glb.py` |
| `bodyforge-athlete-detail.glb` | 6038680 | `16d3f6110d07179d71378af462a2c0ddc99d7e73207df123b3401769f18d53d6` | `scripts/groom-athlete.py` |
| `bodyforge-athlete-realistic.glb` | 6757648 | `4c7754507aed2b48a0fd1ceaa9bfacf8bcd35befe0091afc39f8798e3a561834` | [Realism source notes](../public/assets/athlete-realism-source.md) |
| `bodyforge-athlete.glb` | 5011480 | `e08a53c9833b43b80924d64123681fceeeea5bf3347e4339db07d03e1e722f97` | `scripts/author-athlete.py` |
| `male-base-mesh-base_male.glb` | 4498248 | `d15a07e2b4cf1d08a3b91cb212a9a06a91438077f05a3f2a62f45351e8a71eb8` | [Innerscene and MakeHuman, CC0](https://www.innerscene.com/tools/library/3d-parts/male-base-mesh-3d-person-rigged-a-pose-380e6d89) |

The detailed athlete also loads these geometry donors. Failed loads fall
back to a prior donor revision or the existing fitted surface.

| Donor | Bytes | SHA-256 | Authoring |
| --- | ---: | --- | --- |
| `bodyforge-ocular-detail.glb` | 96248 | `bb558f02e88846add66bf4007b9038844eae9cec7f532aef8005bb453a7bbb39` | `scripts/author-avatar-eyes.py` |
| `bodyforge-brows-v3.glb` | 285860 | `57ebb9ddeab1b5cfd43c9efc89348a931e3aef64fd7c2af663c4baf58316b98e` | `scripts/author-avatar-brows-v3.py` |
| `bodyforge-brows-v2.glb` | 257884 | `dde831c44d835a7c6e078cba6d1654f0f4cd8b9833581985ca87c88ac9302bad` | `scripts/author-avatar-brows-v2.py` |
| `bodyforge-strand-groom-v2.glb` | 805772 | `1f1d2d3d40a043bfbebf185be3614854588f755d1ce3028e3498976436714bc1` | `scripts/author-strand-groom-v2.py` |
| `bodyforge-strand-groom.glb` | 383436 | `3c424b36e83abfea646edefde112b7dd04ccfda9f6fd4308a44f29d5529fea9e` | `scripts/author-strand-groom.py` |
| `bodyforge-trainers.glb` | 122828 | `6bb23fd585b4c21c81c81c17c3d50e5f902f36936c1c88513f54cd2bd968f957` | `scripts/author-avatar-trainers.py` |

| Texture or lighting input | Bytes | SHA-256 | Source notes or authoring |
| --- | ---: | --- | --- |
| `athlete-skin-perioral.jpg` | 714818 | `8cb93dfdb95c20fcb73d5eb9b5e3f0f9e636855cf44733074cec259c87eb19c0` | `scripts/bake-avatar-perioral-transition.py` |
| `athlete-skin-dermal.jpg` | 714509 | `3d5fd26f0241d9f21097b619421b0cca3352b4398e2bdbb0c67bc08bb0fe14ab` | `scripts/bake-dermal-skin.py` |
| `athlete-skin-portrait.jpg` | 705959 | `e633c84f1ae7647005cf622e2ba1f866bc8d72ff6905b3c97e4ee8497b7a2be7` | `scripts/bake-portrait-skin.py` |
| `athlete-skin-detail.jpg` | 668292 | `e5d5d5d7eee9568b386ad4a4457714dace161c11fa45f9dd6161a437fc6deaec` | `athlete-realism-source.md` |
| `athlete-skin.jpg` | 130759 | `33077073e7c16cb850310d0697392099711463f5704a442506c89bb893cbfd70` | `athlete-skin-source.md` |
| `athlete-face-relief-normal.png` | 231443 | `1740a2f83974d90745684454302d65951ebbaeeca8cb275f5e528a139251c830` | `scripts/bake-avatar-face-relief.py` |
| `athlete-normal.png` | 425857 | `e95565df62af0349a6bfeb266f505ee23e0789bcb3f83fee0ae9c84c718ed67c` | `athlete-realism-source.md` |
| `athlete-orm.png` | 219446 | `31a794d88e45423ccf1540846d607941946ace03a38741ebc1ce0b8ebf87b02a` | `athlete-realism-source.md` |
| `athlete-eyes.jpg` | 30484 | `286cbc415b376fb69871d0e4dde159b20ba307e3e7497274347a5c9617e72338` | `athlete-realism-source.md` |
| `athlete-lip-response.png` | 48119 | `8a2ca0bb0b5889304cfa03d858c03befb17f900a768b5f9974ddc4608c0ac7fc` | `scripts/bake-avatar-lip-response.py` |
| `athlete-scan-pores.png` | 61364 | `56628fec1902669f0cabb7b2dcda7f5bc7837d042db81f068805aa2a3cae0685` | `scripts/bake-scan-pores.py` |
| `athlete-fabric-normal.jpg` | 20917 | `6c3ec0b37b85344f26c4aa927583fbe4612a33ddb9adac4419568d190ab8103e` | `scripts/prepare-athlete-fabric.py` |
| `athlete-fabric-roughness.jpg` | 31510 | `0c146a3d40e551c84135d90cc8974d3fbb68bf5561ee8c6cf7b391968da90d40` | `scripts/prepare-athlete-fabric.py` |
| `athlete-hair.png` | 465622 | `bf407d26fc79c7fa48c7eb5ce580384b2a5cb02b23cf97e5326c3335a2d70530` | `athlete-groom-source.md` |
| `athlete-hair-normal.png` | 228087 | `a3cc46bf1b45b668c9cf8a611c0b586779559f4488d1f9cdbc74c745767a5169` | `athlete-groom-source.md` |
| `athlete-studio.hdr` | 424097 | `47904da51b108266a26ab71e56626304cfe744c49767472ca640a22ac4067614` | `scripts/prepare-avatar-studio.py` |

The bundled material credits describe the [skin atlas](../public/assets/athlete-skin-source.md),
[eye atlas and realism maps](../public/assets/athlete-realism-source.md),
[hair cards](../public/assets/athlete-groom-source.md),
[baked face normal](../public/assets/athlete-face-relief-source.md),
[skin microrelief and textile maps](../public/assets/athlete-scan-source.md),
and [studio HDRI](../public/assets/athlete-studio-source.md).
Lee Perry-Smith's skin microrelief uses CC BY 3.0. The Poly Haven textile and
lighting inputs use CC0.
