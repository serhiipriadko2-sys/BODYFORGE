# BODYFORGE pectoral reference refinement - 2026-12-11

**Status: TECHNICAL REVIEW CHECKPOINT / VISUAL NOT MATCHED.** The selected local candidate is run03. This is not a production release or owner visual acceptance. Base commit: `35a1c135714b6e7c4bcce77f6dff0bd019918bb1`.

## Source and diagnosis

The owner reference remains unchanged. The source is the current verified reference-projection-run03 scene, SHA-256 `c35b9a5b50a1bb48e9700901af15c04fb4159704fda2b686cb634ae2bfc91b73`. A fresh source check found that this checkpoint had already been committed before this turn; prior gaze/pigment work was not repeated.

Same-camera renders at chest levels 0, 6 and 12 with the other zones held at 12 isolated a concentrated forward/lower pectoral bulge. Source peak displacements were 28.572441 mm in CHEST_VOLUME and 6.747730 mm in CHEST_RELIEF. The issue is in regional growth, not a reason to repaint dark edges or replace the whole body.

The scope is only the two pectoral fields. The base mesh, existing UVs, textures, rig, face, head accessories and all other 28 muscle fields remain unchanged. Candidate trunks receive the corresponding existing-topology field transfer. No game save, economy, camera-permission, default-avatar, main or deployment edit.

## Iterations and visual decision

1. Run01: wider, lower-amplitude fan. Technical checks pass, but the lower border still looks too low. Not selected.
2. Run02: raised lower border and low medial bridge. The side profile is calmer, but the front appears too flat. Not selected.
3. Run03: 65 percent of the second field and 35 percent of the previous field before the same masking/smoothing. Selected for local review: it reduces the round lower protrusion while retaining more chest mass. The coefficients are an artistic blend, not a likeness percentage.

Run03 peak CHEST_VOLUME is 23.846024 mm; CHEST_RELIEF is 3.791853 mm. This is a geometric displacement magnitude, not circumference, muscle mass or anatomical accuracy. Blender and real browser images were inspected in front, side and three-quarter views. The improvement is moderate. Shoulder transitions, regular abdominal boundaries, facial identity, hair, leg detail and skin realism still differ visibly from the owner reference. No final art acceptance is recorded.

## Verification

- V1 pure-field tests: observed 3 failing tests against the zero stub, then all 8 pass after implementation.
- V2 revised brief: observed 2 failures against V1 (low border and absent medial bridge), then all 7 pass after implementation. Numeric thresholds define this local artist field, not a medical model.
- Each of three candidate runs: 40 fixed-pose single/mixed-growth states. Zero new garment/body overlaps, nonadjacent self-overlap pairs, orientation reversals or severe relative triangle-area collapses in those samples. Selected run03 minimum relative triangle area 0.6720345.
- Independent reopened Blender verification: exact Basis/body/trunks, 28 other keys, topology, UVs, rest rig and head accessory vertices; skin texture hashes unchanged. 390 independent per-mesh single-zone states, exact reset and unchanged face across progression.
- Real GLB reimport compares actual body vertices in both directions at 0/90/180. Maximum nearest-vertex difference approximately 2.041e-6 m. This checks export parity, not likeness or motion safety.
- Browser: 462 checks, 35 progression cases, 3 direct comparisons, 3 lighting cases, 16 hashed screenshots. Zero-level raster is exact across the two versions. Each of the 14 non-chest zones at level 12 also has exact old/new raster parity. The studio raster restores exactly after left/right lighting. Private paths are denied and game storage is unused.
- Review TypeScript and script syntax checks pass. Application build exits 0. Full suite: 213 test files; 2,198 passed, 3 skipped, 0 failed; exit 0. The existing JavaScript chunk-size warning remains.

Inherited body contacts are not fixed: 245 pairs at zero, 273 at mid-growth and 301 at full growth in the checked pose. They include existing foot, mouth and axilla contacts. Pair counts do not measure penetration depth. Full animation, arbitrary pose and physical-device performance remain unqualified.

## Files and review

Local selected scene:
`G:\github\BODYFORGE_reference_canon_20261210\.bodyforge-qa\reference-canon\reference-pectoral-run03\BODYFORGE_REFERENCE_PECTORAL.blend`

18,801,685 bytes; SHA-256 `456dd65d7b3d8ad2eb969d10025dcdad0f4abcfa429629e93184c418ab0d1703`.

GLB: `reference-body-pectoral.glb`, 24,415,804 bytes; SHA-256 `968cb0be8b3bc734f2df256bb4ea6c6742e5b0d232a2976661ffc0855814a462`.

Verified local page: `http://127.0.0.1:5274/qa/reference-pectoral-review.html`. It provides six actual GLB views, before/after comparison, independent muscle selection, levels 0..12, and three matched lighting conditions. The previous server was not stopped. The new server is loopback-only; direct private .blend access returns 403.

The owner image and raw .blend/.glb/.png artifacts stay local and are not added to Git. MANIFEST.json binds the working-tree source and artifact hashes. Windows checkout line endings may differ from Git-normalized bytes. Creation receipts remain immutable; BLENDER_READBACK.json is the later independent verification.

## Reproduction and rollback

Scripts require the pinned local projection source and its embedded assets. They refuse existing output directories. Reproduce in a scratch copy with new output locations; do not overwrite reviewed files.

```text
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/test_reference_pectoral_fields.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/test_reference_pectoral_v2_fields.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-pectoral-v3-blender.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/verify-reference-pectoral-blender.py
node qa/reference-pectoral-review-e2e.mjs
npm.cmd run build
npm.cmd test
```

Revert the source review commit to remove the new route/page; previous model files remain untouched. This is a local review checkpoint, not a self-contained asset distribution.

## External method references

Relative shape-key offset separation and restrictions on topology changes informed preservation of the untouched keys:
https://docs.blender.org/manual/en/5.2/animation/shape_keys/introduction.html
https://docs.blender.org/manual/en/5.2/animation/shape_keys/workflow.html

The glTF export/import workflow informed independent morph-target and vertex-parity verification:
https://docs.blender.org/manual/en/5.2/addons/scene_gltf2.html

Implementation is custom deterministic Blender Python authoring, not a claim that an interactive sculpt brush was used. Shape parameters are artist-selected from the supplied image and current mesh, not inferred hidden anatomy.
