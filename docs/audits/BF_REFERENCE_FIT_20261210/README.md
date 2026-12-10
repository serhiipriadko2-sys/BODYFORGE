# Reference character: stance and lower-body proportion pass

2026-12-10; base 4642ebd3b8f7f22a6fa9ca0129cccfa04825606b.
Status: LOCAL TECHNICAL PASS; TARGET LIKENESS NOT ACHIEVED.
The owner reference and acceptance criteria remain unchanged.

## What changed
The original complete-body draft has a wider stance than the supplied sheet.
Its maximum quadriceps/hamstring growth mostly changes depth, not the broad
front silhouette. This pass fits one shared neutral pose and redistributes
only QUADS, HAMSTRINGS, GLUTES and CALVES volume/relief fields. All eleven
other zones, the base coordinates, topology, skin weights, and existing
material/accessory data remain unchanged. The pose changes at both endpoints;
zero-rest parity must not be confused with zero-posed-position parity.

A bounded 0..5 degree symmetric thigh-adduction sweep in .25-degree steps
selects 3 degrees against seven front-plane lower-body slices. The target
coordinates are manually observed pixel intervals in the owner's 1536x1024
image, averaged across both legs. The normalized ground/head registration
is a modeling assumption. This is not a camera-calibrated human scan,
medical measurement, whole-body fidelity score or statistical accuracy claim.

Run01 improves stance but overfills the medial thigh and lower calf.
Run02 reduces medial thigh expansion and moves the broad calf envelope upward.
It also explicitly parents the trunks to their shared armature; the prior
exporter armature-discovery warning no longer appears. Existing warnings
about unused accessory vertex-color attributes are retained and not hidden.

Sparse frontal contour mean absolute deviation, in reference image pixels:
0/180: 11.2042 -> 1.7930; 180/180: 9.4542 -> 1.7736 (Run02).
Run01 maximum deviation metric was 3.2528. These are averages across seven
selected horizontal slices / inner and outer leg boundaries. Do not interpret
these as all-view match or percent realism. Landmark uncertainty is unmeasured.

New lower-body shape offsets are transferred to existing trunks by closest
source triangle and barycentric weights. Recorded correspondence distance is
approximately 4.5 mm, matching the original garment offset. No new garment
base geometry or paid growth/economy changes.

## Verification
Each saved iteration reopened: 390 independent mesh-state checks
(15 zones x 13 levels x 2 meshes), 46 unaffected shape arrays exactly
preserved, topology preserved, 31 keys per mesh, all 15 zones nonempty,
endpoint replay exact, all six renders decoded and nonblank. GLB reimport
contains both actual morph meshes; posed endpoint bounding-coordinate
maximum error is 3.5763e-7 m. That bounds check is not full vertex-order parity.

Geometry comparison uses the same fitted pose for old and new fields.
At combined levels 0/6/12, each iteration has zero new body/trunks triangle
intersection pairs, zero relative orientation reversals and zero declared
area collapse events (ratio below .25). Run02 minimum relative area ratio
at level 12: .40511614. This is not all mixed levels, self-intersection,
containment, full movement or physical-device qualification.

Each browser run: 249 checks / 21 selections / 6 screenshots. Actual GLBs,
independent zone activity, six nonblank and fully framed views, immutable
minimum endpoint within each selected version, distinct original/fitted
models, pinned local asset bytes, blocked private paths and forwarded
requests, no game storage, owned temporary browser cleanup PASS.
Run02 frontend source and screenshots were inspected. Calf/stance silhouette
is closer; the figure is still an unfinished clay-like draft. Face, hairstyle,
skin, hands, torso and detailed lower-body anatomy do not reproduce the target.

Full existing unit suite: 213 files, 2198 passed, 3 skipped, exit 0. Review-page
typecheck and final production build PASS. The subsequent Run02 pin and QA
page checks do not modify application runtime source. Final production entry
and experimental-marker scan are recorded in the manifest. Existing large
bundle warning remains. No main merge, deployed feature or owner art approval.

## Files and reproduction
Original authoring-run02 is immutable. New local outputs:
.bodyforge-qa/reference-canon/reference-fit-run01/
.bodyforge-qa/reference-canon/reference-fit-run02/
Each contains BODYFORGE_REFERENCE_FIT.blend, reference-body-fit.glb and six
real renders. Only Run02 is served by the added local fixed asset route.

    blender --background --factory-startup --python-exit-code 1 --python scripts/fit-reference-leg-proportions-v2-blender.py
    blender --background --factory-startup .bodyforge-qa/reference-canon/reference-fit-run02/BODYFORGE_REFERENCE_FIT.blend --python-exit-code 1 --python scripts/verify-reference-fit-blender.py
    node qa/verify-reference-fit.mjs
    node qa/reference-fit-review-e2e.mjs
    npm.cmd test
    npm.cmd run build

Authoring refuses an existing output directory. Required inputs and reference
are the previously pinned complete-body checkpoint; no remote download is
performed. Continue using the old scene/page to roll back. New binary assets
and the owner image are not committed. All six views use the same fixed
camera framing and light for each model, not an image pasted onto geometry.

Methods consulted: official Blender reference images and relative shape keys.
https://docs.blender.org/manual/en/latest/modeling/empties.html
https://docs.blender.org/manual/en/5.1/animation/shape_keys/shape_keys_panel.html