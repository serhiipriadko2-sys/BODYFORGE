# BF-310: posterior anatomy baseline and seam-protected normals

2026-12-10; Blender 5.2.0 LTS; base c2919b6bc758caecdad1024f6cd06cf71a649dfe.
Status: offline reference and CPU runtime qualified; art and browser qualification pending.

## Anatomy and decision

- https://www.ncbi.nlm.nih.gov/books/NBK518994/ — trapezius, scapular attachments.
- https://www.ncbi.nlm.nih.gov/books/NBK448120/ — latissimus dorsi.
- https://www.ncbi.nlm.nih.gov/books/NBK539746/ — superficial back anatomy.
- https://docs.blender.org/manual/en/latest/modeling/meshes/editing/mesh/normals.html
- https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#meshes-morph-targets

Inspect original posterior growth at levels 0/6/12, both individually and together.
The original V28 body has recognizable back anatomy. At high levels the scapular
and lateral ridges look too sharp, including in clothing. Do not increase
position displacement blindly or replace the original chest shape. The back
normal candidate is separate from the earlier chest candidate, not a combined
or activated game asset.

## Experiment

Run01: replace normal deltas using welded geometric-normal differences in
each isolated posterior volume/relief channel, calibrated on solid build.
Compare half/full blend and select full. Held-out lean/full builds improve
the reference metrics but the worst observed increase in maximum seam-pair
normal angle is 5.465754 degrees. Reject run01 as a preferred candidate.

Run02: retain original normal deltas at the matched skin/torso seam vertices
and smoothly transition to revised deltas across a 25 mm model-space rest
distance. This is a conservative art mask, not a physical measurement.
Every byte outside NORMAL.xyz in eight posterior channels is preserved;
all original positions, records, other channels and geometry are unchanged.

390 scenarios (three builds x two backgrounds x five zone configurations x
13 levels); 1092 affected-surface rows. 544 coincident skin/torso vertex
pairs, measured maximum seam angle per state unchanged (0.0 degree delta).
This is not a general proof of seam quality in arbitrary poses.
Mean angular errors relative to the calculated geometric reference on held-out
lean/full builds (original -> protected):
traps 1.43436 -> 0.57663; lats 1.92016 -> 1.11655;
midback 1.42395 -> 0.48091; lowerback 1.74565 -> 1.49566;
combined 1.98806 -> 1.18465 degrees. All assessed mean and worst-p95 gates pass.
The reference is a geometric proxy plus authored baseline normals, not
anatomical ground truth. At posterior level 0, normals remain identical.

## Actual CPU runtime and scene readback

The unmodified TypeScript decoder and transactional CPU morph mechanism passed
858 sampled scenarios across all fifteen zones and three builds, including
isolated levels, back sweeps and combined states with repeated endpoints.
3432 exact position-buffer comparisons, 53162538 normal observations,
450 zero-back states with exact normal parity, 8432 changed binary records.
Unit-normal maximum length error 4.86312e-8. Independent Blender reload:
8 meshes, 123922 vertices, exact original position and index arrays,
13725 changed evaluated corner normals, 9 decoded nonblank PNGs.

Front-independent posterior, oblique and shirt comparisons at maximum level
were visually inspected. Shading change is modest; existing ridges remain.
The normal-only experiment is not a final anatomical correction.
A later geometry experiment should reduce concentrated displacement near
the scapula and preserve a broad tapered latissimus profile, using matched
renders rather than displacement magnitude as the artistic criterion.

## Reproduce

Use the existing pinned local review resources, not included here:
MODEL foundation-zones-v5.glb, 14719772 bytes, SHA-256
7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1.
FIELDS v28-fields-graph30protected.bin, 4678824 bytes, SHA-256
dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27.

From this checkout, using distinct nonexistent output directories:
    blender --background --factory-startup --python-exit-code 1 --python scripts/review-original-back-blender.py -- MODEL FIELDS BASELINE_OUT
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-original-back-normals-blender.py -- MODEL FIELDS RUN01_OUT
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-original-back-seam-protected-blender.py -- MODEL FIELDS RUN02_OUT
    node qa/verify-original-back-normal-parity.mjs MODEL FIELDS RUN02_OUT/back-normal-candidate.bin VITE_ENTRY RUN02_OUT/runtime-receipt.json
    blender --background --factory-startup RUN02_OUT/back-normal-review.blend --python-exit-code 1 --python scripts/verify-original-back-normals-blender.py -- MODEL FIELDS

VITE_ENTRY is the installed Vite dist/node/index.js of a compatible checkout.
Candidate binary and Blender scene are local-only. No application source,
economy, save schema, asset pin, release flag, commercial asset or deployment
changes. Equal geometry preserves existing garment intersections for equal
poses; no new collision sweep, full animation, browser GPU parity,
physical-device performance or final visual acceptance claimed.
