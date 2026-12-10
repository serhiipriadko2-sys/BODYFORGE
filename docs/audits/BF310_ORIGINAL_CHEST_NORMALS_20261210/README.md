# BF-310: retain original chest geometry; normal-only candidate

2026-12-10; Blender 5.2.0 LTS; base 3ffb99920ed63d40fc5716a7ff46c8c483fb5ab9.
Status: reference and CPU runtime qualified, art and browser qualification pending.

## Art decision

The owner identified the original chest as more anatomically credible than the
Smooth Fan experiment. Retain the original V28 chest position fields exactly.
Do not adopt the additive or smooth replacement geometry. The earlier prototypes
are preserved as research; this branch does not activate their geometry either.
The candidate modifies only the last three float32 components (normal deltas)
of the existing CHEST_VOLUME and CHEST_RELIEF records. No extra records, offsets,
indices, geometry, other channels, save schema, economy, pins, or release flags
are changed. The actual candidate binary remains local-only.

Reference: Khronos glTF 2.0, Morph Targets:
https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#meshes-morph-targets
Blender custom normals and deformation-dependent storage:
https://docs.blender.org/manual/en/latest/modeling/geometry_nodes/mesh/write/set_mesh_normal.html
https://docs.blender.org/manual/en/latest/modeling/meshes/editing/mesh/normals.html

## Measured result

Compute an area-weighted welded geometric-normal difference for each isolated
chest channel on the solid build. Compare original, 50% blend, and replacement
on the solid build (two backgrounds). Select replacement on mean torso error.
Evaluate the selected version on the held-out lean/full builds. The reference
is a computed geometric proxy plus the authored zero-chest normals, not
anatomical ground truth. Welded groups are per mesh; cross-part normal continuity
is not independently established.

78 build/background/level states, 234 affected-surface rows. Each state includes
a byte-identical position check; at chest level zero, normal arrays are exact.
Held-out torso: mean angular error 1.03734 -> .34026 degrees;
worst per-state p95 9.97726 -> 4.07163 degrees; maximum 19.90755 -> 6.07912.
Shirt: mean .90429 -> .33415 degrees; maximum 24.63844 -> 9.33779.
Changed records: 9459. The 4678824-byte binary differs only in permitted normal
components; restoring those slices yields the original complete byte sequence.

Shape-key diagnostic: same intended vertex normals, nearly identical positions
(max abs error 2.3842e-7 m), but evaluated corner normals differ between a static
mesh and active shape keys. At levels 0/1/6/12, maximum angles are
0 / 3.4394 / 20.2460 / 45.2926 degrees. This establishes a Blender preview
evaluation difference; does not establish a Three.js shading defect.

## Actual CPU runtime

The unchanged TypeScript decodeZoneFields and createZoneDeformationTransaction
were loaded from this checkout via Vite SSR. Test original and candidate across
663 scenarios (585 isolated zone states, 39 chest sweeps at max other zones,
39 all-zone sweeps, including repeated endpoints). 2652 exact position buffer
comparisons; 41080143 vertex-normal observations; 555 zero-chest scenarios with
exact normal parity; changes restricted to chest normal support. Maximum unit
normal length error 4.9567e-8. No runtime source changes, no GPU/browser claims.

## Reproduce

Use the existing pinned local model and fields (not included):
- foundation-zones-v5.glb, 14719772 bytes, SHA-256
  7dc94d5c9755fc6152c20120296d4a2213c18e59b2c970d658b4ef20e8247fa1
- v28-fields-graph30protected.bin, 4678824 bytes, SHA-256
  dc021c9671a4e89cbdd8f2444a9a3a718b8686adc5a1cb0414affec77d38ca27

From the checkout (new output directory required):
    blender --background --factory-startup --python-exit-code 1 --python scripts/author-original-chest-normals-blender.py -- MODEL FIELDS OUT
    node qa/verify-original-chest-normal-parity.mjs MODEL FIELDS OUT/chest-normal-candidate.bin VITE_ENTRY OUT/runtime-receipt.json
    blender --background --factory-startup OUT/original-chest-normals.blend --python-exit-code 1 --python scripts/verify-original-chest-normals-blender.py -- MODEL FIELDS

VITE_ENTRY is the installed Vite dist/node/index.js from a compatible checkout.
Independent readback: 8 meshes, 123922 vertices (two characters), exact stored
original positions and triangle indices, 17323 changed evaluated corner normals,
6 decoded nonblank PNGs. Front/oblique/shirt at level 12 were visually inspected.
The improvement is modest; existing seam, head, material and garment art issues
remain. The comparison scene is static, chest 12, other zones 3, neutral idle.

## Boundary

Identical positions imply unchanged geometric garment intersections for equal
poses; no new collision sweep was necessary or claimed. Custom shading can still
change the visible appearance of fabric. No final owner acceptance, independent
art/medical validation, full motion, cross-surface normal proof, browser GPU
render parity, performance on physical devices, commercial asset clearance,
application build, merge or deployment. Local binary, renders, and full
Blender rows are excluded from Git. Summary/receipt and canonical Git source
hashes are recorded in the manifest.
