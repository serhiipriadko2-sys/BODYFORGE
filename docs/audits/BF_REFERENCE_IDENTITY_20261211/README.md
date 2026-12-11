# BODYFORGE reference identity — 2026-12-11

**Status: TECHNICAL PASS / VISUAL NOT MATCHED.** The owner reference is unchanged. This is a local candidate, not an accepted recreation or production release. Base commit: `e1cf4bfe7c73f640b98b8a7845b6bf2ca28a9ec2`.

## Sprint decisions

**Hands.** Topology-connected distal finger regions and a separate thumb seed drive a bounded centreline bend. The mathematical unit tests first exposed three expected assertion failures and then passed all eight contracts. The selected rest-pose correction changes 3,600 body vertices and preserves all muscle deltas. It is not a new finger skeleton. At full-body levels 0/6/12, no new body self-overlaps or garment overlap pairs, no triangle orientation reversals or area-collapse events were found. Existing baseline contact pairs remain.

**Face.** The first candidate is explicitly rejected: changing the lids and projecting points against a globe envelope created a compressed triangle and an extra self-contact near the eye. V2 freezes the ocular reserve and refines the brow, cheek, jaw and nose around it. V2 changes 3,893 vertices, maximum displacement 4.3761 mm; sampled ocular and self-overlap pair differences are zero. Eye colour and sclera response were adjusted toward the owner's illustration. Before/after facial contour images use the same updated eye materials, not a fully identical old-material baseline. The face is still not the reference identity.

**Hair.** The previous hairstyle incorrectly exposed large shaved side areas. First fuller-hair attempt is visually rejected: pointed temples and pointed nape. V2 has a rounded lower hairline and fuller sides/back, with 7,400 authored ribbons. The vertex exclusion check around the ear and reversible rigid head-follow test passed; neither is a proof of collision-free animated hair. This is still procedural hair, not a photographed reconstruction.

**Local facial surface.** Subtle procedural stubble pigment changes 52,835 atlas texels including the immediate gutter. Pixels outside that mask are exact; all geometry and normal/roughness maps are unchanged in this step. This is a slight material refinement, not a claim of photorealistic beard or face reconstruction.

## Independent verification

- Four selected stages reopened with exact source/artifact hashes; separate `BLENDER_READBACK.json` records final verification. Original creation receipts keep their original lifecycle fields.
- Body topology, both original UV layers, 19-bone rest matrices, and all clothing shape arrays are preserved. All 30 body muscle offsets are exactly equal to the prior anatomy candidate; measured maximum offset error is 0.
- 390 independent mesh-state checks: 15 zones x 13 levels x 2 morph meshes. Exact zero reset and identical evaluated face geometry at 0/180 and 180/180.
- Three full-body collision samples retain 245/273/301 baseline nonadjacent self-contact pairs at levels 0/6/12, with no added pairs or added garment intersections. Existing foot, mouth and full-growth axilla contacts remain unresolved.
- GLB reimport compares actual nearest surface vertices, not only bounds: maximum error about 2.041e-6 m at all three sampled progression levels. Two meshes each retain 30 morph targets; six head accessories are attached to the head; textures are embedded; the owner's reference image is not exported in GLB.
- Review TypeScript and real-browser checks passed: 259 checks, 21 progression cases, 10 screenshots, including full body, head, torso, legs and hands. The final rerun enlarges the hand-camera frame; all screenshot hashes are checked. The private source path and forwarded requests return 403; browser local/session storage is empty.
- Application build exit 0. Full existing Vitest suite: 213 test files, 2,198 passed, 3 skipped, exit 0. These application tests do not themselves validate artistic quality. Eight additional pure pose-math tests are run with Blender's Python. The production JavaScript contains no new identity candidate marker.

## Reproduction

Use the existing pinned anatomy checkpoint and a clean, isolated output area. Authoring scripts intentionally refuse to overwrite existing candidate directories. No binary model, source reference or screenshots are committed.

```text
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/test_reference_pose_math.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-hands-blender.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-face-v2-blender.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-identity-groom-v2-blender.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/author-reference-identity-surface-blender.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/verify-reference-identity-blender.py
node qa/reference-identity-review-e2e.mjs
npm.cmd run build
npm.cmd test
```

Inputs are pinned to this recorded checkpoint chain. Blender save timestamps or serialization can change hashes on another regeneration; do not silently substitute new hashes or overwrite the recorded source. Requalify each newly generated stage before repinning dependents. `MANIFEST.json` records both working-tree and LF-normalized source hashes. Earlier unsuccessful own scripts and generated cache are retained under the ignored `identity-earlier-scripts-20261211` directory.

## Preview and final candidate

Local review: `http://127.0.0.1:5273/qa/reference-identity-review.html`.

Blender: `.bodyforge-qa/reference-canon/reference-identity-surface-run01/BODYFORGE_REFERENCE_IDENTITY.blend`, **18,467,400 bytes**, SHA-256 `76c8316248e49279ae301938acec9bf495a7f5e6bec51c52fdcc4608feaf4f0f`.

GLB: `.bodyforge-qa/reference-canon/reference-identity-surface-run01/reference-body-identity.glb`, **24,087,788 bytes**, SHA-256 `a82accda838e867608f596b9b3103bb67ef31eed625d6daf14584674ef14d61c`.

The preview compares this candidate against the previous anatomy model under the same camera and light settings. Enlarged detail views intentionally crop the rest of the body. The previous scene and previous review page remain available.

## Evidence boundaries and next gate

The owner has not accepted visual likeness. Facial proportions/expression and more anatomically detailed body surfaces remain below target; the static fingers have no articulated animation. No mobile GPU budget, full pose/animation collision pass or full facial rig is claimed. No `main` merge, game asset replacement, save/economy modification or deployment.

Technical references used for separating pose and independent shape offsets:
- https://docs.blender.org/manual/en/5.2/animation/shape_keys/introduction.html
- https://docs.blender.org/manual/id/5.2/sculpt_paint/sculpting/brushes/pose.html

The implementation is custom Python deformation; it does not claim that Blender's Pose brush was invoked.
