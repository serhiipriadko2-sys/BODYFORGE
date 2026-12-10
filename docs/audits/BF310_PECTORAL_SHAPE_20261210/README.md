# BF-310: pectoral/deltoid composition and smooth chest replacement

2026-12-10; Blender 5.2.0 LTS; base ecc65f9387d96545dc0a1bbd0ec2ebe7f9a0f005.
Status: local art candidate, not final visual approval or runtime integration.

Anatomical references:
- https://www.ncbi.nlm.nih.gov/books/NBK525991/
- https://www.ncbi.nlm.nih.gov/books/NBK545241/
- https://docs.blender.org/manual/en/5.2/animation/shape_keys/introduction.html

The pectoral mask uses overlapping artist-defined upper/lower lobes with tapered
sternal, clavicular and outer boundaries. Both comparisons retain the earlier
deltoid art correction. These are geometric art experiments, not clinical or
anatomical validation.

## Decisions and rejected variants

1. Additive chest correction: 468 paired states passed, with 152 evaluated
   mesh-state checks (maximum position error 3.58e-7 m). The shape-key render
   exhibited angular shading/strong chest folds at level 12. Do not select as final art.
2. Same-position normal A/B: directly instantiated meshes compare the authored
   normal method with a geometry-derived adjustment. On active torso vertices,
   median angular difference .595 degrees, p95 8.216, maximum 14.783.
   The direct render is smoother than the shape-key render; the exact cause of
   that shading difference is not isolated. A central transition remains.
3. Smooth analytic field replacement, run01: geometrically passed, but the
   lateral displacement sign was incorrectly positive on both sides. Rejected.
   Its source and receipt remain local; no model is exported.
4. Smooth replacement run02: use signed X and assert exact analytic reflection,
   preserve chest level zero, and retain all non-chest channels. Direct static
   renders use the same geometry-derived normal method on both panels.
   Front/oblique/shirt renders inspected. More rounded chest, but the central
   separation is still too pronounced for final art. Preferred for further review.

## Reproduce

From this checkout, using the existing local pinned review resources:
- MODEL: foundation-zones-v5.glb, 14719772 bytes, SHA-256
  7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1.
- FIELDS: v28-fields-graph30protected.bin, 4678824 bytes, SHA-256
  dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27.

Commands (NEW_OUTPUT_DIR must not already exist):
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-regional-pectoral-shape-blender.py -- MODEL FIELDS NEW_OUTPUT_DIR
    blender --background --factory-startup --python-exit-code 1 --python scripts/diagnose-regional-chest-normals-blender.py -- MODEL FIELDS NEW_OUTPUT_DIR
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-regional-pectoral-smooth-v2-blender.py -- MODEL FIELDS NEW_OUTPUT_DIR
    blender --background --factory-startup NEW_OUTPUT_DIR/smooth-chest-review.blend --python-exit-code 1 --python scripts/verify-regional-pectoral-blender.py -- MODEL FIELDS

## Qualified geometry: smooth run02

468 paired states (3 builds x 13 chest levels x 2 shoulder levels x 2 other-zone
backgrounds x 3 sampled idle poses). Zero new visible body/garment overlap pairs,
zero relative triangle orientation reversals, zero triangle collapse events
(area ratio < .25). Minimum relative triangle area ratio .524279: this is
not a general guarantee of mesh quality. 403 coincident cross-surface groups
with zero added correction gap for each replacement field. BVH controls passed.
The analytic bilateral-reflection check passed; the base mesh is not claimed
to be exactly symmetric.

RMS displacement over the SAME union of 1879 affected torso vertices,
solid build, shoulder 6, other zones 3: level 1 .6442 -> .8485 mm;
level 6 4.0610 -> 5.1646 mm; level 12 8.6118 -> 10.5071 mm.
This measures modeled displacement, not real muscle growth.

Independent readback: eight meshes, 123922 vertices (two characters), unchanged
triangle indices, exact stored float32 position parity, custom normals present,
five PNGs decode and are nonblank. The final smooth comparison is static at
chest 12 / shoulders 6; level 1 and 6 renders are separate files. The earlier
additive scene has animated shape keys but is not the selected art candidate.

## Boundary

No changes to production code, saves, economy, source assets or release flags.
The local V6/V28 basis excludes final V39 facial/material corrections. No
full motion, hidden skin, self-intersection proof, runtime normal-field parity,
mobile performance, commercial rights or owner approval claimed.
All binary assets and full measured rows remain in local QA output directories.
The summary manifest includes file byte counts, raw and Git LF-canonical source
hashes, and receipt hashes. No binary model or render is committed.
