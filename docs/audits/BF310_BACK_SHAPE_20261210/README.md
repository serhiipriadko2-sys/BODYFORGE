# BF-310: local posterior shape relaxation

2026-12-10; Blender 5.2.0 LTS; base 5996ef09c819416a5a618d28ed1752fd82bdcdaa.
Status: geometry and CPU runtime qualified, artistic acceptance and browser
integration pending. Local prototype only.

## Design

The owner previously preferred the original chest shape. Preserve that decision
and the original mesh. The posterior baseline showed concentrated ridges around
the scapulae; do not replace the entire anatomy with unrelated sculpt lobes.
Apply eight graph-neighbor relaxation iterations to the Z displacement of the
existing TRAPS, LATS and MIDBACK volume/relief fields, strength .82, per-channel
correction cap .012 m. Use a posterior and height taper, 25 mm seam protection,
and welded vertex groups. No X/Y displacement edits, new position support,
lowerback-channel edits, other-zone edits, changed indices or rest vertices.
The choices of mask and strength are artistic hypotheses, not clinical anatomy.
The candidate includes its own approximate normal corrections; it is NOT a
composition with the previous separate chest/back normal candidates.

References:
- https://www.ncbi.nlm.nih.gov/books/NBK518994/
- https://www.ncbi.nlm.nih.gov/books/NBK448120/
- https://docs.blender.org/manual/en/5.2/sculpt_paint/sculpting/brushes/smooth.html
- https://docs.blender.org/manual/en/latest/modeling/modifiers/deform/smooth.html

## Measured result

Torso volume field maximum rear displacement (old -> relaxed):
traps 22.023 -> 18.176 mm; lats 37.145 -> 25.546 mm;
midback 30.437 -> 21.589 mm.
Not real muscle dimensions. X/Y unchanged in the pre-skinning morph space;
projected width in other poses is not asserted.

1170 paired sampled geometry states = 3 builds x 2 other-zone backgrounds x
5 posterior configurations x 13 levels x 3 idle poses. Positive/negative
BVH controls passed; 0 new garment intersection pairs, 0 orientation reversals,
0 collapses by the declared area-ratio < .25 criterion, and zero added position
gap on matched skin/torso seams. Minimum relative triangle area ratio .344166:
substantial local area change remains and this is not a mesh-quality guarantee.

Actual CPU morph runtime: 819 states across all 15 zones and 3 builds,
3276 surface-buffer comparisons, 50746059 vertex observations, 486 states with
all modified zones at zero and exact position/normal parity. Numeric position
changes only in authorized active-zone Z support. 4817 position records changed,
1723 additional position encodings changed from signed zero to ordinary zero
(no numeric support expansion); the initial overly strict zero-byte assertion
was refined to distinguish these cases while retaining byte-level verification
outside authorized Z and normal components. 6540 changed records overall.
Max per-record Z correction .0120000001 m; max sampled combined state Z
difference .0170931295 m; max unit normal length error 4.86312e-8.

Independent saved scene reload: 8 meshes, 123922 vertices (two characters),
exact calculated positions and original triangle indices, 8 decoded nonblank
PNG renders. Front-independent back, rear three-quarter and shirt comparison
inspected at level 12. Both panels use the same geometry-derived normal method.
The relaxed version has less abrupt ridges but is also flatter; owner approval
or a milder variant is needed. The saved scene is static, not a fully rigged
replacement or a rendering of the actual Three.js candidate normal field.
Do not infer aesthetic quality or release readiness from the numerical gates.

## Reproduce

Pinned existing local resources (not distributed here):
MODEL foundation-zones-v5.glb, 14719772 bytes, SHA-256
7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1.
FIELDS v28-fields-graph30protected.bin, 4678824 bytes, SHA-256
dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27.

From checkout, NEW_OUT must not already exist:
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-regional-back-shape-blender.py -- MODEL FIELDS NEW_OUT
    node qa/verify-regional-back-shape-parity.mjs MODEL FIELDS NEW_OUT/back-shape-candidate.bin VITE_ENTRY NEW_OUT/runtime-receipt.json
    blender --background --factory-startup NEW_OUT/back-shape-review.blend --python-exit-code 1 --python scripts/verify-regional-back-shape-blender.py -- MODEL FIELDS

VITE_ENTRY = installed Vite dist/node/index.js of compatible checkout.
No production source, save schema, economy, pins, release flags or existing
asset writes. No hidden-skin/self-intersection proof, full animation, browser
GPU parity, physical-device performance, commercial rights, owner approval,
application build, merge or deployment. Local artifacts excluded from Git;
summary, raw and canonical source hashes and artifact manifest retained.
