# BODYFORGE local axilla growth correction - 2026-12-11

**Status: LOCAL TECHNICAL CHECKPOINT / VISUAL NOT MATCHED.** Source commit `50c6386da59397904921818d01f87b830d211ba0`. The owner image remains the visual target; this is not owner acceptance, a production asset release, or an animation certificate.

## Diagnosis before correction

The shoulder problem was separated into pose and growth. The source has a linear Armature modifier with Preserve Volume disabled. At the existing review arm rotation (14 degrees from the rig rest orientation), the axillary region has 0 nonadjacent self-overlap pairs at level 0, 28 at level 6 and 56 at level 12. The biceps/triceps-only profile reproduces the 56 pairs; shoulders-only, chest-only and lats-only do not. Contact positions and source bone weights are retained in DIAGNOSIS.json. This points to growth near the inner upper-arm attachment, not to the latest pectoral edit.

The first read-only sweep attenuated only triceps growth. At zero local triceps retention the triceps-only contact disappeared, but biceps still produced 5 pairs. Intermediate attenuation moved some contacts rather than resolving them. These variants were not saved or accepted as model candidates. RETENTION_SWEEP.json records the negative results.

## Selected correction

The candidate applies a symmetric, smooth, compact rest-space reserve to four existing morph fields: BICEPS_VOLUME, BICEPS_RELIEF, TRICEPS_VOLUME and TRICEPS_RELIEF. The central contact patch retains zero additional growth; a smooth falloff restores the source fields outside the patch. It never reverses or reorients a displacement and does not increase its magnitude. Field dimensions are chosen from this mesh, not anatomical measurements of a person.

The Basis, all 26 other muscle fields, all garment fields, topology, UVs, bone rest matrices, skin weights, head geometry and textures remain exact. Outside the support, 41,596 body vertices are protected. The correction deliberately reduces some biceps/triceps displacement near the attachment; it is not a claim that total arm volume or muscle mass is unchanged. The field receipt includes squared-displacement retention, which is not physical volume.

There is no new smooth/corrective modifier to disappear on export, no replacement body, and no new shader-painted shadow. The existing glTF morph and skinning path carries the change.

## Verification

- Scene regression was run on the source first: FAIL with axilla pair counts 0/28/56. The same test on the selected candidate: PASS with 0/0/0.
- Eight local numerical contracts pass: bounded retention, symmetry, compact support, input immutability, repeatability, disabled exactness, continuous falloff and input rejection.
- Authoring: 53 growth cases (13 all-zone levels, 13 paired-arm levels, 15 single-zone maxima, 12 deterministic mixed configurations). All have zero axilla pairs, zero new full-body self-overlap pairs, zero new garment overlaps, zero severe relative triangle-area collapse and zero relative orientation reversal. Worst relative area ratio: 0.6737667.
- Twelve additional pose samples at arm rotations 0/7/10/14 degrees and total growth 0/6/12 also have zero axilla pairs and no new full-body self-overlap pairs. These angles describe the chosen rig, not anatomical joint angles.
- Independent reopened Blender verification: exact source/candidate pins, textures, weights and protected arrays; 390 per-mesh single-zone states; exact reset; unchanged head identity across growth.
- Full-body self-overlap counts in the reviewed pose become 245/245/245 at 0/90/180, from 245/273/301. The existing 222 foot and 23 head/mouth pairs remain. A pair count is not a penetration-depth measurement.
- Real GLB reimport compares body vertices in both directions at 0/90/180. Maximum nearest-vertex difference is about 2.041e-6 m. Morph target names/counts, embedded textures, rig and head attachments verified.
- Browser: 450 checks, 34 growth cases, three old/new comparisons, three lighting cases, 16 hashed screenshots. Zero-level raster is exact across the two versions. Each of the 13 unrelated zones has exact old/new raster parity at its own maximum. Studio light restores the original raster. No game storage; private source paths denied; owned browser cleanup passed.

## Visual result and remaining limits

Matched Blender and browser views show a less compressed inner-arm/torso junction. The change is local and moderate; it does not recreate the reference's face, hair, detailed shoulders or whole-body anatomy. The outer shoulder still lacks the reference's anatomical detail. No final art acceptance has been recorded.

The larger 20-degree arm rotation already produces source contacts at zero growth and is outside this growth-only correction. Full animation, arbitrary pose, articulated fingers, blinking and physical-device performance remain open. No claim is made that the character is globally intersection-free.

## Local artifacts and review

Selected scene:
`G:\github\BODYFORGE_reference_canon_20261210\.bodyforge-qa\reference-canon\reference-axilla-run01\BODYFORGE_REFERENCE_AXILLA.blend`

18,794,161 bytes; SHA-256 `b89ad511de912773f25af332ea6f0a95e786781822fa350ac4080f41465067fb`.

GLB: `reference-body-axilla.glb`, 24,395,720 bytes; SHA-256 `01295e52ddf15ce39d7db98f5dc460a634f686303f77f29d091b53f6674fdc40`.

Verified local page: `http://127.0.0.1:5274/qa/reference-axilla-review.html`. It loads two real, pinned GLBs; supports six views, independent zones, before/after and three matched lighting conditions. The existing server was reused, not stopped. Source .blend requests return 403.

Raw owner images, model binaries and screenshots stay local; they are not added to Git. MANIFEST.json binds the working-tree source and artifact hashes. Creation receipts are immutable, with later verification stored separately. Windows checkout line endings may differ from Git-normalized source bytes.

## Reproduction and rollback

The scripts need the pinned previous scene and its embedded assets. Authoring refuses an existing output directory. Reproduce in a scratch copy with new output paths rather than overwrite reviewed scenes.

```text
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/test_reference_axilla_fields.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-axilla-blender.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/test_reference_axilla_scene.py -- .bodyforge-qa/reference-canon/reference-axilla-run01/BODYFORGE_REFERENCE_AXILLA.blend
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/verify-reference-axilla-blender.py
node qa/reference-axilla-review-e2e.mjs
npm.cmd run build
npm.cmd test
```

Reverting this source commit removes the new review page/route; the previous scene remains available. Default avatar, saves, wallet, exercise rewards, main branch and deployment are untouched.

## Method references

Blender Armature documentation describes vertex-group deformation and the distinct Preserve Volume method. Corrective Smooth documentation describes selective correction but notes possible volume loss. The actual fix here is a scoped morph-field change, not use of those modifiers:
https://docs.blender.org/manual/en/latest/modeling/modifiers/deform/armature.html
https://docs.blender.org/manual/id/5.2/modeling/modifiers/deform/corrective_smooth.html

The glTF specification defines morph displacements before skinning and linear blend skinning. The exporter manual documents shape-key support; these informed verification of the actual exported asset:
https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
https://docs.blender.org/manual/en/5.2/addons/scene_gltf2.html

## Final integration result

Fresh build exits 0; full Vitest run: 213 files, 2,198 passed, 3 skipped, 0 failed, exit 0. Review TypeScript and real-browser checks pass. Production bundle contains no new review markers. The existing >500 kB chunk-size warning remains. No tested code changed after this run.
