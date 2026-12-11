# BODYFORGE reference fidelity checkpoint - 2026-12-11

**Status: TECHNICAL REVIEW CHECKPOINT / VISUAL NOT MATCHED.** The owner reference is unchanged. This checkpoint is local authoring and review, not a production release or visual acceptance. Base commit: `36351db1761365fdca37e0d869e96dbaba653c09`.

## Selected chain

The published portrait was followed by continuous eye surfaces, bounded resting lids with rebuilt lashes, three regional relief changes, and a restricted reference-derived torso pigment pass. The final candidate is **reference-projection-run03**, not either trial brow model. Original brows are retained.

- Eyes: replaced the two protruding iris overlay meshes with a 2048 x 1024 texture on the unchanged globes. This is a game-oriented continuous surface, not a refractive corneal simulation. Existing globe/skin contacts remain.
- Lids: protect existing contact vertices and use a tapered angular field. The model's measured visible aperture changes from about 9.50/9.25 to 8.75/8.75 mm. These are model measurements, not measurements of the reference person. The authoring receipt records 1,327 nonzero proposed deltas; independent float32 readback finds **1,323 actually changed vertices**. Four tiny proposed offsets round to the original coordinates. The 132 lashes were refitted and tested against the changed skin and globes. No blinking rig is claimed.
- Relief V3: only ABS_RELIEF, OBLIQUES_RELIEF and QUADS_RELIEF change relative to the eyes/lids source. Basis and other 27 growth keys stay exact. Abdominal correction is bounded with a 4.5 mm smooth saturation before smoothing, rather than endlessly increasing the anterior bulge. Forty fixed-pose mixed/single-zone cases show no additional body/garment overlap, self-overlap, orientation reversal or severe relative area collapse.
- Reference detail: sample only the 0/180 torso images. Use a fine local-mean ratio, dark components only, masks for viewing direction and skin confidence, and explicit protection of authored nipples/navel. The face is unchanged by this surface pass; head renders have exactly equal decoded pixels before/after. Color is reference-derived pigment, **not an accurately de-lit albedo scan**. Residual baked lighting may remain. Normal and roughness maps, UVs, rig, geometry and all shape keys are unchanged by this pass.

## Rejected and superseded experiments

See CANDIDATE_LEDGER.json. The early gaze candidate introduced eye/lash intersections. More aggressive lid fields compressed triangles. Relief variants with a greater anterior displacement were superseded. The first face projection created doubled mouth contours, blotches and bright halos; it was rejected. The second torso pass did not protect fine landmark registration sufficiently. Both new brow-density models were not selected because their appearance was not closer to the supplied reference. Their source and artifacts are retained under the ignored local QA directory, not silently deleted or promoted.

## Actual visual review

The new eye surfaces and mildly reduced aperture change the gaze. The chosen abdominal segmentation is more readable than the earlier full-body draft. Fine chest/body hair pigment is modestly more visible. **The character still does not match the reference:** face shape and expression, haircut silhouette, shoulder transitions, chest side profile, thigh anatomy and skin appearance need substantial further work. Strong side lighting reveals overly regular abdominal boundaries. Pixel differences and test counts are not realism scores. No final owner acceptance has been recorded.

## Checks and boundaries

- Fresh composite Blender readback: source and final file hashes, topology, Basis, 27 preserved growth keys, UVs, skeleton rest matrices, texture hashes, exact endpoint reset, face identity across growth endpoints, and 390 single-zone mesh states.
- Real GLB reimport compares body vertices in **both directions** at 0/90/180; maximum nearest-vertex difference is approximately 2.041e-6 m. This validates export parity, not likeness or motion safety.
- Browser: 302 checks, 21 progression cases, direct old/new comparisons, three diagnostic light modes, exact restored-studio raster, unchanged mesh bounds and morph weights under lighting changes, no game storage, pinned routes, private path denial and owned-browser cleanup. Seventeen screenshots are hashed. The app suite result is added only after the actual run finishes.
- Pure math: 8 gaze-field tests and 6 projection tests. Projection dark-feature test and three-light UI assertion were observed failing before implementation, then passing afterward.
- Existing body triangle contacts are not fixed: 222 foot and 23 head/mouth pairs at zero, plus 56 axilla pairs at full growth. A fresh connectivity check establishes that they are in the same connected body mesh, not separate nail components. The count is not a measure of penetration depth. Arbitrary animation, finger articulation, blinking and physical-device performance remain unqualified.

## Files and preview

Local selected scene:
`G:\github\BODYFORGE_reference_canon_20261210\.bodyforge-qa\reference-canon\reference-projection-run03\BODYFORGE_REFERENCE_PROJECTION.blend`

18,799,741 bytes; SHA-256 `c35b9a5b50a1bb48e9700901af15c04fb4159704fda2b686cb634ae2bfc91b73`.

Local GLB: `reference-body-projection.glb`, 24,412,520 bytes; SHA-256 `e73bc8089d2962f1e68ecaaeea7fb2536d8f8883d1cddf8a3ac3f4dc1c421c77`.

Loopback review: `http://127.0.0.1:5273/qa/reference-fidelity-review.html`. Available controls: 15 zones, levels 0..12, six views, old/new comparison and soft/left/right lighting. It renders the real GLB, not a static Blender image. The source picture is shown above it without modification.

The raw owner reference, all .blend/.glb/.png derivatives and prior local scenes are not committed. The permission to use a private reference for this task does not imply public redistribution rights. Source models remain subject to the existing license audit.

## Reproduction

Use the pinned local inputs from the selected chain. These are not a self-contained download: original authoring inputs and the local reference are prerequisites. Authoring scripts refuse existing output directories; reproduce in a scratch copy with new output locations rather than overwrite reviewed scenes. Current creation receipts are immutable. Later independent readback is a separate receipt.

```text
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/test_reference_gaze_fields.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/test_reference_projection.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-eye-surface-blender.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-eye-lids-v2-blender.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-relief-v3-blender.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-projection-v3-blender.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/verify-reference-fidelity-blender.py
node qa/reference-fidelity-review-e2e.mjs
npm.cmd run build
npm.cmd test
```

Before/after UI and the three light modes are QA-only. No default character, saves, wallet, exercise rewards, main branch or deployment is changed. Roll back the review source commit to restore the previous routes; previous model files remain untouched.

## External method references

Blender 5.2 texture projection/stencil workflow informed bounded sampling of the supplied reference; implementation is a custom deterministic UV projection, not a claim that the interactive paint tool was used:
https://docs.blender.org/manual/en/5.2/sculpt_paint/brush/texture.html

Relative shape-key and glTF export constraints informed preservation of growth channels and real exported-mesh verification:
https://docs.blender.org/manual/en/5.2/animation/shape_keys/introduction.html
https://docs.blender.org/manual/en/5.2/addons/scene_gltf2.html

The reference image does not specify hidden anatomy, reflectance, animation or world scale. Those remain artist-selected implementation details.

## Final integration result

Fresh build exit 0. Full suite: 213 files, 2,198 passed, 3 skipped, 0 failed, exit 0. Review TypeScript and browser exit 0. Existing >500 kB JavaScript chunk warning remains. No tested code changed after this run.
