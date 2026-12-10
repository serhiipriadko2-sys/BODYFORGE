# BF-310: deltoid shape-key art prototype — 2026-12-10

Status: local geometry-qualified art candidate; owner visual approval and runtime integration pending.
Base: 1f53d7aa43d1de682a3fccd21476efc10d901614. No changes to product code, economy, saves, release flags, or source assets.

## Art decision

The deltoid has anterior, lateral and posterior portions. Use three overlapping, symmetric
artist ellipsoids and a smooth height taper to redistribute an extra displacement within
the existing SHOULDER_VOLUME support (the code key is SHOULDERS_VOLUME).
No independent chest, biceps, neck or lower-body channel changes. These are model-space
art landmarks, not anatomical measurements. Relative shape keys retain topology.

References:
- https://www.ncbi.nlm.nih.gov/books/NBK537056/ (anatomical description)
- https://docs.blender.org/manual/en/5.2/animation/shape_keys/introduction.html
- https://docs.blender.org/manual/en/5.2/animation/shape_keys/workflow.html

Run01: narrow lobes, amplitude .85. 234 paired states passed geometry; the artist review
found a protruding shoulder-cap silhouette at level 12. Do not select this version.
Run02: broader and lower lobes, amplitude .65, smooth vertical taper. Front/back and
shirt renders inspected; preferred for continued art iteration, not accepted as final art.
The first variant's raw script is retained locally alongside its receipt and renders.
The two RMS ratios are measured on different affected vertex sets, so they are not
a direct same-vertex comparison of the two art candidates.

## Reproduce

From this checkout, using Blender 5.2:
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-regional-deltoid-shape-blender.py -- MODEL.glb FIELDS.bin NEW_OUTPUT_DIR

MODEL: foundation-zones-v5.glb, 14719772 bytes, SHA-256 7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1.
FIELDS: v28-fields-graph30protected.bin, 4678824 bytes, SHA-256 dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27.
Inputs are existing local review resources; not distributed in this branch.
Output directory must not already exist. Script creates no runtime asset export.

Open deltoid-review.blend, select timeline frames 1 through 13 (shoulder levels 0 through 12).
The front camera shows A baseline on the left and B candidate on the right. Fixed neutral
pose, solid build, all other zones at level 3. Shape keys include volume, relief,
and an extra deltoid correction on the candidate's three relevant surfaces.
The saved custom shading normals correspond to level 12; the five diagnostic renders
update normals at their sampled levels. This is not a full rig or production shader.

Read-back command:
    blender --background --factory-startup NEW_OUTPUT_DIR/deltoid-review.blend --python-exit-code 1 --python scripts/verify-regional-deltoid-shape-blender.py

## Measured result (Run02)

234 paired geometry states = 3 builds x 13 levels x 2 backgrounds (all other zones
0 or 12) x 3 sampled idle poses. Positive and negative BVH controls passed.
0 new visible-body/garment overlap pairs, 0 relative triangle orientation reversals,
0 collapses (area ratio below .25), minimum relative area ratio .91258.
403 coincident cross-surface groups matched; zero added correction gap.
Shape key evaluation agrees with the calculated shape at sampled levels within
3.58e-7 m; independent reload checks: 52 mesh/level pairs, 3 corrected surfaces,
5.96e-8 m maximum difference, all 5 PNGs decoded and nonblank.

Correction support: 1536 torso vertices, 119 skin vertices, 1833 shirt vertices,
0 shorts vertices; maximum extra torso displacement 9.0643 mm at level 12.
Solid build, isolated shoulder, RMS over affected torso vertices:
level 1: .4781 -> .6758 mm; level 6: 3.0802 -> 4.2612 mm; level 12: 6.6922 -> 9.0365 mm.
Zero shoulder level exactly retains the source positions. Other channels unchanged.

## Boundary

The source is the V6/V28 body basis used by V39, not the final V39 face/materials.
Three sampled idle poses do not establish continuous motion or cloth simulation.
No hidden skin, self-intersection proof, anatomical validation, commercial rights,
mobile performance, Three.js posed parity or final user acceptance claimed.
Corrective normals are diagnostic, not yet a runtime normal field.
The first variant was visually rejected; the second remains a local art candidate.
Only Blender scripts, measured receipts, docs and hashes are committed; no binary
models, textures, renders or private resource paths are published.
Local Windows bytes and LF-canonical Git bytes are distinguished in LOCAL_ARTIFACTS.json.
